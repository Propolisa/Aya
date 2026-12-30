// Which way a place of skin faces as it rests, kept in the fourth number of where it rests: two shares of 2047 on an eight-sided unfolding, whole numbers a float holds exactly (card.js packs it the same on the card, skin-shade.js unfolds it).
const MOST = 2047, NEXT = 2048;
export function keptWay([x, y, z]) { const all = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1, a = x / all, b = y / all, [u, v] = z >= 0 ? [a, b] : [(1 - Math.abs(b)) * (a >= 0 ? 1 : -1), (1 - Math.abs(a)) * (b >= 0 ? 1 : -1)]; return Math.round((u * 0.5 + 0.5) * MOST) + NEXT * Math.round((v * 0.5 + 0.5) * MOST); }
export function wayOf(kept) { const k = Math.floor(kept / NEXT), u = (kept - NEXT * k) / (MOST / 2) - 1, v = k / (MOST / 2) - 1, z = 1 - Math.abs(u) - Math.abs(v), t = Math.max(-z, 0), n = [u - t * (u >= 0 ? 1 : -1), v - t * (v >= 0 ? 1 : -1), z], l = Math.hypot(...n); return n.map((q) => q / l); }
/** `rest` (four a place) with each place's way kept in it, from a mesh's own `places` and `normals` (three each), which may lie and be turned or mirrored otherwise */
export function withWays(rest, places, normals) {
  const n = rest.length / 4, mean = (a, k) => [0, 1, 2].map((e) => { let s = 0; for (let v = 0; v < n; v++) s += a[k * v + e]; return s / n; }), p0 = mean(places, 3), q0 = mean(rest, 4), A = Array.from({ length: 3 }, () => [0, 0, 0]), C = Array.from({ length: 3 }, () => [0, 0, 0]);
  for (let v = 0; v < n; v++) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { A[i][j] += (rest[4 * v + i] - q0[i]) * (places[3 * v + j] - p0[j]); C[i][j] += (places[3 * v + i] - p0[i]) * (places[3 * v + j] - p0[j]); }
  const minor = (m, r, c) => { const [a, b] = [0, 1, 2].filter((i) => i !== r), [d, e] = [0, 1, 2].filter((i) => i !== c); return (m[a][d] * m[b][e] - m[a][e] * m[b][d]) * ((r + c) % 2 ? -1 : 1); }, det = (m) => [0, 1, 2].reduce((s, c) => s + m[0][c] * minor(m, 0, c), 0), over = det(C);
  // (how the mesh's axes lie in the skin's, and by its cofactors how a normal goes)
  const M = A.map((row) => [0, 1, 2].map((j) => row.reduce((s, q, k) => s + (q * minor(C, j, k)) / over, 0))), side = Math.sign(det(M)) || 1, out = Float32Array.from(rest);
  for (let v = 0; v < n; v++) out[4 * v + 3] = keptWay([0, 1, 2].map((i) => side * [0, 1, 2].reduce((s, j) => s + minor(M, i, j) * normals[3 * v + j], 0))); return out;
}
