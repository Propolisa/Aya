// A triangle surface's closest point queries, on a uniform grid of its triangles' bounds: plain arrays, so a page, a
// worker or Node build the same. closest(x, y, z, limit, facing) gives the triangle, its barycentric weights and the point
// (triangle -1 when none lies within limit), among the triangles facing within 90 degrees of `facing` when given.
// hit(origin, direction, length, facing) gives the first triangle a ray meets within its length, the same way.
export function surfaceOf(positions, indices, cell = 0.015) {
  const grid = new Map(), at = (v) => Math.floor(v / cell), low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (const v of indices) for (let e = 0; e < 3; e++) { const c = at(positions[3 * v + e]); if (c < low[e]) low[e] = c; if (c > high[e]) high[e] = c; }
  // (cells numbered within their own box, for a map finds small whole numbers many times as fast as large ones)
  const [li, lj, lk] = low, [hi, hj, hk] = high, wide = hj - lj + 1, deep = hk - lk + 1, key = (i, j, k) => ((i - li) * wide + (j - lj)) * deep + (k - lk);
  const count = indices.length / 3, stamp = new Uint32Array(count), faces = new Float64Array(3 * count);
  for (let t = 0; t < count; t++) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[3 * t + k]), P = positions;
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], w = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    faces.set([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], 3 * t);
    for (let c = 0; c < 3; c++) for (let e = 0; e < 3; e++) { const v = positions[3 * indices[3 * t + c] + e]; lo[e] = Math.min(lo[e], v); hi[e] = Math.max(hi[e], v); }
    for (let i = at(lo[0]); i <= at(hi[0]); i++) for (let j = at(lo[1]); j <= at(hi[1]); j++) for (let k = at(lo[2]); k <= at(hi[2]); k++) {
      const s = key(i, j, k), list = grid.get(s); if (list) list.push(t); else grid.set(s, [t]);
    }
  }
  const out = { triangle: -1, u: 0, v: 0, w: 0, point: [0, 0, 0], distance: Infinity };
  let query = 0;
  // (the nearest within a shell of cells grown until no nearer triangle can lie beyond it)
  function closest(x, y, z, limit = 2, facing = null) {
    out.triangle = -1; out.distance = Infinity; query++;
    const ci = at(x), cj = at(y), ck = at(z);
    for (let r = 0; r * cell <= limit + cell; r++) {
      if (out.triangle >= 0 && (r - 1) * cell > out.distance) break;
      for (let i = Math.max(li, ci - r); i <= Math.min(hi, ci + r); i++) for (let j = Math.max(lj, cj - r); j <= Math.min(hj, cj + r); j++) {
        const edge = Math.abs(i - ci) === r || Math.abs(j - cj) === r;
        for (let k = ck - r; k <= ck + r; k += edge ? 1 : 2 * r || 1) {
          if (k < lk || k > hk) continue; const list = grid.get(key(i, j, k)); if (!list) continue;
          for (const t of list) {
            if (stamp[t] === query) continue; stamp[t] = query;
            if (!facing || faces[3 * t] * facing[0] + faces[3 * t + 1] * facing[1] + faces[3 * t + 2] * facing[2] > 0) nearest(t, x, y, z);
          }
        }
      }
    }
    if (out.distance > limit) out.triangle = -1;
    return out;
  }
  function nearest(t, px, py, pz) {
    const a = 3 * indices[3 * t], b = 3 * indices[3 * t + 1], c = 3 * indices[3 * t + 2], P = positions;
    const [u, v, w] = barycentric(P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2], px, py, pz);
    const qx = u * P[a] + v * P[b] + w * P[c], qy = u * P[a + 1] + v * P[b + 1] + w * P[c + 1], qz = u * P[a + 2] + v * P[b + 2] + w * P[c + 2], d = Math.hypot(px - qx, py - qy, pz - qz);
    if (d < out.distance) { out.triangle = t; out.u = u; out.v = v; out.w = w; out.distance = d; out.point = [qx, qy, qz]; }
  }
  // (the cells along the ray a quarter cell apart, nearest first, until a hit lies before them)
  function hit(o, d, length, facing = null) {
    out.triangle = -1; out.distance = Infinity; query++;
    for (let s = 0; s <= length + cell; s += cell / 4) {
      if (out.distance < s - cell) break;
      const i = at(o[0] + d[0] * s), j = at(o[1] + d[1] * s), k = at(o[2] + d[2] * s); if (i < li || i > hi || j < lj || j > hj || k < lk || k > hk) continue; const list = grid.get(key(i, j, k)); if (!list) continue;
      for (const t of list) {
        if (stamp[t] === query) continue; stamp[t] = query;
        if (!facing || faces[3 * t] * facing[0] + faces[3 * t + 1] * facing[1] + faces[3 * t + 2] * facing[2] > 0) crossing(t, o, d, length);
      }
    }
    return out;
  }
  // (Moller-Trumbore)
  function crossing(t, o, d, length) {
    const a = 3 * indices[3 * t], b = 3 * indices[3 * t + 1], c = 3 * indices[3 * t + 2], P = positions;
    const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-14) return;
    const f = 1 / det, s = [o[0] - P[a], o[1] - P[a + 1], o[2] - P[a + 2]], v = f * (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]);
    if (v < 0 || v > 1) return;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], w = f * (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]);
    if (w < 0 || v + w > 1) return;
    const along = f * (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]);
    if (along < 0 || along > length || along >= out.distance) return;
    out.triangle = t; out.u = 1 - v - w; out.v = v; out.w = w; out.distance = along; out.point = [o[0] + d[0] * along, o[1] + d[1] * along, o[2] + d[2] * along];
  }
  return { closest, hit };
}

// the barycentric weights of the point of triangle abc nearest p (Ericson, Real-Time Collision Detection 5.1.5)
function barycentric(ax, ay, az, bx, by, bz, cx, cy, cz, px, py, pz) {
  const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az, apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
  const bpx = px - bx, bpy = py - by, bpz = pz - bz, d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [1 - v, v, 0]; }
  const cpx = px - cx, cpy = py - cy, cpz = pz - cz, d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [1 - w, 0, w]; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return [0, 1 - w, w]; }
  const s = 1 / (va + vb + vc), v = vb * s, w = vc * s;
  return [1 - v - w, v, w];
}
