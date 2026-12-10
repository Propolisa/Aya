// The turn (w, x, y, z) best taking one set of points onto another, both about their own middles, each pair counting by
// its weight (all alike when none are given)
export function turnBetween(a, b, weights = null) {
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  a.forEach((p, i) => { const w = weights?.[i] ?? 1; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r][c] += w * p[r] * b[i][c]; });
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S;
  const N = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, -xx + yy - zz, yz + zy], [xy - yx, zx + xz, yz + zy, -xx - yy + zz]];
  const shift = N.reduce((m, r) => m + r.reduce((a, v) => a + Math.abs(v), 0), 0);
  let q = [1, 0, 0, 0];
  for (let it = 0; it < 60; it++) { const n = N.map((r, i) => r.reduce((a, v, j) => a + v * q[j], 0) + shift * q[i]), l = Math.hypot(...n); q = n.map((v) => v / l); }
  return q;
}
