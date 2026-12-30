// GNM's expression and pose fitted to GLR's landmarks by Gauss-Newton on the CPU, the identity fixed: the objective of
// src/mocap/gnm/solver.js's GpuSolver, each step's normal equations solved matrix-free by preconditioned CG. Ported from
// local_GNM_facial_capture's web/solver.js, with gpu_solver.js's eye coupling and limit.
import { EXPRESSIONS, poseState } from '../../src/mocap/gnm/gnm.js';
import { DAMPING, EYE, POSE, REST, SIZE, anchorWeights, contactPairs, contactStrengths } from '../../src/mocap/gnm/solver.js';

const STEP = 1e-5, CG_ITERATIONS = 15, CG_TOLERANCE = 1e-4;
// Each eye rotation's partner in the other eye, which coupling ties it to.
const EYES = EXPRESSIONS + 6, partnerOf = (i) => (i < EYES || i >= EYES + 6 ? -1 : i < EYES + 3 ? i + 3 : i - 3);
const COUPLING = EYE.coupling ** 2;

export class Solver {
  constructor(model, camera) {
    this.model = model;
    this.camera = camera;
    this.world = new Float64Array(model.count * 3);
    this.blend = new Float64Array(model.count * 9);
    this.pairs = contactPairs(model);
    this.center = new Float64Array(SIZE);  // What the rest priors pull toward.
  }

  // Targets each close contact pair at its projected midpoint, weighted by a cosine falloff with distance.
  contactTargets(x, bind, target, weights, strength) {
    const { focal, cx, cy } = this.camera, w = this.world;
    this.model.world(bind, this.pose(x), w);
    for (const [u, l, gap, region] of this.pairs) {
      const d = Math.hypot(w[3 * u] - w[3 * l], w[3 * u + 1] - w[3 * l + 1], w[3 * u + 2] - w[3 * l + 2]);
      const weight = d < gap ? strength[region] * 0.5 * (1 + Math.cos(Math.PI * d / gap)) : 0;
      const mid = [0, 1, 2].map(k => (w[3 * u + k] + w[3 * l + k]) / 2);
      for (const p of [u, l]) {
        target[2 * p] = focal * mid[0] / mid[2] + cx;
        target[2 * p + 1] = focal * mid[1] / mid[2] + cy;
        weights[p] = weight;
      }
    }
  }

  // Centers the neck prior on a measured neck rotation (the root joint, so it sets body orientation).
  setNeckRest(rotation) {
    this.center.fill(0);
    this.center.set(rotation, EXPRESSIONS);
  }

  pose(x) {
    return poseState(this.model.gnm, x.subarray(EXPRESSIONS, EXPRESSIONS + 12), x.subarray(EXPRESSIONS + 12), this.model.joints);
  }

  residuals(x, target, weights, out, blend = null, bind = this.model.expressionBind(x.subarray(0, EXPRESSIONS))) {
    const { focal, cx, cy } = this.camera, w = this.world;
    this.model.world(bind, this.pose(x), w, blend);
    for (let l = 0; l < this.model.count; l++) {
      const z = w[l * 3 + 2];
      out[2 * l] = (focal * w[l * 3] / z + cx - target[2 * l]) * weights[l];
      out[2 * l + 1] = (focal * w[l * 3 + 1] / z + cy - target[2 * l + 1]) * weights[l];
    }
  }

  // Returns the parameters after `iterations` damped Gauss-Newton steps from x (Float64Array, SIZE).
  fit(x, detected, detectedWeights, iterations, temporal = 1) {
    const n = this.model.count, rows = 2 * n, previous = Float64Array.from(x);
    const target = new Float64Array(rows), weights = new Float64Array(n);
    target.set(detected); weights.set(detectedWeights);
    const strength = contactStrengths(detected, detectedWeights);
    x = Float64Array.from(x);
    const anchor = anchorWeights(temporal);
    const r = new Float64Array(rows), plus = new Float64Array(rows), minus = new Float64Array(rows);
    const q = new Float64Array(n * 6), jp = new Float64Array(rows * POSE);
    for (let it = 0; it < iterations; it++) {
      const bind = this.model.expressionBind(x.subarray(0, EXPRESSIONS));
      this.contactTargets(x, bind, target, weights, strength);
      this.residuals(x, target, weights, r, this.blend, bind);
      this.projectionJacobian(weights, q);
      for (let p = 0; p < POSE; p++) {
        const i = EXPRESSIONS + p, keep = x[i];
        x[i] = keep + STEP; this.residuals(x, target, weights, plus, null, bind);
        x[i] = keep - STEP; this.residuals(x, target, weights, minus, null, bind);
        x[i] = keep;
        for (let row = 0; row < rows; row++) jp[row * POSE + p] = (plus[row] - minus[row]) / (2 * STEP);
      }
      const system = new NormalEquations(this.model, q, jp, anchor);
      const gradient = system.transposeTimes(r);
      for (let i = 0; i < SIZE; i++) gradient[i] += anchor[i] * (x[i] - previous[i]) + REST[i] * (x[i] - this.center[i]) + (partnerOf(i) < 0 ? 0 : COUPLING * (x[i] - x[partnerOf(i)]));
      const delta = system.solve(gradient);
      for (let i = 0; i < SIZE; i++) x[i] -= delta[i];
      for (const o of [EYES, EYES + 3]) {
        const scale = Math.min(1, EYE.limit / Math.max(Math.hypot(x[o], x[o + 1], x[o + 2]), 1e-6));
        for (let d = 0; d < 3; d++) x[o + d] *= scale;
      }
    }
    return x;
  }

  // Per landmark, the 2x3 weighted derivative of the projection with respect to bind-pose position.
  projectionJacobian(weights, q) {
    const { focal } = this.camera, w = this.world, a = this.blend;
    for (let l = 0; l < this.model.count; l++) {
      const [x, y, z] = [w[l * 3], w[l * 3 + 1], w[l * 3 + 2]], s = weights[l] * focal / z;
      const p = [[s, 0, -s * x / z], [0, s, -s * y / z]];
      for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++)
        q[l * 6 + r * 3 + c] = p[r][0] * a[l * 9 + c] + p[r][1] * a[l * 9 + 3 + c] + p[r][2] * a[l * 9 + 6 + c];
    }
  }
}

class NormalEquations {
  constructor(model, q, jp, anchor) {
    Object.assign(this, { model, q, jp, anchor });
    const norms = this.columnNorms();
    this.extra = norms.map((d, i) => {
      const fixed = anchor[i] + REST[i] + (partnerOf(i) < 0 ? 0 : COUPLING);
      return fixed + DAMPING * (d + fixed + 1e-6);
    });
    this.diagonal = norms.map((d, i) => d + this.extra[i]);
  }

  columnNorms() {
    const { model, q, jp } = this, e = model.basis, norms = new Float64Array(SIZE);
    for (let l = 0; l < model.count; l++) {
      const m = new Float64Array(9);
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) m[a * 3 + b] = q[l * 6 + a] * q[l * 6 + b] + q[l * 6 + 3 + a] * q[l * 6 + 3 + b];
      const o = l * 3 * EXPRESSIONS;
      for (let k = 0; k < EXPRESSIONS; k++) {
        const e0 = e[o + k], e1 = e[o + EXPRESSIONS + k], e2 = e[o + 2 * EXPRESSIONS + k];
        norms[k] += m[0] * e0 * e0 + m[4] * e1 * e1 + m[8] * e2 * e2 + 2 * (m[1] * e0 * e1 + m[2] * e0 * e2 + m[5] * e1 * e2);
      }
    }
    for (let row = 0; row < 2 * model.count; row++)
      for (let p = 0; p < POSE; p++) norms[EXPRESSIONS + p] += jp[row * POSE + p] ** 2;
    return norms;
  }

  times(v) {
    const { model, q, jp } = this, e = model.basis, n = model.count, u = new Float64Array(2 * n);
    for (let l = 0; l < n; l++) {
      const o = l * 3 * EXPRESSIONS, t = [0, 0, 0];
      for (let d = 0; d < 3; d++) {
        let sum = 0;
        for (let k = 0, od = o + d * EXPRESSIONS; k < EXPRESSIONS; k++) sum += e[od + k] * v[k];
        t[d] = sum;
      }
      for (let r = 0; r < 2; r++) {
        let sum = q[l * 6 + r * 3] * t[0] + q[l * 6 + r * 3 + 1] * t[1] + q[l * 6 + r * 3 + 2] * t[2];
        for (let p = 0; p < POSE; p++) sum += jp[(2 * l + r) * POSE + p] * v[EXPRESSIONS + p];
        u[2 * l + r] = sum;
      }
    }
    return u;
  }

  transposeTimes(u) {
    const { model, q, jp } = this, e = model.basis, out = new Float64Array(SIZE);
    for (let l = 0; l < model.count; l++) {
      const o = l * 3 * EXPRESSIONS, u0 = u[2 * l], u1 = u[2 * l + 1];
      for (let d = 0; d < 3; d++) {
        const c = q[l * 6 + d] * u0 + q[l * 6 + 3 + d] * u1;
        for (let k = 0, od = o + d * EXPRESSIONS; k < EXPRESSIONS; k++) out[k] += c * e[od + k];
      }
      for (let p = 0; p < POSE; p++) out[EXPRESSIONS + p] += jp[2 * l * POSE + p] * u0 + jp[(2 * l + 1) * POSE + p] * u1;
    }
    return out;
  }

  apply(v) {
    const out = this.transposeTimes(this.times(v));
    for (let i = 0; i < SIZE; i++) out[i] += this.extra[i] * v[i] - (partnerOf(i) < 0 ? 0 : COUPLING * v[partnerOf(i)]);
    return out;
  }

  solve(b) {
    const x = new Float64Array(SIZE), r = Float64Array.from(b);
    const z = r.map((v, i) => v / this.diagonal[i]), p = Float64Array.from(z);
    let rz = dot(r, z);
    const tolerance = CG_TOLERANCE ** 2 * dot(b, b);
    for (let it = 0; it < CG_ITERATIONS && dot(r, r) > tolerance; it++) {
      const ap = this.apply(p), alpha = rz / dot(p, ap);
      for (let i = 0; i < SIZE; i++) { x[i] += alpha * p[i]; r[i] -= alpha * ap[i]; z[i] = r[i] / this.diagonal[i]; }
      const next = dot(r, z);
      for (let i = 0; i < SIZE; i++) p[i] = z[i] + (next / rz) * p[i];
      rz = next;
    }
    return x;
  }
}

const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
