// Clips are frozen so Vue never makes them reactive.
import { corpus, keyOf as corpusKey } from '@/corpus/corpus.js';
import { targetSkeleton, retarget } from '@/corpus/retarget.js';
import { readBvh, localRotations, worldPose, skeletonOf } from '@/corpus/analysis.js';
import { judgeClip, cleaned, jointExcess } from '@/checks/clips.js';
import { withHeadEnd, setWeighted } from '@/corpus/clip.js';
import { weightsOf } from '@/corpus/weights.js';

export const KIMODO = 'kimodo';
export const SETS = ['hold', '100style', 'cmu', 'accad', 'parkour', 'parc', 'abm', 'abmlegs', 'generated', 'dijon', 'bath', 'dorn', 'swim'];
export const LABEL = { kimodo: 'generating (kimodo)', hold: 'HOLD', '100style': '100STYLE', cmu: 'CMU', accad: 'ACCAD', parkour: 'Parkour', parc: 'PARC', abm: 'ABM', abmlegs: 'ABM legs', generated: 'generated (kept)', dijon: 'Dijon runners', bath: 'Bath runners', dorn: 'Dorn sprints', swim: 'Swimmers (GEM-X)', mocap: 'Mocap takes' };
const FPS = 30;

// clip sets the app makes (the Mocap workspace's takes): each set's frames, on the target skeleton, by its item
export const sources = new Map();

// (a Library asset, a project's or Global's own Clip, keeps its key)
export const keyOf = (item) => item.key ?? (item.set === KIMODO ? item.file : corpusKey(item));

export const upstream = () => corpus(SETS, { pick: false }).then((clips) => clips.map((c) => Object.freeze({ set: c.set ?? '100style', file: c.file ?? `${c.name}.bvh`, name: c.name, category: c.style, prompt: c.prompt ?? '', cut: c.cut })));
export const generated = async () => {
  const index = await (await fetch('/data/kimodo/index.json', { cache: 'no-store' })).json();
  return { licence: index.licence, motions: index.motions.map((m) => Object.freeze({ ...m, set: KIMODO, name: m.file.replace(/\.bvh$/, '') })) };
};

const fileText = async (item) => (await fetch(`/data/${item.set === KIMODO ? 'kimodo' : item.set}/${item.file}`)).text();
// a clip as training reads it: on the game skeleton, retargeted where its source is another's (100STYLE is that skeleton),
// with its source checks' report (src/checks/clips.js) and as their decision keeps it (`mended`: its repairs made,
// its trimmed frames left in place for the player to skip), each check's reading every frame and, asked for, each joint's
// disagreement (`excess()`, jointExcess) and how much each joint is real data before any decision (`weights`, frames x
// bones: src/corpus/weights.js)
export async function convert(item) {
  const skel = await targetSkeleton(), frames = await framesOfItem(item);
  const quality = judgeClip(frames, skel, { fps: FPS, series: true });
  let excess = null;
  return Object.freeze({ ...motionOf(frames, skel), weights: weightsOf(frames, skel.names.length), quality, excess: () => (excess ??= jointExcess(frames, skel, FPS)), mended: motionOf(cleaned(frames, { keep: [0, frames.length], repair: quality.decision.repair }), skel) });
}
// a clip's frames ({ root, q }) at FPS on the game skeleton, as training reads them
export async function framesOfItem(item) {
  const skel = await targetSkeleton(), text = sources.has(item.set) ? '' : await fileText(item);
  let frames;
  if (sources.has(item.set)) frames = await sources.get(item.set)(item);
  else if (item.set === '100style') { const bvh = readBvh(text), every = Math.round(1 / bvh.frameTime / FPS); frames = localRotations(bvh, every).slice(item.cut ? Math.floor(item.cut[0] / every) : 0, item.cut ? Math.floor(item.cut[1] / every) : undefined); }
  else frames = retarget(item.set === KIMODO ? withHeadEnd(text) : text, skel, FPS, item.set === KIMODO ? 'generated' : item.set).frames;
  setWeighted(frames, item.set);
  return frames;
}
// a clip as its file has it: its own skeleton and frames, nothing retargeted
async function raw(item) {
  const bvh = readBvh(await fileText(item));
  return motionOf(localRotations(bvh, Math.max(1, Math.round(1 / bvh.frameTime / FPS))), skeletonOf(bvh.joints));
}
// frames on a skeleton as the players draw them
function motionOf(frames, skel) {
  const poses = frames.map((f) => worldPose(f, skel)), J = skel.names.length, pos = new Float32Array(poses.length * J * 3);
  poses.forEach(({ at }, t) => at.forEach((p, j) => pos.set(p, (t * J + j) * 3)));
  return jointMotion(skel, pos, FPS, poses);
}
// joint positions (n frames of J joints' x, y, z) as the players draw them: the floor's span, sides, and the toes'
// contacts (a toe is down within DOWN m of its lowest over NEAR s, moving under STILL m/s)
export function jointMotion({ names, parents }, pos, fps = FPS, poses = []) {
  const J = names.length, n = pos.length / J / 3;
  let lo = 0, hi = 0; for (let k = 1; k < pos.length; k += 3) { lo = Math.min(lo, pos[k]); hi = Math.max(hi, pos[k]); }
  const joints = names.map((name, j) => ({ name, parent: parents[j] })), side = names.map((nm) => (/^Left/.test(nm) ? 'left' : /^Right/.test(nm) ? 'right' : 'mid'));
  const toes = ['LeftToe', 'RightToe'].map((nm) => names.indexOf(nm)).filter((i) => i >= 0), DOWN = 0.04, STILL = 0.35, NEAR = 0.5;
  const y = (t, j) => pos[(t * J + j) * 3 + 1], w = Math.round(NEAR * fps), last = (t) => Math.max(0, Math.min(n - 1, t));
  const down = toes.map((j) => Array.from({ length: n }, (_, t) => { let low = Infinity; for (let k = t - w; k <= t + w; k++) low = Math.min(low, y(last(k), j)); return y(t, j) < low + DOWN && Math.abs(y(last(t + 1), j) - y(last(t - 1), j)) * fps / 2 < STILL; }));
  return Object.freeze({ joints, pos, J, n, fps, lo, hi, side, hidden: joints.map(() => false), toes, down, poses });
}
// the frames from..to of a motion, as one to play on its own
export function windowOf({ quality, mended, excess, weights, ...m }, from, to) {
  const a = Math.max(0, Math.min(m.n - 1, Math.floor(from))), b = Math.max(a + 1, Math.min(m.n, Math.ceil(to)));
  return Object.freeze({ ...m, n: b - a, pos: m.pos.subarray(a * m.J * 3, b * m.J * 3), down: m.down.map((d) => d.slice(a, b)), poses: m.poses.slice(a, b) });
}
// a recorded move, the span [from, to] s of a motion, framed on the heights it reaches: the floor under its lowest point
// on raised ground (terrain is not drawn)
const RAISED = 0.1;
export function moveOf(m, [from, to]) {
  const w = windowOf(m, from * m.fps, to * m.fps);
  let lo = Infinity, hi = -Infinity; for (let k = 1; k < w.pos.length; k += 3) { lo = Math.min(lo, w.pos[k]); hi = Math.max(hi, w.pos[k]); }
  const raised = lo > RAISED ? lo : 0;
  return Object.freeze({ ...w, pos: raised ? w.pos.map((v, k) => (k % 3 === 1 ? v - raised : v)) : w.pos, lo: Math.min(0, lo - raised), hi: hi - raised });
}
const cache = new Map();
export const load = (item) => { const k = keyOf(item); if (!cache.has(k)) cache.set(k, convert(item)); return cache.get(k); };
export const loadRaw = (item) => { const k = `raw ${keyOf(item)}`; if (!cache.has(k)) cache.set(k, raw(item)); return cache.get(k); };
