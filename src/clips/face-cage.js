// A face cage: MediaPipe's face mesh (478 points, its triangles) fitted to a Character's face, in its mesh's bind space,
// as Blender's Surface Deform binds a mesh to a cage. Each face vertex near the cage is bound to its nearest cage
// triangle (barycentric weights, a weight that falls off with distance); a face Clip's points (offsets from a neutral
// face, in the canonical face's frame and eye widths) move the cage, turned and scaled into the Character's face, and
// the bound vertices follow before skinning.
import { POINTS, TRIANGLES as MESH } from './canonical-face.js';
import { turnBetween } from './turn.js';

export const FACE_POINTS = 478;
// (points that move with the skull, not the expression: the inner eye corners, the nose's bridge and ridge, the face's
// sides by the ears, as the outer eye corners and the brows move; and the eyes' outer corners, 1 eye width apart)
export const RIGID = [133, 362, 6, 197, 195, 234, 454, 127, 356], EYES = [33, 263];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const meanOf = (ps) => [0, 1, 2].map((k) => ps.reduce((a, p) => a + p[k], 0) / ps.length);
export const qrot = (q, [x, y, z]) => {
  const [w, a, b, c] = q, tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx];
};

// The canonical face in eye widths about its rigid points' middle (its irises at the eyes' middles), and each point's
// mirror partner across the face's middle (itself on the middle)
const mid = (a, b) => POINTS[a].map((v, k) => (v + POINTS[b][k]) / 2);
const raw = [...POINTS, ...Array.from({ length: 5 }, () => mid(33, 133)), ...Array.from({ length: 5 }, () => mid(263, 362))];
const eye = Math.hypot(...sub(raw[EYES[1]], raw[EYES[0]])), centre = meanOf(RIGID.map((i) => raw[i]));
export const CANONICAL = raw.map((p) => sub(p, centre).map((v) => v / eye));
export const MIRROR = Int32Array.from(CANONICAL, ([x, y, z]) => {
  let best = 0, d = Infinity;
  CANONICAL.forEach((q, j) => { const e = (q[0] + x) ** 2 + (q[1] - y) ** 2 + (q[2] - z) ** 2; if (e < d) { d = e; best = j; } });
  return best;
});
// The cage's surface: MediaPipe's mesh with the mouth and eyes open, as a face is. Its mesh fills each opening with
// triangles between the points of its rim (the lips' inner edge, the lids' edges), which would bind a lower lip to the
// upper and stretch it as the jaw opens.
// (each eye's rim in order round it, by the model's side, from its outer corner; and its corners, outer then inner)
export const EYE_RIMS = {
  Right: [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
  Left: [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249],
};
export const EYE_CORNERS = { Right: [33, 133], Left: [263, 362] }, IRISES = { Right: 468, Left: 473 };
// where an eye's iris lies in its opening, in eye widths across the face and up it, from a face's points (x, y each,
// y up; flip y for a picture's)
export function irisShift(points, side) {
  const [o, i] = EYE_CORNERS[side], [ro, lo] = [EYE_CORNERS.Right[0], EYE_CORNERS.Left[0]];
  const ax = points[lo][0] - points[ro][0], ay = points[lo][1] - points[ro][1], n = Math.hypot(ax, ay) || 1, across = [ax / n, ay / n], up = [-across[1], across[0]];
  const width = Math.hypot(points[o][0] - points[i][0], points[o][1] - points[i][1]) || 1, d = [0, 1].map((k) => points[IRISES[side]][k] - (points[o][k] + points[i][k]) / 2);
  return [(d[0] * across[0] + d[1] * across[1]) / width, (d[0] * up[0] + d[1] * up[1]) / width];
}
const OPENINGS = [[78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95], EYE_RIMS.Right, EYE_RIMS.Left].map((rim) => new Set(rim));
const spans = (t) => OPENINGS.some((rim) => t.every((v) => rim.has(v)));
export const TRIANGLES = MESH.filter((t) => !spans(t));
const TRIS = Int32Array.from(TRIANGLES.flat());

// A cage's frame: the turn taking the canonical face onto it, its size (its eye width) and its middle
export function cageFrame(cage) {
  const c = meanOf(RIGID.map((i) => cage[i]));
  return { q: turnBetween(RIGID.map((i) => CANONICAL[i]), RIGID.map((i) => sub(cage[i], c))), size: Math.hypot(...sub(cage[EYES[1]], cage[EYES[0]])), centre: c };
}
// the canonical face placed as a cage's frame places it (a first cage, or a reset)
export const placed = ({ q, size, centre }) => CANONICAL.map((p) => qrot(q, p).map((v, k) => centre[k] + v * size));
// a move of a point mirrored across the cage's middle (the canonical face's x turned into the cage)
export function mirrored(frame, d) {
  const n = qrot(frame.q, [1, 0, 0]), k = 2 * dot(d, n);
  return [d[0] - k * n[0], d[1] - k * n[1], d[2] - k * n[2]];
}

// the point of triangle abc nearest p, as barycentric weights (Ericson, Real-Time Collision Detection 5.1.5)
export function nearestOnTriangle(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [1 - v, v, 0]; }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [1 - w, 0, w]; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return [0, 1 - w, w]; }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  return [1 - v - w, v, w];
}

// Each vertex (bind positions, xyz per vertex) within `radius` eye widths of the cage bound to its nearest cage triangle:
// { verts, tri, bary, weight }, its weight 1 near the cage and falling to 0 at the radius. Given its binding before a few
// points moved, only the skin near them is bound again.
export function bindCage(cage, positions, radius = 0.3, prior = null) {
  const { size } = cageFrame(cage), r = radius * size, n = positions.length / 3;
  const moved = prior?.r === r && prior.n === n ? cage.flatMap((p, i) => (p.every((x, k) => x === prior.cage[i][k]) ? [] : [i])) : null;
  if (moved && !moved.length) return prior;
  const spheres = new Float64Array(4 * TRIANGLES.length);
  TRIANGLES.forEach((t, i) => { const c = meanOf(t.map((k) => cage[k])); spheres.set([...c, Math.max(...t.map((k) => Math.hypot(...sub(cage[k], c))))], 4 * i); });
  // (after a few points moved, only the skin within reach of their triangles, before or after, can bind otherwise)
  const near = moved ? (() => { const m = new Set(moved); return TRIANGLES.filter((t) => t.some((k) => m.has(k))).flatMap((t) => t.flatMap((k) => [cage[k], prior.cage[k]])); })() : cage;
  const lo = [0, 1, 2].map((k) => Math.min(...near.map((p) => p[k])) - r), hi = [0, 1, 2].map((k) => Math.max(...near.map((p) => p[k])) + r);
  const tris = moved ? Int32Array.from(prior.dense.tri) : new Int32Array(n).fill(-1), bary = moved ? Float32Array.from(prior.dense.bary) : new Float32Array(3 * n), weight = moved ? Float32Array.from(prior.dense.weight) : new Float32Array(n);
  for (let v = 0; v < n; v++) {
    const p = [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]];
    if (p.some((x, k) => x < lo[k] || x > hi[k])) continue;
    let best = -1, bw = null, bd = r * r;
    for (let t = 0; t < TRIANGLES.length; t++) {
      // (a triangle whose bounding sphere lies farther than the nearest so far is passed by)
      const g = 4 * t, far = Math.hypot(p[0] - spheres[g], p[1] - spheres[g + 1], p[2] - spheres[g + 2]) - spheres[g + 3];
      if (far > 0 && far * far >= bd) continue;
      const [a, b, c] = TRIANGLES[t], w = nearestOnTriangle(p, cage[a], cage[b], cage[c]);
      const dx = p[0] - (w[0] * cage[a][0] + w[1] * cage[b][0] + w[2] * cage[c][0]), dy = p[1] - (w[0] * cage[a][1] + w[1] * cage[b][1] + w[2] * cage[c][1]), dz = p[2] - (w[0] * cage[a][2] + w[1] * cage[b][2] + w[2] * cage[c][2]), d = dx * dx + dy * dy + dz * dz;
      if (d < bd) { bd = d; best = t; bw = w; }
    }
    tris[v] = best;
    if (best < 0) continue;
    const x = Math.sqrt(bd) / r;
    bary.set(bw, 3 * v); weight[v] = x < 0.5 ? 1 : 1 - (3 - 2 * (2 * x - 1)) * (2 * x - 1) ** 2;
  }
  const verts = []; for (let v = 0; v < n; v++) if (tris[v] >= 0) verts.push(v);
  const bound = { verts: Int32Array.from(verts), tri: new Int32Array(verts.length), bary: new Float32Array(3 * verts.length), weight: new Float32Array(verts.length) };
  verts.forEach((v, j) => { bound.tri[j] = tris[v]; bound.weight[j] = weight[v]; bound.bary.set(bary.subarray(3 * v, 3 * v + 3), 3 * j); });
  return { ...bound, cage: cage.map((p) => [...p]), r, n, dense: { tri: tris, bary, weight } };
}

// The linear map taking moves where the cage was bound (a mesh's rest pose) into its geometry's own space, from the bound
// vertices both ways (least squares; one bone's turn and scale on a face): 9 values, row by row
export function linearBetween(verts, rest, geom) {
  const n = verts.length, mr = [0, 0, 0], mg = [0, 0, 0];
  for (const v of verts) for (let k = 0; k < 3; k++) { mr[k] += rest[3 * v + k] / n; mg[k] += geom[3 * v + k] / n; }
  const R = new Float64Array(9), G = new Float64Array(9);
  for (const v of verts) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
    const r = rest[3 * v + b] - mr[b]; R[3 * a + b] += (rest[3 * v + a] - mr[a]) * r; G[3 * a + b] += (geom[3 * v + a] - mg[a]) * r;
  }
  const inv = inverse3(R); if (!inv) return null;
  const L = new Float64Array(9);
  for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) for (let k = 0; k < 3; k++) L[3 * a + b] += G[3 * a + k] * inv[3 * k + b];
  return L;
}
export function inverse3([a, b, c, d, e, f, g, h, i]) {
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-18) return null;
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det);
}

// A face's offsets (canonical frame, eye widths: xyz per point) on the bound vertices: `out` made from `bind`, each move
// turned and scaled into the cage's face, then by `into` (linearBetween) into the geometry's space
export function deformCage(binding, frame, offsets, bind, out, into = null, moves = new Float32Array(FACE_POINTS * 3)) {
  for (let i = 0; i < FACE_POINTS; i++) {
    const [x, y, z] = qrot(frame.q, [offsets[3 * i] * frame.size, offsets[3 * i + 1] * frame.size, offsets[3 * i + 2] * frame.size]);
    if (into) { moves[3 * i] = into[0] * x + into[1] * y + into[2] * z; moves[3 * i + 1] = into[3] * x + into[4] * y + into[5] * z; moves[3 * i + 2] = into[6] * x + into[7] * y + into[8] * z; }
    else { moves[3 * i] = x; moves[3 * i + 1] = y; moves[3 * i + 2] = z; }
  }
  const { verts, tri, bary, weight } = binding;
  for (let j = 0; j < verts.length; j++) {
    const v = 3 * verts[j], t3 = 3 * tri[j], a = 3 * TRIS[t3], b = 3 * TRIS[t3 + 1], c = 3 * TRIS[t3 + 2], w = weight[j], u = w * bary[3 * j], s = w * bary[3 * j + 1], t = w * bary[3 * j + 2];
    for (let k = 0; k < 3; k++) out[v + k] = bind[v + k] + u * moves[a + k] + s * moves[b + k] + t * moves[c + k];
  }
  return out;
}
