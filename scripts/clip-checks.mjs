// The source checks over every clip (quality.mjs), on every core: each clip's report kept per run version, so a rerun
// judges only what changed, then the index the Data workspace reads (each clip's set, action types, grade, spans and
// each check's worst reading, sparkline and rank across the library, and its place on the similarity map), and a table
// per set of the clips trimmed, repaired, flagged and left out.
// Usage: node scripts/clip-checks.mjs [set,set...] [--list grade] (every training set and kimodo's takes by default)
import '../src/training/pipeline/page.mjs';
import { Worker } from 'node:worker_threads';
import { readFileSync, statSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { DATA } from '../src/training/pipeline/page.mjs';
import { compileKeys } from '../src/corpus/taxonomy/compiled.node.mjs';
import { sha as taxonomySha } from '../src/corpus/taxonomy/stage.js';
import { metadataLabels } from '../src/corpus/taxonomy/metadata.js';
import { versionOf } from '../src/training/versions.js';
import { CACHE, version, keptReports, keepReports, keepIndex } from './quality.mjs';
const { corpus, SETS } = await import('../src/corpus/corpus.js');
const { CLIP_CHECKS, scaleOf } = await import('../src/checks/clips.js');
const { checks } = await import('../src/checks/registry.js');

const [asked] = process.argv.slice(2).filter((a) => !a.startsWith('--')), listed = process.argv.includes('--list') ? process.argv[process.argv.indexOf('--list') + 1] : null;
const sets = asked?.split(',') ?? [...SETS, 'kimodo'], started = Date.now(), say = (s) => console.log(`[${((Date.now() - started) / 1000).toFixed(0)} s] ${s}`);
const kimodo = sets.includes('kimodo') ? JSON.parse(readFileSync(join(DATA, 'kimodo/index.json'), 'utf8')).motions.map((m) => ({ ...m, name: m.file.replace('.bvh', ''), set: 'kimodo' })) : [];
const clips = [...(await corpus(sets.filter((s) => s !== 'kimodo'), { pick: false })).map((c) => ({ ...c, set: c.set ?? '100style', file: c.file ?? `${c.name}.bvh` })), ...kimodo]
  .map((c) => ({ ...c, key: c.set === 'kimodo' ? c.file : `${c.set}/${c.file}` }));
const compiled = compileKeys(clips.filter((c) => c.set !== 'kimodo'), { data: DATA, cache: join(CACHE, 'trainfast') });
const sourceKey = (c) => compiled[c.name] ?? (({ size, mtimeMs }) => `${c.set}/${c.file}-${size}-${Math.round(mtimeMs)}`)(statSync(join(DATA, c.set, c.file)));

// ---- every clip not yet judged at this version, on a pool of workers
const reports = keptReports(), todo = clips.filter((c) => !reports[sourceKey(c)]);
say(`${clips.length} clips, ${todo.length} to judge at version ${version()}`);
if (todo.length) await judgeAll(todo);
async function judgeAll(list) {
  const queue = list.slice(), byKey = new Map(list.map((c) => [c.key, c])), size = Math.min(16, Math.max(1, cpus().length - 4), list.length);
  let done = 0;
  await Promise.all(Array.from({ length: size }, () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./clip-checks-worker.mjs', import.meta.url));
    const next = () => { const clip = queue.shift(); if (!clip) { worker.terminate(); resolve(); return; } worker.postMessage({ clip: strip(clip), compiled: compiled[clip.name] }); };
    worker.on('message', ({ key, report }) => {
      reports[sourceKey(byKey.get(key))] = report;
      if (++done % 500 === 0) { say(`${done} of ${list.length} judged`); keepReports(reports); }
      next();
    });
    worker.on('error', reject);
    next();
  })));
  keepReports(reports);
}
function strip({ key, name, set, file, cut }) { return { key, name, set, file, cut }; }

// ---- the index: each clip's report with its types, ranks and place on the map
const typesOf = labelsOf();
const rows = clips.map((c) => ({ key: c.key, name: c.name, set: c.set, file: c.file, ...(c.cut && { cut: c.cut }), types: typesOf(c), ...reports[sourceKey(c)] }));
rank(rows);
const map = similarity(new Set(rows.map((r) => r.key)));
for (const r of rows) if (map.has(r.key)) r.xy = map.get(r.key);
keepIndex({ version: version(), built: new Date().toISOString(), checks: CLIP_CHECKS.map((id) => ({ id, label: checks.get(id).label, describe: checks.get(id).describe, ...scaleOf(id) })), clips: rows });
say(`index written: ${rows.length} clips, ${rows.reduce((a, r) => a + r.spans.length, 0)} spans, ${map.size} on the map`);

// each clip's action types, from its metadata and the taxonomy detectors' cached labels
function labelsOf() {
  const v = versionOf('taxonomy'), detected = (() => { try { return JSON.parse(readFileSync(join(CACHE, 'taxonomy', `detectors-v${v}.json`), 'utf8')); } catch { return {}; } })();
  return (c) => [...new Set([...metadataLabels(c), ...(compiled[c.name] ? detected[taxonomySha('taxonomy', v, compiled[c.name])]?.labels ?? [] : [])].map((l) => l.type).filter((t) => !t.startsWith('style:')))];
}
// each check's rank of a clip's worst reading across the library, 0 the best to 1 the worst
function rank(list) {
  for (const id of CLIP_CHECKS) {
    const scored = list.filter((r) => r.checks?.[id]).sort((a, b) => a.checks[id].worst - b.checks[id].worst);
    scored.forEach((r, i) => (r.checks[id].rank = +(i / Math.max(1, scored.length - 1)).toFixed(4)));
  }
}
// each clip's place on a plane by meaning: the mean of its windows' semantic embeddings (data/cache/semantic), on
// their two leading principal directions, scaled to 0 to 1
function similarity(keys) {
  let index, bytes; try { index = JSON.parse(readFileSync(join(CACHE, 'semantic/index.json'), 'utf8')); bytes = new Int8Array(readFileSync(join(CACHE, 'semantic/index.i8')).buffer); } catch { return new Map(); }
  const D = index.dims, sums = new Map();
  index.rows.forEach(({ key }, i) => {
    if (!keys.has(key)) return;
    const s = sums.get(key) ?? sums.set(key, { v: new Float64Array(D), n: 0 }).get(key);
    for (let d = 0; d < D; d++) s.v[d] += bytes[i * D + d]; s.n++;
  });
  const names = [...sums.keys()], X = names.map((k) => { const s = sums.get(k); return s.v.map((x) => x / s.n); }), mean = new Float64Array(D);
  X.forEach((x) => x.forEach((v, d) => (mean[d] += v / X.length))); X.forEach((x) => x.forEach((_, d) => (x[d] -= mean[d])));
  const axes = [];
  for (let a = 0; a < 2; a++) {
    let v = Float64Array.from({ length: D }, (_, d) => Math.sin(d * 12.9898 + a * 78.233));
    for (let it = 0; it < 60; it++) {
      const next = new Float64Array(D);
      for (const x of X) { let p = 0; for (let d = 0; d < D; d++) p += x[d] * v[d]; for (let d = 0; d < D; d++) next[d] += p * x[d]; }
      for (const u of axes) { let p = 0; for (let d = 0; d < D; d++) p += next[d] * u[d]; for (let d = 0; d < D; d++) next[d] -= p * u[d]; }
      const l = Math.hypot(...next) || 1; v = next.map((x) => x / l);
    }
    axes.push(v);
  }
  const xy = X.map((x) => axes.map((u) => x.reduce((p, v, d) => p + v * u[d], 0))), lo = [0, 1].map((k) => Math.min(...xy.map((p) => p[k]))), hi = [0, 1].map((k) => Math.max(...xy.map((p) => p[k])));
  return new Map(names.map((k, i) => [k, xy[i].map((v, a) => +((v - lo[a]) / (hi[a] - lo[a] || 1)).toFixed(4))]));
}

// ---- the table per set
const table = {};
for (const r of rows) {
  const row = table[r.set] ??= { clips: 0, trimmed: 0, repaired: 0, flagged: 0, excluded: 0, unreadable: 0, checks: {} }, d = r.decision;
  row.clips++;
  if (r.grade === 'unreadable') row.unreadable++;
  if (d && (d.keep[0] > 0 || d.keep[1] < r.frames)) row.trimmed++;
  if (d?.repair.length) row.repaired++;
  if (r.grade === 'flagged') row.flagged++;
  if (r.grade === 'excluded') row.excluded++;
  for (const s of r.spans) row.checks[s.check] = (row.checks[s.check] ?? 0) + 1;
  if (listed && r.grade === listed) console.log(`${r.name}: ${r.spans.map((s) => `${s.check} ${s.from}-${s.to}: ${s.reason}`).join('; ')}`);
}
console.log('set'.padEnd(10), 'clips'.padStart(6), 'trimmed'.padStart(8), 'repaired'.padStart(9), 'flagged'.padStart(8), 'excluded'.padStart(9), '  spans by check');
for (const [set, r] of Object.entries(table)) console.log(set.padEnd(10), String(r.clips).padStart(6), String(r.trimmed).padStart(8), String(r.repaired).padStart(9), String(r.flagged).padStart(8), String(r.excluded).padStart(9), ' ', Object.entries(r.checks).map(([c, n]) => `${c} ${n}`).join(', '), r.unreadable ? `(${r.unreadable} unreadable)` : '');
