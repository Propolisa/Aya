// A TanStack text adapter that runs Claude Code through the Claude Agent SDK on the local login. Aya's tools stay client
// tools: a step that calls them ends the request, and the browser's results resume the same session.
import { randomUUID } from 'node:crypto';
import { createSdkMcpServer, query } from '@anthropic-ai/claude-agent-sdk';
import { EventType, normalizeSystemPrompts } from '@tanstack/ai';
import { BaseTextAdapter } from '@tanstack/ai/adapters';
import { z } from 'zod';

const SERVER = 'aya', PREFIX = `mcp__${SERVER}__`, KEEP = 4;
const sessions = new Map();

const said = (m) => (typeof m.content === 'string' ? m.content : (m.content ?? []).filter((p) => p.type === 'text').map((p) => p.content).join(''));
const transcript = (messages) => messages.map((m) => [`${m.role}: ${said(m)}`, ...(m.toolCalls ?? []).map((c) => `called ${c.function.name} ${c.function.arguments}`)].join('\n')).join('\n');
const opening = (messages) => (messages.length > 1 ? `Earlier in this conversation:\n${transcript(messages.slice(0, -1))}\n\n` : '') + said(messages.at(-1));
const promptOf = (options) => normalizeSystemPrompts(options.systemPrompts).map((p) => p.content).join('\n\n');
const lines = (text) => new Set(text.split('\n').filter((l) => l.trim()));
const minus = (a, b) => [...a].filter((x) => !b.has(x));

function inbox() {
  const queue = [];
  let wake = () => {};
  async function* messages() { for (;;) { while (queue.length) yield queue.shift(); await new Promise((r) => { wake = r; }); } }
  return { messages: messages(), push: (text) => { queue.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null }); wake(); } };
}

function end(thread) {
  sessions.get(thread)?.q.close();
  sessions.delete(thread);
}

function start(thread, options, settings) {
  if (sessions.size >= KEEP) end(sessions.keys().next().value);
  const answers = new Map(), waiting = new Map();
  const s = {
    input: inbox(), server: createSdkMcpServer({ name: SERVER }), prompt: promptOf(options), tools: new Map(), turns: 0, open: new Set(),
    answer: (id) => answers.get(id) ?? new Promise((r) => waiting.set(id, r)),
    deliver(id, content) {
      const result = { content: [{ type: 'text', text: typeof content === 'string' ? content : JSON.stringify(content) }] };
      s.open.delete(id);
      if (waiting.has(id)) waiting.get(id)(result); else answers.set(id, result);
    },
  };
  sync(s, options);
  s.q = query({ prompt: s.input.messages, options: {
    model: options.model, effort: settings.effort, systemPrompt: s.prompt,
    tools: [], mcpServers: { [SERVER]: s.server }, settingSources: [], persistSession: false,
    includePartialMessages: true, permissionMode: 'bypassPermissions', allowDangerouslySkipPermissions: true,
  } });
  s.events = s.q[Symbol.asyncIterator]();
  sessions.set(thread, s);
  return s;
}

// Brings a session's tools up to date in place and tells it what changed since it last heard, in a few lines, so it
// keeps its prompt, its history and the cache of both.
function sync(s, options) {
  const now = new Map((options.tools ?? []).map((t) => [t.name, t])), key = (t) => JSON.stringify([t.description, t.inputSchema]);
  const added = minus(now.keys(), s.tools), removed = minus(s.tools.keys(), now), changed = [...now.keys()].filter((n) => s.tools.get(n)?.key && s.tools.get(n).key !== key(now.get(n)));
  for (const name of [...removed, ...changed]) { s.tools.get(name).handle.remove(); s.tools.delete(name); }
  for (const name of [...added, ...changed]) {
    const t = now.get(name), shape = z.fromJSONSchema(t.inputSchema).shape ?? {};
    s.tools.set(name, { key: key(t), handle: s.server.instance.registerTool(name, { description: t.description, inputSchema: shape }, (_, extra) => s.answer(extra._meta['claudecode/toolUseId'])) });
  }
  const prompt = promptOf(options), gained = minus(lines(prompt), lines(s.prompt)), lost = minus(lines(s.prompt), lines(prompt));
  s.prompt = prompt;
  const note = [added.length && `New tools: ${added.join(', ')}`, changed.length && `Changed tools: ${changed.join(', ')}`, removed.length && `Removed tools: ${removed.join(', ')}`,
    ...gained.map((l) => `Now: ${l}`), ...lost.map((l) => `No longer: ${l}`)].filter(Boolean);
  return note.length ? `[Changed since your last message]\n${note.join('\n')}\n\n` : '';
}

async function* step(thread, s, options) {
  const ev = (type, fields) => ({ type, model: options.model, timestamp: Date.now(), ...fields });
  const failed = (message) => ev(EventType.RUN_ERROR, { message, error: { message } });
  const run = { runId: options.runId ?? randomUUID(), threadId: thread }, messageId = randomUUID();
  yield ev(EventType.RUN_STARTED, run);
  if (!s) return yield failed('The assistant restarted. Send your message again.');
  const stopped = new Promise((r) => options.request?.signal?.addEventListener('abort', () => r({ stopped: true }), { once: true }));
  let text = '', calls = 0;
  function* finish(finishReason) {
    if (text) yield ev(EventType.TEXT_MESSAGE_END, { messageId });
    yield ev(EventType.RUN_FINISHED, { ...run, finishReason });
  }
  for (;;) {
    const { value: m, done, stopped: cancelled } = await Promise.race([s.events.next(), stopped]);
    if (cancelled) return end(thread);
    if (done) { end(thread); return yield failed('Claude Code stopped'); }
    if (m.type === 'stream_event') {
      const e = m.event;
      if (e.type === 'content_block_delta' && e.delta.type === 'text_delta') {
        if (!text) yield ev(EventType.TEXT_MESSAGE_START, { messageId, role: 'assistant' });
        text += e.delta.text;
        yield ev(EventType.TEXT_MESSAGE_CONTENT, { messageId, delta: e.delta.text, content: text });
      }
      if (e.type === 'message_delta' && e.delta.stop_reason === 'tool_use' && calls) return yield* finish('tool_calls');
    } else if (m.type === 'assistant') {
      for (const b of m.message.content.filter((b) => b.type === 'tool_use' && b.name.startsWith(PREFIX))) {
        const toolCallName = b.name.slice(PREFIX.length), args = JSON.stringify(b.input);
        calls++; s.open.add(b.id);
        yield ev(EventType.TOOL_CALL_START, { toolCallId: b.id, toolCallName, parentMessageId: messageId });
        yield ev(EventType.TOOL_CALL_ARGS, { toolCallId: b.id, delta: args, args });
        yield ev(EventType.TOOL_CALL_END, { toolCallId: b.id, toolCallName, args, input: b.input });
      }
    } else if (m.type === 'result') {
      if (m.is_error || m.subtype !== 'success') { end(thread); return yield failed(m.result || m.errors?.join('; ') || m.subtype); }
      return yield* finish('stop');
    }
  }
}

class ClaudeCodeAdapter extends BaseTextAdapter {
  name = 'claude-code';

  constructor(model, settings) {
    super({}, model);
    this.settings = settings;
  }

  // A new user message continues the thread's session, told of any change to the prompt or tools; one that does not
  // follow it (a restart, a cleared or stopped chat) opens a new session that starts from the conversation so far.
  async *chatStream(options) {
    const thread = options.threadId, last = options.messages.at(-1);
    let s = sessions.get(thread);
    if (last.role === 'user') {
      const turns = options.messages.filter((m) => m.role === 'user').length;
      const fresh = !s || s.turns !== turns - 1 || s.open.size > 0;
      if (fresh) { end(thread); s = start(thread, options, this.settings); }
      s.input.push(fresh ? opening(options.messages) : sync(s, options) + said(last));
      s.turns = turns;
    } else if (s) {
      for (const m of options.messages) if (m.role === 'tool' && s.open.has(m.toolCallId)) s.deliver(m.toolCallId, m.content);
    }
    yield* step(thread, s, options);
  }

  async structuredOutput() {
    throw new Error('The Claude Code adapter has no structured output');
  }
}

export const claudeCode = (model, settings = {}) => new ClaudeCodeAdapter(model, settings);
