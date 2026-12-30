// What of a body lies under a garment, vertex by vertex, both at rest: 0 in the open to 1 well inside, so a drawing can have the garment before it where the two meet
const NEAR = 0.05, FADE = 0.03, CELL = NEAR;
const keyOf = (x, y, z) => (Math.floor(x / CELL) + 512) * 1048576 + (Math.floor(y / CELL) + 512) * 1024 + Math.floor(z / CELL) + 512, ease = (t) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
/** `garment` { positions, indices, faces } (faces 1 where a vertex is on its outer side; none: all are), `positions` the body's: under it is what has the garment within 5 cm on its way out, fading in over 3 cm from the garment's own edges */
export function beneathOf({ positions: G, indices, faces = null }, positions) {
  const outer = (v) => !faces || faces[v] === 1, count = G.length / 3, normals = new Float64Array(3 * count), place = (v) => `${Math.round(G[3 * v] * 1e5)} ${Math.round(G[3 * v + 1] * 1e5)} ${Math.round(G[3 * v + 2] * 1e5)}`, weld = new Map(), one = Int32Array.from({ length: count }, (_, v) => { const k = place(v); if (!weld.has(k)) weld.set(k, v); return weld.get(k); }), edges = new Map();
  for (let t = 0; t < indices.length; t += 3) {
    const c = [0, 1, 2].map((k) => indices[t + k]); if (!c.every(outer)) continue; const [a, b, d] = c.map((v) => 3 * one[v]), u = [0, 1, 2].map((e) => G[b + e] - G[a + e]), w = [0, 1, 2].map((e) => G[d + e] - G[a + e]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const v of [a, b, d]) for (let e = 0; e < 3; e++) normals[v + e] += n[e]; for (const [p, q] of [[a, b], [b, d], [d, a]]) { const k = p < q ? `${p} ${q}` : `${q} ${p}`; edges.set(k, (edges.get(k) ?? 0) + 1); }
  }
  // (its hem, neck and cuffs, and how far each of its places is from them)
  const rim = new Map(), cells = new Map(), into = (map, v) => { const k = keyOf(G[v], G[v + 1], G[v + 2]); if (map.has(k)) map.get(k).push(v); else map.set(k, [v]); }, seen = new Set(); for (const [k, n] of edges) if (n === 1) for (const v of k.split(' ').map(Number)) if (!seen.has(v)) { seen.add(v); into(rim, v); }
  const nearest = (map, x, y, z, ok = null) => { let best = NEAR * NEAR, at = -1; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let l = -1; l <= 1; l++) for (const v of map.get(keyOf(x + i * CELL, y + j * CELL, z + l * CELL)) ?? []) { const d = (G[v] - x) ** 2 + (G[v + 1] - y) ** 2 + (G[v + 2] - z) ** 2; if (d < best && (!ok || ok(v))) { best = d; at = v; } } return [at, Math.sqrt(best)]; };
  for (let v = 0; v < count; v++) if (one[v] === v && normals.subarray(3 * v, 3 * v + 3).some(Boolean)) into(cells, 3 * v);
  const way = Math.sign(volumeOf(G, indices, outer)) || 1;
  return Float32Array.from({ length: positions.length / 3 }, (_, k) => {
    const [x, y, z] = [0, 1, 2].map((e) => positions[3 * k + e]), [v] = nearest(cells, x, y, z); if (v < 0 || way * ((G[v] - x) * normals[v] + (G[v + 1] - y) * normals[v + 1] + (G[v + 2] - z) * normals[v + 2]) <= 0) return 0;
    return ease(nearest(rim, G[v], G[v + 1], G[v + 2])[1] / FADE);
  });
}
// (which way its triangles wind: its volume as if it were closed)
function volumeOf(G, indices, outer) { let sum = 0; for (let t = 0; t < indices.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => indices[t + k]); if (!outer(a) || !outer(b) || !outer(c)) continue; const [p, q, r] = [a, b, c].map((v) => [G[3 * v], G[3 * v + 1], G[3 * v + 2]]); sum += p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0]); } return sum; }
