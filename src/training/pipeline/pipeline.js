// The training pipeline: training as stages over the corpus, in Node or a browser through its host (host.js), each
// clip's stages in workers across the cores, each result kept under a key of what made it (the source's bytes and the declared
// versions of the stages it went through: versions.js), so a run recomputes only what changed:
//   compile    each clip read and retargeted once into its set's compiled file (frames.js); with `clean`, as its source
//              checks decide (src/checks/clips.js: a start or end transient trimmed, short pops repaired), or its owner
//   rotations  each clip's bone rotations summed; the corpus mean from them
//   obstacles  each parkour clip's obstacle labels (src/corpus/obstacles), the moves they name kept for the analysis
//   analyse    each clip's cycles and events against the mean (its key holds the mean's and its labelled moves)
//   fit        phase, terms, map, actions, sequences, prior, slope (training/fit.js) over every clip's results
//   export     the low, medium and high exports (training/exports.js), pinned sets' gait cycles from their pins (pins.json),
//              then the model (src/motion/build.mjs)
// It says what happens as training events (src/training/events.js) through `emit`.
import { gzipSync, gunzipSync } from 'fflate';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { host, readJson } from '../host.js';
import PINNED from './pins.json' with { type: 'json' };
import { STAGES, versionOf, versions } from '../versions.js';
import { encodeSet, readIndex, decodeClip } from './frames.js';
import * as taxonomy from '../../corpus/taxonomy/stage.js';
import { labelClips } from '../../corpus/obstacles/stage.js';
import { LABELLED, LEAD } from '../../corpus/analysis.js';
import { moveKind } from '../../motion/methods/analysis.js';
import { REFERENCE } from '../../corpus/reference.js';
import { sha, hashBytes, compileKey } from './keys.js';
import { event } from '../events.js';
import { restood } from './restood.js';

const { corpus, SETS } = await import('../../corpus/corpus.js');
const { align, readClip } = await import('../../corpus/clip.js');
const { twinOf, TWIN } = await import('./twins.js');
const { targetSkeleton } = await import('../../corpus/retarget.js');
const { state, setChannels } = await import('../state.js');
const { findActions, buildSequences, buildPrior, buildSlope } = await import('../fit.js');
const { exportOf, fidelity, QUALITIES } = await import('../exports.js');
const { unpack, packExport } = await import('../pack.js');

// (the sets whose clips' obstacle labels name moves: parkour, PARC, CMU, ACCAD and the generated takes)
const OBSTACLE_SETS = ['parkour', 'parc', 'cmu', 'accad', 'generated'];
// a hang and a climb up cut at the grab, so they chain: the hang the jump to the edge (JUMP s), its run-out ending GRAB s
// after the hands take it; the climb up from that moment, its hands on the top, to standing on it
const JUMP = 0.5, GRAB = 0.1;
const cutAtGrab = (m) => (m.kind === 'hang' ? { ...m, from: m.from + GRAB - LEAD - JUMP, to: m.from + GRAB - LEAD } : m.kind === 'climb-up' ? { ...m, from: m.from + GRAB + LEAD } : m);
// (paths: a source in the datasets, the compiled files in the cache)
const TRAINFAST = 'trainfast';
const sourceOf = (clip) => `${clip.set ?? '100style'}/${clip.file ?? `${clip.name}.bvh`}`;
const setOf = (clip) => clip.set ?? '100style';

// ---- each source's bytes hashed once per change of its size or time (as git's index does); a file new or touched since
// is hashed by the worker that reads it
async function sourceMemo() {
  const { data, cache } = host(), file = `${TRAINFAST}/sources.json`, memo = await readJson(cache, file, {}), stats = new Map();
  const statOf = async (path) => (stats.has(path) ? stats.get(path) : stats.set(path, await data.stat(path)).get(path));
  const known = async (path) => { const s = await statOf(path), seen = s && memo[path]; return seen && seen[0] === s.size && seen[1] === s.time ? seen[2] : undefined; };
  const learn = (path, hash) => { const s = stats.get(path); if (s) memo[path] = [s.size, s.time, hash]; return hash; };
  return { known, learn, statOf, hashed: async (path) => (await known(path)) ?? learn(path, hashBytes(await data.read(path) ?? new Uint8Array())), save: () => cache.write(file, JSON.stringify(memo)) };
}

// ---- a pool of workers, each task to the next free one, largest first
function pool(n, signal) {
  const workers = Array.from({ length: n }, () => host().worker());
  const close = () => Promise.all(workers.map((w) => w.close()));
  async function each(op, tasks, done) {
    let next = 0, id = 0;
    await Promise.all(workers.map((w) => new Promise((resolve, reject) => {
      const give = () => {
        if (signal?.aborted) return reject(new Error('cancelled'));
        if (next >= tasks.length) { w.off(got); return resolve(); }
        w.post({ id: id++, op, task: tasks[next++] });
      };
      const got = (m) => { try { done(m); } catch (e) { return reject(e); } give(); };
      w.on(got); w.onError(reject); give();
    })));
  }
  return { each, close };
}

// one set's compiled file: its index, and each clip's block read where it sits
const setFile = (dir, set) => `${TRAINFAST}/${dir}/${set}.bin`;
async function readSet(file) {
  const { cache } = host();
  if (!(await cache.stat(file))?.size) return null;
  const n = new DataView((await cache.slice(file, 0, 8)).buffer).getUint32(4, true);
  return { file, ...readIndex(await cache.slice(file, 0, 8 + n)) };
}
async function blocksOf(set, keys) {
  const out = {}; if (!set) return out;
  for (const key of keys) { const e = set.index.clips[key]; if (e) out[key] = { block: await host().cache.slice(set.file, set.base + e.offset, e.bytes), entry: e }; }
  return out;
}
const without = ({ offset, bytes, ...entry }) => entry;

// A per-clip stage over the pool: each clip's result kept in its set's file (dir/<set>.bin) under the clip's key; a clip
// whose key is there (and valid) is reused, the rest computed, largest first, and each changed set's file written again
async function perClip(work, say, { stage, dir, version, clips, keyOf, order, valid = () => true, task, kept = () => {}, made, failed = () => {} }) {
  const sets = new Map(); for (const c of clips) (sets.get(setOf(c)) ?? sets.set(setOf(c), []).get(setOf(c))).push(c);
  const old = new Map(await Promise.all([...sets.keys()].map(async (set) => [set, await readSet(setFile(dir, set))]))), fresh = new Map(), todo = [], writes = [];
  let cached = 0, done = 0;
  for (const c of clips) { const e = old.get(setOf(c))?.index.clips[keyOf(c)]; if (e && valid(e)) { kept(c, e); cached++; } else todo.push(c); }
  // (largest first, so no long clip starts last; each set's file written once its last clip is done; what finished is
  // kept even when the run is cancelled or fails)
  todo.sort(order);
  const left = new Map(); for (const c of todo) left.set(setOf(c), (left.get(setOf(c)) ?? 0) + 1);
  const write = (set) => {
    const made = fresh.get(set); fresh.delete(set);
    writes.push(blocksOf(old.get(set), sets.get(set).map(keyOf).filter((k) => !made[k] && old.get(set)?.index.clips[k]))
      .then((blocks) => host().cache.write(setFile(dir, set), encodeSet(set, version, Object.fromEntries(Object.entries({ ...blocks, ...made }).map(([k, { block, entry }]) => [k, { block, entry: without(entry) }]))))));
  };
  try {
    await work.each(stage, todo.map(task), (m) => {
      const c = todo[m.id], set = setOf(c);
      if (!m.ok) failed(c, m), say('clip', { stage, id: c.name, set, ms: Math.round(m.ms), skipped: m.error });
      else {
        const { block, entry, event: shown } = made(c, m);
        (fresh.get(set) ?? fresh.set(set, {}).get(set))[keyOf(c)] = { block, entry };
        say('clip', { stage, id: c.name, set, index: ++done, of: todo.length, ms: Math.round(m.ms), cached: false, ...shown });
      }
      left.set(set, left.get(set) - 1); if (!left.get(set) && fresh.has(set)) write(set);
    });
  } finally { for (const set of [...fresh.keys()]) write(set); await Promise.all(writes); }
  return { cached, done: todo.length };
}

// the page's corpus fit over each clip's results (as the page reads them back from its pack), in the corpus's order
export function fitCorpus(clips, results, emit) {
  Object.assign(state, { clips, results: [], cycles: [], events: [], actions: [] });
  for (const [clip, r] of results) {
    const unmeasured = r.unmeasured?.length ? r.unmeasured : undefined;
    state.results.push({ name: r.name, frames: r.frames, skate: r.skate, clip }); clip.skate = r.skate;
    // (a mirrored twin gives its labelled moves' other side alone: its gait and other moves have both sides already)
    if (!clip.mirrored) for (const cy of r.cycles) state.cycles.push({ ...cy, clip, unmeasured });
    for (const e of r.events ?? []) if (!clip.mirrored || e.label) state.events.push({ ...e, clip, unmeasured });
  }
  state.cycles.sort((a, b) => a.clip.name.localeCompare(b.clip.name) || a.start - b.start);
  findActions(true, emit); buildSequences(); buildPrior(); buildSlope();
  emit('actions', { actions: state.actions.map((a) => ({ id: a.id, name: a.name, period: a.period, members: a.members, map: a.map.slice(0, 2) })) });
  emit('anchors', { channels: state.prior.channels, mean: Array.from(state.prior.mean), sd: Array.from(state.prior.variance, Math.sqrt) });
}

export async function train({ sets = SETS, out = 'fast', workers = host().cores, tolerance = 2.5e-4, model = true, clean = false, twins = [], emit = () => {}, signal } = {}) {
  const t0 = Date.now(), say = (kind, fields) => emit(event(kind, fields, t0)), timings = {}, cost = {};
  const stage = async (name, f) => {
    say('stage', { stage: name, state: 'start' }); const started = performance.now(), counts = (await f()) ?? {};
    timings[name] = Math.round(performance.now() - started); cost[name] = counts.done ? Math.round(timings[name] * ((counts.cached ?? 0) + counts.done) / counts.done) : last?.cost?.[name] ?? timings[name]; say('stage', { stage: name, state: 'end', ms: timings[name], ...counts }); return counts;
  };
  // (100STYLE gives the skeleton every set is retargeted onto)
  const missing = (await Promise.all([...new Set(['100style', ...sets])].map(async (s) => [s, (await host().data.list(s)).length]))).filter(([, n]) => !n).map(([s]) => s);
  if (missing.length) throw new Error(`no clips of ${missing.join(', ')} in data/mocap: node scripts/datasets.mjs says where to get them`);
  const skel = await targetSkeleton(), clips = await corpus(sets);
  const { data, cache, exports } = host(), runFile = `${out}.run.json`, last = await readJson(exports, runFile, null);
  say('run', { id: new Date(t0).toISOString(), sets, clips: clips.length, export: out, settings: { workers, tolerance, twins, tau: state.tauTrain }, skeleton: { names: skel.names, parents: skel.parents } });
  const work = pool(workers, signal), skipped = [];
  try {
    // ---- compile (and the rotations, from the same read)
    const keyOf = {}, rotations = {};
    const memo = await sourceMemo(), props = Object.fromEntries(await Promise.all(sets.filter((s) => ['parkour', 'parc'].includes(s)).map(async (s) => [s, await memo.hashed(`${s}/props.json`)])));
    const cleanOf = (c) => (clean ? [versionOf('quality'), c.decision ?? null] : '');
    const compile = async (list) => {
      for (const c of list) { const known = await memo.known(sourceOf(c)); keyOf[c.name] = known && compileKey(setOf(c), known, c.cut, props[setOf(c)], cleanOf(c), c.mirrored); }
      const sizes = new Map(await Promise.all(list.map(async (c) => [c, (await memo.statOf(sourceOf(c)))?.size ?? 0]))), size = (c) => sizes.get(c);
      const counts = await perClip(work, say, { stage: 'compile', dir: 'frames', version: versionOf('compile'), clips: list, keyOf: (c) => keyOf[c.name], order: (a, b) => size(b) - size(a),
        valid: (e) => e.rotations?.version === versionOf('rotations'), task: (c) => ({ clip: c, file: sourceOf(c), key: keyOf[c.name], props: props[setOf(c)], clean: cleanOf(c) }),
        kept: (c, e) => { rotations[c.name] = e.rotations; c.offset = e.start; },
        made: (c, m) => { if (m.source) memo.learn(sourceOf(c), m.source); keyOf[c.name] = m.key; c.offset = m.entry.start; m.entry.rotations = rotations[c.name] = { version: versionOf('rotations'), ...m.rotations }; return { block: m.block, entry: m.entry, event: { frames: m.entry.frames, ...(m.pose && { pose: m.pose }) } }; },
        failed: (c, m) => skipped.push(`${c.name}: ${m.error}`) });
      await memo.save();
      return counts;
    };
    await stage('compile', () => compile(clips));

    // ---- the corpus mean, every long clip's rotation sums in the corpus's order: reported against the frozen reference
    // every clip is measured against (corpus/reference.js), so a clip's analysis never waits on the rest of the corpus
    const meanQ = REFERENCE; let weight, mean;
    await stage('rotations', () => {
      const sums = []; for (const c of clips) { const r = rotations[c.name]; if (r?.long) r.sums.forEach((q, b) => q && align((sums[b] ??= [0, 0, 0, 0]), q)); }
      const { real, ...skeleton } = skel;
      const corpus = Array.from({ length: skeleton.names.length }, (_, b) => { const s = sums[b] ?? [1, 0, 0, 0], l = Math.hypot(...s); return s.map((x) => x / l); });
      const apart = Math.max(...corpus.map((q, b) => 2 * Math.acos(Math.min(1, Math.abs(q.reduce((a, x, k) => a + x * meanQ[b][k], 0))))));
      say('metric', { name: 'corpus mean from reference', value: +(apart * 180 / Math.PI).toFixed(3), unit: 'deg' });
      setChannels(skeleton, meanQ); weight = Array.from(state.weight); mean = sha(meanQ, weight);
      return { cached: Object.keys(rotations).length, done: 0 };
    });

    // ---- obstacles: the moves each parkour clip's obstacle labels name that no flight shows whole (src/corpus/obstacles), sure
    // enough to pick and a roll only as a landing from a drop taken off on a foot (no dive), in its compiled time; a clip's analysis key holds them
    const labelled = {};
    await stage('obstacles', async () => {
      const parkour = clips.filter((c) => OBSTACLE_SETS.includes(setOf(c))), props = Object.fromEntries(await Promise.all(['parkour', 'parc'].map(async (s) => [s, (await data.read(`${s}/props.json`)) ?? ''])));
      const { labels, made, reused } = await labelClips({ clips: parkour.map((c) => ({ ...c, key: c.name })), skeleton: skel, readFrames: (c) => readClip(c), sourceOf, propsOf: (c) => props[setOf(c)] ?? '' });
      for (const c of parkour) {
        const moves = (labels[c.name]?.moves ?? []).filter((m) => m.eligible && LABELLED.includes(m.kind) && (m.kind !== 'roll' || m.off?.endsWith('foot'))).map((m) => cutAtGrab({ kind: m.kind, from: m.from - (c.offset ?? 0), to: m.to - (c.offset ?? 0), height: m.height })).filter((m) => m.from >= 0);
        if (moves.length) labelled[c.name] = moves;
      }
      say('metric', { name: 'labelled moves', value: Object.values(labelled).flat().length, unit: 'moves' });
      return { cached: reused, done: made };
    });

    // ---- twins: each clip with a labelled move of a kind asked (a landing roll) mirrored, its labelled moves of those kinds
    // alone giving the other side (fitCorpus)
    const twinned = clips.filter((c) => labelled[c.name]?.some((m) => twins.includes(m.kind))).map(twinOf);
    if (twinned.length) await stage('twins', async () => {
      for (const t of twinned) labelled[t.name] = labelled[t.name.slice(0, -TWIN.length)].filter((m) => twins.includes(m.kind));
      // (with the rest, so each set's file keeps every clip it holds)
      const counts = await compile([...clips, ...twinned]); clips.push(...twinned.filter((t) => rotations[t.name]));
      return counts;
    });

    // ---- analyse: each long clip against the reference
    const analyseKey = {}, long = clips.filter((c) => rotations[c.name]?.long);
    await stage('analyse', async () => {
      for (const c of long) analyseKey[c.name] = sha('analyse', versionOf('analyse', setOf(c)), keyOf[c.name], mean, ...(labelled[c.name] ? [labelled[c.name]] : []));
      const compiled = new Map(await Promise.all([...new Set(long.map(setOf))].map(async (set) => [set, await readSet(setFile('frames', set))])));
      const framesOf = (c) => { const s = compiled.get(setOf(c)); return { file: s.file, base: s.base, entry: s.index.clips[keyOf[c.name]] }; };
      return perClip(work, say, { stage: 'analyse', dir: 'analyse', version: { analyse: versionOf('analyse'), mean }, clips: long, keyOf: (c) => analyseKey[c.name], order: (a, b) => framesOf(b).entry.frames - framesOf(a).entry.frames,
        task: (c) => ({ name: c.name, key: analyseKey[c.name], ...framesOf(c), meanQ, weight, labels: labelled[c.name] }),
        made: (c, m) => { say('fit', { id: c.name, cycles: m.summary.cycles, events: m.summary.events, ...(m.curve && { curve: m.curve }) }); return { block: m.packed, entry: { name: c.name }, event: { frames: m.frames } }; } });
    });

    // ---- taxonomy: each clip labelled from its metadata and its compiled frames (src/corpus/taxonomy), kept per compile key
    await stage('taxonomy', async () => {
      const sets = new Map(), framesOf = async (c) => {
        const s = sets.get(setOf(c)) ?? sets.set(setOf(c), await readSet(setFile('frames', setOf(c)))).get(setOf(c)), key = keyOf[c.name], b = s && key && (await blocksOf(s, [key]))[key];
        return b ? decodeClip(new Float32Array(b.block.buffer, b.block.byteOffset, b.block.byteLength / 4), b.entry) : null;
      };
      const { clips: labelled, made, reused } = await taxonomy.labelCorpus({ clips, skeleton: skel, keyOf: (c) => keyOf[c.name], framesOf });
      await taxonomy.writeReport(`${out}-taxonomy.json`, labelled, { taxonomy: 'trainfast' });
      return { cached: reused, done: made };
    });

    // ---- nothing changed: the exports already hold these results
    const pins = await readPins(), inputs = sha(clips.map((c) => `${analyseKey[c.name] ?? `-${c.name}`} ${c.style}`), versions(), tolerance, state.tauTrain, pins.map(({ value, ...pin }) => JSON.stringify(pin)));
    const outFiles = QUALITIES.map((q) => `${out}-${q}.bin`);
    if (last?.inputs === inputs && (await Promise.all(outFiles.map((f) => exports.stat(f)))).every(Boolean)) {
      say('done', { ok: true, ms: Date.now() - t0, export: out, unchanged: true });
      return { unchanged: true, timings, files: outFiles };
    }

    // ---- fit: the page's corpus fit over every clip's results, as the page reads them back from its pack
    await stage('fit', async () => {
      const files = new Map(await Promise.all([...new Set(long.map(setOf))].map(async (set) => { const bytes = await cache.read(setFile('analyse', set)); return [set, bytes && { bytes, ...readIndex(bytes) }]; })));
      const resultOf = (c) => {
        const set = files.get(setOf(c)); if (!set) return undefined;
        const e = set.index.clips[analyseKey[c.name]], at = set.bytes.byteOffset + set.base + e?.offset;
        return e && unpack(set.bytes.buffer.slice(at, at + e.bytes));
      };
      fitCorpus(clips, long.map((c) => [c, resultOf(c)]).filter(([, r]) => r), say);
      return { cached: 0, done: state.cycles.length };
    });

    // ---- the exports, medium first so the model builds from it while the others are written (gzip off the main thread)
    let building;
    await stage('export', async () => {
      // (each written before its quantising is measured, so the model's build starts as soon as medium is on disk)
      const write = async (q) => {
        const value = pinned(exportOf(q), q, pins), packed = packExport(value, tolerance), body = gzipSync(new Uint8Array(packed));
        await exports.write(`${out}-${q}.bin`, body);
        if (q === 'medium' && model) building = host().buildModel(out, signal);
        const f = fidelity(value, unpack(packed));
        say('metric', { name: `export ${q} MB`, value: +(body.length / 1e6).toFixed(2), unit: 'MB' });
        say('metric', { name: `export ${q} worst joint`, value: +(f.joint * 1000).toFixed(3), unit: 'mm' });
      };
      await write('medium'); await Promise.all([write('low'), write('high')]);
      return { done: QUALITIES.length };
    });
    if (model) await stage('model', () => building);
    // (cost: each stage's time to compute everything, for the drift notice's estimate)
    await exports.write(runFile, JSON.stringify({ inputs, versions: versions(), sets, clips: clips.length, skipped, timings, cost, at: new Date().toISOString() }, null, 1));
    say('done', { ok: true, ms: Date.now() - t0, export: out, model: model ? `model-${out}.bin` : undefined });
    return { timings, files: outFiles, skipped };
  } catch (e) {
    say('done', { ok: false, ms: Date.now() - t0, export: out, error: e.message, cancelled: !!signal?.aborted });
    throw e;
  } finally { await work.close(); }
}

// ---- pins (pins.json): what comes from a kept file instead of this training, each with its reason: an export whose
// whole content is kept but for the moves of the kinds it trains (`trains`, as the model names them) and, with
// `stands`, this training's still stands, and sets whose gait cycles are kept; each file is checked against its
// SHA-256 so a pin never reads other content than it names
const unzipped = (bytes) => { const z = gunzipSync(bytes); return unpack(z.buffer.slice(z.byteOffset, z.byteOffset + z.byteLength)); };
async function checked(from, digest, what) {
  const bytes = await host().exports.read(from);
  if (!bytes) { console.warn(`pins.json: ${from} is missing from the exports, so ${what} train unpinned`); return null; }
  if (bytesToHex(sha256(bytes)) !== digest) throw new Error(`pins.json: ${from} is not the file pinned (SHA-256 differs)`);
  return bytes;
}
async function readPins() {
  const { exports = [], cycles = [] } = PINNED;
  const kept = await Promise.all(exports.map(async (pin) => {
    const files = await Promise.all(QUALITIES.map((q) => checked(pin.from[q], pin.sha256[q], `the exports but for ${pin.trains.join(', ')}`)));
    return files.every(Boolean) && { ...pin, value: Object.fromEntries(QUALITIES.map((q, i) => [q, () => restood(unzipped(files[i]), state.skeleton)])) };
  }));
  const sets = await Promise.all(cycles.map(async (pin) => { const bytes = await checked(pin.from, pin.sha256, `the ${pin.sets.join(', ')} cycles`); if (!bytes) return bytes; const value = unzipped(bytes); return { ...pin, value: Object.fromEntries(QUALITIES.map((q) => [q, restood(value[q], state.skeleton)])) }; }));
  return [...sets, ...kept].filter(Boolean);
}
// a kept export with another's gait in some clip styles in place of its own, both on one skeleton and phase
export function withGait(kept, from, styles = []) {
  const clips = from.clips.filter((c) => styles.includes(c.style)), names = new Set(clips.map((c) => c.name)), ours = (p) => names.has(p.clip), parts = from.parts.filter(ours), used = new Set(parts.map((p) => p.clip));
  return { ...kept, parts: [...kept.parts.filter((p) => !ours(p)), ...parts], clips: [...kept.clips.filter((c) => !names.has(c.name) || !used.has(c.name)), ...clips.filter((c) => used.has(c.name))] };
}
// an export as its pins have it: each pinned set's gait parts (and their clips) taken from its pin, and a kept export
// in place of the rest, its moves of the kinds it trains this training's, with its still stands and its gait in the styles
// the pin `runs` (and their clips)
function pinned(value, quality, pins) {
  for (const pin of pins) {
    if (pin.trains) {
      const kept = pin.value[quality](), trains = (e) => pin.trains.includes(moveKind(e)), names = new Set(kept.clips.map((c) => c.name));
      const events = value.events.filter(trains), parts = pin.stands ? value.parts.filter((p) => p.still) : [], used = new Set([...events, ...parts].map((x) => x.clip));
      value = withGait({ ...kept, events: [...kept.events.filter((e) => !trains(e)), ...events], parts: [...kept.parts, ...parts], clips: [...kept.clips, ...value.clips.filter((c) => !names.has(c.name) && used.has(c.name))] }, value, pin.runs);
      continue;
    }
    const kept = pin.value[quality], sets = new Set(pin.sets), setOf = new Map(value.clips.map((c) => [c.name, c.set]));
    const names = new Set(value.clips.map((c) => c.name));
    value.parts = [...value.parts.filter((p) => !sets.has(setOf.get(p.clip))), ...kept.parts];
    value.clips = [...value.clips, ...kept.clips.filter((c) => !names.has(c.name))];
  }
  return value;
}
