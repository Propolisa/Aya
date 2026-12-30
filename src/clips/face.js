// A face capture as Clip data: MediaPipe Face Landmarker samples ({ time, size, face: { image, shapes } }) at `fps` as
// the face's expression (face: each point's offset from the performer's neutral face, in the canonical face's frame and
// eye widths), its blend shapes (shapes) and the head's turn from where it first looked, added to the neck and head
// (body). The head's space is found by fitting its rigid points (eye corners, brow, nose bridge, temples) to the first
// frame's, turn and scale; the performer's rest is locked from their neutral frames, as the head turns (faceRest).
// Offsets carry no one's face shape, so they play on any face (face-cage.js).
import { OneEuro, fromCamera } from '../mocap/solve.js';
import { fromEngine } from '../motion/handedness.js';
import { EXPRESSION_PARTS, SHAPES } from './channels.js';
import { CANONICAL, EYES, FACE_POINTS, RIGID, meanOf, qrot } from './face-cage.js';
import { turnBetween } from './turn.js';
import { openingsOf, restOf, shutOf, stillOf } from './gnm-face.js';
// (the One Euro settings for the head's turn and the expression: steady when still, quick when it moves)
const TURN = [1.2, 0.4], EXPRESSION = [2, 1];
// (GNM's fit is already steady, each frame's solve pulled toward the last: kept quick enough for speech, about 6 Hz)
const GNM_EXPRESSION = [6, 1];
// (how far a point moves, in eye widths, or a shape, 0 to 1, before it is kept frame by frame: above the Landmarker's
// jitter, about a millimetre on a face)

// ---- small vector and quaternion helpers (w, x, y, z)
const sub = (a, b) => a.map((v, k) => v - b[k]);
const qmul = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2], a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
const qconj = (q) => [q[0], -q[1], -q[2], -q[3]];
const qlog = (q) => { const s = q[0] < 0 ? -1 : 1, n = Math.hypot(q[1], q[2], q[3]), a = 2 * Math.atan2(n, q[0] * s) / Math.max(n, 1e-12); return [q[1] * s * a, q[2] * s * a, q[3] * s * a]; };

// (a sample whose face is MediaPipe's mesh, not another engine's points, as GNM's 729)
const meshed = (s) => s.face?.image?.length === FACE_POINTS;
// a sample's points in the character's frame (canonical axes), in units of the picture's height
const pointsOf = ({ face, size }) => { const aspect = size ? size[0] / size[1] : 16 / 9; return face.image.map(([x, y, z]) => fromEngine(fromCamera([(x - 0.5) * aspect, y - 0.5, z * aspect]))); };

// each output frame's sample, the face samples either side of its time weighed between
function resampled(seen, fps) {
  const t0 = seen[0].time, n = Math.max(1, Math.floor((seen.at(-1).time - t0) * fps) + 1), out = [];
  let i = 0;
  for (let f = 0; f < n; f++) {
    const t = t0 + f / fps; while (i + 1 < seen.length && seen[i + 1].time <= t) i++;
    const a = seen[i], b = seen[Math.min(i + 1, seen.length - 1)], k = b.time > a.time ? Math.min(1, Math.max(0, (t - a.time) / (b.time - a.time))) : 0;
    out.push({ t, a, b, k });
  }
  return out;
}

// a face's rigid points about their middle, in its eye widths: the reference a take's heads are fitted to
const referenceOf = (p) => { const c = meanOf(RIGID.map((i) => p[i])), width = Math.hypot(...sub(p[EYES[1]], p[EYES[0]])) || 1; return RIGID.map((i) => sub(p[i], c).map((v) => v / width)); };
// a sample's head: its turn from the reference, and its points in the reference's head space and scale, by the
// similarity best taking its rigid points onto the reference's, robustly: refitted with each point weighed down as it
// strays from the others (Cauchy, STRAY eye widths), so a point an expression or the Landmarker moves cannot turn the head
const STRAY = 0.03, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function headOf(p, ref) {
  const points = RIGID.map((i) => p[i]);
  let w = ref.map(() => 1), fit = null;
  for (let it = 0; it < 4; it++) {
    const sum = w.reduce((a, v) => a + v, 0), middle = (ps) => [0, 1, 2].map((k) => ps.reduce((a, q, i) => a + w[i] * q[k], 0) / sum);
    const c = middle(points), m = middle(ref), from = points.map((q) => sub(q, c)), to = ref.map((q) => sub(q, m)), q = turnBetween(from, to, w), turned = from.map((f) => qrot(q, f));
    const k = to.reduce((a, t, i) => a + w[i] * dot(t, t), 0) / (turned.reduce((a, f, i) => a + w[i] * dot(f, to[i]), 0) || 1);
    fit = { q, k, c, m };
    w = turned.map((f, i) => 1 / (1 + (Math.hypot(...sub(f.map((v) => v * k), to[i])) / STRAY) ** 2));
  }
  const { q, k, c, m } = fit;
  return { turn: qconj(q), head: p.map((x) => qrot(q, sub(x, c)).map((v, e) => v * k + m[e])) };
}

// The performer's face at rest, locked as it is seen: their heads averaged by how neutral each is, and how the
// Landmarker's shape of it leans as the head turns, fitted from the same heads by least squares on the turn (its
// rotation vector) and its squares and products: second order, so a squeeze alike either way (the far side's
// foreshortening, the Landmarker's flattened depth) is learned as well as a lean one way. A head's offsets are its points
// less that rest at its turn (within the turns seen neutral), in the canonical face's frame. Each head moves the rest by
// its share of all seen, so it settles over the first seconds and then holds.
const N3 = FACE_POINTS * 3, NEUTRAL = 0.1;
// the turn's features, and how much turn each needs seen before it is trusted (a ridge: a still head teaches no lean)
const featuresOf = ([x, y, z]) => [x, y, z, x * x, y * y, z * z, x * y, x * z, y * z], F = 9, RIDGE = [...Array(3).fill(0.01 ** 2), ...Array(6).fill(0.01 ** 4)];
// how neutral a face is (1 at the least expression seen, falling off past it)
const neutralness = (score, least) => Math.exp(-Math.max(0, score - least) / NEUTRAL);
// A x = b for a symmetric positive definite A (n x n, row by row), by Cholesky
function solved(A, b, n) {
  const L = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let v = A[i * n + j]; for (let k = 0; k < j; k++) v -= L[i * n + k] * L[j * n + k];
    L[i * n + j] = i === j ? Math.sqrt(Math.max(v, 1e-18)) : v / L[j * n + j];
  }
  const y = new Float64Array(n), x = new Float64Array(n);
  for (let i = 0; i < n; i++) { let v = b[i]; for (let k = 0; k < i; k++) v -= L[i * n + k] * y[k]; y[i] = v / L[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { let v = y[i]; for (let k = i + 1; k < n; k++) v -= L[k * n + i] * x[k]; x[i] = v / L[i * n + i]; }
  return x;
}
function faceRest() {
  let W = 0;
  const M = new Float64Array(F), MM = new Float64Array(F * F), lo = new Float64Array(F).fill(Infinity), hi = new Float64Array(F).fill(-Infinity), P = new Float64Array(N3), PF = new Float64Array(N3 * F), rest = Array.from({ length: FACE_POINTS }, () => [0, 0, 0]);
  return {
    add(head, r, w) {
      if (!(w > 0)) return;
      const f = featuresOf(r); W += w;
      if (w > 0.5) f.forEach((v, k) => { lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); });
      for (let a = 0; a < F; a++) { M[a] += w * f[a]; for (let b = 0; b < F; b++) MM[a * F + b] += w * f[a] * f[b]; }
      head.forEach((q, i) => q.forEach((v, e) => { const at = 3 * i + e; P[at] += w * v; for (let k = 0; k < F; k++) PF[at * F + k] += w * v * f[k]; }));
    },
    // a head's offsets at its turn `r` into `out` (3 values a point)
    offsets(head, r, out) {
      const m = Array.from(M, (v) => v / W), C = Array.from(MM, (v, k) => v / W - m[Math.floor(k / F)] * m[k % F] + (k % (F + 1) === 0 ? RIDGE[k / (F + 1)] : 0));
      // (the turn from the rest's mean, as the fitted leans weigh it, held within the turns seen neutral: never extrapolated)
      const f = featuresOf(r).map((v, k) => (lo[k] <= hi[k] ? Math.max(lo[k], Math.min(hi[k], v)) : m[k])), lean = solved(C, f.map((v, k) => v - m[k]), F);
      for (let i = 0; i < FACE_POINTS; i++) for (let e = 0; e < 3; e++) {
        const at = 3 * i + e, mean = P[at] / W;
        let v = mean; for (let k = 0; k < F; k++) v += (PF[at * F + k] / W - mean * m[k]) * lean[k];
        rest[i][e] = v;
      }
      const c = meanOf(RIGID.map((i) => rest[i])), toCanonical = turnBetween(RIGID.map((i) => sub(rest[i], c)), RIGID.map((i) => CANONICAL[i]));
      head.forEach((p, i) => qrot(toCanonical, sub(p, rest[i])).forEach((v, e) => (out[3 * i + e] = v)));
      return out;
    },
  };
}

// how much a face's skin is moved from rest: its strongest shape but the eyes' gaze, which turns with the head as the
// performer watches the screen, and is no expression (the strongest, as the many shapes scored a little at rest add up)
const GAZE = /^(_neutral|eyeLook)/;
const expression = (s) => Object.entries(s.face.shapes ?? {}).reduce((a, [n, v]) => Math.max(a, GAZE.test(n) ? 0 : v), 0);
// A take's face (samples as read) as a clip plays it, at fps: GNM's expression from the performer's rest (`known`, from
// faceRestOf, else the take's own), else MediaPipe's
export function faceData(samples, fps = 30, known = null) {
  const gnm = samples.filter((s) => s.face?.gnm); if (gnm.length >= 2) return gnmFaceData(gnm, fps, known);
  const seen = samples.filter(meshed); if (seen.length < 2) return null;
  const solved = seen.map((s) => ({ s, p: pointsOf(s) }));
  const ref = referenceOf(solved[0].p), rest = faceRest();
  for (const x of solved) Object.assign(x, headOf(x.p, ref), { score: expression(x.s) });
  const least = Math.min(...solved.map((x) => x.score));
  for (const x of solved) rest.add(x.head, qlog(x.turn), neutralness(x.score, least));
  const filters = { turn: [0, 1, 2].map(() => new OneEuro(...TURN)), face: Array.from({ length: FACE_POINTS * 3 }, () => new OneEuro(...EXPRESSION)), shapes: SHAPES.map(() => new OneEuro(...EXPRESSION)) };
  for (const x of solved) { const o = rest.offsets(x.head, qlog(x.turn), new Float32Array(N3)); x.head = x.head.map((_, i) => [o[3 * i], o[3 * i + 1], o[3 * i + 2]]); }
  const byTime = new Map(solved.map((x) => [x.s, x])), face = [], shapes = [], turns = [];
  for (const { t, a, b, k } of resampled(seen, fps)) {
    const A = byTime.get(a), B = byTime.get(b), mix = (u, v) => u + (v - u) * k;
    const turn = [0, 1, 2].map((e) => filters.turn[e].filter(mix(qlog(A.turn)[e], qlog(B.turn)[e]), t));
    turns.push(...turn.map((v) => v / 2), ...turn.map((v) => v / 2));
    A.head.forEach((p, i) => p.forEach((v, e) => face.push(filters.face[3 * i + e].filter(mix(v, B.head[i][e]), t))));
    SHAPES.forEach((name, i) => shapes.push(Math.max(0, Math.min(1, filters.shapes[i].filter(mix(a.face.shapes?.[name] ?? 0, b.face.shapes?.[name] ?? 0), t)))));
  }
  const n = turns.length / 6, round = (v) => Math.round(v * 1e3) / 1e3;
  return {
    // (every point and shape as captured: Keep as Components compresses them when asked)
    face: { fps, parts: Array.from({ length: FACE_POINTS }, (_, i) => `p${i}`), values: face.map(round) },
    shapes: { fps, parts: [...SHAPES], values: shapes.map(round) },
    // (the head's turn added over whatever plays the neck and head: their own turn left to what plays under)
    body: { fps, parts: ['Neck', 'Head'], values: Array.from({ length: n * 2 }, () => [1, 0, 0, 0]).flat(), coverage: new Array(n * 2).fill(0), delta: turns.map((v) => Math.round(v * 1e4) / 1e4) },
  };
}

// A GNM face's channels: its expression from the performer's at rest (restOf), how shut each eye is from it (shutOf), and its neck's and head's own turns from facing the camera (the fit's
// axes Aya's mirrored across x)
const turnFromCamera = ([w, x, y, z]) => [w, x, -y, -z];
// (where the eyes look in the head, pitch and yaw on Aya's axes, from the fit's turn of them)
export const gazeFromCamera = (g = [0, 0, 0]) => [g[0], g[1]];
// frames of channels One Euro filtered forward then back (frame by frame, flat), so a recorded face keeps its timing
function bothWays(frames, times, settings) {
  const end = times.at(-1), out = frames.map((f) => f.slice());
  for (let c = 0; c < (frames[0]?.length ?? 0); c++) {
    const ahead = new OneEuro(...settings), back = new OneEuro(...settings);
    out.forEach((f, i) => (f[c] = ahead.filter(f[c], times[i])));
    for (let i = out.length - 1; i >= 0; i--) out[i][c] = back.filter(out[i][c], end - times[i]);
  }
  return out.flat();
}
// each GNM sample's expression, eyes' openings and gaze
const vectorOf = (s) => [...s.face.gnm.expression, ...openingsOf(s), ...gazeFromCamera(s.face.gnm.gaze)];
// A performer's face at rest over all their takes (each a take's samples as read), from their still frames before and
// after speaking: a person's rest, not one take's, as a take may hold one expression throughout
export function faceRestOf(takes) {
  const all = takes.map((t) => t.filter((s) => s.face?.gnm).map(vectorOf)), still = all.flatMap((v) => { const keep = stillOf(v); return v.filter((_, k) => keep[k]); });
  return restOf(still.length ? still : all.flat());
}
function gnmFaceData(seen, fps, known) {
  const vectors = new Map(seen.map((s) => [s, vectorOf(s)])), rest = known ?? restOf([...vectors.values()]), E = seen[0].face.gnm.expression.length;
  const times = [], raw = [], rawTurns = [], played = (s) => { const v = vectors.get(s), from = v.map((x, i) => x - rest[i]); return [...from.slice(0, E), ...shutOf(v.slice(E, E + 4), rest.slice(E)), ...from.slice(E + 4)]; };
  for (const { t, a, b, k } of resampled(seen, fps)) {
    const mix = (u, v) => u + (v - u) * k, ga = a.face.gnm, gb = b.face.gnm, pb = played(b);
    times.push(t); raw.push(played(a).map((v, i) => mix(v, pb[i])));
    rawTurns.push(['neck', 'head'].flatMap((j) => { const u = qlog(turnFromCamera(ga.turns[j])), v = qlog(turnFromCamera(gb.turns[j])); return u.map((x, e) => mix(x, v[e])); }));
  }
  const expression = bothWays(raw, times, GNM_EXPRESSION), turns = bothWays(rawTurns, times, TURN);
  const n = turns.length / 6, round = (v) => Math.round(v * 1e3) / 1e3;
  return {
    expression: { fps, parts: [...EXPRESSION_PARTS], values: expression.map(round) },
    body: { fps, parts: ['Neck', 'Head'], values: Array.from({ length: n * 2 }, () => [1, 0, 0, 0]).flat(), coverage: new Array(n * 2).fill(0), delta: turns.map((v) => Math.round(v * 1e4) / 1e4) },
  };
}

// A live face: each sample from the camera as the face's offsets now (Float32Array, 3 values a point) and its blend
// shapes, filtered as a recorded face is, from the performer's rest as seen so far
export function liveFace() {
  let ref = null, least = Infinity;
  const rest = faceRest(), now = new Float32Array(N3);
  const filters = { face: Array.from({ length: FACE_POINTS * 3 }, () => new OneEuro(...EXPRESSION)), shapes: SHAPES.map(() => new OneEuro(...EXPRESSION)) };
  const offsets = new Float32Array(FACE_POINTS * 3);
  return (sample) => {
    if (!meshed(sample)) return null;
    const p = pointsOf(sample); ref ??= referenceOf(p);
    const { head, turn } = headOf(p, ref), score = expression(sample), r = qlog(turn);
    least = Math.min(least, score); rest.add(head, r, neutralness(score, least));
    rest.offsets(head, r, now).forEach((v, k) => (offsets[k] = filters.face[k].filter(v, sample.time)));
    const shapes = Object.fromEntries(SHAPES.map((n, i) => [n, Math.max(0, Math.min(1, filters.shapes[i].filter(sample.face.shapes?.[n] ?? 0, sample.time)))]));
    return { offsets, shapes };
  };
}
