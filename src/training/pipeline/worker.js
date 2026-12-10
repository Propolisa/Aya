// A training worker, in Node (worker.node.mjs) or a browser (worker.browser.js) through its host: the per-clip stages (corpus/clip.js). 'compile': each
// clip read, retargeted and encoded as frames (frames.js), with its rotation sums; 'analyse': each compiled clip's
// cycles and events against the corpus mean, packed as the page packs them (pack.js). A clip now and then carries what a
// viewer draws (a few poses, a fitted track), so the event stream stays small.
import { host } from '../host.js';
import { hashBytes, compileKey } from './keys.js';
import { rotationSums, analyseClip } from '../../corpus/clip.js';
import { readFrames } from './twins.js';
import { targetSkeleton } from '../../corpus/retarget.js';
import { worldJoints, FPS, K } from '../../corpus/analysis.js';
import { pack } from '../pack.js';
import { encodeClip, decodeClip } from './frames.js';
import { cleaned } from '../../corpus/clean.js';
import { judgeClip } from '../../checks/clips.js';

const SHOW = 5000; // (ms between the clips this worker shows)
let shown = -Infinity;
const showNow = () => { const now = performance.now(); if (now - shown < SHOW) return false; shown = now; return true; };
const skel = await targetSkeleton();
// (a shown clip's first POSE_SPAN s, at half its rate)
const POSE_SPAN = 6, poses = (frames) => { const every = 2, n = Math.min(frames.length, POSE_SPAN * FPS); return { fps: FPS / every, frames: Array.from({ length: Math.ceil(n / every) }, (_, k) => worldJoints(frames[k * every], skel).flat().map((x) => +x.toFixed(3))) }; };

const readBlock = async (file, { offset, bytes }, base) => new Float32Array((await host().cache.slice(file, base + offset, bytes)).buffer, 0, bytes / 4);
// the heaviest track of a clip's first fitted window, raw against the fit
function curveOf(result, weight) {
  const p = result.preview; if (!p) return undefined;
  const C = p.fit.mean.length, heavy = (c) => (p.fit.re[0][c] ** 2 + p.fit.im[0][c] ** 2) * weight[c] ** 2;
  let c = 0; for (let j = 1; j < C; j++) if (heavy(j) > heavy(c)) c = j;
  const n = p.tracks.length, raw = p.tracks.map((t) => +t[c].toFixed(4));
  const fitted = raw.map((_, i) => { const th = 2 * Math.PI * i / FPS / p.period; let x = p.fit.mean[c] + p.fit.trend[c] * (i / n - 0.5); for (let k = 0; k < K; k++) x += p.fit.re[k][c] * Math.cos((k + 1) * th) - p.fit.im[k][c] * Math.sin((k + 1) * th); return +x.toFixed(4); });
  return { channel: c, raw, fitted };
}

const run = {
  // (a source new or touched since its last hash is hashed from the same read; with `clean`, kept as its owner or its
  // source checks decide, its times then counted from the first frame kept: entry.start, s)
  async compile({ clip, file, key, props, clean }) {
    const bytes = await host().data.read(file), source = key ? undefined : hashBytes(bytes), read = await readFrames(clip, new TextDecoder().decode(bytes));
    const decision = clean ? clip.decision ?? judgeClip(read, skel, { fps: FPS }).decision : null;
    if (decision?.exclude) throw new Error(`left out by its ${decision.by}`);
    const frames = decision ? cleaned(read, decision, skel.names) : read, { block, entry } = encodeClip(frames);
    return { message: { key: key ?? compileKey(clip.set ?? '100style', source, clip.cut, props, clean, clip.mirrored), source, entry: { ...entry, name: clip.name, ...(decision?.keep[0] && { start: decision.keep[0] / FPS }) }, rotations: rotationSums(frames, skel), block, ...(showNow() && { pose: poses(frames) }) }, transfer: [block.buffer] };
  },
  async analyse({ name, key, file, base, entry, meanQ, weight, labels }) {
    const show = showNow(), result = analyseClip(decodeClip(await readBlock(file, entry, base), entry), name, skel, meanQ, weight, { preview: show, labels });
    const { windows, preview, type, ...kept } = result, packed = new Uint8Array(pack(kept));
    const summary = { cycles: result.cycles.map((c) => ({ start: c.start, end: c.end, period: +c.period.toFixed(4), explained: +c.explained.toFixed(4), windows: c.windows })), events: result.events.length, windows: windows.length };
    return { message: { key, packed, summary, frames: result.frames, ...(show && { curve: curveOf(result, weight) }) }, transfer: [packed.buffer] };
  },
};

const parent = host().parent;
parent.on(async ({ id, op, task }) => {
  const started = performance.now();
  try { const { message, transfer } = await run[op](task); parent.post({ id, ok: true, ms: performance.now() - started, ...message }, transfer); }
  catch (e) { parent.post({ id, ok: false, ms: performance.now() - started, error: e.message }); }
});
