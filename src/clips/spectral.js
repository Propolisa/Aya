// Clip data as its principal components over time (Fourier compression, as the cycles are kept, for clips that need not
// loop): each frame measured from the clip's mean pose (a turn as its rotation vector), the few directions it moves in
// found by PCA, and each direction's curve over time kept as the leading terms of its cosine series (a DCT: the Fourier
// series of the clip played forward then back, so its ends need not meet). Only the terms that carry its motion are kept.
// The directions are turned within the space they span until each moves as few parts as it can (varimax), so a component
// is local and smooth over its neighbours; parts it barely moves are left out of it, and it keeps only the rest.
// Edits reshape a component's curve by a few Bezier keys: its keys as fitted to the curve (`from`) and as moved (`keys`),
// the two Beziers' difference added over the curve, so its detail rides along and what was captured stays as it was.
import { z } from 'zod';
import { kindOf } from './channels.js';
import { qmul, qconj, qlog, qexp } from '../corpus/analysis.js';
import { differenceEdit, keysAt, offsetCurve } from './fcurve.js';

export const Spectral = z.object({
  frames: z.number().int().positive(),
  mean: z.array(z.number()).meta({ description: "Each part's mean (a turn's as a unit quaternion)" }),
  basis: z.array(z.union([z.array(z.number()), z.object({ parts: z.array(z.number().int()), v: z.array(z.number()) })]))
    .meta({ description: 'The principal directions (turns as rotation vectors from their mean): over every part, or over the parts listed, their values in turn' }),
  curves: z.array(z.array(z.number())).meta({ description: "Each direction's curve over time: its leading cosine terms" }),
  edits: z.array(differenceEdit({ component: z.number().int().min(0) })).default([]).meta({ description: "Components' curves reshaped, each by its Bezier moved from its fit, each resettable" }),
}).meta({ description: 'Frames kept as principal components over time, each a cosine series' });

// (the error left, root mean square over every frame and tangent value: radians, metres, eye widths or shape weights)
export const TOLERANCE = { body: 2e-3, face: 2e-3, shapes: 4e-3 }, MAX_COMPONENTS = 48, ROUND = 1e5;
// (the shares of the error budget a basis may spend leaving parts out, the smallest result kept)
const SPARING = [0, 0.3, 0.6];
const round = (v) => Math.round(v * ROUND) / ROUND;

// ---- a part's value against its mean, in the tangent space (a turn: the rotation vector from its mean)
export const tangentOf = (type, v, m) => (type.size === 4 ? qlog(qmul(qconj(m), v)) : v.map((x, e) => x - m[e]));
export const valueOf = (type, x, m) => (type.size === 4 ? qmul(m, qexp(x)) : x.map((d, e) => m[e] + d));
export function meanOf(type, rows) {
  const sum = rows[0].map(() => 0);
  for (const r of rows) { const s = type.size === 4 && r.reduce((a, x, e) => a + x * rows[0][e], 0) < 0 ? -1 : 1; r.forEach((x, e) => (sum[e] += s * x)); }
  if (type.size !== 4) return sum.map((x) => x / rows.length);
  const n = Math.hypot(...sum) || 1; return sum.map((x) => x / n);
}
export const layoutOf = (kind, parts) => {
  const types = parts.map((p) => kindOf(kind).typeOf(p)), at = [], tat = [];
  types.reduce((a, t, i) => ((at[i] = a), a + t.size), 0); types.reduce((a, t, i) => ((tat[i] = a), a + t.delta), 0);
  return { types, at, tat, stride: types.reduce((a, t) => a + t.size, 0), D: types.reduce((a, t) => a + t.delta, 0) };
};

// ---- the cosine series (orthonormal DCT-II) of a curve, and a curve from its leading terms
function cosines(x) {
  const n = x.length, out = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    // (cos((t + 1/2) θ) by its recurrence over t)
    const th = (Math.PI * j) / n, c2 = 2 * Math.cos(th);
    let prev = Math.cos(-th / 2), cur = Math.cos(th / 2), s = 0;
    for (let t = 0; t < n; t++) { s += x[t] * cur; const next = c2 * cur - prev; prev = cur; cur = next; }
    out[j] = s * Math.sqrt((j ? 2 : 1) / n);
  }
  return out;
}
function curveOf(terms, n) {
  const out = new Float64Array(n);
  terms.forEach((a, j) => {
    if (!a) return;
    const th = (Math.PI * j) / n, c2 = 2 * Math.cos(th), w = a * Math.sqrt((j ? 2 : 1) / n);
    let prev = Math.cos(-th / 2), cur = Math.cos(th / 2);
    for (let t = 0; t < n; t++) { out[t] += w * cur; const next = c2 * cur - prev; prev = cur; cur = next; }
  });
  return out;
}

// ---- the leading principal directions of X (n rows of D) by a randomized SVD (Halko 2011): its range found by a few
// passes from random directions, then the small problem solved exactly (Jacobi)
function principal(X, n, D, k) {
  let seed = 9; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  const l = Math.min(k + 8, n, D), times = (A, rows, cols, B, bcols) => {
    const out = Array.from({ length: bcols }, () => new Float64Array(rows));
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const a = A[r * cols + c]; if (a) for (let b = 0; b < bcols; b++) out[b][r] += a * B[b][c]; }
    return out;
  };
  const timesT = (A, rows, cols, Y) => Y.map((y) => { const out = new Float64Array(cols); for (let r = 0; r < rows; r++) { const v = y[r]; if (v) for (let c = 0; c < cols; c++) out[c] += A[r * cols + c] * v; } return out; });
  const orthonormal = (vs) => { const out = []; for (const v of vs) { const w = Float64Array.from(v); for (const u of out) { let p = 0; for (let i = 0; i < w.length; i++) p += w[i] * u[i]; for (let i = 0; i < w.length; i++) w[i] -= p * u[i]; } const len = Math.hypot(...w); if (len > 1e-12) out.push(w.map((x) => x / len)); } return out; };
  let Q = orthonormal(times(X, n, D, Array.from({ length: l }, () => Float64Array.from({ length: D }, rand)), l));
  // (a pass may find fewer directions than asked, where X spans fewer: each product is as many as it is given)
  for (let pass = 0; pass < 2; pass++) { const P = orthonormal(timesT(X, n, D, Q)); Q = orthonormal(times(X, n, D, P, P.length)); }
  // (B = Qᵀ X, its rows' Gram matrix B Bᵀ diagonalised: B's right singular vectors are Bᵀ u / s)
  const B = timesT(X, n, D, Q), m = B.length, G = Array.from({ length: m }, (_, a) => Array.from({ length: m }, (_, b) => B[a].reduce((s, x, i) => s + x * B[b][i], 0)));
  const { values, vectors } = jacobi(G);
  return values.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, k).filter(([v]) => v > 1e-18).map(([v, i]) => {
    const s = Math.sqrt(v), u = vectors.map((row) => row[i]), dir = new Float64Array(D);
    B.forEach((b, a) => { if (u[a]) for (let c = 0; c < D; c++) dir[c] += (b[c] * u[a]) / s; });
    return dir;
  });
}
// a symmetric matrix's eigenvalues and eigenvectors (as columns), by cyclic Jacobi rotations
function jacobi(S) {
  const n = S.length, A = S.map((r) => r.slice()), V = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => +(i === j)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i][j] ** 2;
    if (off < 1e-22) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(A[p][q]) < 1e-30) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const a = A[k][p], b = A[k][q]; A[k][p] = c * a - s * b; A[k][q] = s * a + c * b; }
      for (let k = 0; k < n; k++) { const a = A[p][k], b = A[q][k]; A[p][k] = c * a - s * b; A[q][k] = s * a + c * b; }
      for (let k = 0; k < n; k++) { const a = V[k][p], b = V[k][q]; V[k][p] = c * a - s * b; V[k][q] = s * a + c * b; }
    }
  }
  return { values: A.map((r, i) => r[i]), vectors: V };
}

// ---- the directions turned within the space they span to the varimax of their parts' shares (Kaiser 1958, by part): each
// moving as few parts as it can. The space is the same, so is what it leaves out, and they stay orthonormal.
function localized(dirs, L) {
  const m = dirs.length, D = L.D, P = L.types.length, partOf = new Int32Array(D);
  L.types.forEach((t, i) => partOf.fill(i, L.tat[i], L.tat[i] + t.delta));
  let R = Array.from({ length: m }, (_, i) => Array.from({ length: m }, (_, j) => +(i === j))), was = 0;
  const turned = (R) => R[0].map((_, k) => { const b = new Float64Array(D); for (let j = 0; j < m; j++) { const r = R[j][k]; if (r) for (let e = 0; e < D; e++) b[e] += r * dirs[j][e]; } return b; });
  for (let it = 0; it < 60 && m > 1; it++) {
    const B = turned(R), M = Array.from({ length: m }, () => new Float64Array(m));
    B.forEach((b, k) => {
      const s = new Float64Array(P); for (let e = 0; e < D; e++) s[partOf[e]] += b[e] * b[e];
      const mean = s.reduce((a, x) => a + x, 0) / P, g = b.map((x, e) => x * (s[partOf[e]] - mean));
      for (let j = 0; j < m; j++) { let a = 0; for (let e = 0; e < D; e++) a += dirs[j][e] * g[e]; M[j][k] = a; }
    });
    // (the nearest turn to M: M (MᵀM)^-1/2)
    const { values, vectors } = jacobi(Array.from(M[0], (_, a) => Array.from(M[0], (_, b) => M.reduce((s, row) => s + row[a] * row[b], 0))));
    const root = values.reduce((a, v) => a + Math.sqrt(Math.max(v, 0)), 0);
    const inv = vectors.map((row) => row.map((_, b) => values.reduce((s, v, c) => s + (v > 1e-24 ? (row[c] * vectors[b][c]) / Math.sqrt(v) : 0), 0)));
    R = M.map((row) => inv[0].map((_, b) => row.reduce((s, x, c) => s + x * inv[c][b], 0)));
    if (root - was < 1e-7 * root) break;
    was = root;
  }
  return turned(R);
}

// ---- Data kept as its components: its moving parts' frames (compressData's still parts stay in `rest`) as a Spectral,
// the fewest terms that leave at most the kind's tolerance; data with additive frames, or too short, stays as it is
export function encodeData(kind, data, tolerance = TOLERANCE[kind] ?? 2e-3) {
  if (data.spectral || data.delta || !data.values?.length) return data;
  const L = layoutOf(kind, data.parts), n = data.values.length / L.stride; if (n < 4) return data;
  const part = (f, i) => data.values.slice(f * L.stride + L.at[i], f * L.stride + L.at[i] + L.types[i].size);
  const mean = L.types.map((t, i) => meanOf(t, Array.from({ length: n }, (_, f) => part(f, i))));
  const X = new Float64Array(n * L.D);
  for (let f = 0; f < n; f++) L.types.forEach((t, i) => tangentOf(t, part(f, i), mean[i]).forEach((v, e) => (X[f * L.D + L.tat[i] + e] = v)));
  // (the components PCA keeps any term of, turned to be local; then their terms kept again)
  const pca = fitted(X, n, L, principal(X, n, L.D, Math.min(MAX_COMPONENTS, n, L.D))), first = keptAs(kind, data, L, n, mean, X, pca, tolerance, 0);
  const local = fitted(X, n, L, localized(first.keep.map((k) => pca.dirs[k]), L));
  const encodings = SPARING.map((share) => keptAs(kind, data, L, n, mean, X, local, tolerance, share).encoded).filter(Boolean);
  return encodings.reduce((a, b) => (JSON.stringify(b).length < JSON.stringify(a).length ? b : a));
}

// directions' curves over the frames (the strongest first), their cosine terms, and what they leave of each value
function fitted(X, n, L, directions) {
  const along = (d) => { const c = new Float64Array(n); for (let f = 0; f < n; f++) { let s = 0; for (let e = 0; e < L.D; e++) s += X[f * L.D + e] * d[e]; c[f] = s; } return c; };
  const energy = (c) => c.reduce((a, x) => a + x * x, 0);
  const sorted = directions.map((d) => ({ d, c: along(d) })).sort((a, b) => energy(b.c) - energy(a.c));
  const dirs = sorted.map((x) => x.d), curvesAt = sorted.map((x) => x.c), m = dirs.length, missed = new Float64Array(L.D);
  for (let f = 0; f < n; f++) for (let e = 0; e < L.D; e++) { let x = X[f * L.D + e]; for (let k = 0; k < m; k++) x -= curvesAt[k][f] * dirs[k][e]; missed[e] += x * x; }
  return { dirs, terms: curvesAt.map(cosines), missed };
}

// (each curve keeps its terms up to its last one over a threshold, the threshold the highest that leaves every part
// within the share of the tolerance not spared: root mean square over the clip. The cosines being orthonormal, a value's
// error over the clip is what the directions leave of it plus vᵀ R v, v its row of the directions and R the dropped
// terms' Gram matrix. Then each part's least components are left out of it while what they carried fits the share
// spared; checked by decoding, `encoded` null when that does not hold.)
function keptAs(kind, data, L, n, mean, X, { dirs, terms, missed }, tolerance, share) {
  const m = dirs.length, budget = (t) => n * t.delta * tolerance ** 2;
  const lengths = (th) => terms.map((c) => { let last = -1; c.forEach((x, j) => { if (x * x >= th) last = j; }); return last + 1; });
  const within = (th) => {
    const len = lengths(th), R = Array.from({ length: m }, () => new Float64Array(m));
    for (let a = 0; a < m; a++) for (let b = a; b < m; b++) { let r = 0; for (let j = Math.max(len[a], len[b]); j < n; j++) r += terms[a][j] * terms[b][j]; R[a][b] = R[b][a] = r; }
    return L.types.every((t, i) => {
      let err = 0;
      for (let e = L.tat[i]; e < L.tat[i] + t.delta; e++) { err += missed[e]; for (let a = 0; a < m; a++) { const va = dirs[a][e]; if (va) for (let b = 0; b < m; b++) err += va * R[a][b] * dirs[b][e]; } }
      return err <= (1 - share) * budget(t);
    });
  };
  let lo = 0, hi = Math.max(...terms.map((c) => Math.max(...c.map((x) => x * x)))) + 1;
  for (let it = 0; it < 40; it++) { const mid = Math.sqrt((lo || hi * 1e-12) * hi); if (within(mid)) lo = mid; else hi = mid; }
  const len = lengths(lo), keep = len.map((l, i) => i).filter((i) => len[i] > 0);
  // (a part left out of a component costs, over the clip, its values' size there squared times the kept curve's energy)
  const kept = keep.map((i) => terms[i].slice(0, len[i])), size = kept.map((c) => c.reduce((a, x) => a + x * x, 0));
  const out = keep.map(() => new Set(L.types.map((_, i) => i)));
  if (share) L.types.forEach((t, i) => {
    const cost = keep.map((k, a) => [a, size[a] * Array.from(dirs[k].subarray(L.tat[i], L.tat[i] + t.delta)).reduce((s, x) => s + x * x, 0)]).sort((a, b) => a[1] - b[1]);
    let spent = 0; for (const [a, c] of cost) { if (spent + c > share * budget(t)) break; spent += c; out[a].delete(i); }
  });
  const encode = () => {
    const basis = keep.map((k, a) => {
      const parts = [...out[a]].sort((x, y) => x - y);
      if (parts.length === L.types.length) return Array.from(dirs[k], round);
      return { parts, v: parts.flatMap((i) => Array.from(dirs[k].subarray(L.tat[i], L.tat[i] + L.types[i].delta), round)) };
    });
    const used = keep.map((k, a) => a).filter((a) => out[a].size);
    return { ...data, values: [], spectral: { frames: n, mean: mean.flat().map(round), basis: used.map((a) => basis[a]), curves: used.map((a) => Array.from(terms[keep[a]].slice(0, len[keep[a]]), round)), edits: [] } };
  };
  // (what the estimate misses, the components' curves being correlated, puts the parts it leaves over back in full)
  for (let pass = 0; share && pass < 4; pass++) {
    const far = over(kind, encode(), L, n, X, tolerance); if (!far.length) return { keep, encoded: encode() };
    for (const i of far) out.forEach((parts) => parts.add(i));
  }
  return { keep, encoded: share ? null : encode() };
}

// the parts of Data kept as components further than the tolerance from its frames (X, in the tangent space)
function over(kind, data, L, n, X, tolerance) {
  const err = new Float64Array(L.types.length), x = new Float64Array(L.D), dirs = directions(data, L), curves = componentCurves(data).map((c) => c.curve);
  for (let f = 0; f < n; f++) {
    x.fill(0); dirs.forEach((d, c) => along(d, curves[c][f], x));
    L.types.forEach((t, i) => { for (let e = L.tat[i]; e < L.tat[i] + t.delta; e++) err[i] += (x[e] - X[f * L.D + e]) ** 2; });
  }
  return L.types.map((t, i) => i).filter((i) => err[i] > n * L.types[i].delta * tolerance ** 2);
}

// each direction as its spans over the tangent values ([start, values]); and a weighted direction added to x
const spans = new WeakMap();
function directions(data, L) {
  const s = data.spectral; if (spans.has(s)) return spans.get(s);
  const out = s.basis.map((b) => {
    if (Array.isArray(b)) return [[0, Float64Array.from(b)]];
    let at = 0; return b.parts.map((i) => { const d = L.types[i].delta, span = [L.tat[i], Float64Array.from(b.v.slice(at, at + d))]; at += d; return span; });
  });
  spans.set(s, out);
  return out;
}
function along(d, w, x) { if (w) for (const [start, v] of d) for (let e = 0; e < v.length; e++) x[start + e] += w * v[e]; }

// a Bezier through keys at time t (fcurve.js), flat past its first and last key
export const bezierAt = keysAt;

// each component's curve over the frames as captured, made once per Spectral's terms
const bases = new WeakMap();
export const baseCurves = (data) => bases.get(data.spectral.curves) ?? bases.set(data.spectral.curves, data.spectral.curves.map((terms) => curveOf(terms, data.spectral.frames))).get(data.spectral.curves);
// each component's curve over the frames: as captured, the edits' offset over it, and the two added (made once per Data)
const curvesMade = new WeakMap();
export function componentCurves(data) {
  if (curvesMade.has(data)) return curvesMade.get(data);
  const s = data.spectral, n = s.frames;
  const out = baseCurves(data).map((base, i) => {
    const edit = s.edits.find((e) => e.component === i), offset = edit ? offsetCurve(edit, n, data.fps) : new Float64Array(n);
    return { base, offset, curve: base.map((v, f) => v + offset[f]) };
  });
  curvesMade.set(data, out);
  return out;
}

// Data kept as components with its edits folded into each component's cosine terms (its last terms that round to nothing left off)
export function foldedSpectral(data) {
  const s = data.spectral; if (!s.edits.length) return data;
  const curves = componentCurves(data).map((c, i) => {
    if (!s.edits.some((e) => e.component === i)) return s.curves[i];
    const terms = Array.from(cosines(c.curve), round);
    return terms.slice(0, terms.findLastIndex((x) => x) + 1);
  });
  return { ...data, spectral: { ...s, curves, edits: [] } };
}

// one frame's values (`stride` of them), its components weighted as given (each its curve at f by default)
export function valuesAt(kind, data, f, weights = null) {
  if (!data.spectral) { const stride = layoutOf(kind, data.parts).stride; return data.values.slice(f * stride, (f + 1) * stride); }
  const L = layoutOf(kind, data.parts), s = data.spectral, w = weights ?? componentCurves(data).map((c) => c.curve[f]), x = new Float64Array(L.D), out = new Float64Array(L.stride);
  directions(data, L).forEach((d, c) => along(d, w[c], x));
  L.types.forEach((t, i) => valueOf(t, Array.from(x.subarray(L.tat[i], L.tat[i] + t.delta)), s.mean.slice(L.at[i], L.at[i] + t.size)).forEach((v, e) => (out[L.at[i] + e] = v)));
  return out;
}

// ---- Data's frames as values, `stride` a frame, made once per Data (the edits applied)
const decodes = new WeakMap();
export function valuesOf(kind, data) {
  if (!data.spectral) return data.values;
  if (decodes.has(data)) return decodes.get(data);
  const L = layoutOf(kind, data.parts), s = data.spectral, n = s.frames, curves = componentCurves(data).map((c) => c.curve);
  const mean = L.types.map((t, i) => s.mean.slice(L.at[i], L.at[i] + t.size)), out = new Float32Array(n * L.stride), x = new Float64Array(L.D), dirs = directions(data, L);
  for (let f = 0; f < n; f++) {
    x.fill(0); dirs.forEach((d, c) => along(d, curves[c][f], x));
    L.types.forEach((t, i) => valueOf(t, Array.from(x.subarray(L.tat[i], L.tat[i] + t.delta)), mean[i]).forEach((v, e) => (out[f * L.stride + L.at[i] + e] = v)));
  }
  decodes.set(data, out);
  return out;
}
// how many frames Data holds
export const frameCount = (kind, data) => data.spectral?.frames ?? data.values.length / layoutOf(kind, data.parts).stride;
