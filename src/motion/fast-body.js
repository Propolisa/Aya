// The body the compiled program solves with: ModelBody's prior-weighted solve and centre of mass, with the same
// arithmetic in the same order (src/motion/synth.js Body.solve), so every answer is the same to the last bit, only
// sooner. A Jacobian column poses only the bones its channel moves, into arrays kept for it; the prior's products skip
// the channels no constraint reaches (their terms are exact zeros) and are kept while the constraints reach the same
// channels; a constraint's sums skip the channels that do not move it; the centre of mass sums without building arrays.
import { ModelBody, boneOfChannel } from './body.js';
import { LOCK, STEP_MOST } from './synth.js';

const EPS = 1e-3;

export class FastBody extends ModelBody {
  constructor(skeleton) {
    super(skeleton);
    const { parents } = skeleton, below = (b) => parents.flatMap((p, c) => (p === b ? [c, ...below(c)] : []));
    // (each bone and the bones below it, in skeleton order, as Body.fk poses them)
    this.subtree = parents.map((_, b) => [b, ...below(b)].sort((a, c) => a - c));
    this.ats = parents.map(() => [0, 0, 0]); this.rots = parents.map(() => [0, 0, 0, 0]); this.kept = [];
  }
  centre(x) { return this.massCentre(this.fk(x, this.position).at); }
  residual(pose, c) {
    if (!c.com) return super.residual(pose, c);
    const m = this.massCentre(pose.at); return [(c.target[0] - m[0]) * c.weight, 0, (c.target[2] - m[2]) * c.weight];
  }
  // as body.js centreOfMass sums it
  massCentre(at) {
    const { children, mass, along } = this.mass, c = [0, 0, 0];
    for (let b = 0; b < at.length; b++) {
      if (!mass[b]) continue;
      const p = at[b], ends = children[b];
      for (let i = 0; i < 3; i++) {
        let end = p[i];
        if (ends.length) { end = 0; for (const k of ends) end = end + at[k][i] / ends.length; }
        c[i] += mass[b] * (p[i] + along[b] * (end - p[i]));
      }
    }
    return c;
  }
  // one bone posed into `at` and `rot` from its parent's, as Body.fk poses it, into this bone's own arrays
  poseBone(x, position, at, rot, b) {
    const s = this.s, h = this.heading, x0 = x[4 + 3 * b], x1 = x[5 + 3 * b], x2 = x[6 + 3 * b], a = Math.hypot(x0, x1, x2), e = a > 1e-12 ? Math.sin(a / 2) / a : 0.5, m = s.meanQ[b];
    const local = mul(L, m[0], m[1], m[2], m[3], Math.cos(a / 2), x0 * e, x1 * e, x2 * e), turned = (rot[b] = this.rots[b]), place = (at[b] = this.ats[b]);
    if (b === 0) {
      const lean = this.bank, side = Math.sin(lean) * x[3], tilted = mul(T, Math.cos(lean / 2), 0, 0, -Math.sin(lean / 2), ...local);
      mul(turned, Math.cos(h / 2), 0, Math.sin(h / 2), 0, ...tilted);
      place[0] = position[0] + side * Math.cos(h); place[1] = x[3] * Math.cos(lean) + (this.base ?? 0); place[2] = position[2] - side * Math.sin(h);
      return;
    }
    const p = s.parents[b], [q0, q1, q2, q3] = rot[p], [v0, v1, v2] = s.offsets[b];
    mul(turned, q0, q1, q2, q3, ...local);
    const t = mul(T, q0, q1, q2, q3, 0, v0, v1, v2), o = mul(O, t[0], t[1], t[2], t[3], q0, -q1, -q2, -q3);
    for (let k = 0; k < 3; k++) place[k] = at[p][k] + o[k + 1];
  }
  // the prior's products for a share of each channel, kept for the last few covariances, shadows and shares seen
  products(share, active, shadow) {
    const { variance, covariance } = this.prior, K = active.length, same = (k) => k.variance === variance && k.covariance === covariance && k.shadow === shadow && k.share.every((v, j) => v === share[j]);
    const found = this.kept.find(same); if (found) return found.S;
    const S = new Float64Array(K * K);
    for (let p = 0; p < K; p++) for (let q = 0; q < K; q++) { const a = active[p], b = active[q]; S[p * K + q] = share[a] * share[b] * (a === b ? variance[a] : shadow * covariance[a][b]); }
    this.kept = [{ variance, covariance, shadow, share, S }, ...this.kept.slice(0, 3)];
    return S;
  }
  // as Body.solve, over the K channels the constraints reach, packed: J is m by K, S K by K, (S J^T)^T m by K
  solve(x, constraints, shadow) {
    const { channels } = this.prior, n = channels.length;
    const base = this.fk(x, this.position), r = constraints.flatMap((c) => this.residual(base, c)), m = r.length;
    const reach = this.influence(constraints), share = channels.map((ch) => Math.sqrt(reach[boneOfChannel(ch)]));
    const active = Int32Array.from(channels.flatMap((_, j) => (share[j] ? [j] : []))), K = active.length, moved = { at: [...base.at], rot: [...base.rot] };
    const J = new Float64Array(m * K), JS = new Float64Array(m * K);
    for (let q = 0; q < K; q++) {
      const ch = channels[active[q]], bones = this.subtree[boneOfChannel(ch)], keep = x[ch]; x[ch] += EPS;
      for (const b of bones) this.poseBone(x, this.position, moved.at, moved.rot, b);
      x[ch] = keep;
      let i = 0;
      for (const c of constraints) {
        if (c.com || c.align) { for (const v of this.residual(moved, c)) { J[i * K + q] = (r[i] - v) / EPS; i++; } continue; }
        // (a point's miss as Body.residual weighs it)
        const p = this.point(moved.at, c);
        for (let k = 0; k < 3; k++, i++) J[i * K + q] = (r[i] - (c.target[k] - p[k]) * c.weight) / EPS;
      }
      for (const b of bones) { moved.at[b] = base.at[b]; moved.rot[b] = base.rot[b]; }
    }
    // (a row's zero terms add exact zeros to its sums, so each sum runs over the channels that move its constraint)
    const S = this.products(share, active, shadow), moving = Array.from({ length: m }, (_, i) => nonZero(J, i * K, K));
    for (let p = 0; p < K; p++) for (let i = 0; i < m; i++) {
      const row = moving[i], at = i * K; let v = 0;
      for (let k = 0; k < row.length; k++) v += S[p * K + row[k]] * J[at + row[k]];
      JS[at + p] = v;
    }
    const A = Array.from({ length: m }, (_, i) => {
      const row = moving[i], out = new Float64Array(m);
      for (let k = 0; k < m; k++) { let v = i === k ? LOCK.damping : 0; for (let j = 0; j < row.length; j++) v += J[i * K + row[j]] * JS[k * K + row[j]]; out[k] = v; }
      return out;
    });
    const y = gauss(A, r), dx = new Float64Array(n);
    for (let p = 0; p < K; p++) { let v = 0; for (let i = 0; i < m; i++) v = v + JS[i * K + p] * y[i]; dx[active[p]] = v; }
    const most = Math.max(...dx.map(Math.abs)); if (most > STEP_MOST) dx.forEach((v, a) => (dx[a] = v * STEP_MOST / most));
    return dx;
  }
}

// the places in a row of `values` (K of them from `at`) that are not zero
function nonZero(values, at, K) {
  const out = new Int32Array(K); let n = 0;
  for (let q = 0; q < K; q++) if (values[at + q] !== 0) out[n++] = q;
  return out.subarray(0, n);
}
// a quaternion product a b into `out`, as analysis.js qmul writes it (the same terms in the same order)
function mul(out, a0, a1, a2, a3, b0, b1, b2, b3) {
  out[0] = a0 * b0 - a1 * b1 - a2 * b2 - a3 * b3; out[1] = a0 * b1 + a1 * b0 + a2 * b3 - a3 * b2;
  out[2] = a0 * b2 - a1 * b3 + a2 * b0 + a3 * b1; out[3] = a0 * b3 + a1 * b2 - a2 * b1 + a3 * b0;
  return out;
}
const L = [0, 0, 0, 0], T = [0, 0, 0, 0], O = [0, 0, 0, 0];

// a small dense solve, as synth.js gauss solves it
function gauss(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    for (let r = i + 1; r < n; r++) { const f = M[r][i] / (M[i][i] || 1e-12); for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; }
  }
  const y = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) { let v = M[i][n]; for (let c = i + 1; c < n; c++) v -= M[i][c] * y[c]; y[i] = v / (M[i][i] || 1e-12); }
  return y;
}
