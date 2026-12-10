// Reviewing as Claude from Node: list the owner's review threads, reply to one or resolve it, by claude. It runs Aya's own
// review commands on the reviews in Global (src/core/global.js), where every project keeps them as they are submitted,
// saved or not, and writes the review they change there, so every open Aya window shows the change at once
// (server/project.js) and nothing the owner wrote is written over. A thread shows the project it came from and, for a
// Timeline review, its Recording in Global (recordings/<project>/<id>.json, with the settings it played under).
// Usage, AYA being Aya's dev server (http://localhost:5515 when left out):
//   node scripts/review.mjs list [--all] [--json]   the open threads, oldest first; --all adds the resolved ones;
//                                                       a thread's pictures (its camera angles, then the moment) are
//                                                       written to the system's temp folder and their paths listed
//   node scripts/review.mjs reply <thread> <text> [--recording id]
//                                                    reply as claude, with a Recording that shows the fix
//   node scripts/review.mjs watch                   the owner's verdicts as they land, a line each (for a monitor)
//   node scripts/review.mjs link <thread>            the link that opens the thread's Recording in Aya, compared with
//                                                    each fix kept on it (node scripts/replay.mjs <id> --branch)
//   node scripts/review.mjs resolve <thread> [text]  resolve it, replying first when text is given
//   node scripts/review.mjs reopen <thread>
import { pathToFileURL } from 'node:url';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDoc } from '../src/core/doc.js';
import { call } from '../src/core/commands.js';
import { threadPath, startThread, levelQuery } from '../src/motions/review.commands.js';
import { GLOBAL } from '../server/blocks.js';

export const AYA = process.env.AYA ?? 'http://localhost:5515';
// the code this checkout plays: its commit, + with uncommitted changes to src
export const gitVersion = () => { const git = (a) => execSync(`git ${a}`, { encoding: 'utf8' }).trim(); return `${git('rev-parse --short HEAD')}${git('status --porcelain --untracked-files=no -- src') ? '+' : ''}`; };

const fail = (message) => { throw new Error(message); };
export async function request(base, path = '', init = {}, project = 'global') {
  const res = await fetch(`${base}/api/project${path}`, { ...init, headers: { ...init.headers, 'x-aya-project': project } }).catch(() => fail(`Aya's dev server does not answer at ${base}: start it (npx vite in aya) or set AYA`));
  if (!res.ok) fail(`${init.method ?? 'GET'} /api/project${path}: ${res.status} ${await res.text()}`);
  return res;
}

// Global's reviews as Aya's document holds them
async function reviewsAt(base) {
  const doc = createDoc(), { reviews = {} } = await (await request(base)).json();
  const problems = doc.load({ reviews });
  if (problems.length) console.warn(`left out: ${problems.join('; ')}`);
  return { doc, selection: [] };
}
const fileOf = (key) => ['reviews', ...key.split('/')].map(encodeURIComponent).join('/');

// a Recording kept in Global (its key <project>/<id>), or null
export const readRecording = (key) => { const file = `${GLOBAL}/recordings/${key}.json`; return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null; };
// a Recording written into Global, so every open Aya window has it at once
export const writeRecording = (key, recording, base = AYA) => request(base, `/recordings/${key.split('/').map(encodeURIComponent).join('/')}`, { method: 'PUT', body: JSON.stringify(recording) });
// the link that opens Aya in a Recording's level ('town', 'gym:<id>') on `query`: { review: thread } or { recording: id }
export const linkOf = (level, query, base = AYA) => `${base}/?${new URLSearchParams({ ...levelQuery(level), ...query })}`;
// the link that opens a thread: its Recording in the Timeline, the play kept and each fix kept beside it compared
export const threadLink = (t, base = AYA) => linkOf(t.recording && readRecording(t.recording)?.level, { review: t.id }, base);

// review commands run on one thread, then its review saved
async function edit(base, id, steps) {
  const ctx = await reviewsAt(base);
  for (const [command, input] of steps) call(ctx, command, { id, ...input });
  const [, key] = threadPath(ctx.doc, id);
  await request(base, `/${fileOf(key)}`, { method: 'PUT', body: JSON.stringify(ctx.doc.get(['reviews', key])) });
}
// a thread started as claude on a Recording Global keeps (its key <project>/<id>), that project's; its id
export async function startOn(base, key, text) {
  const ctx = await reviewsAt(base), [project, id] = key.split('/'), review = `recordings/${key}`;
  const thread = startThread(ctx.doc, [review], text, 'claude', { clips: [`recordings/${id}`], project, recording: key });
  await request(base, `/${fileOf(review)}`, { method: 'PUT', body: JSON.stringify(ctx.doc.get(['reviews', review])) });
  return thread;
}
export const reply = (base, id, text, recording) => edit(base, id, [['review.reply', { text, by: 'claude', recording }]]);
export const resolve = (base, id, text) => edit(base, id, [...(text ? [['review.reply', { text, by: 'claude' }]] : []), ['review.resolve', { resolved: true }]]);
export const reopen = (base, id) => edit(base, id, [['review.resolve', { resolved: false }]]);
export async function list(base, { all = false } = {}) {
  const ctx = await reviewsAt(base), threads = (open) => call(ctx, 'review.threads', { open });
  return all ? [...threads(true), ...threads(false)].sort((a, b) => a.at.localeCompare(b.at)) : threads(true);
}

const when = (at) => at.slice(0, 16).replace('T', ' ');
const origin = (t) => [t.project && `in ${t.project}`, t.version && `on ${t.version}`, t.recording && `recording ${t.recording}`].filter(Boolean).join(', ');
export const describe = (t, pictures = []) => [`${t.id}  ${t.resolved ? 'resolved' : 'open'}  ${t.clips.join(', ')}${origin(t) ? `  (${origin(t)})` : ''}`,
  ...(pictures.length ? [`  pictures: ${pictures.join(', ')}`] : []),
  ...[t, ...t.replies].map((m) => `  ${m.by} ${when(m.at)}: ${m.text.replace(/\n/g, '\n    ')}`)].join('\n');

// a thread's pictures (its camera angles, then the moment) written as JPEG files in `dir`; their paths
export function picturesOf(t, dir = join(tmpdir(), 'aya-reviews')) {
  const urls = [...(t.angles ?? []).map((a) => a.picture), t.picture].filter(Boolean);
  if (urls.length) mkdirSync(dir, { recursive: true });
  return urls.map((url, k) => { const file = join(dir, `${t.id}-${k + 1}.jpg`); writeFileSync(file, Buffer.from(url.split(',')[1], 'base64')); return file; });
}

// The owner's verdicts as they land, one line each: a thread started, a reply, resolved or reopened (what claude does
// is left out). Polls every EVERY ms; the dev server not answering is said once and waited out.
const EVERY = 2000;
async function watch(base) {
  const seen = new Map(), key = (t) => ({ resolved: !!t.resolved, replies: t.replies.length });
  let first = true, down = false;
  for (;;) {
    try {
      for (const t of await list(base, { all: true })) {
        const was = seen.get(t.id), now = key(t), by = (m) => m.by !== 'claude';
        if (!first && !was && by(t)) console.log(`new ${t.id}: ${t.text}`);
        if (was && now.replies > was.replies) for (const m of t.replies.slice(was.replies).filter(by)) console.log(`reply ${t.id}: ${m.text}`);
        if (was && now.resolved !== was.resolved) console.log(`${now.resolved ? 'resolved' : 'reopened'} ${t.id}`);
        seen.set(t.id, now);
      }
      first = false; down = false;
    } catch (e) { if (!down) console.log(`waiting: ${e.message}`); down = true; }
    await new Promise((done) => setTimeout(done, EVERY));
  }
}

async function main(args, base) {
  const valued = args.indexOf('--recording'), recording = valued < 0 ? undefined : args.splice(valued, 2)[1];
  const flags = args.filter((a) => a.startsWith('--')), [verb, id, ...words] = args.filter((a) => !a.startsWith('--')), text = words.join(' ');
  if (verb === 'list') {
    const threads = await list(base, { all: flags.includes('--all') });
    console.log(flags.includes('--json') ? JSON.stringify(threads, null, 1) : threads.map((t) => describe(t, picturesOf(t))).join('\n\n') || 'No open threads.');
  } else if (verb === 'reply' && id && text) { await reply(base, id, text, recording); console.log(`replied to ${id}`); }
  else if (verb === 'link' && id) { const t = (await list(base, { all: true })).find((t) => t.id === id) ?? fail(`no thread ${id}`); console.log(threadLink(t, base)); }
  else if (verb === 'resolve' && id) { await resolve(base, id, text); console.log(`resolved ${id}`); }
  else if (verb === 'reopen' && id) { await reopen(base, id); console.log(`reopened ${id}`); }
  else if (verb === 'watch') await watch(base);
  else fail('usage: node scripts/review.mjs list [--all] [--json] | reply <thread> <text> [--recording id] | resolve <thread> [text] | reopen <thread> | link <thread> | watch');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2), process.env.AYA ?? 'http://localhost:5515').catch((e) => { console.error(e.message); process.exitCode = 1; });
}
