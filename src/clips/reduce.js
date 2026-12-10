// Key reduction: sampled motion kept as few Bezier keys as keep it looking the same. Error is measured where it is seen,
// as AAA compressors do (ACL, Unity's key reduction): each joint's place in cm and turn in degrees in the Clip's space,
// after the whole chain above it, stricter at the head, hands and feet and strictest on a planted foot. Each F-curve's
// slopes are fitted by least squares (fcurve.js fitSlopes). Keyed as poses, the fewest pose times are found exactly (as
// Salient Poses does); keyed per part, keys go greedily where the motion strays furthest. Then keys not needed are taken
// out (Blender's Decimate) and handles aligned wherever that still fits, so they break only at an impact.
import { z } from 'zod';
import { qmul, qrot } from '../corpus/analysis.js';
import { GAME_SKELETON } from '../motion/bones.js';
import { layoutOf } from './spectral.js';
import { fitSlopes, fittedCurve, fittedKeys, keysAt } from './fcurve.js';
import { butterworth } from './smooth.js';

// how far a joint may stray by default (cm, degrees): Reduce Keys and a Temporal edit's release start from it
export const TOLERANCE = { cm: 0.5, deg: 0.5 };
export const Tolerance = z.object({
  cm: z.number().positive().default(TOLERANCE.cm).meta({ description: 'How far a joint may stray (cm)' }),
  deg: z.number().positive().default(TOLERANCE.deg).meta({ description: 'How far a joint may turn (degrees)' }),
  ends: z.number().positive().max(1).default(0.5).meta({ description: 'The share of both kept at the head, hands and feet' }),
  planted: z.number().positive().default(0.1).meta({ description: 'How far a planted foot may slide (cm)' }),
  shape: z.number().positive().default(0.01).meta({ description: 'How far a blend shape may stray (0 to 1)' }),
  poses: z.boolean().default(false).meta({ description: "Key every part at every pose; else each part only at the poses it needs" }),
}).meta({ description: 'How far the reduced motion may stray from the motion it was made from' });

// (a foot is planted while it moves slower than this, m/s, within this of its lowest, m)
const STILL = 0.15, LOW = 0.05;
// (an eye width in cm, the face's unit)
const EYE_CM = 6.3;
const RAD = Math.PI / 180;

const angle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])));
const unit = (q) => { const n = Math.hypot(...q) || 1; return q.map((v) => v / n); };

// how far one channel's value may stray, for an edit of it alone: a place's cm in metres, a turn's degrees in radians
// (half of them on a quaternion's value), a face's cm in eye widths, and a shape's or a component's weight as a shape's
export function limitOf(kind, { part, channel, component }, tol) {
  const name = part ?? (typeof channel === 'string' ? channel.replace(/\[\d+\]$/, '') : null), turn = (tol.deg * RAD) / (part ? 2 : 1);
  if (component != null) return tol.shape;
  if (kind === 'body') return name === 'root' ? tol.cm / 100 : turn;
  return { points: tol.cm / 100, hands: turn, face: tol.cm / 5 / EYE_CM }[kind] ?? tol.shape;
}
// what is measured of a kind's frame: each measure's place (or value) and turn, the parts that move it, and its tolerance
function measuresOf(kind, parts, L, skeleton, tol) {
  if (kind !== 'body') {
    const limit = { points: tol.cm / 100, hands: tol.deg * RAD, face: tol.cm / 5 / EYE_CM, shapes: tol.shape }[kind] ?? tol.cm / 100;
    return {
      count: parts.length, affects: (m) => [m],
      pose: (v) => parts.map((_, i) => { const x = Array.from(v.subarray(L.at[i], L.at[i] + L.types[i].size)); return x.length === 4 ? { rot: unit(x) } : { at: x }; }),
      limits: () => parts.map(() => ({ at: limit, rot: limit })),
    };
  }
  const { names, parents, rest } = skeleton, slot = names.map((n) => parts.indexOf(n)), root = parts.indexOf('root');
  const ends = names.map((_, b) => !parents.includes(b));
  const chain = names.map((_, b) => { const out = root >= 0 ? [root] : []; for (let q = b; q >= 0; q = parents[q]) if (slot[q] >= 0) out.push(slot[q]); return out; });
  return {
    count: names.length, affects: (m) => chain[m],
    pose(v) {
      const out = [];
      names.forEach((_, b) => {
        const i = slot[b], local = i >= 0 ? unit(Array.from(v.subarray(L.at[i], L.at[i] + 4))) : [1, 0, 0, 0], p = parents[b];
        if (p < 0) out[b] = { at: root >= 0 ? Array.from(v.subarray(L.at[root], L.at[root] + 3)) : [0, 0, 0], rot: local };
        else { const o = qrot(out[p].rot, rest[b]); out[b] = { at: out[p].at.map((x, e) => x + o[e]), rot: qmul(out[p].rot, local) }; }
      });
      return out;
    },
    // (the same into flat arrays, allocating nothing: each joint's place 3 a joint in `at`, its turn 4 a joint in `rot`)
    poseInto(v, at, rot) {
      for (let b = 0; b < names.length; b++) {
        const i = slot[b], p = parents[b], r = 4 * b, t = 3 * b;
        let w = 1, x = 0, y = 0, z = 0;
        if (i >= 0) { const o = L.at[i], len = Math.hypot(v[o], v[o + 1], v[o + 2], v[o + 3]) || 1; w = v[o] / len; x = v[o + 1] / len; y = v[o + 2] / len; z = v[o + 3] / len; }
        if (p < 0) {
          rot[r] = w; rot[r + 1] = x; rot[r + 2] = y; rot[r + 3] = z;
          for (let e = 0; e < 3; e++) at[t + e] = root >= 0 ? v[L.at[root] + e] : 0;
          continue;
        }
        const P = 4 * p, a0 = rot[P], a1 = rot[P + 1], a2 = rot[P + 2], a3 = rot[P + 3], [v0, v1, v2] = rest[b];
        // (the rest offset turned by the parent: q (0, v) q*, as qrot)
        const m0 = -a1 * v0 - a2 * v1 - a3 * v2, m1 = a0 * v0 + a2 * v2 - a3 * v1, m2 = a0 * v1 - a1 * v2 + a3 * v0, m3 = a0 * v2 + a1 * v1 - a2 * v0;
        at[t] = at[3 * p] + (-m0 * a1 + m1 * a0 - m2 * a3 + m3 * a2);
        at[t + 1] = at[3 * p + 1] + (-m0 * a2 + m1 * a3 + m2 * a0 - m3 * a1);
        at[t + 2] = at[3 * p + 2] + (-m0 * a3 - m1 * a2 + m2 * a1 + m3 * a0);
        rot[r] = a0 * w - a1 * x - a2 * y - a3 * z; rot[r + 1] = a0 * x + a1 * w + a2 * z - a3 * y;
        rot[r + 2] = a0 * y - a1 * z + a2 * w + a3 * x; rot[r + 3] = a0 * z + a1 * y - a2 * x + a3 * w;
      }
    },
    // (a planted foot's limit while it is planted: its ankle and toe slower than STILL near their lowest)
    limits(poses, fps) {
      const low = names.map((_, b) => Math.min(...poses.map((p) => p[b].at[1])));
      return poses.map((_, f) => names.map((n, b) => {
        const a = poses[Math.max(0, f - 1)][b].at, c = poses[Math.min(poses.length - 1, f + 1)][b].at, speed = (Math.hypot(...c.map((x, e) => x - a[e])) * fps) / Math.max(1, Math.min(poses.length - 1, f + 1) - Math.max(0, f - 1));
        const planted = /Ankle|Toe/.test(n) && speed < STILL && poses[f][b].at[1] < low[b] + LOW, share = ends[b] ? tol.ends : 1;
        return { at: (planted ? Math.min(tol.planted, tol.cm * share) : tol.cm * share) / 100, rot: tol.deg * share * RAD, planted };
      }));
    },
  };
}

// each frame's joints of body samples ({ fps, parts, values }) on a skeleton: [{ at (m), rot }] a joint, in the Clip's space
export function jointPoses(data, skeleton = GAME_SKELETON) {
  const L = layoutOf('body', data.parts), M = measuresOf('body', data.parts, L, skeleton, Tolerance.parse({}));
  return Array.from({ length: data.values.length / L.stride }, (_, f) => M.pose(Float64Array.from(data.values.slice(f * L.stride, (f + 1) * L.stride))));
}
// how far a measure strays past its limit (1 at the limit), and in cm and degrees
const strayed = (a, b, lim) => Math.max(a.at ? Math.hypot(...a.at.map((x, e) => x - b.at[e])) / lim.at : 0, a.rot ? angle(a.rot, b.rot) / lim.rot : 0);

// how far samples `b` stray from `a` (the same parts) at worst: { cm, deg, planted (cm), joint } of a body
export function compared(kind, a, b, skeleton = GAME_SKELETON) {
  if (kind !== 'body') return null;
  const L = layoutOf(kind, a.parts), Lb = layoutOf(kind, b.parts), n = a.values.length / L.stride, row = (d, f) => Float64Array.from(d.values.slice(f * L.stride, (f + 1) * L.stride));
  // (b's frame laid out as a's parts, a part it lacks as a has it)
  const rowOf = (f) => { const out = row(a, f); a.parts.forEach((p, i) => { const j = b.parts.indexOf(p); if (j >= 0) for (let e = 0; e < L.types[i].size; e++) out[L.at[i] + e] = b.values[f * Lb.stride + Lb.at[j] + e]; }); return out; };
  const M = measuresOf(kind, a.parts, L, skeleton, Tolerance.parse({})), from = Array.from({ length: n }, (_, f) => M.pose(row(a, f))), limits = M.limits(from, a.fps);
  const out = { cm: 0, deg: 0, planted: 0, joint: '' };
  for (let f = 0; f < n; f++) M.pose(rowOf(f)).forEach((p, m) => {
    const cm = Math.hypot(...p.at.map((x, e) => x - from[f][m].at[e])) * 100, deg = angle(p.rot, from[f][m].rot) / RAD;
    if (cm > out.cm) Object.assign(out, { cm, joint: skeleton.names[m] });
    out.deg = Math.max(out.deg, deg);
    if (limits[f][m].planted) out.planted = Math.max(out.planted, cm);
  });
  return out;
}

// how far frame f's values stray at worst from the source, as [how far past its limit, which measure] into `out`: a
// body's joints posed into flat arrays, allocating nothing; another kind's measures as they are
function worstMeasure(M, source, limits) {
  if (!M.poseInto) return (f, v, out) => { const pose = M.pose(v); for (let m = 0; m < M.count; m++) { const s = strayed(pose[m], source[f][m], limits[f][m]); if (s > out[0]) { out[0] = s; out[1] = m; } } return out; };
  const k = M.count, n = source.length, at = new Float64Array(3 * k), rot = new Float64Array(4 * k);
  const fromAt = new Float64Array(3 * k * n), fromRot = new Float64Array(4 * k * n), limAt = new Float64Array(k * n), limRot = new Float64Array(k * n);
  source.forEach((pose, f) => pose.forEach((p, m) => { fromAt.set(p.at, 3 * (f * k + m)); fromRot.set(p.rot, 4 * (f * k + m)); limAt[f * k + m] = limits[f][m].at; limRot[f * k + m] = limits[f][m].rot; }));
  return (f, v, out) => {
    M.poseInto(v, at, rot);
    for (let m = 0; m < k; m++) {
      const j = f * k + m, A = 3 * j, R = 4 * j, t = 3 * m, r = 4 * m;
      const d = Math.hypot(at[t] - fromAt[A], at[t + 1] - fromAt[A + 1], at[t + 2] - fromAt[A + 2]) / limAt[j];
      const turn = 2 * Math.acos(Math.min(1, Math.abs(rot[r] * fromRot[R] + rot[r + 1] * fromRot[R + 1] + rot[r + 2] * fromRot[R + 2] + rot[r + 3] * fromRot[R + 3]))) / limRot[j], s = Math.max(d, turn);
      if (s > out[0]) { out[0] = s; out[1] = m; }
    }
    return out;
  };
}

// samples ({ fps, parts, values }) of a kind as a keys body within a tolerance, on a skeleton (body). A body already kept
// as keys (`fcurves`, the samples played from them) never gains keys: its own taken out, as Blender's Decimate does, or
// fitted anew, whichever keeps fewer.
const keyCount = (body) => body.fcurves.reduce((a, c) => a + c.keys.length, 0);
export function reduce(kind, data, tolerance = {}, { skeleton = GAME_SKELETON, fcurves } = {}) {
  const fitted = within(kind, data, tolerance, skeleton);
  if (!fcurves) return fitted;
  const decimated = within(kind, data, tolerance, skeleton, fcurves);
  return keyCount(fitted) < keyCount(decimated) ? fitted : decimated;
}
// each value's curve over the frames, a turn kept on the side of the frame before so it never goes the long way round
function curvesOf(kind, data) {
  const L = layoutOf(kind, data.parts), n = data.values.length / L.stride, curves = Array.from({ length: L.stride }, () => new Float64Array(n));
  for (let f = 0; f < n; f++) {
    L.types.forEach((t, i) => {
      const at = L.at[i], v = (e) => data.values[f * L.stride + at + e], flip = t.size === 4 && f > 0 && [0, 1, 2, 3].reduce((s, e) => s + v(e) * curves[at + e][f - 1], 0) < 0 ? -1 : 1;
      for (let e = 0; e < t.size; e++) curves[at + e][f] = flip * v(e);
    });
  }
  return { L, n, curves };
}
// samples low passed at `cutoff` Hz (Butterworth, zero phase), each turn made unit again
export function smoothed(kind, data, cutoff) {
  const { L, n, curves } = curvesOf(kind, data), out = curves.map((c) => butterworth(c, cutoff, data.fps)), values = new Array(n * L.stride);
  for (let f = 0; f < n; f++) L.types.forEach((t, i) => {
    const v = Array.from({ length: t.size }, (_, e) => out[L.at[i] + e][f]), len = t.size === 4 ? Math.hypot(...v) || 1 : 1;
    v.forEach((x, e) => (values[f * L.stride + L.at[i] + e] = x / len));
  });
  return { ...data, values };
}
function within(kind, data, tolerance, skeleton, kept) {
  const tol = Tolerance.parse(tolerance), { L, n, curves } = curvesOf(kind, data), fps = data.fps;
  const frame = (f) => Float64Array.from(data.values.slice(f * L.stride, (f + 1) * L.stride));
  const M = measuresOf(kind, data.parts, L, skeleton, tol), source = Array.from({ length: n }, (_, f) => M.pose(frame(f))), limits = M.limits(source, fps);
  const parts = data.parts.map((_, i) => i), partOf = L.types.flatMap((t, i) => Array(t.size).fill(i)), shown = Array.from({ length: L.stride }, () => new Float64Array(n));
  const valuesAt = (f, own = -1) => Float64Array.from(partOf, (i, c) => (i === own ? curves[c][f] : shown[c][f]));
  const worstOf = worstMeasure(M, source, limits), row = new Float64Array(L.stride);
  // (each frame's worst measure, as [how far past its limit, which]; a change poses again only the frames it moved)
  const worstAt = new Array(n), moved = new Uint8Array(n);
  const judge = (f) => { for (let c = 0; c < L.stride; c++) row[c] = shown[c][f]; worstAt[f] = worstOf(f, row, [0, 0]); moved[f] = 0; };
  const judged = () => { for (let f = 0; f < n; f++) if (moved[f] || !worstAt[f]) judge(f); };
  const show = (c, values, from = 0, to = n) => { for (let f = from; f < to; f++) if (Math.abs(values[f] - shown[c][f]) > 1e-5) { shown[c][f] = values[f]; moved[f] = 1; } };
  const channelsOf = (i) => Array.from({ length: L.types[i].size }, (_, e) => L.at[i] + e);

  // each part's keys (its frames, or a kept body's own keys) and the frames whose handles are aligned, as they show
  const keyed = kept ? parts.map((i) => channelsOf(i).map((c) => kept.find((x) => x.part === data.parts[i] && x.index === c - L.at[i])?.keys ?? []))
    : parts.map(() => (n > 1 ? [0, n - 1] : [0]));
  const aligned = parts.map(() => new Set()), slopes = [];
  // (a kept body's turns may sit on the other side from the samples' continuous one)
  const signs = channelsOf(0).map(() => 1);
  if (kept) parts.forEach((i) => { const s = L.types[i].size === 4 && channelsOf(i).reduce((a, c, e) => a + curves[c][0] * keysAt(keyed[i][e], 0), 0) < 0 ? -1 : 1; channelsOf(i).forEach((c) => (signs[c] = s)); });
  const refit = (i) => channelsOf(i).forEach((c, e) => {
    if (kept) return show(c, Float64Array.from({ length: n }, (_, f) => keysAt(keyed[i][e], f / fps) * signs[c]));
    const fit = fitSlopes(curves[c], keyed[i], fps, (f) => aligned[i].has(f));
    slopes[c] = new Map(keyed[i].map((f, k) => [f, fit[k]])); show(c, fittedCurve(curves[c], keyed[i], fit, fps));
  });
  // (a change at frame f refits only the keys whose slopes it ties: out to the nearest key either side with free handles,
  // as the least squares solve falls apart there; the same slopes as refitting the whole curve)
  const scratch = new Float64Array(n);
  const refitNear = (i, f) => {
    const K = keyed[i], A = aligned[i];
    let k0 = K.findLastIndex((x) => x < f), k1 = K.findIndex((x) => x > f);
    if (kept || k0 < 0 || k1 < 0) return refit(i);
    while (k0 > 0 && A.has(K[k0])) k0--;
    while (k1 < K.length - 1 && A.has(K[k1])) k1++;
    const sub = K.slice(k0, k1 + 1), first = sub[0], last = sub.at(-1);
    channelsOf(i).forEach((c) => {
      const fit = fitSlopes(curves[c], sub, fps, (x) => A.has(x)), own = slopes[c];
      if (k0 > 0) fit[0] = [own.get(first)[0], fit[0][1]];
      if (k1 < K.length - 1) fit[fit.length - 1] = [fit.at(-1)[0], own.get(last)[1]];
      for (const x of own.keys()) if (x > first && x < last && !sub.includes(x)) own.delete(x);
      sub.forEach((x, k) => own.set(x, fit[k]));
      show(c, fittedCurve(curves[c], sub, fit, fps, scratch), first, last);
    });
  };
  const timesOf = (i) => (kept ? [...new Set(keyed[i].flatMap((ks) => ks.map((k) => Math.round(k.t * fps))))].sort((a, b) => a - b) : keyed[i]);
  const without = (i, f) => (kept ? keyed[i].map((ks) => ks.filter((k) => Math.round(k.t * fps) !== f)) : keyed[i].filter((x) => x !== f));
  // a change to some parts kept only while every frame stays within its limits
  const fits = () => { judged(); return worstAt.every((w) => w[0] <= 1); };
  const tried = (group, f, change) => {
    const was = group.map((i) => [keyed[i], new Set(aligned[i])]);
    group.forEach((i) => { change(i); refitNear(i, f); });
    if (fits()) return true;
    group.forEach((i, k) => { [keyed[i], aligned[i]] = was[k]; refitNear(i, f); });
    judged();
    return false;
  };
  parts.forEach(refit);
  const groups = tol.poses ? [parts] : parts.map((i) => [i]), inner = (group) => [...new Set(group.flatMap(timesOf))].sort((a, b) => a - b).slice(1, -1);

  // the fewest poses: with free handles each segment fits alone, so the fewest is found exactly (Salient Poses' search);
  // keyed per part, each part then gives up the keys it does not need
  if (!kept) { const frames = fewestPoses(n, segmentWorst); parts.forEach((i) => { keyed[i] = [...frames]; refit(i); }); }
  // (and should a joint fitted whole still stray, a key added where it strays furthest: on every part, or on the one
  // whose key there brings it back the most)
  if (!kept) while (!fits()) {
    const f = worstAt.reduce((w, x, g) => (x[0] > worstAt[w][0] ? g : w), 0), m = worstAt[f][1], open = (tol.poses ? parts : M.affects(m)).filter((i) => !keyed[i].includes(f));
    const chosen = tol.poses ? open : [open.reduce((a, j) => { const s = strayed(M.pose(valuesAt(f, j))[m], source[f][m], limits[f][m]); return s < a.s ? { j, s } : a; }, { j: open[0], s: Infinity }).j];
    for (const i of chosen) { keyed[i] = [...keyed[i], f].sort((a, b) => a - b); refit(i); }
  }
  // then each key taken out, in turn, where it is not needed (Blender's Decimate), and its handles aligned where that fits
  if (kept || !tol.poses) for (let again = true; again;) { again = false; for (const g of groups) for (const f of inner(g)) again = tried(g, f, (i) => (keyed[i] = without(i, f))) || again; }
  if (!kept) for (const g of groups) for (const f of inner(g)) tried(g, f, (i) => aligned[i].add(f));

  const fcurves = kept ? parts.flatMap((i) => keyed[i].map((keys, e) => ({ part: data.parts[i], index: e, keys })).filter((c) => c.keys.length))
    : L.types.flatMap((t, i) => channelsOf(i).map((c, e) => ({ part: data.parts[i], index: e, keys: fittedKeys(curves[c], keyed[i], keyed[i].map((f) => slopes[c].get(f)), fps) })));
  return { fps, parts: [...data.parts], values: [], fcurves, frames: n };

  // how far the worst frame between a and b strays with every curve fitted on that segment alone, free at its ends
  function segmentWorst(a, b) {
    const fit = curves.map((c) => { const seg = c.subarray(a, b + 1); return fittedCurve(seg, [0, b - a], fitSlopes(seg, [0, b - a], fps), fps); });
    let worst = 0;
    for (let f = a + 1; f < b && worst <= GIVE_UP; f++) { for (let c = 0; c < L.stride; c++) row[c] = fit[c][f - a]; worst = Math.max(worst, worstOf(f, row, [0, 0])[0]); }
    return worst;
  }
}

// the fewest frames from the first to the last, each step's worst within its limits (a shortest path); a step is not
// tried further once it strays GIVE_UP times past them
const GIVE_UP = 4;
function fewestPoses(n, worst) {
  if (n < 2) return [0];
  const most = new Int32Array(n).fill(n + 1), from = new Int32Array(n);
  most[0] = 1;
  for (let a = 0; a < n - 1; a++) {
    for (let b = a + 1; b < n; b++) {
      const w = b === a + 1 ? 0 : worst(a, b);
      if (w <= 1 && most[a] + 1 < most[b]) { most[b] = most[a] + 1; from[b] = a; }
      if (w > GIVE_UP) break;
    }
  }
  const frames = [n - 1];
  while (frames[0] > 0) frames.unshift(from[frames[0]]);
  return frames;
}
