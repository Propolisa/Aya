// A take: a capture's samples solved onto the corpus skeleton (the 100STYLE skeleton every clip is on) as a clip at 30
// frames a second, judged by the clip checks. Each bone is swung from its rest direction to the person's (twist from
// the hips', torso's, head's and hands' bases), and the root placed from the picture: across and toward the camera
// from the hips' place and the torso's size in it (a 60 degree camera), up from the lower foot; or on the floor where
// several calibrated cameras placed it.
import { qmul, qconj, qrot, worldPose, contactOf } from '../corpus/analysis.js';
import { arc } from '../motion/skeleton-retarget.js';
import { sure, anatomical, rootOf, rootFilterOf, pointFilter, handWay, headWay, sub, add, scale, mid, unit, dot } from './solve.js';
import { fromEngine } from '../motion/handedness.js';

export const FPS = 30;
// (the camera's vertical field of view, rad; the root's One Euro cutoff, Hz, steadier than the joints')
const slerp = (a, b, t) => { let d = dot(a.slice(1), b.slice(1)) + a[0] * b[0]; const s = d < 0 ? -1 : 1; d *= s; const w = d > 0.9995 ? [1 - t, t * s] : (() => { const o = Math.acos(d), n = Math.sin(o); return [Math.sin((1 - t) * o) / n, Math.sin(t * o) / n * s]; })(); const q = a.map((v, k) => v * w[0] + b[k] * w[1]); const l = Math.hypot(...q); return q.map((v) => v / l); };
const across = (v, n) => sub(v, scale(n, dot(v, n)));
// the turn taking a way (a direction and one across it) to a wanted way
const orient = (nowA, nowB, wantA, wantB) => { const q = arc(nowA, wantA); return qmul(arc(across(qrot(q, nowB), unit(wantA)), across(wantB, unit(wantA))), q); };

// the skeleton's rest: joint places and its bones' ways
function restOf(skel) {
  const P = [], ix = (n) => skel.names.indexOf(n);
  skel.names.forEach((_, b) => { const p = skel.parents[b]; P[b] = p < 0 ? [0, 0, 0] : add(P[p], skel.offsets[b]); });
  const child = skel.names.map((_, b) => skel.parents.indexOf(b));
  return { P, ix, child, dir: (b) => unit(sub(P[child[b]], P[b])), legs: P[ix('RightHip')][1] - P[ix('RightToe')][1] };
}

// one pose of named points (the person's right, up, ahead: the engine's axes at heading 0) as rotations on the canonical
// skeleton: { q } each bone's own turn
function solvePose(points, skel, rest) {
  const { body } = points, { P, ix, dir } = rest, W = fromEngine, R = [];
  const pair = (a, b) => sub(P[ix(a)], P[ix(b)]), at = (n) => body[n];
  const hips = orient(pair('LeftHip', 'RightHip'), [0, 1, 0], W(sub(at('LeftHip'), at('RightHip'))), [0, 1, 0]);
  const restUp = sub(mid(P[ix('LeftShoulder')], P[ix('RightShoulder')]), mid(P[ix('LeftHip')], P[ix('RightHip')]));
  const torso = orient(restUp, pair('LeftShoulder', 'RightShoulder'), W(sub(mid(at('LeftShoulder'), at('RightShoulder')), mid(at('LeftHip'), at('RightHip')))), W(sub(at('LeftShoulder'), at('RightShoulder'))));
  const head = headWay(points), headTurn = head ? orient([0, 0, 1], [0, 1, 0], W(head.along), W(head.palm)) : torso;
  const spine = ['Chest', 'Chest2', 'Chest3', 'Chest4'].map(ix).filter((b) => b >= 0);
  R[0] = hips; spine.forEach((b, k) => (R[b] = slerp(hips, torso, (k + 1) / spine.length)));
  const set = (name, q) => { if (ix(name) >= 0) R[ix(name)] = q; };
  set('Neck', slerp(torso, headTurn, 0.5)); set('Head', headTurn);
  const swing = (name, from, to, parent) => { const b = ix(name), q = qmul(arc(qrot(parent, dir(b)), W(sub(at(to), at(from)))), parent); set(name, q); return q; };
  for (const side of ['Right', 'Left']) {
    set(`${side}Collar`, torso);
    const upper = swing(`${side}Shoulder`, `${side}Shoulder`, `${side}Elbow`, torso), fore = swing(`${side}Elbow`, `${side}Elbow`, `${side}Wrist`, upper);
    const way = handWay(side, points), wrist = ix(`${side}Wrist`);
    set(`${side}Wrist`, way ? qmul(orient(qrot(fore, unit(skel.offsets[wrist])), qrot(fore, [0, -1, 0]), W(way.along), W(way.palm)), fore) : fore);
    const thigh = swing(`${side}Hip`, `${side}Hip`, `${side}Knee`, hips), shin = swing(`${side}Knee`, `${side}Knee`, `${side}Ankle`, thigh);
    set(`${side}Toe`, swing(`${side}Ankle`, `${side}Ankle`, `${side}Toe`, shin));
  }
  return skel.names.map((_, b) => { const p = skel.parents[b]; R[b] ??= p < 0 ? hips : R[p]; return p < 0 ? R[b] : qmul(qconj(R[p]), R[b]); });
}

// a sample's body points at time t, between the samples either side
function sampleAt(samples, t, from) {
  let i = from; while (i + 1 < samples.length && samples[i + 1].time <= t) i++;
  const a = samples[i], b = samples[Math.min(i + 1, samples.length - 1)], k = b.time > a.time ? Math.min(1, Math.max(0, (t - a.time) / (b.time - a.time))) : 0;
  const lerp = (x, y) => x.map((p, j) => p.map((v, c) => v + (y[j][c] - v) * k));
  return { i, sample: { ...a, time: t, body: { ...a.body, world: lerp(a.body.world, b.body.world), image: lerp(a.body.image, b.body.image) }, hands: k < 0.5 ? a.hands : b.hands } };
}
// each bone's weight as real data (src/corpus/weights.js): how sure the camera was of its joint's and its first
// child's landmarks, as the Mocap layer weighs them; 1 for a bone the camera has no landmark for
const boneWeights = (seen, skel) => skel.names.map((name, b) => {
  const named = [name, skel.names[skel.parents.indexOf(b)]].filter((n) => n && seen[n] !== undefined);
  return named.length ? +Math.min(...named.map((n) => sure(seen[n]))).toFixed(3) : 1;
});
// samples ({ time, body, ... }, time from 0) as a clip's frames ({ root, q, and w where the camera was unsure of a bone:
// each bone's weight }) on `skel` at FPS, with the joints' One Euro settings; `both`: the joints and root filtered
// forward and backward over the take and the two averaged, so they lag neither way
export function framesOf(samples, skel, { smoothing = 1.5, response = 10, both = false } = {}) {
  const seen = samples.filter((s) => s.body); if (!seen.length) return [];
  const rest = restOf(skel), t0 = seen[0].time, at = []; let from = 0;
  for (let t = t0; t <= seen.at(-1).time + 1e-6; t += 1 / FPS) { const { i, sample } = sampleAt(seen, t, from); from = i; at.push({ t: t - t0, sample, points: anatomical(sample) }); }
  const filtered = (list, made) => { const run = (order, sign) => { const filter = made(); return order.map(({ t, v }) => filter(v, sign * t)); }; const ahead = run(list, 1); return both ? averaged(ahead, run([...list].reverse(), -1).reverse()) : ahead; };
  const points = filtered(at.map(({ t, points: v }) => ({ t, v })), () => pointFilter(smoothing, response)), raws = at.map(({ sample }, k) => rootOf(sample, points[k]));
  // (the person's size to the skeleton's, by the legs over the whole take, as a model's first frames may still be
  // settling)
  const sizes = raws.map((raw) => rest.legs / Math.max(0.3, raw[1])).sort((a, b) => a - b), size = sizes[sizes.length >> 1], start = raws[0];
  const rootFilter = () => rootFilterOf();
  const roots = filtered(raws.map((raw, k) => ({ t: at[k].t, v: raw.map((v, c) => (c === 1 ? v : v - start[c]) * size) })), rootFilter);
  return withWeights(points.map((p, k) => {
    const w = boneWeights(p.seen ?? {}, skel);
    return { root: fromEngine(roots[k]), q: solvePose(p, skel, rest), ...(w.some((x) => x < 1) && { w }) };
  }));
}
// two like values averaged, number by number
const averaged = (a, b) => (typeof a === 'number' ? (a + b) / 2 : Array.isArray(a) ? a.map((v, k) => averaged(v, b?.[k])) : a && typeof a === 'object' ? Object.fromEntries(Object.entries(a).map(([k, v]) => [k, averaged(v, b?.[k])])) : a);
// frames with their bones' weights (`w`) as the clip's (frames.weights), where any frame has them
export function withWeights(frames) {
  if (frames.some((f) => f.w)) { const B = frames[0].q.length; frames.weights = Float32Array.from({ length: frames.length * B }, (_, i) => frames[Math.floor(i / B)].w?.[i % B] ?? 1); }
  return frames;
}

// a take's quality: the clip checks' grade and spans, and how much the feet slide while planted (m/s), the root
// jitters (its acceleration's mean, m/s^2) and the hips float (share of frames with no foot down)
export function qualityOf(frames, skel, judgeClip) {
  const report = judgeClip(frames, skel, { fps: FPS }), worlds = frames.map((f) => worldPose(f, skel).at), { contact, skate } = contactOf(worlds, skel, frames);
  const roots = frames.map((f) => f.root), acc = roots.slice(2).map((r, i) => Math.hypot(...r.map((v, c) => v - 2 * roots[i + 1][c] + roots[i][c])) * FPS * FPS);
  return { ...report, skate: +skate.speed.toFixed(3), jitter: +(acc.reduce((a, v) => a + v, 0) / Math.max(1, acc.length)).toFixed(2), floating: +(contact.filter((c) => c.every((v) => v < 0.5)).length / Math.max(1, frames.length)).toFixed(3) };
}
