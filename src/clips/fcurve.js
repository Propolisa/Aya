// Bezier keys over time, as Blender's F-curves keep them. A key is { t, v, l, r, interp }: its time (s), its value, its
// handles as [s, value] from it, and how the curve goes on to the next key (constant, linear or bezier). A key with no
// handle takes Blender's auto clamped one from its neighbours. Past its first and last key a curve holds still.
// Keys also reshape captured curves (components, samples) as a Bezier difference: the keys as fitted and as moved.
import { z } from 'zod';

export const INTERPOLATIONS = ['constant', 'linear', 'bezier'];
const Handle = z.tuple([z.number(), z.number()]);
export const Key = z.object({
  t: z.number().meta({ description: 'Its time (s)' }),
  v: z.number().meta({ description: 'The offset there' }),
  l: Handle.default([0, 0]).meta({ description: 'Its left handle: [s, offset] from it' }),
  r: Handle.default([0, 0]).meta({ description: 'Its right handle: [s, offset] from it' }),
});
export const FKey = z.object({
  t: z.number().meta({ description: 'Its time (s)' }),
  v: z.number().meta({ description: 'Its value' }),
  l: Handle.optional().meta({ description: "Its left handle: [s, value] from it; Blender's auto clamped when left out" }),
  r: Handle.optional().meta({ description: "Its right handle: [s, value] from it; Blender's auto clamped when left out" }),
  interp: z.enum(INTERPOLATIONS).default('bezier').meta({ description: 'How the curve goes on to the next key' }),
  handles: z.enum(['free', 'aligned', 'vector']).optional().meta({ description: "Its handles' type as Blender's; auto clamped when left out" }),
});
export const FCurve = z.object({
  part: z.string().meta({ description: 'The part it moves (body: root or a bone)' }),
  index: z.number().int().min(0).meta({ description: "Which of the part's values: a turn's w, x, y, z or a place's x, y, z" }),
  keys: z.array(FKey).meta({ description: 'Its keys, by time' }),
}).meta({ description: 'One value of a part over time, as a Blender F-curve' });
// a curve's reshaping by its Bezier keys moved from their fit, the difference added over it
export const differenceEdit = (id) => z.object({
  ...id,
  from: z.array(Key).default([]).meta({ description: 'Its keys as fitted to the curve' }),
  keys: z.array(Key).meta({ description: 'Its keys as moved' }),
});

// ---- auto clamped handles (Blender's BKE_nurb_handle_calc for F-curves): the slope the mean of the two neighbouring
// secants, flat at the ends and at a turning point, and never reaching past a neighbour's value
const AUTO = 2 / 5.1228;
const handles = new WeakMap();
export function handled(keys) {
  if (keys.every((k) => k.l && k.r)) return keys;
  if (handles.has(keys)) return handles.get(keys);
  const out = keys.map((k, i) => {
    if (k.l && k.r) return k;
    const a = keys[i - 1], b = keys[i + 1], da = a ? k.t - a.t : 0, db = b ? b.t - k.t : 0;
    let s = 0;
    if (a && b && (a.v - k.v) * (b.v - k.v) < 0) {
      s = ((k.v - a.v) / da + (b.v - k.v) / db) / 2;
      s = Math.sign(s) * Math.min(Math.abs(s), Math.abs(k.v - a.v) / (AUTO * da), Math.abs(b.v - k.v) / (AUTO * db));
    }
    return { ...k, l: k.l ?? [-AUTO * da, -AUTO * da * s], r: k.r ?? [AUTO * db, AUTO * db * s] };
  });
  handles.set(keys, out);
  return out;
}

// a segment's Bezier points, its handles shortened together where they would cross (as Blender corrects them)
function bezierOf(a, b) {
  const reach = a.r[0] - b.l[0], k = reach > b.t - a.t ? (b.t - a.t) / reach : 1;
  return [[a.t, a.v], [a.t + a.r[0] * k, a.v + a.r[1] * k], [b.t + b.l[0] * k, b.v + b.l[1] * k], [b.t, b.v]];
}
const cubic = (P, e, u) => (1 - u) ** 3 * P[0][e] + 3 * (1 - u) ** 2 * u * P[1][e] + 3 * (1 - u) * u * u * P[2][e] + u ** 3 * P[3][e];
// (where a segment reaches time t: Newton's steps on its time curve, kept within a bisection's bracket)
function paramAt(P, t) {
  const x0 = P[0][0], c = 3 * (P[1][0] - x0), b = 3 * (P[2][0] - 2 * P[1][0] + x0), a = P[3][0] - x0 + 3 * (P[1][0] - P[2][0]);
  let lo = 0, hi = 1, u = Math.min(1, Math.max(0, (t - x0) / (P[3][0] - x0 || 1)));
  for (let it = 0; it < 60 && hi - lo > 1e-12; it++) {
    const x = ((a * u + b) * u + c) * u + x0 - t;
    if (Math.abs(x) < 1e-13) return u;
    if (x < 0) lo = u; else hi = u;
    const step = u - x / ((3 * a * u + 2 * b) * u + c);
    u = step > lo && step < hi ? step : (lo + hi) / 2;
  }
  return u;
}
function segmentAt(a, b, t) {
  if (a.interp === 'constant') return a.v;
  if (a.interp === 'linear') return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
  const P = bezierOf(a, b);
  return cubic(P, 1, paramAt(P, t));
}

// the curve through keys at time t
export function keysAt(keys, t) {
  if (!keys.length) return 0;
  const ks = handled(keys), last = ks[ks.length - 1];
  if (t <= ks[0].t) return ks[0].v;
  if (t >= last.t) return last.v;
  const k = ks.findIndex((x) => x.t > t);
  return segmentAt(ks[k - 1], ks[k], t);
}

// ---- editing keys
const minus = (p, q) => [p[0] - q[0], p[1] - q[1]];
const lerp = (p, q, u) => [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u];
export const nearKey = (keys, t, fps) => keys.findIndex((k) => Math.abs(k.t - t) < 0.5 / fps);
const sorted = (keys) => [...keys].sort((a, b) => a.t - b.t);

// keys with one added at t, the curve as it was: a segment split (de Casteljau), or a flat key past the ends; the keys
// beside it keep the handles they had
export function splitAt(keys, t) {
  const own = sorted(keys), s = handled(own), k = s.findIndex((x) => x.t > t);
  if (!s.length) return keys;
  if (k === 0) { const b = s[0], d = (b.t - t) / 3; return [{ t, v: b.v, l: [0, 0], r: [d, 0], interp: 'bezier' }, { ...b, l: [-d, 0] }, ...own.slice(1)]; }
  if (k < 0) { const a = s.at(-1), d = (t - a.t) / 3; return [...own.slice(0, -1), { ...a, r: [d, 0] }, { t, v: a.v, l: [-d, 0], r: [0, 0], interp: 'bezier' }]; }
  const a = s[k - 1], b = s[k], around = (ka, key, kb) => [...own.slice(0, k - 1), ka, key, kb, ...own.slice(k + 1)];
  if (a.interp === 'constant' || a.interp === 'linear') return around(a, { t, v: segmentAt(a, b, t), l: [0, 0], r: [0, 0], interp: a.interp }, b);
  const P = bezierOf(a, b), u = paramAt(P, t), p01 = lerp(P[0], P[1], u), p12 = lerp(P[1], P[2], u), p23 = lerp(P[2], P[3], u);
  const p012 = lerp(p01, p12, u), p123 = lerp(p12, p23, u), m = lerp(p012, p123, u);
  return around({ ...a, r: minus(p01, P[0]) }, { t, v: m[1], l: minus(p012, m), r: minus(p123, m), ...(a.interp && { interp: a.interp }) }, { ...b, l: minus(p23, P[3]) });
}
// keys with a key at each of the times given where there is none yet
export const keyedAt = (keys, times, fps) => times.reduce((ks, t) => (nearKey(ks, t, fps) < 0 ? splitAt(ks, t) : ks), keys);

// ---- a warp: an edit's change over frames, carried beside a curve's keys while the edit is held (cheap to add to and
// to play) and folded into them once it is let go (settled). { f0, v: change at each frame from f0, at: times to key }
export function warpAt(w, f) {
  if (!w) return 0;
  const x = f - w.f0, j = Math.floor(x); if (j < 0 || j >= w.v.length) return 0;
  return j + 1 < w.v.length ? w.v[j] + (w.v[j + 1] - w.v[j]) * (x - j) : w.v[j];
}
export function warpAdded(w, f0, v, at = []) {
  if (!w) return { f0, v: Float64Array.from(v), at };
  const a = Math.min(w.f0, f0), out = new Float64Array(Math.max(w.f0 + w.v.length, f0 + v.length) - a);
  w.v.forEach((x, j) => (out[w.f0 - a + j] += x)); v.forEach((x, j) => (out[f0 - a + j] += x));
  return { f0: a, v: out, at: [...new Set([...w.at, ...at])] };
}
// an edit's change over a window [t0, t1] (shift(t), none at the ends) as a warp of the frames it reaches up to `end`
export function warpOf(shift, { window: [t0, t1], at = [] }, fps, end) {
  const f0 = Math.max(0, Math.ceil(t0 * fps - 1e-6)), f1 = Math.floor(Math.min(t1, end) * fps + 1e-6);
  return f1 < f0 ? null : { f0, v: Float64Array.from({ length: f1 - f0 + 1 }, (_, k) => shift((f0 + k) / fps)), at };
}

// a change sampled at frames, smoothed through the leading terms of its cosine series (a DCT, so its ends need not meet):
// terms added until it is within `within` of the samples everywhere
function smoothed(samples, within) {
  const n = samples.length, out = new Float64Array(n), basis = (k, j) => Math.cos((Math.PI * k * (j + 0.5)) / n);
  for (let k = 0; k < n; k++) {
    if (k && samples.every((v, j) => Math.abs(v - out[j]) <= within)) break;
    const c = (samples.reduce((a, v, j) => a + v * basis(k, j), 0) * (k ? 2 : 1)) / n;
    for (let j = 0; j < n; j++) out[j] += c * basis(k, j);
  }
  return out;
}
// keys with a warp folded in, keyed sparsely: the warp smoothed, keys added at its `at`, the keys it reaches moved by it
// and their handles by its slope (a handle left to Blender's auto keeps following its neighbours), then a key added where
// the curve strays furthest from the warped one until none strays more than `within`, its slope fitted by least squares
// over the frames to its neighbours (fitSlopes, as key reduction fits). Keys beyond the keys either side of it stay.
export function rekeyed(keys, warp, fps, within) {
  const f0 = warp.f0, f1 = f0 + warp.v.length - 1;
  const w = { ...warp, v: smoothed(warp.v, within / 2) }, slopeAt = (t) => (warpAt(w, t * fps + 0.5) - warpAt(w, t * fps - 0.5)) * fps;
  const reached = (t) => t * fps > f0 - 1 + 1e-6 && t * fps < f1 + 1 - 1e-6, turned = (h, k) => h && [h[0], h[1] + h[0] * k];
  const base = sorted(keyedAt(keys, warp.at.filter(reached), fps)), was = (t) => keysAt(base, t);
  let out = base.map((k) => (reached(k.t) ? { ...k, v: k.v + warpAt(w, k.t * fps), ...(k.l && { l: turned(k.l, slopeAt(k.t)) }), ...(k.r && { r: turned(k.r, slopeAt(k.t)) }) } : k));
  // (the frames the curve can change over: from the key before the warp to the key after it)
  const from = Math.round((base.filter((k) => k.t * fps <= f0).at(-1)?.t ?? f0 / fps) * fps), to = Math.round((base.find((k) => k.t * fps >= f1)?.t ?? f1 / fps) * fps);
  const want = Float64Array.from({ length: to - from + 1 }, (_, j) => was((from + j) / fps) + warpAt(w, from + j));
  for (let added = 0; added <= to - from; added++) {
    let worst = -1, far = within;
    for (let f = from; f <= to; f++) { const d = Math.abs(keysAt(out, f / fps) - want[f - from]); if (d > far) { far = d; worst = f; } }
    if (worst < 0) break;
    const a = Math.max(from, Math.round((out.filter((k) => k.t * fps < worst - 0.5).at(-1)?.t ?? from / fps) * fps)), b = Math.min(to, Math.round((out.find((k) => k.t * fps > worst + 0.5)?.t ?? to / fps) * fps));
    const at = (f) => want[Math.min(to, Math.max(from, f)) - from];
    const slope = a < worst && worst < b ? fitSlopes(want.subarray(a - from, b - from + 1), [0, worst - a, b - a], fps, (x) => x === worst - a)[1][0] : ((at(worst + 1) - at(worst - 1)) * fps) / 2;
    out = keyMoved(out, worst / fps, { v: want[worst - from], slope }, fps);
  }
  // (then each key added taken out again where the curve stays within without it, as key reduction decimates)
  const fits = (ks) => { for (let f = from; f <= to; f++) if (Math.abs(keysAt(ks, f / fps) - want[f - from]) > within) return false; return true; };
  for (const k of out.filter((x) => !base.some((y) => Math.abs(y.t - x.t) < 0.5 / fps))) { const fewer = out.filter((x) => x !== k); if (fits(fewer)) out = fewer; }
  return out;
}
// edits with their warps folded into their keys (rekeyed), each within `limit(edit)`, a Bezier difference's fit keyed
// at the same times
export const settled = (edits, fps, limit) => edits.map(({ warp, ...e }) => {
  if (!warp) return e;
  const keys = rekeyed(e.keys, warp, fps, limit(e));
  return { ...e, keys, ...(e.from && { from: keyedAt(e.from, keys.map((k) => k.t), fps) }) };
});
// keys with the one at t (added where there is none) moved to value v, or given slope s (per s)
export function keyMoved(keys, t, { v, slope }, fps) {
  const ks = keyedAt(keys, [t], fps), i = nearKey(ks, t, fps), h = handled(ks)[i], key = { ...ks[i] };
  if (v != null) key.v = v;
  if (slope != null) { key.l = [h.l[0], h.l[0] * slope]; key.r = [h.r[0], h.r[0] * slope]; }
  return ks.map((k, j) => (j === i ? key : k));
}
// keys without the one at t (`ends`: its first and last kept)
export const keyRemoved = (keys, t, fps, ends = false) => sorted(keys).filter((k, i, ks) => (ends && (i === 0 || i === ks.length - 1)) || Math.abs(k.t - t) >= 0.5 / fps);

// ---- a captured curve's keys fitted to its broad shape: its ends, then a key where the Bezier is furthest from it until
// it is within FIT of the curve's range; each key's handles a third of the way to its neighbours along its slope there
const FIT = 0.1, KEYS_A_SECOND = 4;
const fits = new WeakMap();
export function fitKeys(curve, fps) {
  if (fits.has(curve)) return fits.get(curve);
  const n = curve.length, range = Math.max(...curve) - Math.min(...curve) || 1e-9, most = Math.max(2, Math.ceil((n / fps) * KEYS_A_SECOND));
  const slope = (f) => { const a = Math.max(0, f - 2), b = Math.min(n - 1, f + 2); return ((curve[b] - curve[a]) / (b - a || 1)) * fps; };
  const frames = [0, n - 1];
  // (a segment between keys at thirds is a cubic Hermite in time: no search needed)
  const at = (f) => {
    const k = frames.findIndex((x) => x >= f); if (frames[k] === f) return curve[f];
    const a = frames[k - 1], b = frames[k], h = (b - a) / fps, u = (f - a) / (b - a), u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * curve[a] + (u3 - 2 * u2 + u) * h * slope(a) + (-2 * u3 + 3 * u2) * curve[b] + (u3 - u2) * h * slope(b);
  };
  while (frames.length < most) {
    let worst = -1, far = FIT * range;
    for (let f = 0; f < n; f++) { const d = Math.abs(at(f) - curve[f]); if (d > far) { far = d; worst = f; } }
    if (worst < 0) break;
    frames.splice(frames.findIndex((x) => x > worst), 0, worst);
  }
  const keys = frames.map((f, i) => {
    const s = slope(f), back = i ? (f - frames[i - 1]) / fps / 3 : 0, ahead = i < frames.length - 1 ? (frames[i + 1] - f) / fps / 3 : 0;
    return { t: f / fps, v: curve[f], l: [-back, -back * s], r: [ahead, ahead * s] };
  });
  fits.set(curve, keys);
  return keys;
}

// ---- keys fitted to sampled values by least squares (as Schneider's curve fitting, Graphics Gems): a key at each frame
// given, holding its sample, its handles a third of the way to its neighbours. A segment's handles at thirds in time make
// it a cubic Hermite, so its two slopes solve by least squares over the frames between: free at each key (broken, as at
// an impact), or one slope where `aligned(frame)`, each held lightly to the samples' own slope so a key with no frames
// beside it stays put. Unknowns in order (r0, l1, r1, l2, ...) are tridiagonal.
const HOLD = 1e-6, ALIGN = 1e6;
export function fitSlopes(samples, frames, fps, aligned = () => false) {
  const m = frames.length, N = Math.max(0, 2 * m - 2), lo = new Float64Array(N), mid = new Float64Array(N), hi = new Float64Array(N), rhs = new Float64Array(N), n = samples.length;
  const add = (i, j, w) => { if (i === j) mid[i] += w; else if (j === i + 1) { hi[i] += w; lo[j] += w; } };
  // (slot of key k's left and right slope)
  const left = (k) => 2 * k - 1, right = (k) => 2 * k;
  const slopeAt = (f) => { const a = Math.max(0, f - 1), b = Math.min(n - 1, f + 1); return b > a ? ((samples[b] - samples[a]) / (b - a)) * fps : 0; };
  for (let k = 0; k + 1 < m; k++) {
    const a = frames[k], b = frames[k + 1], h = (b - a) / fps, i = right(k), j = left(k + 1), held = HOLD * h * h;
    add(i, i, held); add(j, j, held); rhs[i] += held * slopeAt(a); rhs[j] += held * slopeAt(b);
    for (let f = a + 1; f < b; f++) {
      const u = (f - a) / (b - a), u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
      const p = h10 * h, q = h11 * h, r = samples[f] - h00 * samples[a] - h01 * samples[b];
      add(i, i, p * p); add(i, j, p * q); add(j, j, q * q); rhs[i] += p * r; rhs[j] += q * r;
    }
    if (k > 0 && aligned(a)) { const w = ALIGN * h * h, l = left(k); mid[l] += w; mid[i] += w; hi[l] -= w; lo[i] -= w; }
  }
  for (let k = 1; k < N; k++) { const w = lo[k] / mid[k - 1]; mid[k] -= w * hi[k - 1]; rhs[k] -= w * rhs[k - 1]; }
  const x = new Float64Array(N);
  for (let k = N - 1; k >= 0; k--) x[k] = (rhs[k] - (k + 1 < N ? hi[k] * x[k + 1] : 0)) / mid[k];
  // (each key's [left, right] slope)
  return frames.map((_, k) => [x[left(k)] ?? x[right(k)] ?? 0, x[right(k)] ?? x[left(k)] ?? 0]);
}
// the curve through keys at `frames` holding the samples there with slopes `slopes`, at every frame, into `out`
export function fittedCurve(samples, frames, slopes, fps, out = new Float64Array(samples.length)) {
  for (let k = 0; k + 1 < frames.length; k++) {
    const a = frames[k], b = frames[k + 1], h = (b - a) / fps;
    for (let f = a; f < b; f++) { const u = (f - a) / (b - a), u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2; out[f] = h00 * samples[a] + h10 * h * slopes[k][1] + h01 * samples[b] + h11 * h * slopes[k + 1][0]; }
  }
  out.fill(samples[frames[0]], 0, frames[0]);
  out.fill(samples[frames.at(-1)], frames.at(-1));
  return out;
}
// the keys of that curve, as F-curve keys: handles aligned where its slopes meet, else free
const BROKEN = 1e-3;
export const fittedKeys = (samples, frames, slopes, fps) => frames.map((f, k) => {
  const back = k ? (f - frames[k - 1]) / fps / 3 : 0, ahead = k + 1 < frames.length ? (frames[k + 1] - f) / fps / 3 : 0, [sl, sr] = slopes[k];
  const aligned = Math.abs(sl - sr) <= BROKEN * Math.max(1e-6, Math.abs(sl), Math.abs(sr));
  return { t: f / fps, v: samples[f], l: [-back, -back * sl], r: [ahead, ahead * sr], interp: 'bezier', handles: aligned || !back || !ahead ? 'aligned' : 'free' };
});

// a Bezier difference's offset at each of n frames
export const offsetCurve = ({ from = [], keys, warp }, n, fps) => Float64Array.from({ length: n }, (_, f) => keysAt(keys, f / fps) - keysAt(from, f / fps) + warpAt(warp, f));
// keys' value at each of n frames, sampled once per keys (an edit leaves the curves it does not touch as they were)
const sampled = new WeakMap();
export function sampledKeys(keys, n, fps) {
  const was = sampled.get(keys); if (was?.n === n && was.fps === fps) return was.curve;
  const curve = Float64Array.from({ length: n }, (_, f) => keysAt(keys, f / fps)); sampled.set(keys, { n, fps, curve });
  return curve;
}
// a curve's keys with its warp, sampled at n frames (cached by the curve)
const warpedSamples = new WeakMap();
export function curveSamples(c, n, fps) {
  if (!c.warp) return sampledKeys(c.keys, n, fps);
  const was = warpedSamples.get(c); if (was?.n === n && was.fps === fps) return was.curve;
  const curve = Float64Array.from(sampledKeys(c.keys, n, fps), (v, f) => v + warpAt(c.warp, f)); warpedSamples.set(c, { n, fps, curve });
  return curve;
}
// keys' value at frame f: its sampled value when they were sampled, else the curve there
export function keysAtFrame(keys, f, fps) {
  const was = sampled.get(keys);
  return was?.fps === fps && Number.isInteger(f) && f < was.n ? was.curve[f] : keysAt(keys, f / fps);
}
// a curve's value at frame f, its warp added
export const curveAtFrame = (c, f, fps) => keysAtFrame(c.keys, f, fps) + warpAt(c.warp, f);
// a curve's value at time t, its warp added (none, 0)
export const curveAt = (c, t, fps) => (c ? keysAt(c.keys, t) + warpAt(c.warp, t * fps) : 0);
