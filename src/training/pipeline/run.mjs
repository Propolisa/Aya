// Trains the exports in Node (pipeline.js): node src/training/pipeline/run.mjs [--out fast] [--workers n] [--sets a,b]
// [--tolerance t] [--no-model] [--clean] [--twins roll,...] [--events file.ndjson | -] (--clean: each clip as its source checks decide;
// --twins: the labelled moves of those kinds trained from their clips' mirrored twins too). Prints each stage's time; --events - writes the event stream
// to stdout as NDJSON (the dev server's training job reads it), else a progress line every few seconds.
import { createWriteStream } from 'node:fs';
import { toLine } from '../events.js';
import '../host.node.mjs';
import { train } from './pipeline.js';

const args = process.argv.slice(2), arg = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const events = arg('events'), sink = events === '-' ? process.stdout : events && createWriteStream(events);
let said = 0;
const emit = (e) => {
  sink?.write(toLine(e));
  if (sink === process.stdout) return;
  if (e.kind === 'stage' || e.kind === 'done' || (e.kind === 'clip' && performance.now() - said > 3000)) { said = performance.now(); console.log(e.kind === 'clip' ? `  ${e.stage} ${e.index}/${e.of} ${e.id}` : JSON.stringify(e)); }
};
// (cancel: Ctrl+C, or a line 'cancel' on stdin, as the dev server sends; what finished is kept)
const controller = new AbortController(); process.on('SIGINT', () => controller.abort());
process.stdin.on('data', (d) => { if (/cancel/.test(d)) controller.abort(); }).on('error', () => {});
const result = await train({ out: arg('out', 'fast'), workers: +arg('workers', 0) || undefined, sets: arg('sets')?.split(','), tolerance: +(arg('tolerance', 2.5e-4)), model: !args.includes('--no-model'), twins: arg('twins', '').split(',').filter(Boolean), clean: args.includes('--clean'), emit, signal: controller.signal });
if (sink !== process.stdout) { console.log(JSON.stringify(result.timings)); sink?.end(); }
process.stdin.destroy();
