// The assistant's server: it streams the model aya.config.yaml names and knows nothing of Aya itself. The browser sends
// the system prompt and tools, generated from the code's own docs and schemas, and runs the tools where the state is.
import { Readable } from 'node:stream';
import Anthropic from '@anthropic-ai/sdk';
import { chat, chatParamsFromRequest, mergeAgentTools, toServerSentEventsResponse } from '@tanstack/ai';
import { createAnthropicChatWithClient } from '@tanstack/ai-anthropic';
import { ollamaText } from '@tanstack/ai-ollama';
import { claudeCode } from './claude-code.js';
import { readConfig } from './config.js';

// what each provider adds to chat(): its adapter and the options it understands
const backends = {
  'claude-code': (c) => ({ adapter: claudeCode(c.model, { effort: c.effort }) }),
  anthropic: (c) => ({
    adapter: createAnthropicChatWithClient(c.model, new Anthropic()),
    reasoning: { level: c.effort },
    promptCache: c.promptCache,
    modelOptions: { max_tokens: c.maxTokens, ...(c.fallbacks === 'default' && { fallbacks: 'default' }) },
  }),
  // (a short context: a local model's own long one does not fit a laptop's memory, and commands need little)
  ollama: (c) => ({
    adapter: ollamaText(c.ollama.model),
    reasoning: { level: 'off' },
    modelOptions: { options: { num_ctx: c.ollama.contextTokens, num_predict: Math.min(c.maxTokens, 4096) } },
  }),
};

const toWebRequest = (req) => new Request(`http://aya${req.originalUrl ?? req.url}`, { method: req.method, headers: req.headers, body: Readable.toWeb(req), duplex: 'half' });

export const chatServer = () => ({
  name: 'aya-chat',
  configureServer(server) {
    server.middlewares.use('/api/chat', async (req, res) => {
      try {
        const { assistant } = readConfig(), { messages, threadId, runId, tools, forwardedProps } = await chatParamsFromRequest(toWebRequest(req));
        const abortController = new AbortController();
        res.on('close', () => res.writableFinished || abortController.abort());
        const response = toServerSentEventsResponse(chat({ ...backends[assistant.provider](assistant), messages, threadId, runId, tools: mergeAgentTools([], tools), systemPrompts: [forwardedProps.system].filter(Boolean), abortController }));
        res.writeHead(response.status, Object.fromEntries(response.headers));
        Readable.fromWeb(response.body).pipe(res);
      } catch (e) {
        if (e instanceof Response) { res.writeHead(e.status); res.end(await e.text()); return; }
        res.writeHead(500); res.end(String(e?.message ?? e));
      }
    });
  },
});
