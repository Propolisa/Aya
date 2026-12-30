// A face cage: MediaPipe's face mesh (478 points, its triangles) fitted to a Character's face, in its mesh's bind space,
// as Blender's Surface Deform binds a mesh to a cage. Each face vertex near the cage is bound to its nearest cage
// triangle (barycentric weights, a weight that falls off with distance); a face Clip's points (offsets from a neutral
// face, in the canonical face's frame and eye widths) move the cage, turned and scaled into the Character's face, and
// the bound vertices follow before skinning. A cage is of a mesh type (`mesh`): MediaPipe's, the default, or GNM's head
// (gnm-cage.js), each its points on the canonical face, its triangles and the points its frame is found from.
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
// (looked for by height, up and down from its own, no further than the nearest yet; of two as near, the first)
export function mirrorOf(canonical) {
  const n = canonical.length, P = new Float64Array(3 * n), order = new Int32Array(n), out = new Int32Array(n);
  for (let i = 0; i < n; i++) { const p = canonical[i]; P[3 * i] = p[0]; P[3 * i + 1] = p[1]; P[3 * i + 2] = p[2]; order[i] = i; }
  order.sort((a, b) => P[3 * a + 1] - P[3 * b + 1]);
  for (let at = 0; at < n; at++) {
    const i = order[at], x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2]; let best = 0, d = Infinity;
    for (let step = 1; step >= -1; step -= 2) for (let k = step > 0 ? at : at - 1; k >= 0 && k < n; k += step) {
      const j = order[k], up = (P[3 * j + 1] - y) ** 2; if (up > d) break;
      const e = (P[3 * j] + x) ** 2 + up + (P[3 * j + 2] - z) ** 2; if (e < d || (e === d && j < best)) { d = e; best = j; }
    }
    out[i] = best;
  }
  return out;
}
export const MIRROR = mirrorOf(CANONICAL);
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
// A cage mesh type: { id, label, canonical, triangles, tris (flat) }, with from: its point nearest each MediaPipe point
// (where a feature MediaPipe's points name lies on it), rigid and eyes: those of its frame, and mirror: each point's
// partner across the face's middle
export function meshType(id, label, canonical, triangles, extra = {}) {
  const from = Int32Array.from(CANONICAL, ([x, y, z]) => { let best = 0, d = Infinity; canonical.forEach((q, j) => { const e = (q[0] - x) ** 2 + (q[1] - y) ** 2 + (q[2] - z) ** 2; if (e < d) { d = e; best = j; } }); return best; });
  return { id, label, canonical, triangles, tris: Int32Array.from(triangles.flat()), from, rigid: RIGID.map((i) => from[i]), eyes: EYES.map((i) => from[i]), mirror: mirrorOf(canonical), ...extra };
}
export const MEDIAPIPE = meshType('mediapipe', 'MediaPipe face mesh', CANONICAL, TRIANGLES);

// A cage's frame: the turn taking the canonical face onto it, its size (its eye width) and its middle
export function cageFrame(cage, mesh = MEDIAPIPE) {
  const { rigid, eyes, canonical } = mesh, c = meanOf(rigid.map((i) => cage[i]));
  return { q: turnBetween(rigid.map((i) => canonical[i]), rigid.map((i) => sub(cage[i], c))), size: Math.hypot(...sub(cage[eyes[1]], cage[eyes[0]])), centre: c };
}
// the canonical face placed as a cage's frame places it (a first cage, or a reset)
export const placed = ({ q, size, centre }, mesh = MEDIAPIPE) => mesh.canonical.map((p) => qrot(q, p).map((v, k) => centre[k] + v * size));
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
export function bindCage(cage, positions, radius = 0.3, prior = null, mesh = MEDIAPIPE, indices = null) {
  const TRIANGLES = mesh.triangles, { size } = cageFrame(cage, mesh), r = radius * size, n = positions.length / 3, { sides, loose } = seamSides(cage, positions, mesh, indices);
  const moved = prior?.r === r && prior.n === n && prior.mesh === mesh.id && prior.sided === !!mesh.sides ? cage.flatMap((p, i) => (p.every((x, k) => x === prior.cage[i][k]) ? [] : [i])) : null;
  if (moved && !moved.length) return prior;
  const spheres = new Float64Array(4 * TRIANGLES.length);
  TRIANGLES.forEach((t, i) => { const c = meanOf(t.map((k) => cage[k])); spheres.set([...c, Math.max(...t.map((k) => Math.hypot(...sub(cage[k], c))))], 4 * i); });
  // (after a few points moved, only the skin within reach of their triangles, before or after, can bind otherwise)
  const near = moved ? (() => { const m = new Set(moved); return TRIANGLES.filter((t) => t.some((k) => m.has(k))).flatMap((t) => t.flatMap((k) => [cage[k], prior.cage[k]])); })() : cage;
  const lo = [0, 1, 2].map((k) => Math.min(...near.map((p) => p[k])) - r), hi = [0, 1, 2].map((k) => Math.max(...near.map((p) => p[k])) + r);
  const tris = moved ? Int32Array.from(prior.dense.tri) : new Int32Array(n).fill(-1), bary = moved ? Float32Array.from(prior.dense.bary) : new Float32Array(3 * n), weight = moved ? Float32Array.from(prior.dense.weight) : new Float32Array(n);
  for (let v = 0; v < n; v++) {
    const p = [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]];
    if (p.some((x, k) => x < lo[k] || x > hi[k]) || loose[v]) { tris[v] = -1; continue; }
    // (a lip's or lid's point binds wholly to its own side, however far)
    const lip = sides.some((s) => s.skin[v]);
    let best = -1, bw = null, bd = lip ? Infinity : r * r;
    for (let t = 0; t < TRIANGLES.length; t++) {
      // (a triangle whose bounding sphere lies farther than the nearest so far is passed by)
      const g = 4 * t, far = Math.hypot(p[0] - spheres[g], p[1] - spheres[g + 1], p[2] - spheres[g + 2]) - spheres[g + 3];
      if (far > 0 && far * far >= bd) continue;
      // (by a seam, skin binds only to the cage on its own side of it, so lips part and lids close)
      if (sides.some((s) => s.skin[v] && s.cage[t] && s.skin[v] !== s.cage[t])) continue;
      // (the skin where the lips meet or touch binds to the cage where its lips meet, deep inside or where its own lip
      // touches the other, so the lips part as the cage's do)
      if (sides.some((s) => { const lip = s.touch?.[v] || s.rim?.[v]; return lip && s.ringSide[t] !== lip && s.lipSide?.[t] !== lip; })) continue;
      const [a, b, c] = TRIANGLES[t], w = nearestOnTriangle(p, cage[a], cage[b], cage[c]);
      const dx = p[0] - (w[0] * cage[a][0] + w[1] * cage[b][0] + w[2] * cage[c][0]), dy = p[1] - (w[0] * cage[a][1] + w[1] * cage[b][1] + w[2] * cage[c][1]), dz = p[2] - (w[0] * cage[a][2] + w[1] * cage[b][2] + w[2] * cage[c][2]), d = dx * dx + dy * dy + dz * dz;
      if (d < bd) { bd = d; best = t; bw = w; }
    }
    tris[v] = best;
    if (best < 0) continue;
    const x = lip ? 0 : Math.sqrt(bd) / r;
    bary.set(bw, 3 * v); weight[v] = (x < 0.5 ? 1 : 1 - (3 - 2 * (2 * x - 1)) * (2 * x - 1) ** 2);
  }
  const verts = []; for (let v = 0; v < n; v++) if (tris[v] >= 0) verts.push(v);
  const bound = { verts: Int32Array.from(verts), tri: new Int32Array(verts.length), bary: new Float32Array(3 * verts.length), weight: new Float32Array(verts.length) };
  verts.forEach((v, j) => { bound.tri[j] = tris[v]; bound.weight[j] = weight[v]; bound.bary.set(bary.subarray(3 * v, 3 * v + 3), 3 * j); });
  return { ...bound, lips: indices && lipBand(sides.find((s) => s.rim), indices, n), corners: indices && cornerBands(cage, mesh, positions, indices, tris, size), cage: cage.map((p) => [...p]), r, n, mesh: mesh.id, sided: !!mesh.sides, dense: { tri: tris, bary, weight } };
}
// Where the lips' skin changes from binding to where the cage's lips meet deep inside to binding to its nearest,
// neighbours move apart: those points and their neighbours on their own lip (flat lists, `start` per point into `next`), to smooth
function lipBand(seam, indices, n) {
  if (!seam) return null;
  const { skin } = seam, meets = (v) => seam.rim?.[v] && !seam.touch?.[v], next = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < indices.length; t += 3) for (let a = 0; a < 3; a++) { const u = indices[t + a], v = indices[t + (a + 1) % 3]; if (skin[u] && skin[u] === skin[v]) { next[u].add(v); next[v].add(u); } }
  // (where its lips touch, the skin already moves with the cage's touching lips: kept as it is)
  const verts = []; for (let v = 0; v < n; v++) if (skin[v] && !seam.touch?.[v] && (meets(v) || [...next[v]].some(meets))) verts.push(v);
  const start = [0], flat = []; for (const v of verts) { flat.push(...next[v]); start.push(flat.length); }
  return { verts: Int32Array.from(verts), start: Int32Array.from(start), next: Int32Array.from(flat) };
}
// About each corner of the mouth both lips are one skin, though its near points bind to either lip of the cage: those
// points, how much each takes of its neighbours' moves (all at the corner, none by CORNER face sizes off) and those neighbours
const CORNER = 0.13;
function cornerBands(cage, mesh, positions, indices, bound, size) {
  const { upper } = SEAMS[0], ends = [upper[0], upper.at(-1)].map((u) => cage[mesh.from[u]]), weld = weldOf(positions, indices), next = new Map(), copies = new Map();
  const share = (v) => { const p = [0, 1, 2].map((k) => positions[3 * v + k]), d = Math.min(...ends.map((c) => Math.hypot(...sub(p, c)))) / (CORNER * size); return d < 1 ? (1 - d * d) ** 2 : 0; };
  for (let t = 0; t < indices.length; t += 3) for (let a = 0; a < 3; a++) {
    const u = indices[t + a], v = indices[t + ((a + 1) % 3)], i = weld[u], j = weld[v]; if (bound[u] < 0 || bound[v] < 0) continue;
    (copies.get(i) ?? copies.set(i, new Set()).get(i)).add(u); (copies.get(j) ?? copies.set(j, new Set()).get(j)).add(v);
    if (i !== j) { (next.get(i) ?? next.set(i, new Set()).get(i)).add(j); (next.get(j) ?? next.set(j, new Set()).get(j)).add(i); }
  }
  return [...next].flatMap(([v, by]) => { const s = share(v); return s ? [{ copies: [...copies.get(v)], next: [...by].map((j) => copies.get(j).values().next().value), share: s }] : []; });
}
export function smoothCorners({ corners }, bind, out, passes = 16) {
  if (!corners) return;
  const moved = new Float32Array(3 * corners.length);
  for (let pass = 0; pass < passes; pass++) {
    corners.forEach(({ copies: [v], next, share }, i) => { for (let k = 0; k < 3; k++) { const own = out[3 * v + k] - bind[3 * v + k]; let sum = 0; for (const j of next) sum += out[3 * j + k] - bind[3 * j + k]; moved[3 * i + k] = own + share * (sum / next.length - own); } });
    corners.forEach(({ copies }, i) => { for (const v of copies) for (let k = 0; k < 3; k++) out[3 * v + k] = bind[3 * v + k] + moved[3 * i + k]; });
  }
}
// (each point of the lip band moved by the mean of its own and its neighbours' moves, `passes` times: rest stays rest)
function smoothLips({ verts, start, next }, bind, out, passes = 2) {
  const moved = new Float32Array(3 * verts.length);
  for (let pass = 0; pass < passes; pass++) {
    verts.forEach((v, i) => { for (let k = 0; k < 3; k++) { let sum = out[3 * v + k] - bind[3 * v + k]; for (let j = start[i]; j < start[i + 1]; j++) sum += out[3 * next[j] + k] - bind[3 * next[j] + k]; moved[3 * i + k] = sum / (1 + start[i + 1] - start[i]); } });
    verts.forEach((v, i) => { for (let k = 0; k < 3; k++) out[3 * v + k] = bind[3 * v + k] + moved[3 * i + k]; });
  }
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
export function deformCage(binding, frame, offsets, bind, out, into = null, moves = new Float32Array(offsets.length), mesh = MEDIAPIPE) {
  const TRIS = mesh.tris, M = movesInto(frame, into);
  for (const i of cornersOf(binding, TRIS)) {
    const x = offsets[3 * i], y = offsets[3 * i + 1], z = offsets[3 * i + 2];
    for (let k = 0; k < 3; k++) moves[3 * i + k] = M[3 * k] * x + M[3 * k + 1] * y + M[3 * k + 2] * z;
  }
  const { verts, tri, bary, weight } = binding;
  for (let j = 0; j < verts.length; j++) {
    const v = 3 * verts[j], t3 = 3 * tri[j], a = 3 * TRIS[t3], b = 3 * TRIS[t3 + 1], c = 3 * TRIS[t3 + 2], w = weight[j], u = w * bary[3 * j], s = w * bary[3 * j + 1], t = w * bary[3 * j + 2];
    for (let k = 0; k < 3; k++) out[v + k] = bind[v + k] + u * moves[a + k] + s * moves[b + k] + t * moves[c + k];
  }
  if (binding.lips) smoothLips(binding.lips, bind, out);
  return out;
}

// (the cage's points a binding's triangles have, once: only their moves are needed)
const corners = new WeakMap();
const cornersOf = (binding, TRIS) => {
  if (!corners.has(binding)) corners.set(binding, Int32Array.from(new Set(Array.from(binding.tri).flatMap((t) => [TRIS[3 * t], TRIS[3 * t + 1], TRIS[3 * t + 2]]))));
  return corners.get(binding);
};
// (a canonical move to the mesh's own: turned by the face's frame, scaled by its size, then into the mesh, as one 3x3)
function movesInto(frame, into) {
  const axis = (v) => qrot(frame.q, v).map((c) => c * frame.size), [X, Y, Z] = [axis([1, 0, 0]), axis([0, 1, 0]), axis([0, 0, 1])];
  const R = [X[0], Y[0], Z[0], X[1], Y[1], Z[1], X[2], Y[2], Z[2]];
  return into ? [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => into[3 * r] * R[c] + into[3 * r + 1] * R[3 + c] + into[3 * r + 2] * R[6 + c])) : R;
}

// ---- Between mesh types, as a face plays on a cage of another: one canonical face bound to the other's, as a Character's
// skin binds to its cage
const STILL = { q: [1, 0, 0, 0], size: 1, centre: [0, 0, 0] }, bindings = new Map();
function bindingOf(from, to) {
  const key = `${from.id}>${to.id}`;
  if (!bindings.has(key)) bindings.set(key, bindCage(from.canonical, Float64Array.from(to.canonical.flat()), 0.5, null, from));
  return bindings.get(key);
}
// a face's offsets on one mesh type as another's: canonical frame, eye widths, xyz per point
export function offsetsBetween(offsets, from, to, out = new Float32Array(to.canonical.length * 3)) {
  out.fill(0);
  return deformCage(bindingOf(from, to), STILL, offsets, out, out, null, new Float32Array(offsets.length), from);
}
// a cage (points, as `from` lays them) as the other mesh type's, its shape carried over
export function cageBetween(cage, from, to) {
  const frame = cageFrame(cage, from), inv = [frame.q[0], -frame.q[1], -frame.q[2], -frame.q[3]];
  const offsets = Float32Array.from(cage.flatMap((p, i) => qrot(inv, p.map((v, k) => (v - frame.centre[k]) / frame.size)).map((v, k) => v - from.canonical[i][k])));
  const moved = offsetsBetween(offsets, from, to), base = placed(STILL, to);
  return base.map((p, i) => qrot(frame.q, p.map((v, k) => v + moved[3 * i + k])).map((v, k) => frame.centre[k] + v * frame.size));
}


// ---- Seams: where the face opens (the mouth, each eye), each cage triangle and skin vertex above it (1) or below (-1),
// else 0, so each lip and lid binds only to the cage on its own side, and the skin's loose parts there (eyeballs, teeth,
// a tongue) left to ride the head. A side is the one reached first over the surface from well above or below: lids and
// lips meet only at their corners, or along a crease. GNM's lips, joined by its mouth's lining, part by its jaw instead
// (how near the other lip a lip's point lies to touch it, face sizes: about a millimetre)
const TOUCH = 0.012;
// (how far a lip's point faces up or down before that tells its side)
const FACING = 0.3;
export const SEAMS = [
  { upper: [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308], lower: [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308], band: 0.18, depth: 0.9, jaw: true },
  { upper: [33, 246, 161, 160, 159, 158, 157, 173, 133], lower: [33, 7, 163, 144, 145, 153, 154, 155, 133], band: 0.1, depth: -0.07, ahead: 0.12, lid: true },
  { upper: [263, 466, 388, 387, 386, 385, 384, 398, 362], lower: [263, 249, 390, 373, 374, 380, 381, 382, 362], band: 0.1, depth: -0.07, ahead: 0.12, lid: true },
];
// each side's points next to a point of the other side, by triangles (flat indices), where `near` (by the seam) says
function meetingOf(side, tris, near = () => true) {
  const out = new Int8Array(side.length);
  for (let t = 0; t < tris.length; t += 3) for (let a = 0; a < 3; a++) {
    const u = tris[t + a], v = tris[t + ((a + 1) % 3)], su = side[u], sv = side[v];
    if (su && sv && su !== sv) { if (near(u)) out[u] = su; if (near(v)) out[v] = sv; }
  }
  return out;
}
// each point's normal (flat, unit), outward from `middle` whichever way its triangles wind
export function normalsOf(positions, indices, middle) {
  const n = new Float64Array(positions.length), at = (i, k) => positions[3 * i + k];
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t], b = indices[t + 1], c = indices[t + 2], u = [0, 1, 2].map((k) => at(b, k) - at(a, k)), v = [0, 1, 2].map((k) => at(c, k) - at(a, k));
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) n[3 * i + k] += f[k];
  }
  let out = 0;
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; for (let k = 0; k < 3; k++) n[i + k] /= l; out += [0, 1, 2].reduce((a, k) => a + n[i + k] * (positions[i + k] - middle[k]), 0); }
  if (out < 0) for (let i = 0; i < n.length; i++) n[i] = -n[i];
  return n;
}
export function seamSides(cage, positions, mesh = MEDIAPIPE, indices = null) {
  const f = cageFrame(cage, mesh), back = [f.q[0], -f.q[1], -f.q[2], -f.q[3]], flat = (p) => qrot(back, sub(p, f.centre)).map((v) => v / f.size);
  const n = positions.length / 3, flats = new Float32Array(3 * n), cageFlat = new Float32Array(cage.flatMap(flat));
  for (let v = 0; v < n; v++) flats.set(flat([positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]]), 3 * v);
  const loose = indices ? looseParts(positions, indices, (v) => SEAMS.some((seam) => aboutSeam(seam, cage, mesh, flat)([flats[3 * v], flats[3 * v + 1], flats[3 * v + 2]]))) : new Uint8Array(n);
  const normals = indices && normalsOf(flats, indices, [0, 0, 0]);
  const sides = SEAMS.map((seam) => {
    const line = seam.upper.map((u, k) => flat(meanOf([cage[mesh.from[u]], cage[mesh.from[seam.lower[k]]]]))).sort((a, b) => a[0] - b[0]);
    const ends = [line[0][0], line.at(-1)[0]], front = Math.min(...line.map((p) => p[2])) - 0.15, top = Math.max(...line.map((p) => p[2])) + (seam.ahead ?? Infinity), { band, depth } = seam;
    const height = (x) => { for (let i = 1; i < line.length; i++) if (x <= line[i][0]) { const t = (x - line[i - 1][0]) / (line[i][0] - line[i - 1][0] || 1); return line[i - 1][1] + t * (line[i][1] - line[i - 1][1]); } return line.at(-1)[1]; };
    // (from just behind the seam to just ahead of it at the eyes, so glasses and the like are left out)
    const zoneOf = (at) => (v) => at[3 * v] > ends[0] - band && at[3 * v] < ends[1] + band && Math.abs(at[3 * v + 1] - height(at[3 * v])) < 3 * band && at[3 * v + 2] > front - depth && at[3 * v + 2] < top;
    const seedOf = (at) => (v) => { const h = at[3 * v + 1] - height(at[3 * v]); return Math.abs(h) > 2 * band ? Math.sign(h) : 0; };
    const sideOf = (at, idx, count) => { const out = new Int8Array(count); for (const [v, s] of overSkin(at, idx, zoneOf(at), seedOf(at))) out[v] = s; return out; };
    const points = seam.jaw && mesh.sides ? Int8Array.from(mesh.sides, (s, k) => (zoneOf(cageFlat)(k) ? s : 0)) : sideOf(cageFlat, mesh.tris, cage.length);
    const cageSide = Int8Array.from(mesh.triangles, (t) => Math.sign(t.reduce((a, k) => a + points[k], 0)));
    // (skin clearly nearer one side's cage than the other's takes its side, so the flood decides only where the sides meet;
    // but where the lips meet, its side is the way it faces: an upper lip's underside down, a lower lip's top up)
    const facing = (v) => { const up = seam.jaw ? normals[3 * v + 1] : 0; return Math.abs(up) > FACING && Math.abs(flats[3 * v + 1] - height(flats[3 * v])) < band / 3 ? -Math.sign(up) : 0; };
    const sided = [...points.keys()].filter((k) => points[k]), byCage = (v) => {
      const met = facing(v); if (met) return met;
      const near = [Infinity, Infinity];
      for (const k of sided) { const i = points[k] > 0 ? 0 : 1, d = Math.hypot(flats[3 * v] - cageFlat[3 * k], flats[3 * v + 1] - cageFlat[3 * k + 1], flats[3 * v + 2] - cageFlat[3 * k + 2]); if (d < near[i]) near[i] = d; }
      return Math.abs(near[0] - near[1]) > band / 4 ? Math.sign(near[1] - near[0]) : seedOf(flats)(v);
    };
    const skin = indices ? (() => { const out = new Int8Array(n); for (const [v, x] of overSkin(flats, indices, zoneOf(flats), byCage)) out[v] = x; return out; })() : Int8Array.from({ length: n }, (_, v) => (zoneOf(flats)(v) ? Math.sign(flats[3 * v + 1] - height(flats[3 * v])) : 0));
    // (an eye: its ball's points, face sizes about the cage's frame, and the sphere they lie on)
    let eye = null;
    if (seam.lid) {
      const [mid] = meanOf(line), balled = []; for (let v = 0; v < n; v++) if (loose[v] && Math.abs(flats[3 * v] - mid) < 0.2 && Math.abs(flats[3 * v + 1] - height(flats[3 * v])) < 0.2) balled.push(v);
      if (balled.length >= 4) eye = { balled, ...sphereOf(balled.map((v) => [flats[3 * v], flats[3 * v + 1], flats[3 * v + 2]])) };
    }
    // (where the lips meet, on the skin and on the cage: each side's points next to the other's)
    if (!seam.jaw) return { cage: cageSide, points, skin, eye };
    const ring = meetingOf(points, mesh.tris, (k) => Math.abs(cageFlat[3 * k + 1] - height(cageFlat[3 * k])) < band);
    const nearLine = (v) => Math.abs(flats[3 * v + 1] - height(flats[3 * v])) < band;
    const rim = indices && ring.includes(1) && ring.includes(-1) ? meetingOf(skin, indices, nearLine) : null;
    // (and where lips modelled shut touch, no triangle between them)
    if (rim) { const place = placeOf(flats), both = new Map(); skin.forEach((s, v) => { if (s) both.set(place[v], (both.get(place[v]) ?? 0) | (s > 0 ? 1 : 2)); }); skin.forEach((s, v) => { if (s && both.get(place[v]) === 3 && nearLine(v)) rim[v] = s; }); }
    const ringSide = Int8Array.from(mesh.triangles, (t) => t.reduce((a, k) => a || ring[k], 0));
    // (where the skin's lips touch, each lip's points there and the cage's triangles on that lip's own touching line)
    if (!mesh.lips || !indices) return { cage: cageSide, points, skin, rim, ring, ringSide };
    const lip = [...skin.keys()].filter((v) => skin[v] && nearLine(v)), apart = (a, b) => Math.hypot(flats[3 * a] - flats[3 * b], flats[3 * a + 1] - flats[3 * b + 1], flats[3 * a + 2] - flats[3 * b + 2]);
    const touch = new Int8Array(n); for (const a of lip) if (lip.some((b) => skin[b] === -skin[a] && apart(a, b) < TOUCH)) touch[a] = skin[a];
    const on = mesh.lips.map((ks) => new Set(ks)), lipSide = Int8Array.from(mesh.triangles, (t) => (t.some((k) => on[0].has(k)) ? 1 : 0) - (t.some((k) => on[1].has(k)) ? 1 : 0));
    return { cage: cageSide, points, skin, rim, ring, ringSide, touch, lipSide };
  });
  return { sides, loose };
}
// the sphere points lie nearest ({ centre, radius }), by least squares on |p|² = 2 c·p + k
function sphereOf(points) {
  const M = Array.from({ length: 4 }, () => new Array(5).fill(0));
  for (const p of points) { const r = [p[0], p[1], p[2], 1], y = dot(p, p); for (let a = 0; a < 4; a++) { for (let b = 0; b < 4; b++) M[a][b] += r[a] * r[b]; M[a][4] += r[a] * y; } }
  const x = solved(M.map((r) => r.slice(0, 4)), M.map((r) => r[4])), centre = [x[0] / 2, x[1] / 2, x[2] / 2];
  return { centre, radius: Math.sqrt(x[3] + dot(centre, centre)) };
}
// whether a point (face sizes, the face's axes) lies about a seam's middle, behind it: where its loose parts are
function aboutSeam({ upper, lower, band }, cage, mesh, flat) {
  const line = upper.map((u, k) => flat(meanOf([cage[mesh.from[u]], cage[mesh.from[lower[k]]]]))), middle = meanOf(line), reach = Math.max(Math.max(...line.map((p) => p[0])) - Math.min(...line.map((p) => p[0])), 4 * band) * 0.75;
  // (behind it, as eyeballs and teeth are, or well ahead of it, as glasses are)
  return (q) => { const off = Math.hypot(q[0] - middle[0], q[1] - middle[1]); return (off < reach && q[2] < middle[2] + band && q[2] > middle[2] - 2 * reach) || (off < 1.6 * reach && q[2] > middle[2] + 2 * band); };
}
// each point of a mesh's parts (points welded where they meet) lying wholly where `inside` holds
function looseParts(positions, indices, inside) {
  const n = positions.length / 3, root = Int32Array.from({ length: n }, (_, v) => v), find = (v) => { while (root[v] !== v) v = root[v] = root[root[v]]; return v; };
  placeOf(positions).forEach((w, v) => { root[find(v)] = find(w); });
  for (let t = 0; t < indices.length; t += 3) for (let e = 1; e < 3; e++) root[find(indices[t + e])] = find(indices[t]);
  const out = new Uint8Array(n), whole = new Map();
  for (let v = 0; v < n; v++) { const r = find(v); whole.set(r, (whole.get(r) ?? true) && inside(v)); }
  for (let v = 0; v < n; v++) out[v] = whole.get(find(v)) ? 1 : 0;
  return out;
}

// each point's first at the same place
function placeOf(positions) {
  const id = new Map();
  return Int32Array.from({ length: positions.length / 3 }, (_, v) => { const k = `${Math.round(positions[3 * v] * 1e5)},${Math.round(positions[3 * v + 1] * 1e5)},${Math.round(positions[3 * v + 2] * 1e5)}`; return id.get(k) ?? id.set(k, v).get(k); });
}
// Each point's first of those it is one with: split only by a seam of the texture, whose edges two triangles share. Skins
// that touch (lips modelled shut, four triangles at an edge) stay apart
export function weldOf(positions, indices) {
  const place = placeOf(positions), root = Int32Array.from(place.keys()), find = (v) => { while (root[v] !== v) v = root[v] = root[root[v]]; return v; }, edges = new Map();
  for (let t = 0; t < indices.length; t += 3) for (let e = 0; e < 3; e++) {
    let a = indices[t + e], b = indices[t + ((e + 1) % 3)]; if (place[a] > place[b]) [a, b] = [b, a];
    const k = place[a] * place.length + place[b]; (edges.get(k) ?? edges.set(k, []).get(k)).push([a, b]);
  }
  for (const uses of edges.values()) if (uses.length === 2) for (const k of [0, 1]) root[find(uses[1][k])] = find(uses[0][k]);
  return root.map((_, v) => find(v));
}

// A skin's normals turned as its surface turns from `rest` (its authored ones kept there), only about the points that
// move (`verts`): (positions, out) => out
export function normalsFollowing(rest, indices, authored, verts) {
  const weld = weldOf(rest, indices), moving = new Set(Array.from(verts, (v) => weld[v])), tris = [];
  for (let t = 0; t < indices.length; t += 3) { const tri = [indices[t], indices[t + 1], indices[t + 2]]; if (tri.some((v) => moving.has(weld[v]))) tris.push(...tri); }
  const turning = Int32Array.from(new Set(tris)).filter((v) => moving.has(weld[v])), sums = new Float32Array(rest.length);
  const facing = (at) => {
    sums.fill(0);
    for (let t = 0; t < tris.length; t += 3) {
      const a = 3 * tris[t], b = 3 * tris[t + 1], c = 3 * tris[t + 2], ux = at[b] - at[a], uy = at[b + 1] - at[a + 1], uz = at[b + 2] - at[a + 2], vx = at[c] - at[a], vy = at[c + 1] - at[a + 1], vz = at[c + 2] - at[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      for (let k = 0; k < 3; k++) { const o = 3 * weld[tris[t + k]]; sums[o] += x; sums[o + 1] += y; sums[o + 2] += z; }
    }
    for (const v of moving) { const o = 3 * v, l = Math.hypot(sums[o], sums[o + 1], sums[o + 2]) || 1; for (let k = 0; k < 3; k++) sums[o + k] /= l; }
    return sums;
  };
  const from = facing(rest).slice();
  return (positions, out) => {
    const to = facing(positions);
    for (const v of turning) {
      // (the least turn taking the surface's way at rest to its way now)
      const o = 3 * weld[v], i = 3 * v, [a, b, c] = [from[o], from[o + 1], from[o + 2]], [d, e, f] = [to[o], to[o + 1], to[o + 2]], [x, y, z] = [authored[i], authored[i + 1], authored[i + 2]];
      const cos = a * d + b * e + c * f, p = b * f - c * e, q = c * d - a * f, r = a * e - b * d, k = (p * x + q * y + r * z) / Math.max(1 + cos, 1e-3);
      out[i] = x * cos + q * z - r * y + p * k; out[i + 1] = y * cos + r * x - p * z + q * k; out[i + 2] = z * cos + p * y - q * x + r * k;
    }
    return out;
  };
}

// Each point of a zone of a mesh (points welded where they are one) and the side of the seed nearest it over its edges
function overSkin(positions, indices, zone, seedOf) {
  const weld = weldOf(positions, indices);
  const edges = new Map(), link = (a, b) => { if (a === b) return; (edges.get(a) ?? edges.set(a, []).get(a)).push(b); };
  for (let t = 0; t < indices.length; t += 3) for (let e = 0; e < 3; e++) { const a = weld[indices[t + e]], b = weld[indices[t + (e + 1) % 3]]; if (zone(a) && zone(b)) { link(a, b); link(b, a); } }
  const dist = new Map(), side = new Map(), open = [];
  for (const v of edges.keys()) { const s = seedOf(v); if (s) { dist.set(v, 0); side.set(v, s); open.push(v); } }
  const len = (a, b) => Math.hypot(positions[3 * a] - positions[3 * b], positions[3 * a + 1] - positions[3 * b + 1], positions[3 * a + 2] - positions[3 * b + 2]);
  while (open.length) {
    let i = 0; for (let j = 1; j < open.length; j++) if (dist.get(open[j]) < dist.get(open[i])) i = j;
    const v = open[i]; open[i] = open.at(-1); open.pop();
    for (const w of edges.get(v)) { const d = dist.get(v) + len(v, w); if (d < (dist.get(w) ?? Infinity)) { if (!dist.has(w)) open.push(w); dist.set(w, d); side.set(w, side.get(v)); } }
  }
  const out = []; for (let v = 0; v < weld.length; v++) if (side.has(weld[v])) out.push([v, side.get(weld[v])]);
  return out;
}

// ---- A cage hugging a skin (positions and indices, the cage's space): each cage point within `reach` face sizes of the
// skin pulled onto the nearest point of its surface on its own side of each seam, so lips meet lips and lids lids (a
// seam's own points onto its nearest skin point, the skin's edge being its points), the pulls spread over the cage, so
// points away from the skin (a mouth's lining) follow their neighbours
export function hugSkin(cage, mesh, positions, indices, reach = 0.08, rounds = 3) {
  const near = Array.from(cage, () => []), at = (v) => [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]];
  const edge = new Set(SEAMS.flatMap((seam) => [...seam.upper, ...seam.lower].map((u) => mesh.from[u])));
  for (const [a, b, c] of mesh.triangles) for (const [u, v] of [[a, b], [b, c], [c, a]]) { near[u].push(v); near[v].push(u); }
  let out = cage.map((p) => [...p]);
  for (let r = 0; r < rounds; r++) {
    const R = reach * cageFrame(out, mesh).size, { sides, loose } = seamSides(out, positions, mesh, indices), grid = new Map(), cell = (v) => Math.floor(v / R);
    // (each skin triangle in every cell its bounds cover)
    for (let t = 0; t < indices.length; t += 3) {
      const tri = [indices[t], indices[t + 1], indices[t + 2]]; if (tri.some((v) => loose[v])) continue;
      const ps = tri.map(at), lo = [0, 1, 2].map((k) => cell(Math.min(ps[0][k], ps[1][k], ps[2][k]))), hi = [0, 1, 2].map((k) => cell(Math.max(ps[0][k], ps[1][k], ps[2][k])));
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const k = `${x},${y},${z}`; (grid.get(k) ?? grid.set(k, []).get(k)).push(t); }
    }
    const pull = out.map((c, i) => {
      let best = null, bd = R;
      const [x, y, z] = c.map(cell), seen = new Set();
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const t of grid.get(`${x + dx},${y + dy},${z + dz}`) ?? []) {
        if (seen.has(t)) continue; seen.add(t);
        const tri = [indices[t], indices[t + 1], indices[t + 2]];
        if (tri.some((v) => sides.some((s) => s.points[i] && s.skin[v] && s.points[i] !== s.skin[v]))) continue;
        for (const q of edge.has(i) ? tri.map(at) : [closestOnTriangle(c, ...tri.map(at))]) { const d = Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]); if (d < bd) { bd = d; best = q; } }
      }
      return best && best.map((v, k) => v - c[k]);
    });
    let moved = pull.map((d) => d ?? [0, 0, 0]);
    for (let it = 0; it < 8; it++) moved = moved.map((d, i) => { const m = meanOf(near[i].map((j) => moved[j])); return pull[i] ? pull[i].map((v, k) => 0.5 * v + 0.5 * m[k]) : m; });
    out = out.map((c, i) => c.map((v, k) => v + moved[i][k]));
  }
  return out;
}

// the point of triangle abc nearest p (Ericson, Real-Time Collision Detection 5.1.5)
function closestOnTriangle(p, a, b, c) {
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], plus = (u, v, t) => u.map((x, k) => x + t * v[k]);
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap); if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) return plus(a, ab, d1 / (d1 - d3));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) return plus(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return plus(b, sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6)));
  const den = 1 / (va + vb + vc); return plus(plus(a, ab, vb * den), ac, vc * den);
}

// A cage bent smoothly so each pin's point is where it is pinned (pins: { point, at }, the model's space), each pin
// reaching `reach` eye widths and never across a lip or lid seam
export function pinnedCage(cage, mesh, pins, reach = 0.4) {
  if (!pins.length) return cage;
  const R = reach * cageFrame(cage, mesh).size, { sides } = seamSides(cage, Float64Array.from(cage.flat()), mesh, mesh.triangles.flat()), at = pins.map((p) => p.point);
  const near = (i, j) => (sides.some((s) => s.points[i] && s.points[j] && s.points[i] !== s.points[j]) ? 0 : Math.exp(-((Math.hypot(...sub(cage[i], cage[j])) / R) ** 2)));
  const K = at.map((i) => at.map((j) => near(i, j))), w = [0, 1, 2].map((k) => solved(K, pins.map((p) => p.at[k] - cage[p.point][k])));
  return cage.map((q, i) => { const ks = at.map((j) => near(i, j)); return q.map((v, k) => v + ks.reduce((a, c, n) => a + c * w[k][n], 0)); });
}
// x with A x = b (A square, by Gaussian elimination with partial pivoting)
function solved(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    const p = M.reduce((best, r, i) => (i >= c && Math.abs(r[c]) > Math.abs(M[best][c]) ? i : best), c); [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) x[r] = (M[r][n] - M[r].slice(r + 1, n).reduce((a, v, k) => a + v * x[r + 1 + k], 0)) / M[r][r];
  return x;
}
