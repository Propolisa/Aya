// Where a joint folds skin onto skin, each place there goes towards an even span of the skin about it, by how far the joint is bent: behind a knee and in an armpit. What spans it is worked out once, on the body at rest:
// nodes a step apart that gather the skin about them whichever part draws it, how much each says of every other, and which nodes a place reads. So what two parts share at a seam goes the same way. On the card: creator/creases.js.
import { cross, dot, norm } from './vec.js';

const STEP = 0.02, BY_WAY = 0.03, TINY = 0.03;
/** how many places a node gathers, how many nodes a place reads, and how many numbers that is for a place */
export const GATHERS = 24, READS = 12, RECORD = 2 + 3 * READS;
// (where each lies from its joint, outward, up and forward, m, and which way skin in it faces; how its reach is squeezed; whole within, none beyond, and how wide it spans)
const CREASES = [
  { name: 'knee', joint: 'Knee', off: [0, 0, -0.055], faces: [0, 0, -1], squeeze: [1, 0.8, 1], whole: 0.06, none: 0.13, span: 0.045 },
  { name: 'armpit', joint: 'Shoulder', off: [-0.01, -0.07, 0.012], faces: [0, -1, 0], squeeze: [1, 1, 0.8], whole: 0.06, none: 0.15, span: 0.045 },
];
// (skin that faces away from it is let alone, by degrees)
const FACING = [-0.5, 0.4], AWAY = -0.75;
const SIDES = ['Left', 'Right'], soft = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const halves = new Float32Array(1), bits = new Uint32Array(halves.buffer), half = (v) => { halves[0] = v; const b = bits[0], s = (b >>> 16) & 0x8000, e = ((b >>> 23) & 255) - 112; return e <= 0 ? s : e >= 31 ? s | 0x7bff : s | (e << 10) | ((b >>> 13) & 0x3ff); };
// (the inverse of a matrix that is symmetric and leans on its diagonal)
function inverted(A, n) {
  const M = Float64Array.from(A), I = new Float64Array(n * n); for (let i = 0; i < n; i++) I[i * n + i] = 1;
  for (let c = 0; c < n; c++) { const d = 1 / M[c * n + c]; for (let k = 0; k < n; k++) { M[c * n + k] *= d; I[c * n + k] *= d; } for (let r = 0; r < n; r++) { const f = M[r * n + c]; if (r === c || !f) continue; for (let k = 0; k < n; k++) { M[r * n + k] -= f * M[c * n + k]; I[r * n + k] -= f * I[c * n + k]; } } }
  return I;
}
// (the nearest of `P`, places with their ways, six numbers each: [how far, squared, which])
function nearest(P, q, most) {
  const count = P.length / 6, far = new Float64Array(most).fill(Infinity), who = new Int32Array(most).fill(-1);
  for (let i = 0; i < count; i++) { let d = 0; for (let e = 0; e < 6; e++) { const v = P[6 * i + e] - q[e]; d += v * v; } if (d >= far[most - 1]) continue; let k = most - 1; for (; k && far[k - 1] > d; k--) { far[k] = far[k - 1]; who[k] = who[k - 1]; } far[k] = d; who[k] = i; }
  return Array.from(who, (i, k) => [far[k], i]).filter(([, i]) => i >= 0);
}
const middleOf = ({ joint, off }, side, joints, size) => joints[side + joint]?.map((v, e) => v + size * off[e] * (e ? 1 : Math.sign(joints[side + joint][0])));
/** whether a part about [x, y, z, r] reaches a crease */
export const reached = ([x, y, z, r], joints, size) => CREASES.some((c) => SIDES.some((s) => { const m = middleOf(c, s, joints, size); return m && Math.hypot(m[0] - x, m[1] - y, m[2] - z) < r + size * (c.none + TINY) / Math.min(...c.squeeze); }));
/** the creases of a body: `rests` its parts' { places, ways }, four numbers a vertex, `joints` where each rests by its name, `size` how large it is. Each { name, side, nodes, picked, lists, says, parts: [{ picks, reads } or null] } */
export function creasesOf({ rests, joints, size }) {
  const step = STEP * size;
  return CREASES.flatMap((crease) => SIDES.map((side) => {
    const mid = middleOf(crease, side, joints, size); if (!mid) return null; const out = Math.sign(joints[side + crease.joint][0]), on = [];
    rests.forEach(({ places: P, ways: N }, t) => { for (let i = 0; i < P.length / 4; i++) { const d = Math.hypot((P[4 * i] - mid[0]) * crease.squeeze[0], (P[4 * i + 1] - mid[1]) * crease.squeeze[1], (P[4 * i + 2] - mid[2]) * crease.squeeze[2]) / size; if (d >= crease.none + TINY) continue; const faces = crease.faces[0] * out * N[4 * i] + crease.faces[1] * N[4 * i + 1] + crease.faces[2] * N[4 * i + 2]; if (faces > AWAY) on.push([t, i, (1 - soft(crease.whole, crease.none, d)) * soft(...FACING, faces)]); } });
    // (some of its places, a third of a step apart, stand for all; nodes are some of those; skins that face each other are far apart)
    const at6 = (t, i) => { const { places: P, ways: N } = rests[t]; return [P[4 * i], P[4 * i + 1], P[4 * i + 2], BY_WAY * size * N[4 * i], BY_WAY * size * N[4 * i + 1], BY_WAY * size * N[4 * i + 2]]; }, sample = [], taken = new Set(), chosen = [];
    for (const [t, i] of on) { const p = at6(t, i), key = p.map((v) => Math.round((3 * v) / step)).join(); if (taken.has(key)) continue; taken.add(key); sample.push([t, i, p]); if (!chosen.some((q) => q.reduce((d, v, e) => d + (v - p[e]) ** 2, 0) < step * step)) chosen.push(p); }
    const n = chosen.length; if (n <= READS) return null; const S = Float64Array.from(sample.flatMap(([, , p]) => p)), C = Float64Array.from(chosen.flat()), parts = rests.map(() => ({ picks: [], reads: [] })); sample.forEach(([t, i], k) => parts[t].picks.push(k, i));
    const lists = new Uint32Array(2 * GATHERS * n), shares = new Float32Array(lists.buffer); chosen.forEach((p, i) => { const near = nearest(S, p, GATHERS), g = near.map(([d]) => Math.exp(-d / (0.5 * step) ** 2)), sum = g.reduce((a, b) => a + b, 0); near.forEach(([, j], k) => { lists[2 * (GATHERS * i + k)] = j; shares[2 * (GATHERS * i + k) + 1] = g[k] / sum; }); });
    // (an even span: twice what a sheet tied to where its nodes are, and to its neighbours, comes to)
    const ties = new Map(), A = new Float64Array(n * n), says = new Float32Array(n * n); chosen.forEach((p, i) => nearest(C, p, 9).slice(1).forEach(([d, j]) => ties.set(i < j ? i * n + j : j * n + i, 1 / Math.max(d, 1e-6)))); const flat = ((crease.span * size) ** 2 / 4) * (4 / ((2 * ties.size) / n));
    for (let i = 0; i < n; i++) A[i * n + i] = 1; for (const [ij, w] of ties) { const i = Math.floor(ij / n), j = ij % n; A[ij] -= flat * w; A[j * n + i] -= flat * w; A[i * n + i] += flat * w; A[j * n + j] += flat * w; }
    const I = inverted(A, n); for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) { const v = I[i * n + k]; for (let j = 0; j < n; j++) says[i * n + j] += v * I[k * n + j]; }
    const word = new Float32Array(1), asWord = new Uint32Array(word.buffer), told = (v) => { word[0] = v; return asWord[0]; };
    for (const [t, i, much] of on) {
      if (!(much > 0)) continue; const N = Array.from(rests[t].ways.subarray(4 * i, 4 * i + 3)), u = norm(cross(Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], N)), v = cross(N, u), near = nearest(C, at6(t, i), READS + 1), far = near.at(-1)[0] * 1.0001, w = near.slice(0, READS).map(([d]) => (1 - d / far) ** 2), sum = w.reduce((a, b) => a + b, 0);
      // (how it slopes over the nodes it reads, as a plane laid through them)
      const laid = near.slice(0, READS).map(([, j], k) => ({ j, w: w[k] / sum, q: [C[6 * j], C[6 * j + 1], C[6 * j + 2]] })), mean = [0, 1, 2].map((e) => laid.reduce((s, { w, q }) => s + w * q[e], 0)); let uu = 0, uv = 0, vv = 0;
      for (const l of laid) { const d = l.q.map((c, e) => c - mean[e]); l.u = dot(d, u); l.v = dot(d, v); uu += l.w * l.u * l.u; uv += l.w * l.u * l.v; vv += l.w * l.v * l.v; } const det = uu * vv - uv * uv || 1;
      parts[t].reads.push(i, told(much), ...laid.flatMap(({ j, w, u, v }) => [j, (half((w * (vv * u - uv * v)) / det) | (half((w * (uu * v - uv * u)) / det) << 16)) >>> 0, told(w)]));
    }
    return { name: crease.name, side, nodes: n, picked: sample.length, lists, says, parts: parts.map(({ picks, reads }) => (picks.length ? { picks: Uint32Array.from(picks), reads: Uint32Array.from(reads) } : null)) };
  })).filter(Boolean);
}
/** how far each crease is closed, 0 to 1, by its name and side: a knee by how far it is bent, an armpit by how far the arm is let down; `at` where a joint is now, by its name */
export function closedBy(at) {
  const from = (p, q) => norm(q.map((v, e) => v - p[e])), way = (a, b) => from(at(a), at(b)), angle = (a, b) => (Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180) / Math.PI, [left, right] = SIDES.map((s) => at(`${s}Shoulder`)), trunk = from(at('Hips'), left.map((v, e) => (v + right[e]) / 2));
  return { knee: Object.fromEntries(SIDES.map((s) => [s, soft(25, 75, angle(way(`${s}Hip`, `${s}Knee`), way(`${s}Knee`, `${s}Ankle`)))])), armpit: Object.fromEntries(SIDES.map((s) => [s, soft(100, 150, angle(trunk, way(`${s}Shoulder`, `${s}Elbow`)))])) };
}
