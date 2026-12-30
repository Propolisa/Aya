// GNM's identity off the camera: its model loaded once, and how each identity component moves its vertices, for shaping a
// Character's face by hand
import { DEV_SERVER } from '../../core/dev-server.js';
import { GNM_REPO, gnmFile } from '../engines.js';
import { loadGnm } from './gnm.js';
import { normalsOf } from '../../clips/face-cage.js';

// GNM's identity components, in order, as its model names them
const GROUPS = [['head', 170], ['eyes', 3], ['teeth', 80]];
export const IDENTITY_NAMES = GROUPS.flatMap(([group, n]) => Array.from({ length: n }, (_, k) => `${group}_${String(k).padStart(3, '0')}`));
export const TEETH = IDENTITY_NAMES.flatMap((name, k) => (name.startsWith('teeth') ? [k] : []));

let model = null;
export const gnmShape = () => (model ??= loadGnm((path) => fetch(DEV_SERVER ? `/api/mocap/models/${gnmFile(path)}` : `${GNM_REPO}/resolve/main/${path}`)));

// how GNM's vertex `g` moves for one unit of component k (GNM's space, m)
export function basisAt(gnm, k, g) {
  const B = gnm.arrays.identity_basis, o = k * gnm.numVertices * 3 + 3 * g;
  return [B[o], B[o + 1], B[o + 2]];
}
// the components moving the given vertices most (by `axes`, the move into the model's space), largest first
export function strongest(gnm, vertices, axes, count = 6) {
  return IDENTITY_NAMES.map((name, k) => ({ k, name, reach: Math.max(...Array.from(vertices, (g) => Math.hypot(...moved(axes, basisAt(gnm, k, g))))) }))
    .sort((a, b) => b.reach - a.reach).slice(0, count);
}
// a move in GNM's space in a model's (axes: 3x3, columns GNM's x, y, z)
export const moved = (axes, [x, y, z]) => [0, 1, 2].map((r) => axes[r] * x + axes[3 + r] * y + axes[6 + r] * z);
// points moved by a change of one component (`by` units) at GNM's vertices under them
export const reshaped = (gnm, points, vertices, axes, k, by) => points.map((p, i) => { const d = moved(axes, basisAt(gnm, k, vertices[i])); return p.map((v, j) => v + by * d[j]); });

// ---- GNM fitted to a model's own skin: its head's identity, turn, size and place found by rounds of closest points, each
// a least squares step on the distance along the skin's normals, GNM's identity prior a unit normal against `sigma` m
// of misfit. `fit`: { identity, neutral, axes, origin } (a model point is origin + axes * GNM's point); `vertices` the
// GNM vertices fitted, `triangles` theirs (indices into vertices); `skin` its points (flat, the model's space) and
// triangles. The fit as given, with identity, axes and origin fitted, and the misfit before and after (rms, m).
const HEAD = GROUPS[0][1];
export function fitToSkin(gnm, fit, vertices, triangles, skin, indices, { rounds = 10, sigma = 0.0015, reach = 0.012, used = 3000 } = {}) {
  let { identity, axes, origin } = fit, before = null, after = null;
  identity = Float64Array.from(identity); axes = Float64Array.from(axes); origin = Float64Array.from(origin);
  const { template: T, identity_basis: B, expression_basis: E } = gnm.arrays, V = gnm.numVertices * 3;
  const base = Float64Array.from(vertices.flatMap((g) => [T[3 * g], T[3 * g + 1], T[3 * g + 2]]));
  fit.neutral?.forEach((w, e) => { if (w) vertices.forEach((g, i) => { for (let k = 0; k < 3; k++) base[3 * i + k] += w * E[e * V + 3 * g + k]; }); });
  const ours = (id) => { const out = Float64Array.from(base); for (let k = 0; k < id.length; k++) if (id[k]) vertices.forEach((g, i) => { for (let j = 0; j < 3; j++) out[3 * i + j] += id[k] * B[k * V + 3 * g + j]; }); return out; };
  const placedOf = (g) => { const out = new Float64Array(g.length); for (let i = 0; i < g.length; i += 3) for (let r = 0; r < 3; r++) out[i + r] = origin[r] + axes[r] * g[i] + axes[3 + r] * g[i + 1] + axes[6 + r] * g[i + 2]; return out; };
  const middle = [0, 1, 2].map((k) => { let s = 0; for (let i = k; i < base.length; i += 3) s += base[i]; return s / vertices.length; });
  const skinNormals = normalsOf(skin, indices, meanFlat(placedOf(Float64Array.from(middle))));
  const cell = reach, grid = new Map(), key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  for (let v = 0; v < skin.length / 3; v++) { const k = key(skin[3 * v], skin[3 * v + 1], skin[3 * v + 2]); (grid.get(k) ?? grid.set(k, []).get(k)).push(v); }
  const step = Math.max(1, Math.floor(vertices.length / used)), U = HEAD + 7;
  for (let round = 0; round <= rounds; round++) {
    const P = placedOf(ours(identity)), c = meanFlat(P), normals = normalsOf(P, triangles.flat(), c);
    const H = new Float64Array(U * U), g = new Float64Array(U), row = new Float64Array(U);
    let sum = 0, count = 0;
    for (let i = 0; i < vertices.length; i += step) {
      const p = [P[3 * i], P[3 * i + 1], P[3 * i + 2]], [cx, cy, cz] = p.map((v) => Math.floor(v / cell));
      let best = -1, bd = reach;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const v of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
        const d = Math.hypot(skin[3 * v] - p[0], skin[3 * v + 1] - p[1], skin[3 * v + 2] - p[2]); if (d < bd && dot3(normals, i, skinNormals, v) > 0.6) { bd = d; best = v; }
      }
      if (best < 0) continue;
      const n = [skinNormals[3 * best], skinNormals[3 * best + 1], skinNormals[3 * best + 2]], r = n.reduce((a, nk, k) => a + nk * (skin[3 * best + k] - p[k]), 0);
      sum += r * r; count++;
      // (each identity component's move of this point, turned into the model's space, along the normal)
      for (let k = 0; k < HEAD; k++) { const o = k * V + 3 * vertices[i], m = [0, 1, 2].map((rr) => axes[rr] * B[o] + axes[3 + rr] * B[o + 1] + axes[6 + rr] * B[o + 2]); row[k] = n[0] * m[0] + n[1] * m[1] + n[2] * m[2]; }
      const q = p.map((v, k) => v - c[k]);
      row.set([q[1] * n[2] - q[2] * n[1], q[2] * n[0] - q[0] * n[2], q[0] * n[1] - q[1] * n[0], n[0], n[1], n[2], q[0] * n[0] + q[1] * n[1] + q[2] * n[2]], HEAD);
      const w = 1 / (sigma * sigma * (1 + (r / (2 * sigma)) ** 2));
      for (let a = 0; a < U; a++) { if (!row[a]) continue; g[a] += w * row[a] * r; for (let b = a; b < U; b++) H[a * U + b] += w * row[a] * row[b]; }
    }
    const rms = Math.sqrt(sum / Math.max(1, count)); if (round === 0) before = rms; after = rms;
    if (round === rounds) break;
    for (let a = 0; a < U; a++) for (let b = 0; b < a; b++) H[a * U + b] = H[b * U + a];
    for (let k = 0; k < HEAD; k++) { H[k * U + k] += 1; g[k] -= identity[k]; }
    for (let k = HEAD; k < U; k++) H[k * U + k] += 1e-9;
    const x = solveDense(H, g, U);
    for (let k = 0; k < HEAD; k++) identity[k] += x[k];
    const [wx, wy, wz, tx, ty, tz, s] = x.slice(HEAD), turn = rodrigues(wx, wy, wz), grow = 1 + s;
    const turned = (m) => [0, 1, 2].map((r) => grow * (turn[3 * r] * m[0] + turn[3 * r + 1] * m[1] + turn[3 * r + 2] * m[2]));
    for (let col = 0; col < 3; col++) axes.set(turned([axes[3 * col], axes[3 * col + 1], axes[3 * col + 2]]), 3 * col);
    const o = turned([origin[0] - c[0], origin[1] - c[1], origin[2] - c[2]]); origin = Float64Array.from([c[0] + o[0] + tx, c[1] + o[1] + ty, c[2] + o[2] + tz]);
  }
  return { ...fit, identity: Array.from(identity), axes: Array.from(axes), origin: Array.from(origin), before, after, ours: (vs) => placedOf(oursAt(vs)) };
  // (GNM's points for other vertices, as fitted)
  function oursAt(vs) { const out = Float64Array.from(vs.flatMap((gv) => [T[3 * gv], T[3 * gv + 1], T[3 * gv + 2]])); fit.neutral?.forEach((w, e) => { if (w) vs.forEach((gv, i) => { for (let k = 0; k < 3; k++) out[3 * i + k] += w * E[e * V + 3 * gv + k]; }); }); for (let k = 0; k < identity.length; k++) if (identity[k]) vs.forEach((gv, i) => { for (let j = 0; j < 3; j++) out[3 * i + j] += identity[k] * B[k * V + 3 * gv + j]; }); return out; }
}
const meanFlat = (P) => [0, 1, 2].map((k) => { let s = 0; for (let i = k; i < P.length; i += 3) s += P[i]; return s / (P.length / 3); });
const dot3 = (a, i, b, j) => a[3 * i] * b[3 * j] + a[3 * i + 1] * b[3 * j + 1] + a[3 * i + 2] * b[3 * j + 2];
const rodrigues = (x, y, z) => {
  const a = Math.hypot(x, y, z); if (a < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const [u, v, w] = [x / a, y / a, z / a], c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return [t * u * u + c, t * u * v - s * w, t * u * w + s * v, t * u * v + s * w, t * v * v + c, t * v * w - s * u, t * u * w - s * v, t * v * w + s * u, t * w * w + c];
};
function solveDense(A, b, n) {
  const M = Float64Array.from(A), x = Float64Array.from(b);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r * n + c]) > Math.abs(M[p * n + c])) p = r;
    if (p !== c) { for (let k = 0; k < n; k++) [M[c * n + k], M[p * n + k]] = [M[p * n + k], M[c * n + k]]; [x[c], x[p]] = [x[p], x[c]]; }
    for (let r = c + 1; r < n; r++) { const f = M[r * n + c] / M[c * n + c]; if (!f) continue; for (let k = c; k < n; k++) M[r * n + k] -= f * M[c * n + k]; x[r] -= f * x[c]; }
  }
  for (let r = n - 1; r >= 0; r--) { let s = x[r]; for (let k = r + 1; k < n; k++) s -= M[r * n + k] * x[k]; x[r] = s / M[r * n + r]; }
  return x;
}
