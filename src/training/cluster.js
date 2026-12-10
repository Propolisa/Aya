// The fitting steps training runs on the cycles' features (train.js): PCA, k-means and the silhouette. Plain arrays and
// no page, so Aya's motion core builds its latent map with the same code.
import { K, CONTACT_POINTS } from '../corpus/analysis.js';
import { bonesOf, channelWeight } from '../corpus/weights.js';

const SAMPLE = 2000; // (points: what the silhouette is measured on in a large corpus)

// ---- PCA by the Gram matrix's leading eigenvectors (power iteration with deflation), then k-means++ with silhouette
// (on the features' covariance, d x d, a few hundred: the cycles can number thousands)
// (onPass(vectors, pass): each pass's components while they settle, for a view of the fit converging)
// (W: each row's weight per feature, 0 to 1, or null where all are measured: the mean and covariance then over what was
// measured, pairwise, and a row placed by weighted least squares on the components, so a missing feature is no zero)
export function pca(F, m, onPass, W = null) {
  const d = F[0].length, { mu, S } = W?.some(Boolean) ? weightedMoments(F, W) : moments(F);
  const Fc = F.map((f) => Float64Array.from(f, (x, j) => x - mu[j]));
  const total = S.reduce((s, r, i) => s + r[i], 0), vectors = [], values = [];
  // (the m leading eigenvectors at once by subspace iteration, orthonormalised each pass, until their eigenvalues settle;
  // each turned to agree with its start, so the map keeps its orientation)
  const start = Array.from({ length: m }, (_, e) => Float64Array.from({ length: d }, (_, i) => Math.sin(i * 12.9898 + e)));
  let V = start.map((v) => v.slice());
  for (let it = 0; it < 300; it++) {
    const next = [], norms = [];
    for (const v of V) {
      const w = new Float64Array(d); for (let a = 0; a < d; a++) { const row = S[a]; let x = 0; for (let b = 0; b < d; b++) x += row[b] * v[b]; w[a] = x; }
      for (const u of next) { let p = 0; for (let i = 0; i < d; i++) p += w[i] * u[i]; for (let i = 0; i < d; i++) w[i] -= p * u[i]; }
      let l = 0; for (let i = 0; i < d; i++) l += w[i] * w[i]; l = Math.sqrt(l) || 1; for (let i = 0; i < d; i++) w[i] /= l; next.push(w); norms.push(l);
    }
    const settled = values.length && norms.every((l, e) => Math.abs(l - values[e]) <= 1e-9 * l); V = next; values.splice(0, m, ...norms); onPass?.(V, it); if (settled) break;
  }
  V.forEach((v, e) => { let p = 0; for (let i = 0; i < d; i++) p += v[i] * start[e][i]; if (p < 0) for (let i = 0; i < d; i++) v[i] = -v[i]; vectors.push(v); });
  return { points: Fc.map((f, i) => project(vectors, f, W?.[i])), values, total, vectors, mean: mu };
}
function moments(F) {
  const n = F.length, d = F[0].length, mu = new Float64Array(d); F.forEach((f) => f.forEach((x, j) => (mu[j] += x / n)));
  const S = Array.from({ length: d }, () => new Float64Array(d));
  for (const f of F) for (let a = 0; a < d; a++) { const x = f[a] - mu[a]; if (x) for (let b = a; b < d; b++) S[a][b] += x * (f[b] - mu[b]); }
  for (let a = 0; a < d; a++) for (let b = 0; b < a; b++) S[a][b] = S[b][a];
  return { mu, S };
}
// the weighted mean per feature and each pair's covariance over the rows measuring both (weights multiplied), scaled
// to n rows, as priorOf takes them
function weightedMoments(F, W) {
  const n = F.length, d = F[0].length, mu = new Float64Array(d), sw = new Float64Array(d), one = (i) => W[i] ?? null;
  F.forEach((f, i) => { const w = one(i); for (let j = 0; j < d; j++) { const k = w ? w[j] : 1; mu[j] += k * f[j]; sw[j] += k; } });
  for (let j = 0; j < d; j++) mu[j] /= sw[j] || 1;
  const S = Array.from({ length: d }, () => new Float64Array(d)), N = Array.from({ length: d }, () => new Float64Array(d)), x = new Float64Array(d);
  let full = 0;
  F.forEach((f, i) => {
    const w = one(i); for (let j = 0; j < d; j++) x[j] = (f[j] - mu[j]) * (w ? w[j] : 1);
    if (!w) full++;
    for (let a = 0; a < d; a++) { const xa = x[a]; if (xa) for (let b = a; b < d; b++) S[a][b] += xa * x[b]; if (w && w[a]) for (let b = a; b < d; b++) N[a][b] += w[a] * w[b]; }
  });
  for (let a = 0; a < d; a++) for (let b = a; b < d; b++) S[a][b] *= n / ((full + N[a][b]) || 1);
  for (let a = 0; a < d; a++) for (let b = 0; b < a; b++) S[a][b] = S[b][a];
  return { mu, S };
}
// a centred row's coordinates on orthonormal `vectors`: its inner products, or with weights `w` the weighted least squares
// (V^T D V) z = V^T D f, a little ridge keeping a row that measured too little near the middle
export function project(vectors, f, w = null) {
  const m = vectors.length, b = vectors.map((v) => { let s = 0; for (let j = 0; j < f.length; j++) s += v[j] * f[j] * (w ? w[j] : 1); return s; });
  if (!w) return b;
  const A = vectors.map((u, p) => vectors.map((v, q) => { let s = p === q ? 1e-3 : 0; for (let j = 0; j < f.length; j++) s += u[j] * v[j] * w[j]; return s; }));
  return solveSmall(A, b);
}
function solveSmall(A, b) {
  const n = b.length; A = A.map((r) => [...r]); b = [...b];
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  }
  for (let i = n - 1; i >= 0; i--) { for (let c = i + 1; c < n; c++) b[i] -= A[i][c] * b[c]; b[i] /= A[i][i]; }
  return b;
}
// (onPass(labels, centres, pass, start): each Lloyd pass of each of its starts)
export function kmeans(P, k, seed, onPass) {
  let rand = seed; const rnd = () => ((rand = (rand * 16807) % 2147483647) - 1) / 2147483646, d2 = (a, b) => { let s = 0; for (let j = 0; j < a.length; j++) s += (a[j] - b[j]) ** 2; return s; };
  const nearest = (p, cen) => { let b = 0, bd = Infinity; for (let j = 0; j < cen.length; j++) { const d = d2(p, cen[j]); if (d < bd) { bd = d; b = j; } } return b; };
  let best = null;
  for (let t = 0; t < 6; t++) {
    const cen = [P[Math.floor(rnd() * P.length)]];
    while (cen.length < k) { const w = P.map((p) => d2(p, cen[nearest(p, cen)])), s = w.reduce((a, b) => a + b, 0); let r = rnd() * s, i = 0; while ((r -= w[i]) > 0 && i < P.length - 1) i++; cen.push(P[i]); }
    let lab = [];
    for (let it = 0; it < 60; it++) { // (until no point changes cluster)
      const next = P.map((p) => nearest(p, cen)); if (next.every((l, i) => l === lab[i])) break; lab = next; onPass?.(lab, cen, it, t);
      const sums = cen.map((c) => new Float64Array(c.length)), counts = new Array(k).fill(0);
      P.forEach((p, i) => { counts[lab[i]]++; for (let q = 0; q < p.length; q++) sums[lab[i]][q] += p[q]; });
      cen.forEach((_, j) => { if (counts[j]) cen[j] = Array.from(sums[j], (x) => x / counts[j]); });
    }
    const sse = P.reduce((s, p, i) => s + d2(p, cen[lab[i]]), 0); if (!best || sse < best.sse) best = { sse, lab, cen };
  }
  return best;
}
export function silhouette(P, lab) {
  const step = Math.max(1, Math.ceil(P.length / SAMPLE)); P = P.filter((_, i) => i % step === 0); lab = lab.filter((_, i) => i % step === 0);
  const d = (a, b) => { let s = 0; for (let j = 0; j < a.length; j++) s += (a[j] - b[j]) ** 2; return Math.sqrt(s); }, groups = [...new Set(lab)];
  // (sums per cluster in arrays, added in the same order as before)
  const K = Math.max(...groups) + 1, sum = new Float64Array(K), count = new Float64Array(K);
  return P.reduce((acc, p, i) => {
    sum.fill(0); count.fill(0);
    for (let j = 0; j < P.length; j++) if (j !== i) { sum[lab[j]] += d(p, P[j]); count[lab[j]]++; }
    const mean = (g) => (count[g] ? sum[g] / count[g] : 0), a = mean(lab[i]), b = Math.min(...groups.filter((g) => g !== lab[i]).map(mean));
    return acc + (b - a) / Math.max(a, b, 1e-12);
  }, 0) / P.length;
}

// The prior the body's constraint solve works under: over `channels`, their covariance in the cycles (within each cycle,
// from its harmonics: sum over k of Re(c_a conj(c_b)) / 2; plus how the cycles' mean poses vary), and each channel's range
// (three standard deviations about its mean)
export function priorOf(cycles, channels) {
  const n = channels.length, B = (cycles[0]?.mean.length - 4 - CONTACT_POINTS.length) / 3;
  // (over what was measured: a channel's mean and a pair's covariance from the cycles, each by how much its source
  // measured them: corpus/weights.js)
  const has = cycles.map((cy) => { const w = bonesOf(cy, B); return channels.map((c) => channelWeight(w, c, B)); });
  const count = channels.map((_, i) => has.reduce((a, h) => a + h[i], 0) || 1), mean = Float64Array.from(channels, (c, i) => cycles.reduce((a, cy, k) => a + has[k][i] * cy.mean[c], 0) / count[i]);
  const covariance = Array.from({ length: n }, () => new Float64Array(n)), pairs = Array.from({ length: n }, () => new Float64Array(n));
  cycles.forEach((cy, q) => { for (let i = 0; i < n; i++) { if (!has[q][i]) continue; for (let j = i; j < n; j++) {
    const w = has[q][i] * has[q][j]; if (!w) continue; const a = channels[i], b = channels[j]; let v = (cy.mean[a] - mean[i]) * (cy.mean[b] - mean[j]);
    for (let k = 0; k < K; k++) v += (cy.re[k][a] * cy.re[k][b] + cy.im[k][a] * cy.im[k][b]) / 2;
    covariance[i][j] += w * v; pairs[i][j] += w;
  } } });
  for (let i = 0; i < n; i++) for (let j = i; j < n; j++) covariance[i][j] /= pairs[i][j] || 1;
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) covariance[i][j] = covariance[j][i];
  const variance = covariance.map((row, i) => row[i]), sd = variance.map(Math.sqrt);
  return { channels, mean, variance, covariance, low: mean.map((m, i) => m - 3 * sd[i]), high: mean.map((m, i) => m + 3 * sd[i]) };
}

