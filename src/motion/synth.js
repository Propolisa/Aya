// Playing the oscillator models: a voice holds one phase and one set of coefficients (a channel's mean and its
// harmonics as phasors on the canonical phase). Blends mix coefficients, never poses, so a half-way blend of two gaits
// is one coherent gait. A transition eases the coefficients from what plays now to a target over T, the frequency
// from one tempo to the other in log space, plus a phase bump (parabolic, so the frequency stays smooth at both ends)
// that lands the voice exactly on the target's own running phase at T: nothing jumps, and it arrives in step.
// Per frame it evaluates only the terms carrying tauEval of the current motion energy, one complex multiply each.
// A cut (as motion matching switches rows) is inertialized instead (Bollo 2016, as Unreal's inertial blending): the
// new row starts at the phase whose pose is nearest the pose now, and what still differs, value and velocity per
// channel, decays to nothing over T on a quintic. Nothing is averaged, so nothing blurs, and nothing jumps.
import { K, qmul, qexp, qrot, qlog, qconj, CONTACT_POINTS } from '../corpus/analysis.js';
import { boneNamed } from './bones.js';

export const blend = (a, b, w) => ({ // two sequences' coefficients, w of the way from a to b
  period: Math.exp(Math.log(a.period) * (1 - w) + Math.log(b.period) * w),
  mean: a.mean.map((x, c) => x + (b.mean[c] - x) * w),
  re: a.re.map((row, k) => row.map((x, c) => x + (b.re[k][c] - x) * w)),
  im: a.im.map((row, k) => row.map((x, c) => x + (b.im[k][c] - x) * w)),
});
// several sequences' coefficients mixed by weights (normalised): their tempo in log space, everything else linearly
export function blendMany(seqs, weights) {
  const total = weights.reduce((a, w) => a + w, 0) || 1, w = weights.map((x) => x / total), K = seqs[0].re.length, C = seqs[0].mean.length;
  return {
    period: Math.exp(seqs.reduce((a, q, i) => a + Math.log(q.period) * w[i], 0)),
    mean: Float64Array.from({ length: C }, (_, c) => seqs.reduce((a, q, i) => a + q.mean[c] * w[i], 0)),
    re: Array.from({ length: K }, (_, k) => Float64Array.from({ length: C }, (_, c) => seqs.reduce((a, q, i) => a + q.re[k][c] * w[i], 0))),
    im: Array.from({ length: K }, (_, k) => Float64Array.from({ length: C }, (_, c) => seqs.reduce((a, q, i) => a + q.im[k][c] * w[i], 0))),
  };
}
const ease = (s) => s * s * (3 - 2 * s), ROOT = 0.15; // (s)
// every channel's value at phase th, all terms
export function valueAt(c, th) { const out = Float64Array.from(c.mean); for (let k = 0; k < K; k++) { const a = (k + 1) * th, ca = Math.cos(a), sa = Math.sin(a); for (let ch = 0; ch < out.length; ch++) out[ch] += c.re[k][ch] * ca - c.im[k][ch] * sa; } return out; }
// an offset x0 moving at v0 decayed to nothing over T on a quintic with zero velocity and acceleration at the end
// (Bollo 2016): a velocity carrying it further away is dropped, and T shortened so it never overshoots
function decay(x0, v0, T) {
  if (x0 * v0 > 0) v0 = 0; if (v0 && x0) T = Math.min(T, -5 * x0 / v0); if (!(T > 0)) return () => 0;
  const a0 = (-8 * v0 * T - 20 * x0) / (T * T), A = -(a0 * T * T + 6 * v0 * T + 12 * x0) / (2 * T ** 5), B = (3 * a0 * T * T + 16 * v0 * T + 30 * x0) / (2 * T ** 4), C = -(3 * a0 * T * T + 12 * v0 * T + 20 * x0) / (2 * T ** 3);
  return (t) => (t >= T ? 0 : ((((A * t + B) * t + C) * t + a0 / 2) * t + v0) * t + x0);
}
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// each contact channel's lowest and highest over the cycle (on a phase grid, once per set of coefficients): a smeared
// contact (a sprint's stance of a few frames, fitted) never reaches 0 in the swing, so locks see it off its own floor
const ranges = new WeakMap(), GRID = 32;
function contactRange(c) {
  if (ranges.has(c)) return ranges.get(c);
  const C = c.mean.length, range = CONTACT_POINTS.map((_, p) => {
    const ch = C - CONTACT_POINTS.length + p; let lo = Infinity, hi = -Infinity;
    for (let j = 0; j < GRID; j++) { const th = 2 * Math.PI * j / GRID; let v = c.mean[ch]; for (let k = 0; k < K; k++) v += c.re[k][ch] * Math.cos((k + 1) * th) - c.im[k][ch] * Math.sin((k + 1) * th); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return [lo, hi];
  });
  ranges.set(c, range); return range;
}

export class Voice {
  constructor(seq, termWeight, always = []) { this.termWeight = termWeight; this.always = new Set(always); this.now = seq; this.phase = 0; this.transition = null; this.tauEval = 0.95; this.terms = null; }
  // go to `to` over T seconds, arriving at the phase it runs at (targetPhase at the start, then its own tempo)
  go(to, T, targetPhase = null) {
    const from = this.coefficients(), phi = targetPhase ?? this.phase; // (no phase of its own: carry on at ours)
    // the extra phase to absorb: where the target will be at T against where the eased tempos alone would take us
    const steps = 64, base = Array.from({ length: steps }, (_, i) => 2 * Math.PI / Math.exp(Math.log(from.period) + (Math.log(to.period) - Math.log(from.period)) * ease((i + 0.5) / steps))).reduce((a, w) => a + w * T / steps, 0);
    const delta = wrap(phi + 2 * Math.PI / to.period * T - (this.phase + base));
    this.transition = { from, to, T, t: 0, delta };
  }
  // cut to `to` over T: enter it at its phase nearest the pose now and decay the difference (inertialization)
  cut(to, T) {
    const from = this.coefficients(), dt = 1 / 60, joints = (x) => x.length - CONTACT_POINTS.length;
    const now = valueAt(from, this.phase), before = valueAt(from, this.phase - 2 * Math.PI / from.period * dt);
    if (this.inertia) { const { t, curves } = this.inertia; curves.forEach((f, c) => { now[c] += f(t); before[c] += f(Math.max(0, t - dt)); }); } // (a cut during a cut carries what is still settling)
    let best = 0, bestGap = Infinity;
    for (let j = 0; j < GRID; j++) { const th = 2 * Math.PI * j / GRID, y = valueAt(to, th); let gap = 0; for (let c = 4; c < joints(y); c++) gap += (y[c] - now[c]) ** 2; if (gap < bestGap) { bestGap = gap; best = th; } }
    const next = valueAt(to, best), nextBefore = valueAt(to, best - 2 * Math.PI / to.period * dt);
    this.inertia = { t: 0, T, curves: Array.from(now, (x, c) => decay(x - next[c], (x - before[c] - (next[c] - nextBefore[c])) / dt, T)) };
    this.now = to; this.phase = best; this.transition = null;
  }
  // the pose last shown (`shown`, `was` the frame before, dt s apart) eased into the voice's own over T, as a cut eases
  // one gait into another: a move handing back to the gait, its last pose carried away rather than replaced (the hips'
  // height excepted: the hand-back carries that)
  settle(shown, was, dt, T) {
    const c = this.coefficients(), now = valueAt(c, this.phase), before = valueAt(c, this.phase - 2 * Math.PI / c.period * dt);
    if (this.inertia) { const { t, curves } = this.inertia; curves.forEach((f, k) => { now[k] += f(t); before[k] += f(Math.max(0, t - dt)); }); }
    this.inertia = { t: 0, T, curves: Array.from(now, (x, k) => (k === 3 ? () => 0 : decay(shown[k] - x, (shown[k] - was[k] - (x - before[k])) / dt, T))) };
  }
  // the coefficients now: in a transition each term moves at its own pace, as the data's waves do: harmonic k over half
  // its own wavelength (the fundamental over half a stride, a fast flutter at once), the root's speed and turn over ROOT s
  // (at the controller's pace), the tempo over T (it carries the phase sync); none slower than T
  coefficients() {
    const tr = this.transition; if (!tr) return this.now;
    const { from, to, t, T } = tr, w = (span) => ease(Math.min(1, t / Math.max(1e-3, Math.min(T, span)))), half = Math.min(from.period, to.period) / 2;
    const mix = (a, b, k) => { const u = w(half / (k + 1)); return a.map((x, c) => x + (b[c] - x) * u); }, wr = w(ROOT), wm = w(half);
    return {
      period: Math.exp(Math.log(from.period) + (Math.log(to.period) - Math.log(from.period)) * ease(Math.min(1, t / T))),
      mean: from.mean.map((x, c) => x + (to.mean[c] - x) * (c < 3 ? wr : wm)),
      re: from.re.map((row, k) => mix(row, to.re[k], k)), im: from.im.map((row, k) => mix(row, to.im[k], k)),
    };
  }
  advance(dt) {
    const tr = this.transition, c = this.coefficients();
    let omega = 2 * Math.PI / c.period;
    if (tr) { const s = tr.t / tr.T; omega += tr.delta * 6 * s * (1 - s) / tr.T; tr.t += dt; if (tr.t >= tr.T) { this.now = tr.to; this.transition = null; } }
    this.phase += omega * dt; if (this.inertia && (this.inertia.t += dt) >= this.inertia.T) this.inertia = null;
    return c;
  }
  // the channels' values now, from the terms carrying tauEval of the current energy
  evaluate(c) {
    const C = c.mean.length, out = Float64Array.from(c.mean), energy = [];
    for (let k = 0; k < K; k++) for (let ch = 0; ch < C; ch++) energy.push([(Math.hypot(c.re[k][ch], c.im[k][ch]) * this.termWeight(k, ch, c.period)) ** 2, k, ch]);
    energy.sort((a, b) => b[0] - a[0]);
    const total = energy.reduce((a, e) => a + e[0], 0); let acc = 0, used = 0;
    const er = Math.cos(this.phase), ei = Math.sin(this.phase), pr = [er], pi = [ei]; // e^{ik phase} by repeated multiplication
    for (let k = 1; k < K; k++) { pr.push(pr[k - 1] * er - pi[k - 1] * ei); pi.push(pr[k - 1] * ei + pi[k - 1] * er); }
    for (const [e, k, ch] of energy) {
      const always = this.always.has(ch); // (contact: always played in full, whatever its weight)
      if (!always && acc >= this.tauEval * total) continue;
      if (!always) { acc += e; used++; }
      out[ch] += c.re[k][ch] * pr[k] - c.im[k][ch] * pi[k];
    }
    if (this.inertia) { const t = this.inertia.t; out.offset = Float64Array.from(this.inertia.curves, (f) => f(t)); out.offset.forEach((v, ch) => (out[ch] += v)); out.cut = this.inertia; } // (offset: what a cut still carries, so feet that it moves do not move the body)
    this.terms = { used, of: energy.length }; out.contactRange = contactRange(c); out.period = c.period;
    return out;
  }
}

// A pose from channel values: the bones at their mean rotations turned by their rotation vectors, joint positions by
// forward kinematics. The root moves as the feet carry it: while points are planted (their contact channels), its
// horizontal velocity is what keeps them still (minus their contact-weighted velocity relative to the body), so a
// planted foot cannot slide whatever was cut or blended; with no foot down it keeps the model's own speed.
// Constraints (planted points held where they touched down, points being dragged) are met in the model's own space:
// the channels (each joint's rotation off its parent, and the root's height) move by a damped least-squares step
// weighted by the corpus's prior, so the joints people move the most take the most of it, nothing flips at the edge of
// reach, and every channel stays in the range the corpus shows. A drag works with the full covariance as the prior, as
// much as the shadow says (1 all of it), so it carries everything that moves with it in the data: drag a hand forward
// and the spine turns with it; planted feet are held by the variances alone, a local correction.
// the world rotation that turns a bone's own axes onto world directions: align [[axis, direction], [axis, direction]]
// (the first exactly, the second as near as it can stand square to the first), as an aim with an up
function alignment([[a1, d1], [a2, d2]]) {
  const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const frame = (u, w) => { const e1 = unit(u), e3 = unit(cross(e1, w)), e2 = cross(e3, e1); return [e1, e2, e3]; };
  const A = frame(a1, a2), D = frame(d1, d2), R = [0, 1, 2].map((r) => [0, 1, 2].map((c) => D[0][r] * A[0][c] + D[1][r] * A[1][c] + D[2][r] * A[2][c]));
  const t = R[0][0] + R[1][1] + R[2][2];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [s / 4, (R[2][1] - R[1][2]) / s, (R[0][2] - R[2][0]) / s, (R[1][0] - R[0][1]) / s]; }
  const i = R[0][0] > R[1][1] && R[0][0] > R[2][2] ? 0 : R[1][1] > R[2][2] ? 1 : 2, j = (i + 1) % 3, k = (i + 2) % 3, s = Math.sqrt(1 + R[i][i] - R[j][j] - R[k][k]) * 2, q = [(R[k][j] - R[j][k]) / s, 0, 0, 0];
  q[i + 1] = s / 4; q[j + 1] = (R[j][i] + R[i][j]) / s; q[k + 1] = (R[k][i] + R[i][k]) / s; return q;
}
// the bone a channel moves: the root's (its velocity, turn and height) are the hips', the rest three to a bone
const boneOf = (channel) => (channel < 4 ? 0 : Math.floor((channel - 4) / 3));
// joints apart in the skeleton's tree, every pair (up to the common parent and down)
function hops(parents) {
  const n = parents.length, near = Array.from({ length: n }, () => []), out = Array.from({ length: n }, () => new Array(n).fill(Infinity));
  parents.forEach((p, b) => { if (p >= 0) { near[b].push(p); near[p].push(b); } });
  for (let s = 0; s < n; s++) { out[s][s] = 0; const queue = [s]; while (queue.length) { const a = queue.shift(); for (const b of near[a]) if (out[s][b] === Infinity) { out[s][b] = out[s][a] + 1; queue.push(b); } } }
  return out;
}
// the weight at t of a reach (0 at the dragged bone, 1 at its end): flat, linear, smooth, sharp, or a power p ((1 - t)^p)
export const FALLOFFS = ['flat', 'linear', 'smooth', 'sharp'];
export function falloff(kind = 'flat', t) {
  if (t >= 1) return 0;
  return kind === 'flat' ? 1 : kind === 'linear' ? 1 - t : kind === 'smooth' ? 1 - t * t * (3 - 2 * t) : kind === 'sharp' ? (1 - t) ** 2 : (1 - t) ** kind;
}
export class Body {
  constructor(skeleton, prior = null) {
    Object.assign(this, { maxSpeed: 9, maxAccel: 30, s: skeleton, prior, position: [0, 0, 0], heading: 0, fromFeet: true, lockFeet: true, still: 0, asked: [0, 0], falling: 0, bank: 0, banks: true, allowDrop: true, landing: null, landingLeft: 0, shadow: 0.5, previous: null, contact: [], dt: 1 / 60, groundAt: () => 0, base: null });
    this.locks = CONTACT_POINTS.map(() => null); this.hops = hops(skeleton.parents); this.holds = CONTACT_POINTS.map(() => 0); this.stepping = null; this.drags = []; this.offset = prior ? new Float64Array(prior.channels.length) : null;
  }
  // the body's capsule against the ground, as a character controller tells slopes from obstacles: walking the ground
  // ahead in SAMPLE m samples, a rise between two samples over STEP is a face (a wall: obstacles are traversed, not
  // walked), a run of ground steeper than SLOPE that climbs more than STEP is too steep to walk, either to more than STEP
  // over its floor (a top it stands on at its edge is walked onto), and a sudden fall over
  // AUTO_STEP under the centre is an edge (unless allowDrop); any slope up to SLOPE, however long, is walked. A move
  // into a wall or edge keeps what of it runs along the world's axes, else stops
  ahead(dx, dz, reach, edges) {
    const l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l, [x, z] = [this.position[0], this.position[2]];
    let prev = this.groundAt(x, z), steep = 0;
    for (let d = SAMPLE; d < reach + SAMPLE; d += SAMPLE) {
      const t = Math.min(d, reach), g = this.groundAt(x + ux * t, z + uz * t), rise = g - prev, run = t - Math.max(0, d - SAMPLE);
      const over = g > (this.base ?? -Infinity) + STEP;
      if (rise > STEP && over) return false;
      steep = rise > run * SLOPE ? steep + rise : 0; if (steep > STEP && over) return false;
      if (edges && t - run < l && rise < -AUTO_STEP && !this.allowDrop) return false; // (a fall between samples the move reaches into: a slow step's too)
      prev = g;
    }
    return true;
  }
  passable(dx, dz) { const l = Math.hypot(dx, dz); return l < 1e-9 || this.base === null || this.landing !== null || this.ahead(dx, dz, l + RADIUS, true); }
  slide(dx, dz) { for (const m of [[dx, dz], [dx, 0], [0, dz]]) if (this.passable(...m)) return m; return [0, 0]; }
  // a move during an event: whole, else along either axis, where the ground stays HIP_ROOM under the hips `hips` all the
  // way (sampled CLEAR_STEP m apart, so a long step never passes through what stands between)
  clear(dx, dz, hips) {
    const open = ([mx, mz]) => { const n = Math.max(1, Math.ceil(Math.hypot(mx, mz) / CLEAR_STEP)); for (let k = 1; k <= n; k++) if (this.groundAt(this.position[0] + mx * k / n, this.position[2] + mz * k / n) > hips - HIP_ROOM) return false; return true; };
    for (const m of [[dx, dz], [dx, 0], [0, dz]]) if (open(m)) return m;
    return [0, 0];
  }
  // the ground a foot stands on at (x, z): beyond a face from the body (a wall's top) it stays at the body's floor
  // (nor below the body's floor by more than STEP: a foot over a drop is not stood on what is down there)
  footGround(x, z) { const g = this.groundAt(x, z), dx = x - this.position[0], dz = z - this.position[2], own = this.holdBase || this.base === null || Math.hypot(dx, dz) < 1e-6 || this.ahead(dx, dz, Math.hypot(dx, dz), false) ? g : this.base; return this.base === null || this.holdBase ? own : Math.max(own, this.base - STEP); }
  // joint positions and rotations for channel values, the root at (position, its height)
  fk(x, position) {
    const s = this.s, h = this.heading, yaw = [Math.cos(h / 2), 0, Math.sin(h / 2), 0], rot = [], at = [];
    s.names.forEach((_, b) => {
      const local = qmul(s.meanQ[b], qexp([x[4 + 3 * b], x[5 + 3 * b], x[6 + 3 * b]]));
      // (the bank tilts the body about its feet: the hips go toward the inside of the turn, the feet stay)
      if (b === 0) { const lean = this.bank, side = Math.sin(lean) * x[3]; rot[0] = qmul(yaw, qmul([Math.cos(lean / 2), 0, 0, -Math.sin(lean / 2)], local)); at[0] = [position[0] + side * Math.cos(h), x[3] * Math.cos(lean) + (this.base ?? 0), position[2] - side * Math.sin(h)]; return; }
      const p = s.parents[b]; rot[b] = qmul(rot[p], local); const o = qrot(rot[p], s.offsets[b]); at[b] = [at[p][0] + o[0], at[p][1] + o[1], at[p][2] + o[2]];
    });
    return { at, rot };
  }
  // a constrained point: a joint, or a fraction t of the way along the bone from its parent
  point(at, { bone, t = 1 }) { const p = this.s.parents[bone]; return t >= 1 || p < 0 ? at[bone] : at[p].map((v, k) => v + (at[bone][k] - v) * t); }
  pose(x, dt) {
    const s = this.s, C = x.length, contact = relative(CONTACT_POINTS.map((_, p) => Math.max(0, Math.min(1, x[C - CONTACT_POINTS.length + p]))), x.contactRange);
    this.dt = dt; this.heading += x[2] * dt;
    // (banked into a turn as runners lean, by the angle that balances its pull, atan(v w / g), eased over BANK.ease and at
    // most BANK.most rad; not while `banks` is off, as a recorded move carries its own lean)
    const pull = this.banks ? Math.hypot(...(this.travel ?? [0, 0])) * x[2] / 9.81 : 0, k = 1 - Math.exp(-dt / BANK.ease); this.bank += (Math.max(-BANK.most, Math.min(BANK.most, Math.atan(pull))) - this.bank) * k;
    if (this.offset) { // a drag's offset rides on the motion while held and eases away when let go
      // (what no drag holds eases away: all of it when none is held, else what lies outside the drags' reach, so a pick's
      // pull on the legs fades while carrying holds only the arms)
      const held = this.drags.length ? this.influence(this.drags) : null, fade = Math.exp(-dt / DRAG_EASE);
      // (held, a correction relaxes toward the motion too, over HOLD_RELAX s, and the drag's steps meet its target again:
      // only what the target needs stays, so what it leaves free (a forearm's twist) never winds away)
      const relax = Math.exp(-dt / HOLD_RELAX); this.offset = this.offset.map((v, i) => v * (held && held[boneOf(this.prior.channels[i])] > 0 ? relax : fade));
      this.prior.channels.forEach((c, i) => (x[c] += this.offset[i]));
    }
    const rel = this.fk(x.offset ? x.map((v, c) => v - x.offset[c]) : x, [0, 0, 0]).at, points = CONTACT_POINTS.map((nm) => rel[boneNamed(s, nm)]);
    const h = this.heading; let vx = x[0] * Math.sin(h) + x[1] * Math.cos(h), vz = x[0] * Math.cos(h) - x[1] * Math.sin(h);
    if (x.cut && x.cut !== this.cut) { this.cut = x.cut; this.previous = null; } // (a new cut: the feet's last place was another row's, so they start afresh)
    if (this.fromFeet && this.previous && dt > 0) {
      let w = 0, fx = 0, fz = 0;
      // (only a planted foot moves the body: its weight rises from none at half contact to full at full contact; below
      // that, as in a sprint's flight, the animation's own root velocity carries it)
      points.forEach((q, p) => { const c = FEET.weight(contact[p]); w += c; fx -= c * (q[0] - this.previous[p][0]) / dt; fz -= c * (q[2] - this.previous[p][2]) / dt; });
      if (w > 1e-6) { const share = Math.min(1, w); vx += (fx / w - vx) * share; vz += (fz / w - vz) * share; }
    }
    this.previous = points.map((q) => [...q]);
    vx *= 1 - this.still; vz *= 1 - this.still; // (still: how far root travel is held, 1 when the player gives no input)
    // (carry: the height a hand-back from a move left between the hips and the gait's, eased away over CARRY_EASE s)
    if (this.carry) { x[3] += this.carry; this.carry *= Math.exp(-dt / CARRY_EASE); if (Math.abs(this.carry) < 1e-3) this.carry = 0; }
    // (no faster than a person, maxSpeed, nor changing speed faster than one, maxAccel: whatever a blend, cut or warp asks)
    const was = this.travel ?? [vx, vz], dv = [vx - was[0], vz - was[1]], most = this.maxAccel * dt, step = Math.hypot(...dv);
    if (step > most) { vx = was[0] + dv[0] * most / step; vz = was[1] + dv[1] * most / step; }
    const speed = Math.hypot(vx, vz); if (speed > this.maxSpeed) { vx *= this.maxSpeed / speed; vz *= this.maxSpeed / speed; }
    this.travel = [vx, vz];
    // (landing: the floor an event left the body on while its centre is still short of that support, as a step ends with
    // the hips behind the leading foot: held until the centre is over it or LANDING s pass)
    if (this.landing !== null && ((this.landingLeft -= dt) <= 0 || this.groundAt(this.position[0], this.position[2]) >= this.landing - STEP)) this.landing = null;
    // (an event carries the body over what it traverses, never into it: only where the ground stands HIP_ROOM (the pelvis)
    // or more below the hips, as a vaulter's hips pass just over the bar; walking keeps to what its feet can take)
    const free = this.holdBase || this.landing !== null, [mx, mz] = free ? this.clear(vx * dt, vz * dt, (this.base ?? 0) + x[3]) : this.slide(vx * dt, vz * dt); this.position[0] += mx; this.position[2] += mz;
    this.contact = contact;
    // the body rides the ground under it (its height channel is measured from the floor), eased over GROUND_EASE; more
    // than STEP over it, unsupported, it falls as gravity has it, never gliding or hovering down; held through an event,
    // which carries its own height
    const under = this.landing ?? this.groundAt(this.position[0], this.position[2]);
    if (!this.holdBase && this.base !== null && under < this.base - STEP) { this.falling += GRAVITY * dt; this.base = Math.max(under, this.base - this.falling * dt); }
    else { this.falling = 0; if (!this.holdBase) this.base = this.base === null ? under : this.base + (under - this.base) * (1 - Math.exp(-dt / GROUND_EASE)); }
    if (this.prior) {
      const recorded = this.prior.channels.map((c) => x[c]); // (the motion as it came: the clamp bounds only what corrections add)
      // (each drag pulls as far as its weight, the most it moves its point toward the target, over its reach; a few
      // steps a frame, each within the trust region; shadow: the drag's own, else the body's; a limb's reach keeps the
      // walk playing on while the hands hold)
      const shade = this.drags.find((d) => d.shadow !== undefined && d.shadow !== null)?.shadow ?? this.shadow;
      for (let it = 0; this.drags.length && it < DRAG_STEPS; it++) { const dx = this.solve(x, this.drags.map((d) => ({ ...d, weight: d.weight ?? 1 })), shade); this.prior.channels.forEach((c, i) => { this.offset[i] += dx[i]; x[c] += dx[i]; }); }
      if (this.lockFeet || this.holds.some((h) => h > 0)) { // (LOCK.steps Gauss-Newton steps: each re-measures where the held points ended up; locks switched off ease out, never drop)
        const held = this.planted(this.fk(x, this.position).at, contact, x.period);
        for (let it = 0; held.length && it < LOCK.steps; it++) { const dx = this.solve(x, held, 0); this.prior.channels.forEach((c, i) => (x[c] += dx[i])); }
      }
      this.clamp(x, recorded);
    }
    const { at, rot } = this.fk(x, this.position);
    const tips = s.tips.map((t) => { const o = qrot(rot[t.bone], t.offset); return [at[t.bone][0] + o[0], at[t.bone][1] + o[1], at[t.bone][2] + o[2]]; });
    return { joints: at, tips, rot }; // (rot: each bone's world rotation, for a model to take)
  }
  // the planted points' constraints: each locks where it touched down as its contact rises past LOCK.on and lets go
  // below LOCK.off, its hold following the contact, no faster than LOCK.rate s nor LOCK.cycle of the gait's period. A
  // lock set this frame holds at once: it is where the foot already is, and a sprint's plant lasts only a few frames.
  // Standing (still), a foot held SHUFFLE.reach or more from where the motion has it (a stop ended mid-stride) steps
  // there, one foot at a time, as people shuffle into a stand: let go over SHUFFLE.time, lifted along an arc, planted afresh.
  planted(at, contact, period = Infinity) {
    const s = this.s, ease = (c) => { const t = Math.max(0, Math.min(1, (c - LOCK.off) / (LOCK.on - LOCK.off))); return t * t * (3 - 2 * t); }, out = [];
    const bones = CONTACT_POINTS.map((nm) => boneNamed(s, nm)), foot = (p) => p >> 1;
    // (a held point farther from its hip than the leg reaches (LOCK.reach of its length) lets go, as a toe-off does: held,
    // it could only be dragged)
    this.legs ??= CONTACT_POINTS.map((nm) => { const hip = boneNamed(s, `${nm.startsWith('Right') ? 'Right' : 'Left'}Hip`); let l = 0; for (let b = boneNamed(s, nm); b !== hip; b = s.parents[b]) l += Math.hypot(...s.offsets[b]); return { hip, length: l }; });
    const overreached = (p) => this.locks[p] && Math.hypot(...this.locks[p].map((v, k) => v - at[this.legs[p].hip][k])) > LOCK.reach * this.legs[p].length;
    const strained = (p) => this.still > 0.5 && this.locks[p] && this.holds[p] >= 1 && Math.hypot(this.locks[p][0] - at[bones[p]][0], this.locks[p][2] - at[bones[p]][2]) >= SHUFFLE.reach;
    const first = CONTACT_POINTS.findIndex((_, p) => strained(p)); this.stepping ??= first >= 0 ? foot(first) : null;
    CONTACT_POINTS.forEach((nm, p) => {
      const bone = bones[p], stepping = foot(p) === this.stepping;
      const fresh = this.lockFeet && contact[p] >= LOCK.on && !this.locks[p];
      if (fresh) { const q = at[bone]; this.locks[p] = [q[0], this.footGround(q[0], q[2]) + q[1] - this.base, q[2]]; } // (held on the ground where it lands, at its own height above the floor)
      const want = this.lockFeet && this.locks[p] && !stepping && !overreached(p) ? ease(contact[p]) : 0, step = this.dt / (stepping ? SHUFFLE.time : Math.min(LOCK.rate, LOCK.cycle * period));
      this.holds[p] = fresh ? want : this.holds[p] + Math.max(-step, Math.min(step, want - this.holds[p]));
      if ((contact[p] < LOCK.off || !this.lockFeet || stepping) && this.holds[p] <= 0) this.locks[p] = null;
      // (aimed between where the motion puts the point and where it is held, by its hold, at full weight: a least-squares
      // weight scales the error and its gradient alike and barely eases, so a fading lock held on, then dropped)
      if (stepping) contact[p] = 0; // (a stepping foot is off the ground, whatever the motion says)
      const h = this.holds[p], q = at[bone]; if (this.locks[p] && h > 0) out.push({ bone, target: q.map((v, k) => v + (this.locks[p][k] - v) * h + (k === 1 && stepping ? SHUFFLE.lift * Math.sin(Math.PI * h) : 0)), weight: 1 });
    });
    if (this.stepping !== null && !this.locks[2 * this.stepping] && !this.locks[2 * this.stepping + 1]) this.stepping = null;
    return out;
  }
  // one damped, prior-weighted least-squares step: dx = S J^T (J S J^T + lambda I)^-1 r (r each point's miss times its
  // weight, J unweighted, so a hold of weight w corrects by w and easing a lock in or out is smooth), S the prior (variances,
  // blended toward the full covariance by the shadow), J the constrained points' motion per channel by finite differences
  // how far each constraint's pull travels over the skeleton (effectors.js): per bone, the most any constraint gives it,
  // its reach in joints from its bone (hops in the tree, up and down) weighted by its falloff over that reach (flat,
  // linear, smooth, sharp, or a power); without a reach it reaches all. 1 is the prior's full say, 0 holds the bone still
  influence(constraints) {
    const n = this.s.names.length, out = new Float64Array(n);
    for (const c of constraints) for (let b = 0; b < n; b++) {
      const w = c.reach === undefined || c.reach === Infinity ? 1 : falloff(c.falloff, this.hops[c.bone][b] / (c.reach + 1));
      if (w > out[b]) out[b] = w;
    }
    return out;
  }
  // what a constraint still asks, weighted: where its point should go (3 numbers), and with an `align`, the turn its bone
  // still needs (its rotation vector, ALIGN m a radian, so a hand's length of error counts as a hand's length)
  residual(pose, c) {
    const p = this.point(pose.at, c), out = [0, 1, 2].map((k) => (c.target[k] - p[k]) * c.weight);
    if (c.align) { const turn = qlog(qmul(c.turn ??= alignment(c.align), qconj(pose.rot[c.bone]))); out.push(...turn.map((v) => v * ALIGN * c.weight)); }
    return out;
  }
  solve(x, constraints, shadow) {
    const { channels, variance, covariance } = this.prior, n = channels.length, eps = 1e-3;
    const base = this.fk(x, this.position), r = constraints.flatMap((c) => this.residual(base, c)), m = r.length;
    const J = Array.from({ length: m }, () => new Float64Array(n)), reach = this.influence(constraints), share = channels.map((ch) => Math.sqrt(reach[boneOf(ch)]));
    channels.forEach((ch, j) => {
      if (!share[j]) return;
      const keep = x[ch]; x[ch] += eps; const moved = this.fk(x, this.position); x[ch] = keep;
      const after = constraints.flatMap((c) => this.residual(moved, c)); for (let i = 0; i < m; i++) J[i][j] = (r[i] - after[i]) / eps; // (the change a step makes to what is asked, taken off it)
    });
    const S = (a, b) => share[a] * share[b] * (a === b ? variance[a] : shadow * covariance[a][b]);
    const SJt = Array.from({ length: n }, (_, a) => Float64Array.from({ length: m }, (_, i) => { let v = 0; for (let b = 0; b < n; b++) v += S(a, b) * J[i][b]; return v; }));
    const A = Array.from({ length: m }, (_, i) => Float64Array.from({ length: m }, (_, k) => { let v = i === k ? LOCK.damping : 0; for (let a = 0; a < n; a++) v += J[i][a] * SJt[a][k]; return v; }));
    const y = gauss(A, r), dx = Float64Array.from({ length: n }, (_, a) => SJt[a].reduce((v, q, i) => v + q * y[i], 0));
    // (a trust region: no channel turns more than STEP_MOST rad in one step, so a far pull is taken over steps, not in one leap)
    const most = Math.max(...dx.map(Math.abs)); if (most > STEP_MOST) dx.forEach((v, a) => (dx[a] = v * STEP_MOST / most));
    return dx;
  }
  // (corrections keep each joint in the range the corpus shows, or no further out than the motion itself went: a vault's
  // or a sprint's own reach is played as recorded)
  clamp(x, recorded) { const { channels, low, high } = this.prior; channels.forEach((c, i) => { if (c !== 3) x[c] = Math.max(Math.min(low[i], recorded[i]), Math.min(Math.max(high[i], recorded[i]), x[c])); }); } // (the root's height is free)
}
// contact on its own range over the cycle, for a point that lands (its peak at LOCK.on or more) and lifts (its floor
// under it, by 0.2 or more): its floor goes to 0 (a fitted swing never quite reaches 0) and its peak to 1 (a sprint's
// smeared stance, 0.2 to 0.7 fitted, is a full plant as a walk's is); a weak stance (a peak under LOCK.on) is not raised
const relative = (contact, range) => contact.map((c, p) => { const [lo, hi] = (range?.[p] ?? [0, 1]).map((v) => Math.max(0, Math.min(1, v))); return hi >= LOCK.on && hi - lo >= 0.2 ? Math.max(0, Math.min(1, (c - lo) / (hi - lo))) : c; });
export const FEET = { weight: (c) => Math.max(0, 2 * c - 1) ** 2 }; // (a foot's say in moving the body, by its contact)
// (SHUFFLE: m a held foot may lie from the motion's before it steps, s its step takes, m it lifts)
export const BANK = { ease: 0.15, most: 0.35 }; // (s, rad)
export const SHUFFLE = { reach: 0.2, time: 0.3, lift: 0.06 };
export const LOCK = { on: 0.5, off: 0.3, rate: 0.12, cycle: 0.1, reach: 1, steps: 2, damping: 1e-2 }; // (damping, m²: soft near a straight leg, where a smaller one snaps the knee between solutions) // (rate: s for a hold to ease fully in or out)
// (AUTO_STEP: m, the highest step up or down taken without parkour)
// (SLOPE: the steepest grade walked, 45 degrees)
export const ALIGN = 0.15, STEP_MOST = 0.25, DRAG_STEPS = 3, HOLD_RELAX = 0.25, CARRY_EASE = 0.15, HIP_ROOM = 0.1, CLEAR_STEP = 0.1, STEP = 0.2, AUTO_STEP = 0.45, RADIUS = 0.3, SAMPLE = 0.05, SLOPE = Math.tan(45 * Math.PI / 180); const DRAG_EASE = 0.4, GROUND_EASE = 0.15; export const GRAVITY = 9.81; // (STEP: m, the highest rise walked onto)
function gauss(A, b) { // a small dense solve
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r; [M[i], M[p]] = [M[p], M[i]]; for (let r = i + 1; r < n; r++) { const f = M[r][i] / (M[i][i] || 1e-12); for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; } }
  const y = new Float64Array(n); for (let i = n - 1; i >= 0; i--) { let v = M[i][n]; for (let c = i + 1; c < n; c++) v -= M[i][c] * y[c]; y[i] = v / (M[i][i] || 1e-12); } return y;
}
