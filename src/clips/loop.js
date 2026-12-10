// Loops, as Unity's loop match and Maya's cycle tools: how far a Clip's end is from its start (each joint's place in cm
// and turn in degrees, and how much faster or slower each moves across the seam), the trim pair inside it that loops
// best, and its end-to-start difference spread across it so it loops. Its travel is left out of all of them: where the
// root goes over the ground and the way it turns to face, as a walk around a bend still loops. Pure.
import { GAME_SKELETON } from '../motion/bones.js';
import { qconj, qmul, qrot } from '../corpus/analysis.js';
import { editsOf, formatOf, played, samplesMean, withEdits } from './formats.js';
import { keyedAt, settled } from './fcurve.js';
import { layoutOf, tangentOf } from './spectral.js';
import { jointPoses, limitOf } from './reduce.js';

const RAD = Math.PI / 180;
const angle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])));
// (a lamp by how many times the tolerance the gap is: green within it, yellow within YELLOW times it, else red)
const YELLOW = 4, SEAM = 4, SETTLE = 0.25;
export const LAMPS = { green: 'Loops seamlessly', yellow: 'A small jump at the seam', red: 'A clear jump at the seam' };

// (a turn's part about the up axis, the way it faces, as a quaternion)
const facing = (q) => { const f = qrot(q, [0, 0, 1]), a = Math.atan2(f[0], f[2]) / 2; return [Math.cos(a), 0, Math.sin(a), 0]; };
// each frame's joints as the hips see them, the root's travel and facing taken off: [{ at, rot }]
const anchored = (poses) => poses.map((p) => {
  const turn = qconj(facing(p[0].rot));
  return p.map(({ at, rot }) => ({ at: qrot(turn, [at[0] - p[0].at[0], at[1], at[2] - p[0].at[2]]), rot: qmul(turn, rot) }));
});
const step = (poses, f, g) => poses[g].map((j, b) => j.at.map((x, e) => x - poses[f][b].at[e]));
// (how much each joint's velocity changes from one frame to the next at most in the motion itself: a seam's change of
// speed is judged against it)
const naturalOf = (poses) => poses[0].map((_, m) => { let most = 0; for (let f = 1; f + 1 < poses.length; f++) most = Math.max(most, Math.hypot(...step(poses, f, f + 1)[m].map((x, e) => x - step(poses, f - 1, f)[m][e]))); return most; });
// the gap from frame b back to frame a: { cm, deg, speed (cm/s), joint, over (times the tolerance), lamp }
function gapBetween(poses, a, b, fps, tol, natural = naturalOf(poses)) {
  const out = { cm: 0, deg: 0, speed: 0, joint: '' }, n = poses.length;
  const into = step(poses, Math.max(0, b - 1), b), outOf = step(poses, a, Math.min(n - 1, a + 1));
  // (the change of velocity the motion makes across a frame either side of the seam, which the seam may make too)
  const around = poses[0].map((_, m) => [0, 1, 2].map((e) => { const at = (f) => poses[Math.min(n - 1, Math.max(0, f))][m].at[e]; return (at(a + 2) - 2 * at(a + 1) + at(a) + at(b) - 2 * at(b - 1) + at(b - 2)) / 2; }));
  let jolt = 0;
  poses[a].forEach((j, m) => {
    const cm = Math.hypot(...j.at.map((x, e) => x - poses[b][m].at[e])) * 100, change = Math.hypot(...into[m].map((x, e) => outOf[m][e] - x - around[m][e]));
    if (cm > out.cm) Object.assign(out, { cm, joint: GAME_SKELETON.names[m] });
    out.deg = Math.max(out.deg, angle(j.rot, poses[b][m].rot) / RAD);
    out.speed = Math.max(out.speed, change * fps * 100);
    jolt = Math.max(jolt, change / Math.max(natural[m], tol.cm / 100));
  });
  const over = Math.max(out.cm / tol.cm, out.deg / tol.deg, jolt);
  return { ...out, over, lamp: over <= 1 ? 'green' : over <= YELLOW ? 'yellow' : 'red' };
}
const posesOf = (data) => anchored(jointPoses(played('body', data)));

// how far a body's last frame is from its first
export function loopGap(data, tol) {
  const poses = posesOf(data);
  return poses.length < 3 ? null : gapBetween(poses, 0, poses.length - 1, data.fps, tol);
}
// (each joint's mean distance between frames `lag` apart, per frame compared)
const apart = (poses, lag) => { let d = 0; for (let f = 0; f + lag < poses.length; f++) d += poses[f].reduce((s, j, m) => s + Math.hypot(...j.at.map((x, e) => x - poses[f + lag][m].at[e])), 0); return d / (poses.length - lag); };
// how many frames the motion takes to repeat: the lag (past half a second) that repeats it most closely, or a half or a
// third of it that repeats it nearly as closely, so a run's stride is one cycle and never two; its whole length when it
// is too short to repeat
function cycleOf(poses, fps) {
  const from = Math.round(fps / 2), to = Math.floor(poses.length / 2); if (to < from) return poses.length - 1;
  const d = new Map(); for (let l = from; l <= to; l++) d.set(l, apart(poses, l));
  const best = [...d.keys()].reduce((x, y) => (d.get(y) < d.get(x) ? y : x)), near = (l) => [-1, 0, 1].map((k) => l + k).filter((x) => d.has(x)).reduce((x, y) => (d.get(y) < d.get(x) ? y : x));
  return [3, 2].map((k) => Math.round(best / k)).filter((l) => d.has(l)).map(near).find((l) => d.get(l) <= d.get(best) * 1.1) ?? best;
}
// the trim pair that loops best, at least one cycle apart: { from, to (frames), cycle, ...gap }. Given footfalls ({ part,
// at } frames, as Label Motion marks them), its ends are the same foot's, so the seam falls where a stride does.
export function bestLoop(data, tol, footfalls = []) {
  const poses = posesOf(data), n = poses.length, natural = naturalOf(poses), cycle = cycleOf(poses, data.fps), least = Math.max(1, Math.round(cycle * 0.9));
  // (a footfall marked to the frame, give or take one)
  const near = (f) => [f - 1, f, f + 1];
  const ends = footfalls.length ? footfalls.flatMap((a) => footfalls.filter((b) => b.part === a.part && b.at - a.at >= least).flatMap((b) => near(a.at).flatMap((x) => near(b.at).map((y) => [x, y])))) : null;
  const pairs = ends ?? Array.from({ length: n }, (_, a) => Array.from({ length: Math.max(0, n - a - least) }, (_, k) => [a, a + least + k])).flat();
  let best = null;
  for (const [a, b] of pairs) {
    if (a < 0 || b >= n) continue;
    // (of loops as good, the longest)
    const gap = gapBetween(poses, a, b, data.fps, tol, natural), score = gap.over - (b - a) / n / 100;
    if (!best || score < best.score) best = { from: a, to: b, cycle, score, ...gap };
  }
  return best;
}

// each part's value at the end that loops back to the start: the start's, at the end's place over the ground and facing
function looped(data, last) {
  const { parts, values } = played('body', data), L = layoutOf('body', parts), at = (f, i) => values.slice(f * L.stride + L.at[i], f * L.stride + L.at[i] + L.types[i].size);
  const hips = parts.indexOf(GAME_SKELETON.names[0]), turn = hips < 0 ? [1, 0, 0, 0] : qmul(facing(at(last, hips)), qconj(facing(at(0, hips))));
  return parts.map((p, i) => {
    const start = at(0, i), end = at(last, i);
    if (p === 'root') return [end[0], start[1], end[2]];
    const q = i === hips ? qmul(turn, start) : start, near = q.reduce((s, x, e) => s + x * end[e], 0) < 0 ? q.map((x) => -x) : q;
    return near;
  });
}
// a body with its end-to-start difference in pose and velocity spread across it as an edit, so its last frame loops back
// to its first and moves on as the first does (C1, so the seam never jerks): the pose's difference by `ease` (0 at its
// start, 1 at its end), the velocity's over the last quarter second by the Hermite basis that leaves the pose as it is;
// kept as keys (a keys body's own, a samples body's differences)
export function loopMatched(data, tol, ease = (u) => u * u * (3 - 2 * u)) {
  const format = formatOf(data); if (!['keys', 'samples'].includes(format.id)) throw new Error(`kept as ${format.id}: keep it as keys or samples first`);
  const fps = data.fps, n = format.frames(data, 'body'), end = (n - 1) / fps, { parts, values } = played('body', data), L = layoutOf('body', parts);
  const target = looped(data, n - 1), mean = format.id === 'samples' && samplesMean(data), gaps = new Map();
  parts.forEach((p, i) => {
    const now = values.slice((n - 1) * L.stride + L.at[i], (n - 1) * L.stride + L.at[i] + L.types[i].size);
    const d = mean ? tangentOf(L.types[i], target[i], mean[i]).map((x, e) => x - tangentOf(L.types[i], now, mean[i])[e]) : target[i].map((x, e) => x - now[e]);
    // (a quaternion taken to the start's side flips the end's velocity with it)
    const flip = !mean && L.types[i].size === 4 && target[i].reduce((s, x, e) => s + x * values[L.at[i] + e], 0) < 0 ? -1 : 1;
    d.forEach((v, e) => gaps.set(`${p}[${e}]`, { pose: v, flip }));
  });
  const chans = format.channels(data, 'body').filter((c) => gaps.has(c.id) && !/^root\[[02]\]$/.test(c.id));
  // (each channel's velocity at its start less its end's, per frame, the end's as the start's side has it, less the change
  // of velocity the motion itself makes across a frame there: the mean of its accelerations either side of the seam)
  const accel = (x, k) => x[k + 1] - 2 * x[k] + x[k - 1];
  for (const c of chans) { const g = gaps.get(c.id), x = c.curve; g.speed = x[1] - x[0] - g.flip * (x[n - 1] - x[n - 2] + (accel(x, 1) + accel(x, n - 2)) / 2); }
  // (the velocity's correction made over the last SETTLE s alone, so it never carries frames far from the seam)
  const slope = (ease(1) - ease(1 - 1e-4)) / 1e-4 / (n - 1), w = Math.min(n - 1, Math.round(fps * SETTLE)), h11 = (u) => (u <= 0 ? 0 : u * u * u - u * u);
  const shift = (t) => { const u = t / end, v = (t * fps - (n - 1 - w)) / w; return Object.fromEntries(chans.map((c) => { const g = gaps.get(c.id); return [c.id, g.pose * ease(u) + (g.speed - g.pose * slope) * w * h11(v)]; })); };
  const ids = chans.map((c) => c.id), edited = format.edited(data, shift, { window: [0, end], at: [0, end] }, ids, 'body');
  // (each channel kept within a quarter of the tolerance, so the chain of them leaves the seam within it)
  return withEdits(edited, settled(editsOf(edited), fps, (e) => limitOf('body', e, tol) / SEAM));
}
// a body cut to frames [f0, f1], played as samples, or as keys kept as keys
export function trimmed(data, f0, f1) {
  const fps = data.fps, t0 = f0 / fps, t1 = f1 / fps;
  if (formatOf(data).id === 'keys') return { ...data, frames: f1 - f0 + 1, fcurves: data.fcurves.map(({ warp, ...c }) => ({ ...c, keys: keyedAt(c.keys, [t0, t1], fps).filter((k) => k.t > t0 - 1e-6 && k.t < t1 + 1e-6).map((k) => ({ ...k, t: +(k.t - t0).toFixed(6) })) })) };
  const p = played('body', data), stride = layoutOf('body', p.parts).stride;
  return { fps, parts: p.parts, values: p.values.slice(f0 * stride, (f1 + 1) * stride) };
}
