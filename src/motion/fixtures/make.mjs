// The tests' corpus: a few of today's export's gait parts and moves, spread over the gaits and move kinds, written in the
// export's own format, so the tests build a real model in a second without the 25 MB export.
// Usage: node src/motion/fixtures/make.mjs (needs data/exports/medium.bin)
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { readSource } from '../build.mjs';
import { moveKind } from '../methods/analysis.js';
import { unpack, packExport } from '../../training/pack.js';

const x = unpack(readSource()), clips = new Map(x.clips.map((c) => [c.name, c]));
const spread = (list, n) => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.round(i * (list.length - 1) / (n - 1))]));
const plain = (p) => ['hold', 'dijon', 'bath'].includes(clips.get(p.clip).set);
const band = (lo, hi, side = false) => (p) => plain(p) && (side ? Math.abs(p.mean[1]) >= lo && Math.abs(p.mean[1]) < hi && Math.abs(p.mean[0]) < 0.3 : p.mean[0] >= lo && p.mean[0] < hi && Math.abs(p.mean[1]) < 0.3);
const parts = [band(-0.3, 0.3), band(0.8, 1.8), band(1.8, 2.8), band(2.8, 4.5), band(4.5, 9), band(-2, -0.4), band(0.4, 2, true)]
  .flatMap((fits) => spread(x.parts.filter(fits).sort((a, b) => a.mean[0] - b.mean[0]), 5))
  .concat(['Neutral', 'Old', 'Proud'].flatMap((style) => spread(x.parts.filter((p) => clips.get(p.clip).style === style && /_FW$/.test(p.clip)), 3)));
const events = ['start', 'stop', 'turn', 'mantle', 'jump'].flatMap((kind) => spread(x.events.filter((e) => moveKind(e) === kind).sort((a, b) => a.rise - b.rise || a.flight - b.flight), 3));
const used = new Set([...parts, ...events].map((o) => o.clip));
const subset = { ...x, quality: 'fixture', clips: x.clips.filter((c) => used.has(c.name)), parts, events, sequences: [], dots: [] };
writeFileSync(fileURLToPath(new URL('./corpus.bin', import.meta.url)), gzipSync(new Uint8Array(packExport(subset, 2.5e-4))));
console.log(`${parts.length} gait parts, ${events.length} moves`);
