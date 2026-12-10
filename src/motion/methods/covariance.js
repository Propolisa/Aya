// Covariance: which combinations of channels are plausible, across the latent space: a Gaussian over the root's height
// and every joint's rotation at a latent point, as the body's constraint solve takes it (src/motion/synth.js
// Body.solve) and as the plausibility stage measures a pose (its Mahalanobis distance, `distance`, RMS over the channels,
// so 1 is a typical pose). The first method is training's global prior; the field varies smoothly across the space.
import { z } from 'zod';
import { defineMethod } from '../stages.js';
import { kmeans, priorOf } from '../../training/cluster.js';
import { K } from '../../corpus/analysis.js';

// ---- small dense algebra: a symmetric positive matrix's Cholesky factor (row-major, lower), a solve with it
function cholesky(A, n) {
  const L = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let v = A(i, j); for (let k = 0; k < j; k++) v -= L[i * n + k] * L[j * n + k];
    L[i * n + j] = i === j ? Math.sqrt(Math.max(v, 1e-12)) : v / L[j * n + j];
  }
  return L;
}
const forward = (L, n, b) => { for (let i = 0; i < n; i++) { let v = b[i]; for (let k = 0; k < i; k++) v -= L[i * n + k] * b[k]; b[i] = v / L[i * n + i]; } return b; };
const squared = (v) => v.reduce((a, x) => a + x * x, 0);

const bounds = (mean, variance) => ({ low: mean.map((m, i) => m - 3 * Math.sqrt(variance[i])), high: mean.map((m, i) => m + 3 * Math.sqrt(variance[i])) });
// a Gaussian the body solves with whole (its full covariance), measured by `distance`
function solvedWhole(channels, mean, covariance, distance) {
  const variance = covariance.map((row, i) => row[i]);
  return { channels, mean, covariance, variance, ...bounds(mean, variance), distance };
}
// (RANK: the directions a full covariance is measured by, as the field keeps its own)
const RANK = 8;
// a full covariance's low-rank form, made when first measured by, which keeps a covariance short of full rank sound
const measuredBy = (channels, mean, covariance) => { let form = null; return (x) => (form ??= blend(channels, [{ mean, ...lowRank(covariance, RANK) }], [[0, 1]], RANK)).distance(x); };

// a Gaussian as numbers: mean, covariance row by row, low, high
const flat = (g) => [...g.mean, ...g.covariance.flatMap((row) => Array.from(row)), ...g.low, ...g.high];
const gaussianAt = (data, at, n) => ({ mean: data.subarray(at, at + n), covariance: Array.from({ length: n }, (_, i) => data.subarray(at + (1 + i) * n, at + (2 + i) * n)) });
const size = (n) => n * (n + 3);

defineMethod('covariance', {
  name: 'global', describe: "One Gaussian for the whole corpus: training's prior",
  make: () => ({ corpus }) => ({ header: { channels: corpus.prior.channels }, data: Float32Array.from(flat(corpus.prior)) }),
  read: () => (header, data) => { const { mean, covariance } = gaussianAt(data, 0, header.channels.length), prior = solvedWhole(header.channels, mean, covariance, measuredBy(header.channels, mean, covariance)); return { at: () => prior }; },
});

// a few Gaussians, one per cluster of the latent space (k-means), blended at a latent point by a Gaussian kernel of
// `width`: half the median spacing between neighbouring centres
const nearestSpacing = (centres) => { const d = centres.map((c, i) => Math.min(...centres.filter((_, j) => j !== i).map((e) => Math.hypot(...c.map((x, k) => x - e[k]))))); return d.sort((a, b) => a - b)[d.length >> 1]; };
defineMethod('covariance', {
  name: 'local', describe: 'Local Gaussians over clusters of the latent space (k-means), blended by a Gaussian kernel where the character is',
  settings: z.object({ count: z.number().int().min(2).max(64).default(8) }),
  make: ({ count }) => ({ corpus, latent }) => {
    const channels = corpus.prior.channels, { lab, cen } = kmeans(latent.points, count, 7), width = nearestSpacing(cen) / 2;
    const data = cen.flatMap((c, j) => [...c, ...flat(priorOf(corpus.cycles.filter((_, i) => lab[i] === j), channels))]);
    return { header: { channels, gaussians: cen.length, width }, data: Float32Array.from(data) };
  },
  read: () => (header, data, dims) => {
    const n = header.channels.length, stride = dims + size(n);
    const gaussians = Array.from({ length: header.gaussians }, (_, j) => ({ centre: data.subarray(j * stride, j * stride + dims), ...gaussianAt(data, j * stride + dims, n) }));
    let last = null, prior = null, forms = null;
    return {
      at(z) {
        if (last && last.every((v, i) => v === z[i])) return prior;
        last = Array.from(z);
        const w = gaussians.map((g) => Math.exp(-g.centre.reduce((a, c, i) => a + (c - z[i]) ** 2, 0) / (2 * header.width ** 2)) + 1e-12), total = w.reduce((a, b) => a + b, 0), shares = w.map((v, j) => [j, v / total]);
        const mean = new Float64Array(n), covariance = Array.from({ length: n }, () => new Float64Array(n));
        gaussians.forEach((g, j) => { const f = w[j] / total; for (let i = 0; i < n; i++) { mean[i] += f * g.mean[i]; for (let k = 0; k < n; k++) covariance[i][k] += f * g.covariance[i][k]; } });
        let measured = null;
        const distance = (x) => (measured ??= blend(header.channels, (forms ??= gaussians.map((g) => ({ mean: g.mean, ...lowRank(g.covariance, RANK) }))), shares, RANK)).distance(x);
        return (prior = solvedWhole(header.channels, mean, covariance, distance));
      },
    };
  },
});

// ---- the covariance field
// (LEAST: the kernel weight under which a cycle is left out, three widths off)
const LEAST = 0.01;
// the cycles' Gaussian over `channels` with a weight each (priorOf with weights): their mean poses' spread about the
// weighted mean, plus each cycle's own swing (sum over its harmonics of Re(c_a conj(c_b)) / 2)
function weightedGaussian(cycles, weights, channels) {
  const n = channels.length, mean = new Float64Array(n), covariance = Array.from({ length: n }, () => new Float64Array(n)), kept = [];
  let total = 0, squares = 0;
  cycles.forEach((cy, q) => { const w = weights[q]; if (w < LEAST) return; kept.push(q); total += w; squares += w * w; channels.forEach((c, i) => (mean[i] += w * cy.mean[c])); });
  mean.forEach((_, i) => (mean[i] /= total));
  const v = new Float64Array(n * (1 + 2 * K));
  for (const q of kept) {
    const cy = cycles[q], w = weights[q] / total, h = Math.sqrt(w / 2);
    channels.forEach((c, i) => { v[i] = Math.sqrt(w) * (cy.mean[c] - mean[i]); for (let k = 0; k < K; k++) { v[(1 + 2 * k) * n + i] = h * cy.re[k][c]; v[(2 + 2 * k) * n + i] = h * cy.im[k][c]; } });
    for (let r = 0; r <= 2 * K; r++) for (let i = 0; i < n; i++) { const a = v[r * n + i]; if (a) for (let j = i; j < n; j++) covariance[i][j] += a * v[r * n + j]; }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) covariance[i][j] = covariance[j][i];
  return { mean, covariance, cycles: total * total / squares };
}
// a covariance as rank `r` plus a diagonal (probabilistic PCA): its leading eigenvectors by subspace iteration, each
// scaled by the root of its eigenvalue (U, r rows of n), and what each channel's variance has left over (at least FLOOR)
const FLOOR = 0.02;
function lowRank(S, r) {
  const n = S.length, V = Float64Array.from({ length: r * n }, (_, k) => Math.sin((k % n) * 12.9898 + Math.floor(k / n) * 78.233)), next = new Float64Array(r * n), values = new Float64Array(r);
  for (let it = 0; it < 300; it++) {
    for (let e = 0; e < r; e++) for (let i = 0; i < n; i++) { const row = S[i]; let v = 0; for (let j = 0; j < n; j++) v += row[j] * V[e * n + j]; next[e * n + i] = v; }
    let settled = true;
    for (let e = 0; e < r; e++) {
      for (let p = 0; p < e; p++) { let d = 0; for (let i = 0; i < n; i++) d += next[e * n + i] * next[p * n + i]; for (let i = 0; i < n; i++) next[e * n + i] -= d * next[p * n + i]; }
      let l = 0; for (let i = 0; i < n; i++) l += next[e * n + i] ** 2; l = Math.sqrt(l) || 1;
      for (let i = 0; i < n; i++) next[e * n + i] /= l;
      if (Math.abs(l - values[e]) > 1e-7 * l) settled = false;
      values[e] = l;
    }
    V.set(next);
    if (settled) break;
  }
  const U = V.map((v, k) => v * Math.sqrt(values[Math.floor(k / n)]));
  return { U, diagonal: Float64Array.from(S, (row, i) => { let v = row[i]; for (let e = 0; e < r; e++) v -= U[e * n + i] ** 2; return Math.max(v, FLOOR * row[i], 1e-10); }) };
}
// the anchors in the order each tier keeps a prefix of: the most populous first, then each farthest from those before it
function spreadOrder(centres, counts) {
  const order = [counts.indexOf(Math.max(...counts))], gap = centres.map((c) => Math.hypot(...c.map((x, k) => x - centres[order[0]][k])));
  while (order.length < centres.length) {
    const far = gap.reduce((b, d, i) => (d > gap[b] ? i : b), 0); order.push(far);
    centres.forEach((c, i) => { gap[i] = Math.min(gap[i], Math.hypot(...c.map((x, k) => x - centres[far][k]))); });
  }
  return order;
}

// (NEAREST: the anchors a latent point blends; MOVE: the share of the kernel's width the latent point moves before the
// field is blended again there)
const NEAREST = 2, MOVE = 0.05;
defineMethod('covariance', {
  name: 'field',
  describe: "A covariance field: local Gaussians at anchors over the latent space (k-means), each from the cycles near it weighted by a Gaussian kernel and shrunk toward the global prior, kept as low rank plus diagonal (probabilistic PCA), and blended between the nearest anchors (moment matched), so mean and covariance vary smoothly",
  settings: z.object({
    anchors: z.number().int().min(4).max(128).default(32).meta({ description: 'Anchors over the latent space; a quality tier keeps the first of them, spread farthest first' }),
    rank: z.number().int().min(1).max(24).default(8).meta({ description: "Directions each Gaussian keeps of its covariance; the rest of each channel's variance stays on the diagonal" }),
    near: z.number().int().min(8).max(2048).default(32).meta({ description: "Cycles an anchor's kernel spans: its width is the distance to its this-many-th nearest cycle" }),
    shrink: z.number().min(0).max(1000).default(8).meta({ description: 'Cycles of the global prior each Gaussian is drawn toward, so a sparse corner stays sound' }),
    solves: z.enum(['global', 'field']).default('global').meta({ description: 'The covariance the body solves with (a reach, the balance)', descriptions: {
      global: "Training's global prior, kept beside the field: the solves reach as they always have, the field measures and projects",
      field: "The field's at the latent point, scaled to the global prior's total variance: which joints give follows what the body does there (a free arm swings less in a reach), though a hard reach lands a little less close" } }),
  }),
  make: ({ anchors, rank, near, shrink, solves }) => ({ corpus, latent, tiers = { high: 1 } }) => {
    const { channels } = corpus.prior, n = channels.length, points = latent.points, { lab, cen } = kmeans(points, Math.min(anchors, points.length), 7);
    const counts = cen.map((_, j) => lab.filter((l) => l === j).length), global = corpus.prior;
    const data = spreadOrder(cen, counts).flatMap((j) => {
      const d2 = points.map((p) => p.reduce((a, x, k) => a + (x - cen[j][k]) ** 2, 0)), h2 = [...d2].sort((a, b) => a - b)[Math.min(near, d2.length - 1)] || 1;
      const local = weightedGaussian(corpus.cycles, d2.map((d) => Math.exp(-d / (2 * h2))), channels), a = local.cycles / (local.cycles + shrink), b = 1 - a;
      const mean = local.mean.map((m, i) => a * m + b * global.mean[i]), shrunk = local.covariance.map((row, i) => row.map((v, k) => a * v + b * global.covariance[i][k]));
      const { U, diagonal } = lowRank(shrunk, rank);
      return [...cen[j], ...mean, ...diagonal, ...U];
    });
    const count = cen.length, stride = latent.dims + n * (2 + rank);
    const total = channels.reduce((a, _, i) => a + global.covariance[i][i], 0), kept = solves === 'global' ? channels.flatMap((_, i) => Array.from(global.covariance[i])) : [];
    // (tiers: the floats each keeps, the global prior and its first anchors)
    const cut = (share) => kept.length + stride * Math.max(NEAREST, Math.ceil(count * share));
    return { header: { channels, rank, stride, total, solves, tiers: Object.fromEntries(Object.entries(tiers).map(([t, share]) => [t, cut(share)])) }, data: Float32Array.from([...kept, ...data]) };
  },
  read: () => (header, data, dims) => {
    const { channels, rank } = header, n = channels.length, stride = dims + n * (2 + rank), offset = header.solves === 'global' ? n * n : 0, count = (data.length - offset) / stride;
    const anchors = Array.from({ length: count }, (_, j) => { const from = offset + j * stride, at = from + dims; return { centre: data.subarray(from, at), mean: data.subarray(at, at + n), diagonal: data.subarray(at + n, at + 2 * n), U: data.subarray(at + 2 * n, at + n * (2 + rank)) }; });
    const covariance = offset && Array.from({ length: n }, (_, i) => data.subarray(i * n, (i + 1) * n)), solve = offset ? { covariance, variance: covariance.map((row, i) => row[i]) } : { total: header.total };
    const width = nearestSpacing(anchors.map((a) => Array.from(a.centre))), d = new Float64Array(count), order = Array.from({ length: count }, (_, j) => j);
    let last = null, prior = null;
    // each anchor's share at z: the nearest NEAREST by kernel, less the next one's (so an anchor enters and leaves at none)
    const weightsAt = (z) => {
      anchors.forEach((a, j) => { let s = 0; for (let k = 0; k < dims; k++) s += (a.centre[k] - z[k]) ** 2; d[j] = s; });
      order.sort((a, b) => d[a] - d[b]);
      const kernel = (j) => Math.exp(-d[j] / (2 * width * width)), next = count > NEAREST ? kernel(order[NEAREST]) : 0;
      const w = order.slice(0, NEAREST).map((j) => [j, kernel(j) - next]), total = w.reduce((a, [, v]) => a + v, 0);
      return total > 1e-12 ? w.filter(([, v]) => v > 0).map(([j, v]) => [j, v / total]) : [[order[0], 1]];
    };
    return {
      anchors, width, weightsAt,
      at(z) {
        if (last && last.reduce((a, v, i) => a + (v - z[i]) ** 2, 0) <= (MOVE * width) ** 2) return prior;
        last = Array.from(z);
        return (prior = offset ? measuredLater(channels, solve, () => blend(channels, anchors, weightsAt(z), rank, solve)) : blend(channels, anchors, weightsAt(z), rank, solve));
      },
    };
  },
});

// a Gaussian the body solves with by a covariance given, its field blended only once something measures by it
function measuredLater(channels, { variance, covariance }, blended) {
  let g = null; const field = () => (g ??= blended());
  return { channels, variance, covariance, get mean() { return field().mean; }, get low() { return field().low; }, get high() { return field().high; }, distance: (x) => field().distance(x) };
}
// the Cholesky factor of I + W D^-1 W^T, the small matrix the Woodbury identity inverts (W: c columns of n, D diagonal)
function woodbury(W, diagonal, n, c) {
  const scaled = new Float64Array(c * n), M = new Float64Array(c * c);
  for (let p = 0; p < c; p++) for (let i = 0; i < n; i++) scaled[p * n + i] = W[p * n + i] / diagonal[i];
  for (let p = 0; p < c; p++) for (let q = 0; q <= p; q++) { let v = p === q ? 1 : 0; for (let i = 0; i < n; i++) v += W[p * n + i] * scaled[q * n + i]; M[p * c + q] = v; }
  return cholesky((p, q) => M[p * c + q], c);
}
// the Gaussian of anchors mixed by weight (their moments matched): the weighted means and diagonals, and as low-rank
// columns each anchor's directions and its mean's offset from the mix, each by the root of its weight. It measures by
// the Woodbury identity, through a matrix as small as its columns. The body solves with `solve`: a covariance given
// ({ variance, covariance }), else its own scaled to a `total` variance (the global prior's), so the solver keeps its
// damping and steps while the shape chooses which joints give.
function blend(channels, anchors, weights, rank, solve = {}) {
  const n = channels.length, mean = new Float64Array(n), diagonal = new Float64Array(n), c = weights.length * (rank + (weights.length > 1 ? 1 : 0)), W = new Float64Array(c * n);
  for (const [j, w] of weights) { const a = anchors[j]; for (let i = 0; i < n; i++) { mean[i] += w * a.mean[i]; diagonal[i] += w * a.diagonal[i]; } }
  let col = 0;
  for (const [j, w] of weights) {
    const a = anchors[j], s = Math.sqrt(w);
    for (let r = 0; r < rank; r++, col++) for (let i = 0; i < n; i++) W[col * n + i] = s * a.U[r * n + i];
    if (weights.length > 1) { for (let i = 0; i < n; i++) W[col * n + i] = s * (a.mean[i] - mean[i]); col++; }
  }
  const spread = Float64Array.from(diagonal);
  for (let p = 0; p < c; p++) for (let i = 0; i < n; i++) spread[i] += W[p * n + i] ** 2;
  const scale = solve.total ? solve.total / spread.reduce((a, v) => a + v, 0) : 1;
  let covariance = solve.covariance ?? null, L = null;
  const r = new Float64Array(n), along = new Float64Array(c);
  return {
    channels, mean, variance: solve.variance ?? spread.map((v) => v * scale), ...bounds(mean, spread),
    get covariance() {
      return (covariance ??= Array.from({ length: n }, (_, i) => Float64Array.from({ length: n }, (_, k) => { let v = i === k ? diagonal[i] : 0; for (let p = 0; p < c; p++) v += W[p * n + i] * W[p * n + k]; return v * scale; })));
    },
    distance(x) {
      L ??= woodbury(W, diagonal, n, c);
      let m = 0;
      for (let i = 0; i < n; i++) { r[i] = (x[channels[i]] - mean[i]) / diagonal[i]; m += r[i] * r[i] * diagonal[i]; }
      for (let p = 0; p < c; p++) { let v = 0; for (let i = 0; i < n; i++) v += W[p * n + i] * r[i]; along[p] = v; }
      return Math.sqrt(Math.max(0, m - squared(forward(L, c, along))) / n);
    },
  };
}
