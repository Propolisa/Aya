// Ayascript from the command line and for editors:
//   node scripts/ayascript.mjs run <file.aya> --project <name> [--ephemeral] [--out <dir>] [--backend webgl2|webgpu]
//     runs it in the owner's Chrome and prints its log and result; ephemeral, the project is left as it was; --out saves
//     the videos and other media its result names there, and the pictures it returns
//   node scripts/ayascript.mjs check <file.aya>                   checks it against the vocabulary, as VS Code does
//   node scripts/ayascript.mjs compile <file.aya>                 prints the JavaScript it runs as
//   node scripts/ayascript.mjs vocabulary [--project <name>]      writes the app's vocabulary for VS Code
//   node scripts/ayascript.mjs serve                              answers an editor: one JSON request a line on stdin
// (the vocabulary: tools/vscode-ayascript/vocabulary.json, every command's input schema, made from the running app)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { createHash } from 'crypto';
import { fileURLToPath } from 'url';
import { createInterface } from 'readline';
import { z } from 'zod';

const VOCABULARY = fileURLToPath(new URL('../tools/vscode-ayascript/vocabulary.json', import.meta.url));
const [op, ...rest] = process.argv.slice(2);
const option = (name, fallback) => { const k = rest.indexOf(`--${name}`); return k >= 0 ? rest[k + 1] : fallback; };
const file = rest.find((a, k) => !a.startsWith('--') && !rest[k - 1]?.startsWith('--'));

// the app's commands and shorthands, made again from the vocabulary so a script checks as it would in the app
async function fromVocabulary() {
  const [{ defineCommand, commands }, { defineShorthand }] = await Promise.all([import('../src/core/commands.js'), import('../src/ayascript/shorthands.js')]);
  // (none yet: shorthands and words still check, and commands once `vocabulary` has run)
  if (!existsSync(VOCABULARY)) return;
  const v = JSON.parse(readFileSync(VOCABULARY, 'utf8'));
  const schema = (json) => { try { return z.fromJSONSchema(json); } catch { return z.object({}).catchall(z.unknown()); } };
  for (const c of v.commands) if (!commands.has(c.name)) defineCommand({ name: c.name, describe: c.describe, effect: c.effect, positional: c.positional, input: schema(c.input), run: () => {} });
  for (const s of v.shorthands) defineShorthand(s.name, { to: s.to, positional: s.positional, under: s.under ?? undefined, fixed: s.fixed, describe: s.describe });
}

// a page of the app on a project, in the owner's Chrome
async function app(project) {
  const { realBrowser, ayaUrl } = await import('./browser.mjs');
  const { browser, page } = await realBrowser({ size: [1100, 800], shaders: true, viewport: { width: 1100, height: 800 } });
  // (the page's own errors, as a frame that throws draws nothing; each told once)
  const told = new Set(), tell = (text) => { if (!told.has(text)) { told.add(text); console.error(`page: ${text}`); } };
  page.on('pageerror', (e) => tell(e.stack ?? e.message));
  page.on('console', (m) => (m.type() === 'error' || /context lost|device lost/i.test(m.text())) && tell(m.text()));
  const backend = option('backend');
  if (backend) await page.addInitScript((b) => localStorage.setItem('aya:backend', b), backend);
  await page.goto(`${ayaUrl()}/?project=${project}&workspace=play`, { timeout: 180000 });
  // (ready: the project loaded, and its Character placed when it has one to play)
  const ready = page.evaluate(async () => {
    const { projectLoaded, doc } = await import('/src/aya.js');
    await projectLoaded;
    while (Object.keys(doc.data.characters ?? {}).length && !(globalThis.aya?.cast?.().length > 0)) await new Promise((done) => setTimeout(done, 250));
  });
  let limit;
  await Promise.race([ready, new Promise((_, fail) => (limit = setTimeout(() => fail(new Error(`${project} did not load in 180 s`)), 180000)))]).finally(() => clearTimeout(limit));
  const media = (name) => page.evaluate(async (n) => {
    const url = await (await import('/src/store/media.js')).mediaUrl(n), bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    let text = ''; for (let k = 0; k < bytes.length; k += 0x8000) text += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
    return btoa(text);
  }, name);
  return { browser, media, run: (name, input) => page.evaluate(([n, i]) => globalThis.aya.clips.run(n, i), [name, input]) };
}

const where = (e) => `${e.line ? `${file ?? 'script'}:${e.line}${e.col ? `:${e.col}` : ''}: ` : ''}${e.message}`;

if (op === 'compile') {
  await fromVocabulary();
  const { compile } = await import('../src/ayascript/compile.js');
  const { code, errors } = compile(readFileSync(file, 'utf8'));
  for (const e of errors) console.error(where(e));
  if (!errors.length) console.log(code);
  process.exit(errors.length ? 1 : 0);
} else if (op === 'check') {
  await fromVocabulary();
  const { compile } = await import('../src/ayascript/compile.js');
  const { errors } = compile(readFileSync(file, 'utf8'));
  for (const e of errors) console.log(where(e));
  process.exit(errors.length ? 1 : 0);
} else if (op === 'run') {
  const { browser, run, media } = await app(option('project', 'default')), out = option('out');
  try {
    const r = await run('ayascript.run', { source: readFileSync(file, 'utf8'), label: file, ephemeral: rest.includes('--ephemeral') });
    for (const line of r.log) console.log(line);
    // (pictures returned as data URLs are saved under --out and named by their hash, as media is)
    if (out) mkdirSync(out, { recursive: true });
    const result = JSON.parse(JSON.stringify(r.result ?? null, (_, v) => {
      const picture = out && typeof v === 'string' && v.match(/^data:image\/(\w+);base64,(.*)$/);
      if (!picture) return v;
      const bytes = Buffer.from(picture[2], 'base64'), path = join(out, `${createHash('md5').update(bytes).digest('hex')}.${picture[1].replace('jpeg', 'jpg')}`);
      writeFileSync(path, bytes);
      return path;
    }));
    if (r.ok && r.result !== undefined) console.log(JSON.stringify(result, null, 1));
    // (media is named by the hash of its bytes: <32 hex>.<ext>)
    const named = [...JSON.stringify(r.result ?? null).matchAll(/"([0-9a-f]{32}\.\w+)"/g)].map((m) => m[1]);
    for (const name of out ? named : []) { writeFileSync(join(out, name), Buffer.from(await media(name), 'base64')); console.log(`saved ${join(out, name)}`); }
    for (const e of r.ok ? [] : r.errors.length ? r.errors : [r.error]) console.error(where(e));
    process.exitCode = r.ok ? 0 : 1;
  } finally { await browser.close(); }
} else if (op === 'vocabulary') {
  const { browser, run } = await app(option('project', 'default'));
  try {
    const v = await run('ayascript.vocabulary', {});
    writeFileSync(VOCABULARY, `${JSON.stringify(v)}\n`);
    console.log(`${v.commands.length} commands, ${v.shorthands.length} shorthands, ${v.builtins.length} words: ${VOCABULARY}`);
  } finally { await browser.close(); }
} else if (op === 'serve') {
  await fromVocabulary();
  const [{ compile }, { completionsAt, meaningAt }] = await Promise.all([import('../src/ayascript/compile.js'), import('../src/ayascript/assist.js')]);
  const answer = { check: ({ source }) => compile(source).errors, complete: ({ line, col, forced }) => completionsAt(line, col, forced), hover: ({ line, col }) => meaningAt(line, col) };
  for await (const text of createInterface({ input: process.stdin })) {
    const ask = JSON.parse(text);
    let result = null;
    try { result = answer[ask.op]?.(ask) ?? null; } catch (e) { result = { error: e.message }; }
    process.stdout.write(`${JSON.stringify({ id: ask.id, result })}\n`);
  }
} else {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/^(\/\/.*\r?\n)+/)[0].trimEnd());
  process.exitCode = op ? 1 : 0;
}
