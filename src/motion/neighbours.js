// The rows near a point, weighted so the weights change continuously as the point moves, even where the neighbours
// change. Rows are kept sorted by their first coordinate (the widest, as a principal component is), and a search walks
// out from the point along it, stopping where that coordinate alone is past what it still needs. Both weightings answer
// [row, weight] pairs summing to 1.

// rows (a flat array, `dims` per row), each coordinate divided by its `scale`, sorted for searching
export function rowIndex(rows, dims, scale = null) {
  const count = rows.length / dims, s = scale ?? new Array(dims).fill(1), order = Int32Array.from({ length: count }, (_, j) => j).sort((a, b) => rows[a * dims] - rows[b * dims]);
  return { rows, dims, scale: s, count, order, keys: Float64Array.from(order, (j) => rows[j * dims] / s[0]) };
}

// the n nearest rows, nearest first, as { at, d } (rows, squared distances); `limit(d)` is how far the search must still
// look given the distances found so far (by default the nth's)
function search({ rows, dims, scale, count, order, keys }, z, n, limit = (d) => d[d.length - 1]) {
  if (!count) return { at: new Int32Array(0), d: new Float64Array(0) };
  const far = Math.min(n, count), d = new Float64Array(far).fill(Infinity), at = new Int32Array(far), z0 = z[0] / scale[0];
  const consider = (j) => {
    const bound = limit(d); let s = 0; for (let i = 0; i < dims && s < bound; i++) s += ((rows[j * dims + i] - z[i]) / scale[i]) ** 2;
    if (s >= bound) return;
    let p = far - 1; while (p > 0 && d[p - 1] > s) { d[p] = d[p - 1]; at[p] = at[p - 1]; p--; }
    d[p] = s; at[p] = j;
  };
  let hi = 0, lo = count; while (hi < lo) { const m = (hi + lo) >> 1; if (keys[m] < z0) hi = m + 1; else lo = m; }
  lo = hi - 1;
  for (;;) {
    const gapLo = lo >= 0 ? (z0 - keys[lo]) ** 2 : Infinity, gapHi = hi < count ? (keys[hi] - z0) ** 2 : Infinity;
    if (Math.min(gapLo, gapHi) >= limit(d)) break;
    if (gapLo <= gapHi) consider(order[lo--]); else consider(order[hi++]);
  }
  return { at, d };
}
const normalized = (pairs) => { const total = pairs.reduce((a, [, w]) => a + w, 0); return total > 0 ? pairs.map(([j, w]) => [j, w / total]) : pairs.slice(0, 1).map(([j]) => [j, 1]); };

// The k nearest, by a compact kernel reaching zero at its reach: the (k+1)th nearest's distance, or `least` when that is
// nearer (so a sparse stretch is crossed by blending, not switched), but never past the (most+1)th.
export function nearestRows(index, z, k, least = 0, most = least ? 6 * k : k) {
  const floor = least * least, reachOf = (d) => Math.min(d[d.length - 1], Math.max(d[Math.min(k, d.length - 1)], floor));
  const { at, d } = search(index, z, most + 1, reachOf), reach = d.length > k ? reachOf(d) : 0, pairs = [];
  for (let i = 0; i < d.length && d[i] < (reach || Infinity); i++) pairs.push([at[i], reach > 0 ? (1 - d[i] / reach) ** 2 : 1]);
  return normalized(pairs.length ? pairs : d.length ? [[at[0], 1]] : []);
}

// Adaptive kernel regression (Nadaraya-Watson): the `most` nearest, each by a Gaussian as wide as the distance to the
// k-th nearest (or `least`, if wider), so the width follows how dense the rows are where the point is, less what the
// (most+1)th would weigh, so a row leaves the set at no weight. A smooth field over the whole space, dense or sparse.
export function kernelRows(index, z, k, most, least = 0) {
  const { at, d } = search(index, z, most + 1), width = 2 * Math.max(d[Math.min(k, d.length) - 1], least * least, 1e-12), floor = d.length > most ? Math.exp(-d[most] / width) : 0;
  return normalized(Array.from({ length: Math.min(most, d.length) }, (_, i) => [at[i], Math.max(0, Math.exp(-d[i] / width) - floor)]));
}
