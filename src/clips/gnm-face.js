// GNM's expressions made light (public/models/gnm-expressions.bin, scripts/gnm-light.mjs): their main components, laid
// on the canonical face. A face plays as its components: a GNM expression's by its mix, MediaPipe's points' solved for
// (least squares, held near rest), and moves any GNM vertex by them, so GNM's head moves whole, under the chin too,
// whichever face drives it.
import { FACE_POINTS } from './face-cage.js';

let data = null, loading = null;
export const gnmExpressions = () => data;
export function loadGnmExpressions(url = `${globalThis.location?.origin ?? ''}/models/gnm-expressions.bin`, read = (u) => fetch(u).then((r) => r.arrayBuffer())) {
  return (loading ??= read(url).then((buffer) => (data = expressionsOf(buffer))));
}
// (the head's vertex count and the components kept: their mix, scales and the components, xyz per vertex)
export function expressionsOf(buffer, E = 383, K = 96) {
  const mix = new Float32Array(buffer, 0, E * K), scales = new Float32Array(buffer, 4 * E * K, K), comps = new Int8Array(buffer, 4 * E * K + 4 * K);
  return { E, K, N: comps.length / K, mix, scales, comps };
}

// a GNM expression (383 values) as its components
export function componentsOf({ E, K, mix }, expression, out = new Float32Array(K)) {
  out.fill(0);
  for (let e = 0; e < E; e++) { const v = expression[e]; if (v) for (let j = 0; j < K; j++) out[j] += v * mix[e * K + j]; }
  return out;
}
// (the last moves of each set of vertices kept, as several parts of a frame ask for the same)
const lastMoves = new WeakMap();
// the moves (canonical, eye widths, xyz each) of GNM's vertices `verts` for components
export function movesOf(data, c, verts, out = new Float32Array(verts.length * 3)) {
  const last = lastMoves.get(verts);
  if (last && last.c.every((v, j) => v === c[j])) { out.set(last.out); return out; }
  sumMoves(data, c, verts, out); lastMoves.set(verts, { c: Float32Array.from(c), out: out.slice() });
  return out;
}
function sumMoves({ K, N, scales, comps }, c, verts, out) {
  out.fill(0);
  for (let j = 0; j < K; j++) {
    const w = c[j] * scales[j]; if (!w) continue;
    const row = j * N;
    for (let i = 0; i < verts.length; i++) { const v = row + 3 * verts[i]; out[3 * i] += w * comps[v]; out[3 * i + 1] += w * comps[v + 1]; out[3 * i + 2] += w * comps[v + 2]; }
  }
  return out;
}

// GNM's lips' edges mid mouth, upper and lower: its lip contact vertices there
const LIP_EDGES = [[10755, 10708, 12282, 4580, 4627], [10774, 10705, 12280, 4577, 4646]];
// how far apart the lips' edges are mid mouth in an expression, in eye widths
const apartOf = (x, e) => { const m = movesOf(x, componentsOf(x, e), LIP_EDGES.flat()), n = LIP_EDGES[0].length; let a = 0; for (let i = 0; i < n; i++) a += m[3 * i + 1] - m[3 * (n + i) + 1]; return a / n; };
// lips this much (about a millimetre) past their closest in a take have parted
const PARTED = 0.03;
// A take's still frames (its expressions): those before the lips first part and after they last close, the performer
// idle before and after speaking; all of them when the lips never part
export function stillOf(expressions, x = data) {
  if (!x) return expressions.map(() => true);
  const apart = expressions.map((e) => apartOf(x, e)), shut = Math.min(...apart), parted = apart.map((a) => a > shut + PARTED), first = parted.indexOf(true), last = parted.lastIndexOf(true);
  return parted.map((_, k) => first < 0 || k < first || k > last);
}

// A performer's face at rest: the expression they hold most with their lips together (the mode of a take's, by mean shift
// from its middle), each frame weighed by how far its skin is from that (GNM's components being orthogonal, their sizes
// on the skin add up)
export function restOf(all, x = data) {
  // (at rest the lips meet: only the quarter of the expressions with GNM's lips' edges least apart)
  const apart = x && all.map((e) => apartOf(x, e)), most = apart && apart.slice().sort((a, b) => a - b)[Math.floor(apart.length / 4)];
  const expressions = apart ? all.filter((_, k) => apart[k] <= most) : all;
  const E = expressions[0].length, sizes = x && Float32Array.from({ length: x.K }, (_, j) => { let s = 0; for (let i = 0; i < x.N; i++) s += x.comps[j * x.N + i] ** 2; return x.scales[j] * Math.sqrt(s); });
  const points = expressions.map((e) => (x ? Array.from(componentsOf(x, e), (c, j) => c * sizes[j]) : Array.from(e)));
  const far = (p, m) => Math.hypot(...p.map((v, j) => v - m[j])), median = (vs) => vs.slice().sort((a, b) => a - b)[vs.length >> 1];
  let m = points[0].map((_, j) => median(points.map((p) => p[j]))), w = points.map(() => 1);
  const spread = median(points.map((p) => far(p, m)));
  for (let it = 0; it < 20; it++) { w = points.map((p) => Math.exp(-0.5 * (far(p, m) / spread) ** 2)); const sum = w.reduce((a, v) => a + v, 0); m = m.map((_, j) => points.reduce((a, p, k) => a + w[k] * p[j], 0) / sum); }
  const sum = w.reduce((a, v) => a + v, 0);
  return Float32Array.from({ length: E }, (_, i) => expressions.reduce((a, e, k) => a + w[k] * e[i], 0) / sum);
}

// GLR's landmarks on each eye's lid edges, upper and lower, its corners, and mid the upper lids (the eyes' span)
const LID_EDGES = [[[170, 179], [171, 178], [172, 177], [183, 180]], [[541, 550], [542, 549], [543, 548], [554, 551]]], LID_CORNERS = [[168, 175], [539, 546]], EYES = [171, 542];
// how far open each eye is seen (a GNM sample), then how far each lower lid hangs below its eye's corners: across the line
// of the eyes, over their span
export function openingsOf({ face: { image }, size: [w, h] = [1280, 720] }) {
  const from = (a, b) => [(image[b][0] - image[a][0]) * w, (image[b][1] - image[a][1]) * h], [x, y] = from(...EYES), span = x * x + y * y;
  const below = (a, b) => { const g = from(a, b); return (g[1] * x - g[0] * y) / span; }, mean = (vs) => vs.reduce((a, v) => a + v, 0) / vs.length;
  return [...LID_EDGES.map((pairs) => mean(pairs.map(([u, l]) => below(u, l)))), ...LID_EDGES.map((pairs, e) => mean(pairs.flatMap(([, l]) => LID_CORNERS[e].map((c) => below(c, l)))))];
}
// how shut each eye is, 0 as at the performer's rest to 1, down to -1 wider, then how much further its lower lid has risen
// than a blink's does (BLINK of the shutting), of the eye's opening: none within STILL of rest, which a resting eye drifts
const STILL = 0.05;
export const BLINK = 0.19;
export function shutOf(seen, rest) {
  const past = (s) => Math.max(-1, Math.min(1, (Math.sign(s) * Math.max(0, Math.abs(s) - STILL)) / (1 - STILL)));
  const raw = [0, 1].map((e) => 1 - seen[e] / rest[e]), shut = raw.map(past);
  return [...shut, ...shut.map((s, e) => (s ? (s / raw[e]) * ((rest[2 + e] - seen[2 + e]) / rest[e] - BLINK * raw[e]) : 0))];
}

// The solve of MediaPipe's points (offsets, canonical, eye widths) for components: GNM's vertices under MediaPipe's face
// points (`under`: one per point, its irises left out), held near rest by `hold` of the mean of A'A's diagonal
export function solverOf(x, under, hold = 0.001) {
  const { K, N, scales, comps } = x, rows = under.length * 3, A = new Float64Array(rows * K);
  for (let j = 0; j < K; j++) for (let i = 0; i < under.length; i++) for (let c = 0; c < 3; c++) A[(3 * i + c) * K + j] = scales[j] * comps[j * N + 3 * under[i] + c];
  const M = new Float64Array(K * K);
  for (let r = 0; r < rows; r++) for (let a = 0; a < K; a++) { const ra = A[r * K + a]; if (ra) for (let b = a; b < K; b++) M[a * K + b] += ra * A[r * K + b]; }
  let trace = 0; for (let a = 0; a < K; a++) { trace += M[a * K + a]; for (let b = 0; b < a; b++) M[a * K + b] = M[b * K + a]; }
  for (let a = 0; a < K; a++) M[a * K + a] += (hold * trace) / K;
  // (Cholesky, then each row of A' solved through it: the solve as one K x rows matrix)
  const L = new Float64Array(K * K);
  for (let i = 0; i < K; i++) for (let j = 0; j <= i; j++) {
    let s = M[i * K + j]; for (let k = 0; k < j; k++) s -= L[i * K + k] * L[j * K + k];
    L[i * K + j] = i === j ? Math.sqrt(s) : s / L[j * K + j];
  }
  const P = new Float32Array(K * rows), y = new Float64Array(K);
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < K; i++) { let s = A[r * K + i]; for (let k = 0; k < i; k++) s -= L[i * K + k] * y[k]; y[i] = s / L[i * K + i]; }
    for (let i = K - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < K; k++) s -= L[k * K + i] * y[k]; y[i] = s / L[i * K + i]; }
    for (let i = 0; i < K; i++) P[i * rows + r] = y[i];
  }
  return (offsets, out = new Float32Array(K)) => {
    for (let i = 0; i < K; i++) { let s = 0; const row = i * rows; for (let p = 0; p < under.length; p++) { const o = 3 * p; s += P[row + o] * offsets[o] + P[row + o + 1] * offsets[o + 1] + P[row + o + 2] * offsets[o + 2]; } out[i] = s; }
    return out;
  };
}
// (MediaPipe's face points, its irises left out)
export const SOLVED = FACE_POINTS - 10;

// A played face as GNM's components: a GNM face's ({ expression }) by its mix, MediaPipe's points (offsets) solved for on
// the head; null before the expressions are loaded
const solvers = new WeakMap();
export function playedComponents(face, head, out, gain = 1) {
  if (!face) return null;
  if (!data) { loadGnmExpressions(); return null; }
  const scaled = (c, by) => { for (let j = 0; j < c.length; j++) c[j] *= by; return c; };
  if (face.expression) return scaled(componentsOf(data, face.expression, out), intensityOf(face.expression, gain));
  return scaled(solverFor(head)(face, out), gain);
}
// (how much an expression from rest is scaled to play `gain` times as strong: as performed up to 1, the face made
// being one a face can make; past it, what it adds eases toward HEADROOM more than performed, in GNM's expression space)
const HEADROOM = 2;
export function intensityOf(expression, gain) {
  const n = Math.hypot(...expression);
  if (!n || gain <= 1) return gain;
  return (n + HEADROOM * Math.tanh(((gain - 1) * n) / HEADROOM)) / n;
}
function solverFor(head) {
  if (!solvers.has(head)) solvers.set(head, solverOf(data, Int32Array.from({ length: SOLVED }, (_, i) => head.vertices[head.from[i]])));
  return solvers.get(head);
}
// A played face as MediaPipe's points (offsets): its own, else GNM's moves under them (head: GNM's mesh type)
const unders = new WeakMap();
export function pointsOfFace(face, components, head, out) {
  if (!face || face.length) return face ?? null;
  if (!components || !data || !head) return null;
  if (!unders.has(head)) unders.set(head, Int32Array.from({ length: FACE_POINTS }, (_, i) => head.vertices[head.from[i]]));
  return movesOf(data, components, unders.get(head), out);
}

// Which lip each of a GNM head's points goes with: -1 where it falls as GNM opens the jaw (expression 200), else 1. Kept
// on the head once the expressions have loaded
export const JAW = 200;
export function jawSides(head) {
  if (head.sides || !data) return head.sides ?? null;
  const e = new Float32Array(data.E); e[JAW] = -4;
  const m = movesOf(data, componentsOf(data, e), head.vertices), fall = Math.min(...m.filter((_, k) => k % 3 === 1));
  return (head.sides = Int8Array.from(head.vertices, (_, i) => (m[3 * i + 1] < 0.25 * fall ? -1 : 1)));
}

