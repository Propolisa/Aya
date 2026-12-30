// Cyclic actions in motion capture as phase-locked oscillators: the per-clip analysis (runs in workers, worker.js).
// A clip's tracks: each bone's rotation off its corpus-mean rotation, as a rotation vector, and the root's speed forward
// and sideways and turn rate in its heading frame and its height. Windows of WINDOW seconds whose tracks all repeat at
// one period are cyclic; each such window is fitted as a harmonic series on that period (every bone on one phase),
// and each term's lock is measured as the phase-locking value of its phase against the window's own clock over
// sub-windows. Everything is plain arrays, so the same steps can move to the GPU unchanged.

// (two scans: long windows for any cycle up to 2.5 s; then short ones, over what they left, for brief stretches of fast
// strides, such as a 2 s dash at top speed, that no long window holds)
// (and a short scan for a dash: a room's length of sprinting holds only some three strides at speed)
import { weightsOf, allOnes, spanWeight } from './weights.js';

export const SCANS = [{ window: 4, hop: 0.5, periods: [0.4, 2.5], runs: 2 }, { window: 2, hop: 0.25, periods: [0.4, 0.95], runs: 3 }, { window: 1.2, hop: 0.2, periods: [0.4, 0.7], runs: 2 }];
// (a take too short for those, a lab's stride and a half between its walls, is read whole: bandwidth, the most Hz fitted, as
// so little of it repeats)
export const BRIEF = { window: 1, hop: 0.1, periods: [0.5, 0.85], runs: 1, bandwidth: 6 }, briefly = (frames) => frames < SCANS[1].window * FPS;
// (and a walk across a lab, some three strides in as many seconds, too short for the long windows and too slow for the short ones: windows of two strides)
export const STROLL = { window: 2.1, hop: 0.1, periods: [0.9, 1.4], runs: 2, bandwidth: 6 }, strolling = (frames) => frames >= STROLL.window * FPS && frames < (SCANS[0].window + SCANS[0].hop) * FPS;
export const FPS = 30, K = 12, WINDOW = 4, HOP = 0.5, PERIODS = [0.4, 2.5], STRENGTH = 0.5, REPEAT_LOSS = 0.1, NYQUIST_MARGIN = 0.8; // (REPEAT_LOSS: how much less a shorter period may explain and still be the cycle)

// ---- quaternions [w, x, y, z]
export const qmul = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2], a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
export const qconj = (q) => [q[0], -q[1], -q[2], -q[3]];
const qaxis = (axis, deg) => { const h = deg * Math.PI / 360, q = [Math.cos(h), 0, 0, 0]; q[1 + 'XYZ'.indexOf(axis)] = Math.sin(h); return q; };
export const qlog = (q) => { const s = q[0] < 0 ? -1 : 1, v = [q[1] * s, q[2] * s, q[3] * s], n = Math.hypot(...v), a = 2 * Math.atan2(n, q[0] * s) / Math.max(n, 1e-12); return v.map((x) => x * a); };
export const qexp = (r) => { const a = Math.hypot(...r), s = a > 1e-12 ? Math.sin(a / 2) / a : 0.5; return [Math.cos(a / 2), r[0] * s, r[1] * s, r[2] * s]; };
// (q v q*, as qmul twice written out term for term: the same numbers, one array made a call, as it runs many times a frame)
export const qrot = (q, v) => {
  const t0 = q[0] * 0 - q[1] * v[0] - q[2] * v[1] - q[3] * v[2], t1 = q[0] * v[0] + q[1] * 0 + q[2] * v[2] - q[3] * v[1];
  const t2 = q[0] * v[1] - q[1] * v[2] + q[2] * 0 + q[3] * v[0], t3 = q[0] * v[2] + q[1] * v[1] - q[2] * v[0] + q[3] * 0;
  return [t0 * -q[1] + t1 * q[0] + t2 * -q[3] - t3 * -q[2], t0 * -q[2] - t1 * -q[3] + t2 * q[0] + t3 * -q[1], t0 * -q[3] + t1 * -q[2] - t2 * -q[1] + t3 * q[0]];
};

// ---- BVH: joints (offsets in metres; perMetre: the file's units in a metre, 100STYLE's centimetres by default) and each real joint's rotation relative to its parent per frame
export function readBvh(text, perMetre = 100) {
  const [head, motion] = text.split('MOTION'), tok = head.split(/\s+/).filter(Boolean), joints = [], stack = [];
  let nch = 0;
  for (let i = 0; i < tok.length;) {
    const t = tok[i++];
    if (t === 'ROOT' || t === 'JOINT' || t === 'End') { const name = t === 'End' ? joints[stack.at(-1)].name + '_end' : tok[i]; i++; joints.push({ name, parent: stack.length ? stack.at(-1) : -1, offset: [0, 0, 0], channels: [], start: nch, end: t === 'End' }); stack.push(joints.length - 1); }
    else if (t === 'OFFSET') { joints[stack.at(-1)].offset = [+tok[i] / perMetre, +tok[i + 1] / perMetre, +tok[i + 2] / perMetre]; i += 3; }
    else if (t === 'CHANNELS') { const n = +tok[i], j = joints[stack.at(-1)]; j.channels = tok.slice(i + 1, i + 1 + n); j.start = nch; nch += n; i += 1 + n; }
    else if (t === '}') stack.pop();
  }
  const lines = motion.trim().split(/\r?\n/), frames = lines.slice(2).filter((l) => l.trim()).map((l) => l.trim().split(/\s+/).map(Number));
  return { joints, frames, frameTime: +lines[1].split(':')[1] };
}
export function skeletonOf(joints) {
  const real = joints.filter((j) => !j.end), names = real.map((j) => j.name);
  const parents = real.map((j) => (j.parent < 0 ? -1 : names.indexOf(joints[j.parent].name)));
  const tips = joints.filter((j) => j.end).map((j) => ({ bone: names.indexOf(joints[j.parent].name), offset: j.offset }));
  return { names, parents, offsets: real.map((j) => j.offset), tips, real };
}
export function localRotations(bvh, every) {
  const { real } = skeletonOf(bvh.joints), out = [];
  for (let f = 0; f < bvh.frames.length; f += every) {
    const row = bvh.frames[f];
    out.push({ root: [row[0] / 100, row[1] / 100, row[2] / 100], q: real.map((j) => j.channels.reduce((q, ch, c) => (ch.endsWith('rotation') ? qmul(q, qaxis(ch[0], row[j.start + c])) : q), [1, 0, 0, 0])) });
  }
  return out;
}

// ---- tracks against the corpus's mean rotations
// The way the body faces: about the vertical, from the hips' left-to-right axis turned a quarter round, so walking
// forward reads as forward speed (positive along (sin h, cos h)); and the hips' rotation off that heading.
// A body lying down (its spine tilted past LIE degrees, fully past the second) faces along its length, where the hips'
// axis rolls with every stroke: head first lying on its front, as a swimmer or a crawler goes, feet first on its back,
// the way its front faces, so tipping over never flips it.
const LIE = [35, 65];
export function facingYaw(frame, skel) {
  const rh = skel.names.indexOf('RightHip'), lh = skel.names.indexOf('LeftHip'), a = qrot(frame.q[0], skel.offsets[rh].map((x, k) => x - skel.offsets[lh][k]));
  const hips = Math.atan2(a[2], -a[0]), up = qrot(frame.q[0], skel.offsets[spineOf(skel)]), tilt = Math.acos(up[1] / Math.hypot(...up)) * 180 / Math.PI;
  const w = Math.max(0, Math.min(1, (tilt - LIE[0]) / (LIE[1] - LIE[0]))), lying = w * w * (3 - 2 * w);
  if (!lying) return hips;
  const head = Math.atan2(up[0], up[2]), along = Math.cos(head - hips) < 0 ? head + Math.PI : head;
  return Math.atan2(lying * Math.sin(along) + (1 - lying) * Math.sin(hips), lying * Math.cos(along) + (1 - lying) * Math.cos(hips));
}
// (the hips' child that leads up the spine: the highest of them)
const spines = new WeakMap();
const spineOf = (skel) => spines.get(skel) ?? spines.set(skel, skel.parents.map((p, b) => [p, b]).filter(([p]) => p === 0).reduce((best, [, b]) => (skel.offsets[b][1] > skel.offsets[best][1] ? b : best), skel.parents.indexOf(0))).get(skel);
export const offHeading = (q0, h) => qmul(qaxis('Y', -h * 180 / Math.PI), q0);
// a turn's rotation vector, of those that turn alike (its angle a whole turn more or less), nearest the one before, so a
// track turning through half a turn goes on smoothly rather than jump to the other side
export function unwrapped(r, before) {
  const a = Math.hypot(...r); if (!before || a < 1e-9) return r;
  let best = r, gap = Infinity;
  for (const k of [-1, 0, 1]) { const s = (a + 2 * Math.PI * k) / a, c = r.map((v) => v * s), d = Math.hypot(c[0] - before[0], c[1] - before[1], c[2] - before[2]); if (d < gap) { gap = d; best = c; } }
  return best;
}
export function tracks(frames, skel, meanQ) {
  const n = frames.length;
  let last = 0; const yaw = frames.map((f) => { const y = facingYaw(f, skel); last += Math.atan2(Math.sin(y - last), Math.cos(y - last)); return last; });
  const half = FPS >> 1, heading = yaw.map((_, i) => { let s = 0, c = 0; for (let k = Math.max(0, i - half); k <= Math.min(n - 1, i + half); k++) { s += yaw[k]; c++; } return s / c; });
  const C = 4 + 3 * skel.names.length + CONTACT_POINTS.length, X = Array.from({ length: n }, () => new Float64Array(C));
  for (let i = 0; i < n; i++) {
    const a = frames[Math.max(0, i - 1)].root, b = frames[Math.min(n - 1, i + 1)].root, dt = (Math.min(n - 1, i + 1) - Math.max(0, i - 1)) / FPS;
    const vx = (b[0] - a[0]) / dt, vz = (b[2] - a[2]) / dt, h = heading[i];
    X[i][0] = vx * Math.sin(h) + vz * Math.cos(h); X[i][1] = vx * Math.cos(h) - vz * Math.sin(h);
    X[i][2] = (heading[Math.min(n - 1, i + 1)] - heading[Math.max(0, i - 1)]) / dt; X[i][3] = frames[i].root[1];
    skel.names.forEach((_, b) => {
      const q = b ? frames[i].q[b] : offHeading(frames[i].q[0], h);
      const r = unwrapped(qlog(qmul(qconj(meanQ[b]), q)), i && X[i - 1].subarray(4 + 3 * b, 7 + 3 * b)); X[i][4 + 3 * b] = r[0]; X[i][5 + 3 * b] = r[1]; X[i][6 + 3 * b] = r[2];
    });
  }
  // (bones the source did not measure sit at the mean, 0, and are listed: they count as neither motion nor stillness; every
  // joint's weight each frame rides along, corpus/weights.js, when any is under 1)
  X.unmeasured = (frames.unmeasured ?? []).flatMap((b) => [4 + 3 * b, 5 + 3 * b, 6 + 3 * b]); for (const x of X) for (const c of X.unmeasured) x[c] = 0;
  X.bones = skel.names.length; const w = weightsOf(frames, X.bones); if (!allOnes(w)) X.weights = w;
  // contact: each point's 0 to 1 share of being planted, measured (near its planted height and nearly still)
  const worlds = frames.map((f) => worldJoints(f, skel));
  if (!frames.some((f) => f.props)) { const holds = footholds(worlds, skel, frames); if (holds.length) frames.forEach((f) => (f.props = holds)); }
  const { contact, skate } = contactOf(worlds, skel, frames);
  for (let i = 0; i < n; i++) contact[i].forEach((c, p) => (X[i][C - CONTACT_POINTS.length + p] = c));
  // (what the body stands on is below its hips)
  X.support = frames.map((f) => supportAt(f, f.root[0], f.root[2], f.root[1] - 0.4)); X.props = frames.map((f) => f.props ?? null);
  // (the height channel over the support under the body, so standing on a crate stands as on the floor; events keep the
  // root's height over the support they left: X.height)
  X.height = frames.map((f) => f.root[1]); X.forEach((x, i) => (x[3] -= X.support[i]));
  X.skate = skate; X.heading = heading; X.path = frames.map((f) => [f.root[0], f.root[2]]); // (for the navigation labels)
  // (each arm's shoulder and wrist in the world, and its length, for reaches; an arm the source did not measure is left out)
  const unmeasured = new Set(frames.unmeasured ?? []);
  X.arms = ['Right', 'Left'].map((s) => ['Shoulder', 'Elbow', 'Wrist'].map((j) => skel.names.indexOf(`${s}${j}`))).map(([sh, el, wr]) => (sh < 0 || wr < 0 || unmeasured.has(wr) ? null : { length: Math.hypot(...skel.offsets[el]) + Math.hypot(...skel.offsets[wr]), at: worlds.map((w) => [w[sh], w[wr]]) }));
  return X;
}

// ---- contact: a foot plants its heel (the ankle) then rolls onto its ball (the toe joint). A point is in contact when
// within CONTACT.height of its own planted height (its low percentile over the clip) and slower than CONTACT.speed,
// softly: that at a walker's pace, CONTACT.pace, and faster by as much as the body is, for a planted foot rolls as fast as what it carries. Skating: the points' horizontal speed while in contact (over half). A measurement of any motion, not a label.
export const CONTACT_POINTS = ['RightAnkle', 'RightToe', 'LeftAnkle', 'LeftToe'], CONTACT = { height: [0.02, 0.05], speed: [0.2, 0.45], pace: 1.4 };
export function worldPose(frame, skel) {
  const rot = [], at = [];
  skel.names.forEach((_, b) => {
    const p = skel.parents[b];
    if (p < 0) { rot[b] = frame.q[0]; at[b] = frame.root; return; }
    rot[b] = qmul(rot[p], frame.q[b]); const o = qrot(rot[p], skel.offsets[b]); at[b] = [at[p][0] + o[0], at[p][1] + o[1], at[p][2] + o[2]];
  });
  return { at, rot };
}
export const worldJoints = (frame, skel) => worldPose(frame, skel).at;
const soft = (x, [full, none]) => Math.max(0, Math.min(1, (none - x) / (none - full)));
// the support under (x, z) in a frame: the floor (0), or the top of a prop the point stands over (HOLD's crates) and
// below `under` (a carried box is no support)
export function supportAt(frame, x, z, under = Infinity) {
  let top = 0;
  for (const b of frame.props ?? []) { const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.centre[0], dz = z - b.centre[2], t = b.centre[1] + b.size[1] / 2; if (t <= under && Math.abs(dx * c - dz * s) <= b.size[0] / 2 && Math.abs(dx * s + dz * c) <= b.size[2] / 2) top = Math.max(top, t); }
  return top;
}
// supports where a clip has no props (CMU): wherever a foot's ball stays still (under HOLD.speed) for HOLD.dwell s,
// higher than HOLD.rise over its lowest, and at some moment stood on (the hips at standing height over it, within
// HOLD.stand, and the other foot no lower than it: a foot lifted beside a planted one, or on tiptoe, never is), a support of that height there, a small box every frame has; so a
// ledge or a stool stood on is support as a crate is in HOLD
const HOLD = { speed: 0.2, dwell: 0.2, rise: 0.15, stand: 0.15, size: 0.4 };
// the hips' height over the ground standing straight: the leg's rest length down to the toe
export const standingHeight = (skel) => { let h = 0; for (let b = skel.names.indexOf('RightToe'); b > 0; b = skel.parents[b]) h -= skel.offsets[b][1]; return h; };
export function footholds(worlds, skel, frames) {
  const out = [], n = worlds.length, still = Math.round(HOLD.dwell * FPS), stand = standingHeight(skel);
  for (const name of ['RightToe', 'LeftToe']) {
    const b = skel.names.indexOf(name), other = skel.names.indexOf(name === 'RightToe' ? 'LeftToe' : 'RightToe'), ys = worlds.map((w) => w[b][1]).sort((x, y) => x - y), clearance = ys[Math.floor(n * 0.05)];
    const speed = (i) => { const a = worlds[Math.max(0, i - 1)][b], c = worlds[Math.min(n - 1, i + 1)][b]; return Math.hypot(c[0] - a[0], c[2] - a[2]) * FPS / (Math.min(n - 1, i + 1) - Math.max(0, i - 1)); };
    for (let i = 0; i < n;) {
      let j = i; while (j < n && speed(j) < HOLD.speed) j++;
      if (j - i >= still) {
        const mid = worlds[(i + j) >> 1][b], top = mid[1] - clearance;
        if (top > HOLD.rise && frames.slice(i, j).some((f, k) => f.root[1] - top > stand - HOLD.stand && worlds[i + k][other][1] > mid[1] - HOLD.stand) && !out.some((o) => Math.hypot(o.centre[0] - mid[0], o.centre[2] - mid[2]) < HOLD.size / 2 && Math.abs(o.size[1] - top) < 0.08))
          out.push({ name: 'foothold', centre: [mid[0], top / 2, mid[2]], size: [HOLD.size, top, HOLD.size], yaw: 0 });
      }
      i = Math.max(j, i + 1);
    }
  }
  return out;
}
export function contactOf(worlds, skel, frames) {
  const idx = CONTACT_POINTS.map((nm) => skel.names.indexOf(nm)), n = worlds.length;
  // (heights over the support under each point: on a crate's top a planted foot is planted)
  const above = worlds.map((w, i) => idx.map((b) => w[b][1] - supportAt(frames[i], w[b][0], w[b][2], w[b][1] + 0.05)));
  const floor = idx.map((_, p) => { const h = above.map((a) => a[p]).sort((a, c) => a - c); return h[Math.floor(h.length * 0.05)]; });
  const speed = (i, b) => { const a = worlds[Math.max(0, i - 1)][b], c = worlds[Math.min(n - 1, i + 1)][b], dt = (Math.min(n - 1, i + 1) - Math.max(0, i - 1)) / FPS; return Math.hypot(c[0] - a[0], c[2] - a[2]) / dt; };
  const contact = worlds.map((w, i) => idx.map((b, p) => soft(above[i][p] - floor[p], CONTACT.height) * soft(speed(i, b) / Math.max(1, speed(i, 0) / CONTACT.pace), CONTACT.speed)));
  let sum = 0, count = 0; for (let i = 0; i < n; i++) idx.forEach((b, p) => { if (contact[i][p] > 0.5) { sum += speed(i, b); count++; } });
  return { contact, skate: { speed: count ? sum / count : 0, share: count / (n * idx.length) } };
}

// ---- FFT (radix 2, in place) and the autocorrelation of weighted tracks summed over channels
// (each stage's twiddles made once per size by the same recurrence the butterflies used, so results are unchanged)
const twiddles = new Map();
function twiddlesOf(n, inverse) {
  const key = inverse ? -n : n; let t = twiddles.get(key); if (t) return t;
  t = []; for (let len = 2; len <= n; len <<= 1) {
    const a = (inverse ? 2 : -2) * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a), w = new Float64Array(len);
    let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { w[2 * k] = cr; w[2 * k + 1] = ci; const x = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = x; }
    t.push(w);
  }
  twiddles.set(key, t); return t;
}
function fft(re, im, inverse) {
  const n = re.length, stages = twiddlesOf(n, inverse);
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2, s = 0; len <= n; len <<= 1, s++) {
    const w = stages[s], half = len / 2;
    for (let i = 0; i < n; i += len) for (let k = 0; k < half; k++) {
      const cr = w[2 * k], ci = w[2 * k + 1], p = i + k, q = p + half, ur = re[p], ui = im[p], vr = re[q] * cr - im[q] * ci, vi = re[q] * ci + im[q] * cr;
      re[p] = ur + vr; im[p] = ui + vi; re[q] = ur - vr; im[q] = ui - vi;
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

// (the weighted channels two at a time as one complex signal, their power spectra summed, and one inverse transform of
// the sum: the autocorrelation is linear in the power, so this is the per-channel sum in a quarter of the transforms)
export function autocorrelation(X, from, length, weight) {
  let size = 1; while (size < 2 * length) size <<= 1;
  const C = weight.length, live = [], power = new Float64Array(size), re = new Float64Array(size), im = new Float64Array(size);
  for (let c = 0; c < C; c++) if (weight[c]) live.push(c);
  const centred = (c, out) => { let m = 0; for (let i = 0; i < length; i++) m += X[from + i][c]; m /= length; for (let i = 0; i < length; i++) out[i] = (X[from + i][c] - m) * weight[c] * frameWeight(X, from + i, c); };
  for (let p = 0; p < live.length; p += 2) {
    re.fill(0); im.fill(0); centred(live[p], re); if (p + 1 < live.length) centred(live[p + 1], im);
    fft(re, im, false);
    for (let k = 0; k < size; k++) { const j = (size - k) % size; power[k] += (re[k] * re[k] + im[k] * im[k] + re[j] * re[j] + im[j] * im[j]) / 2; }
  }
  im.fill(0); fft(power, im, true); const sum = power.subarray(0, length);
  // unbiased: each lag over the samples it overlaps, so a perfect cycle reads 1 at its period whatever the window's length
  const z = Math.max(sum[0], 1e-12); return sum.map((x, k) => x / z * length / (length - k));
}
// the period: from the true peaks (local maxima, not the slope down from lag 0) within the cycle range
export function periodOf(ac, range = PERIODS) {
  const lo = Math.round(range[0] * FPS), hi = Math.min(ac.length - 2, Math.round(range[1] * FPS));
  const peaks = []; for (let k = lo; k <= hi; k++) if (ac[k] > ac[k - 1] && ac[k] >= ac[k + 1]) peaks.push(k);
  if (!peaks.length) return { period: 0, strength: 0 };
  // (the shortest lag nearly as strong as the strongest: a cycle also repeats at twice its period, as YIN guards against)
  const top = Math.max(...peaks.map((k) => ac[k])), best = peaks.find((k) => ac[k] >= 0.75 * top);
  const [a, b, c] = [ac[best - 1], ac[best], ac[best + 1]], shift = Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / (a - 2 * b + c - 1e-12)));
  return { period: (best + shift) / FPS, strength: b };
}

// ---- strokes: a cycle at a time, whatever its tempo, as a swimmer's strokes and kicks speed and slow from one to the
// next. The weighted joints' motion slower than the longest cycle (PERIODS) taken out, its leading component's analytic
// phase (Hilbert) cut at each full turn: { spans: each stroke from and to, frames (exclusive), within the cycle range,
// angles: every frame's phase, unwrapped }.
export function strokes(X, weight) {
  const n = X.length, live = []; for (let c = 4; c < weight.length; c++) if (weight[c]) live.push(c);
  if (n < 2 * PERIODS[0] * FPS || !live.length) return { spans: [], angles: null };
  const half = Math.round(PERIODS[1] * FPS / 2), Y = Array.from({ length: n }, (_, i) => Float64Array.from(live, (c) => X[i][c] * weight[c] * frameWeight(X, i, c)));
  const slow = Y.map((_, i) => { const lo = Math.max(0, i - half), hi = Math.min(n, i + half + 1), m = new Float64Array(live.length); for (let k = lo; k < hi; k++) for (let j = 0; j < live.length; j++) m[j] += Y[k][j]; return m.map((v) => v / (hi - lo)); });
  const Z = Y.map((y, i) => y.map((v, j) => v - slow[i][j]));
  // (the leading component by power iteration on Z^T Z)
  let v = new Float64Array(live.length).fill(1 / Math.sqrt(live.length));
  for (let it = 0; it < 50; it++) { const u = new Float64Array(live.length); for (const z of Z) { let d = 0; for (let j = 0; j < z.length; j++) d += z[j] * v[j]; for (let j = 0; j < z.length; j++) u[j] += d * z[j]; } const l = Math.hypot(...u) || 1; v = u.map((x) => x / l); }
  let size = 1; while (size < n) size <<= 1;
  const re = new Float64Array(size), im = new Float64Array(size);
  Z.forEach((z, i) => { let d = 0; for (let j = 0; j < z.length; j++) d += z[j] * v[j]; re[i] = d; });
  fft(re, im, false);
  for (let k = 1; k < size; k++) { const f = k < size / 2 ? 2 : k === size / 2 ? 1 : 0; re[k] *= f; im[k] *= f; }
  fft(re, im, true);
  const spans = [], angles = new Float64Array(n); let phase = Math.atan2(im[0], re[0]), turn = Math.floor(phase / (2 * Math.PI)), last = -1; angles[0] = phase;
  for (let i = 1; i < n; i++) {
    const p = Math.atan2(im[i], re[i]); let d = p - phase; d = Math.atan2(Math.sin(d), Math.cos(d)); phase += d; angles[i] = phase;
    const t = Math.floor(phase / (2 * Math.PI)); if (t === turn) continue; turn = t;
    if (last >= 0 && i - last >= PERIODS[0] * FPS && i - last <= PERIODS[1] * FPS) spans.push([last, i]);
    last = i;
  }
  return { spans, angles };
}

// ---- the harmonic fit on one period, with a linear trend (drift over the window) taken out alongside: least squares by
// the normal equations (a (2K+2)-square system shared by all channels)
function solve(A, B) { // A n x n, B n x m: Gaussian elimination with partial pivoting
  const n = A.length, m = B[0].length;
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [B[i], B[p]] = [B[p], B[i]];
    const d = A[i][i] || 1e-12;
    for (let r = i + 1; r < n; r++) { const f = A[r][i] / d; if (!f) continue; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; for (let c = 0; c < m; c++) B[r][c] -= f * B[i][c]; }
  }
  for (let i = n - 1; i >= 0; i--) { for (let r = i + 1; r < n; r++) for (let c = 0; c < m; c++) B[i][c] -= A[i][r] * B[r][c]; for (let c = 0; c < m; c++) B[i][c] /= A[i][i] || 1e-12; }
  return B;
}
// (only harmonics well below the Nyquist frequency of the frame rate: above it two harmonics alias onto each other and
// the terms blow up, and just under it the sine column all but vanishes, ill-conditioned, and a slightly shorter period
// in playback crosses it; those above stay zero)
// (angles: each frame's own angle round the cycle, from the window's start, in place of the period's even clock: strokes;
// bandwidth: the most Hz the motion holds, none above it fitted; trended: a drift fitted alongside, off over one period
// alone, already closed, where a drift and the harmonics are all but the same and the fit trades one for the other)
export function harmonicFit(X, from, length, period, weight, angles = null, bandwidth = Infinity, trended = true) {
  const C = weight.length, H = Math.max(1, Math.min(K, Math.floor(period * FPS / 2 * NYQUIST_MARGIN), Math.floor(period * bandwidth))), P = 2 * H + 2, R = new Float64Array(length * P);
  for (let i = 0, o = 0; i < length; i++, o += P) { const th = angles ? angles[from + i] - angles[from] : 2 * Math.PI * i / FPS / period; R[o] = 1; R[o + 1] = trended ? i / length - 0.5 : 0; for (let k = 1; k <= H; k++) { R[o + 2 * k] = Math.cos(k * th); R[o + 2 * k + 1] = Math.sin(k * th); } }
  const coef = Array.from({ length: P }, () => new Float64Array(C)), share = new Float64Array(C);
  let total = 0, resid = 0;
  // (weighted least squares: channels whose frames weigh alike share one system; a channel no frame measured stays zero)
  for (const { channels, w } of weightGroups(X, from, length, C)) {
    const A = new Float64Array(P * P), m = channels.length, B = new Float64Array(P * m); let sum = 0;
    for (let i = 0, o = 0; i < length; i++, o += P) {
      const x = X[from + i], wi = w ? w[i] : 1; if (!wi) continue; sum += wi;
      for (let a = 0; a < P; a++) { const ra = R[o + a] * wi; for (let b = 0; b < P; b++) A[a * P + b] += ra * R[o + b]; for (let j = 0, at = a * m; j < m; j++) B[at + j] += ra * x[channels[j]]; }
    }
    if (sum < 1e-6) continue;
    // (the residual from the normal equations: per channel, its sum of squares less the fit's share, coef . R^T x)
    const RtX = B.slice(), solved = solve(Array.from({ length: P }, (_, a) => A.subarray(a * P, a * P + P)), Array.from({ length: P }, (_, a) => B.subarray(a * m, a * m + m)));
    channels.forEach((c, j) => {
      let mean = 0, xx = 0; for (let i = 0; i < length; i++) { const wi = w ? w[i] : 1, v = X[from + i][c]; mean += wi * v; xx += wi * v * v; }
      let fitted = 0; for (let a = 0; a < P; a++) { coef[a][c] = solved[a][j]; fitted += solved[a][j] * RtX[a * m + j]; }
      const w2 = weight[c] * weight[c]; resid += Math.max(0, xx - fitted) * w2; total += (xx - mean * mean / sum) * w2; share[c] = sum / length;
    });
  }
  // x = m + trend + sum_k Re(c_k e^{ik theta}): c_k = a_k - i b_k
  const re = Array.from({ length: K }, (_, k) => (k < H ? Float64Array.from(coef[2 + 2 * k]) : new Float64Array(C))), im = Array.from({ length: K }, (_, k) => (k < H ? Float64Array.from(coef[3 + 2 * k], (x) => -x) : new Float64Array(C)));
  return { mean: Float64Array.from(coef[0]), trend: Float64Array.from(coef[1]), re, im, explained: 1 - resid / Math.max(total, 1e-12), ...(X.weights && { share }) };
}
// a frame's weight on channel c (X.weights: frames x bones; the root's and contacts' channels count as measured)
export const frameWeight = (X, i, c) => (X.weights && c >= 4 && c < 4 + 3 * X.bones ? X.weights[i * X.bones + Math.floor((c - 4) / 3)] : 1);
// the window's channels grouped by how their frames weigh: all fully measured in one, each bone weighed otherwise alone
function weightGroups(X, from, length, C) {
  if (!X.weights) return [{ channels: Array.from({ length: C }, (_, c) => c), w: null }];
  const full = [], groups = [];
  for (let c = 0; c < C; c++) {
    if (c < 4 || c >= 4 + 3 * X.bones) { full.push(c); continue; }
    const b = Math.floor((c - 4) / 3), w = Float64Array.from({ length }, (_, i) => X.weights[(from + i) * X.bones + b]);
    if (w.every((x) => x === 1)) full.push(c); else if ((c - 4) % 3 === 0) groups.push({ channels: [c, c + 1, c + 2], w });
  }
  return [{ channels: full, w: null }, ...groups];
}
// A run of cyclic windows as one cycle: every window's terms put on one clock (the run's dominant first harmonic, so
// its phase is 0 in every window) and averaged as phasors. A term's lock is the phase-locking value over the run's
// windows: the length of its mean unit phasor on that clock, 1 for a term that keeps its place in the cycle.
export function runCycle(fits, weight, clock = null) { // (clock: the channel whose first harmonic is the clock; by default the run's strongest)
  const C = weight.length, energy = new Float64Array(C);
  for (const f of fits) for (let c = 0; c < C; c++) energy[c] += (Math.hypot(f.re[0][c], f.im[0][c]) * weight[c]) ** 2;
  const ref = clock ?? energy.indexOf(Math.max(...energy)), n = fits.length;
  const re = Array.from({ length: K }, () => new Float64Array(C)), im = Array.from({ length: K }, () => new Float64Array(C)), lock = Array.from({ length: K }, () => ({ re: new Float64Array(C), im: new Float64Array(C) }));
  const mean = new Float64Array(C), shares = Float64Array.from({ length: C }, (_, c) => fits.reduce((a, f) => a + (f.share ? f.share[c] : 1), 0));
  // (each window's terms by how much of it was measured: equal shares when all were)
  for (const f of fits) {
    const p = Math.atan2(f.im[0][ref], f.re[0][ref]);
    for (let c = 0; c < C; c++) { const u = shares[c] ? (f.share ? f.share[c] : 1) / shares[c] : 0; mean[c] += f.mean[c] * u; }
    for (let k = 0; k < K; k++) for (let c = 0; c < C; c++) {
      const u = shares[c] ? (f.share ? f.share[c] : 1) / shares[c] : 0, r = Math.hypot(f.re[k][c], f.im[k][c]), a = Math.atan2(f.im[k][c], f.re[k][c]) - (k + 1) * p;
      re[k][c] += r * Math.cos(a) * u; im[k][c] += r * Math.sin(a) * u; lock[k].re[c] += Math.cos(a) * u; lock[k].im[c] += Math.sin(a) * u;
    }
  }
  return { mean, re, im, ref, lock: lock.map((l) => Float64Array.from(l.re, (x, c) => Math.hypot(x, l.im[c]))) };
}

// ---- navigation labels (navigation.md): at frame i, where the root will be in 1/3, 2/3 and 1 s and which way it will
// face then, in its own frame (x right, z ahead), and its speed; averaged over a cycle's frames
export const HORIZON = [1 / 3, 2 / 3, 1];
export function controlLabel(X, from, to) {
  const n = X.length, out = new Float64Array(HORIZON.length * 4 + 1); let count = 0;
  for (let i = Math.round(from * FPS); i < Math.round(to * FPS) && i + FPS < n; i++) {
    const h = X.heading[i], [px, pz] = X.path[i], local = (dx, dz) => [dx * Math.cos(h) - dz * Math.sin(h), dx * Math.sin(h) + dz * Math.cos(h)];
    HORIZON.forEach((t, j) => {
      const k = i + Math.round(t * FPS), [x, z] = local(X.path[k][0] - px, X.path[k][1] - pz), a = X.heading[k] - h;
      out[4 * j] += x; out[4 * j + 1] += z; out[4 * j + 2] += Math.sin(a); out[4 * j + 3] += Math.cos(a);
    });
    out[HORIZON.length * 4] += Math.hypot(X[i][0], X[i][1]); count++;
  }
  return count ? out.map((v) => v / count) : null;
}

// ---- events: the motion that is not cyclic but carries the body (a jump, a hop, a step up onto a crate): found as a
// flight (no contact point touching for at least FLIGHT s) or as a change of RISE or more in the support under the body
// within a second (a step up or down without flight), the two merged where they overlap; taken from LEAD s before
// take-off to LEAD s after landing and warped onto a canonical grid, SAMPLES across each of the three stretches (before,
// flight, after) between the two landmarks, so events of different timing line up for their modes. Each keeps its rise
// (support after against before), forward travel, flight time, the box that was ahead at take-off (its top against
// the support, the distance to its face) and how long a hand bore on the top it rose onto. Measured, not labelled:
// nothing here knows of jumping or climbing.
export const FLIGHT = 0.22, RISE = 0.2, LEAD = 0.6, SAMPLES = 16, UPRIGHT = 0.7, TURN = { angle: 2.1, speed: 1, rate: 1 }; // (TURN: rad, m/s, rad/s) // (FLIGHT: longer than a running step's, under a fifth of a second; UPRIGHT: m, the hips over the support somewhere in a flight, so lying, sitting or crawling with the feet up is none)
export function eventsOf(X) {
  const n = X.length, C = X[0].length, P = CONTACT_POINTS.length, air = (i) => X[i].slice(C - P).every((c) => c < 0.15), spans = [];
  for (let i = 0; i < n; i++) { if (!air(i)) continue; let j = i; while (j < n && air(j)) j++; if ((j - i) / FPS >= FLIGHT && X.slice(i, j).some((x) => x[3] > UPRIGHT)) spans.push([i, j]); i = j; }
  for (let i = FPS; i < n; i++) if (Math.abs(X.support[i] - X.support[i - FPS]) > RISE && Math.abs(X.support[i - 1] - X.support[i - 1 - FPS]) <= RISE) spans.push([i - FPS / 2, i]); // (the body crossing onto or off a support)
  spans.sort((a, b) => a[0] - b[0]); const merged = [];
  for (const s of spans) { const last = merged.at(-1); if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]); else merged.push([...s]); }
  // turns: moving faster than TURN.speed, the heading swings more than TURN.angle within a second (a plant and turn back,
  // a sharp cut); the span is the turn itself, from where the heading starts turning faster than TURN.rate to where it
  // slows under it again, its whole swing however far it goes
  const rate = (k) => Math.abs(X.heading[Math.min(n - 1, k + 1)] - X.heading[k]) * FPS;
  for (let i = 0; i + FPS < n; i++) {
    if (Math.abs(X.heading[i + FPS] - X.heading[i]) < TURN.angle || Math.hypot(X[i][0], X[i][1]) < TURN.speed) continue;
    let s = i; while (s < i + FPS && rate(s) < TURN.rate) s++;
    let j = s; while (j < n - 1 && rate(j) >= TURN.rate) j++;
    merged.push([s, j, X.heading[j] - X.heading[s]]); i = j + FPS / 2;
  }
  merged.push(...seatSpans(X), ...reachSpans(X), ...liftSpans(X), ...stopSpans(X), ...startSpans(X), ...labelledSpans(X));
  const out = [], lead = LEAD * FPS;
  for (const [i, j, turn, seat, reach, lift, stop, start, label] of merged) {
    if (i - lead < 0 || j + lead >= n) continue;
    const off = i / FPS, on = j / FPS, at = (t) => { const f = t * FPS, a = Math.floor(f), w = f - a; return Float64Array.from(X[a], (x, c) => x + (X[Math.min(n - 1, a + 1)][c] - x) * w); };
    const atAbs = (t) => { const f = t * FPS, a = Math.floor(f), w = f - a; return X.height[a] + (X.height[Math.min(n - 1, a + 1)] - X.height[a]) * w; };
    const grid = [...Array(SAMPLES).keys()].map((k) => off - LEAD + LEAD * k / SAMPLES).concat([...Array(SAMPLES).keys()].map((k) => off + (on - off) * k / SAMPLES), [...Array(SAMPLES + 1).keys()].map((k) => on + LEAD * k / SAMPLES));
    const [px, pz] = X.path[i], h = X.heading[i], [qx, qz] = X.path[j], dx = qx - px, dz = qz - pz, before = X.support[Math.round(i - lead / 2)], after = X.support[Math.round(j + lead / 2)];
    const weight = spanWeight(X.weights, X.bones, i - lead, j + lead + 1);
    out.push({ ...(weight && { weight }), ...(turn && { turn }), ...(label && { label }), ...(seat && { seat }), ...(reach && { reach }), ...(lift && { lift }), ...(stop && { stop }), ...(start && { start }), takeoff: off, landing: on, flight: on - off, curves: grid.map((t) => { const x = at(t); x[3] = atAbs(t) - before; return x; }), forward: dx * Math.sin(h) + dz * Math.cos(h), rise: after - before, ...(after - before > RISE && { hands: handsOn(X, i - lead, j, after) }), support0: 0, peak: Math.max(...X.slice(i, j + 1).map((x) => x[3])) - X[i][3], box: boxAhead(X.props[i], px, pz, h, before) });
  }
  return out;
}
// a mantle: a rise of MANTLE.rise m or more with a hand bearing on the top for MANTLE.hands s or more; one without is a
// step, however high (an event measured before hands were keeps its rise's kind)
export const MANTLE = { rise: 0.45, hands: 0.1 }, mantles = (e) => e.rise >= MANTLE.rise && (e.hands ?? MANTLE.hands) >= MANTLE.hands;
// how long (s) a hand bore on a top at `top` m between frames a and b, as a mantle's hands push: a wrist nearly still
// (under HANDS.still m/s) over that top (the support under it within HANDS.level of it), HANDS.over m above it
const HANDS = { still: 0.6, over: [0, 0.15], level: 0.1 };
function handsOn(X, a, b, top) {
  const bears = (arm, k) => {
    const w = arm.at[k][1], v = arm.at[k - 1][1], under = supportAt({ props: X.props[k] }, w[0], w[2], w[1]), over = w[1] - under;
    return Math.abs(under - top) <= HANDS.level && over >= HANDS.over[0] && over <= HANDS.over[1] && Math.hypot(w[0] - v[0], w[1] - v[1], w[2] - v[2]) * FPS < HANDS.still;
  };
  let held = 0; for (let k = Math.max(1, a); k < b; k++) if ((X.arms ?? []).some((arm) => arm && bears(arm, k))) held++;
  return held / FPS;
}
// the moves a clip's obstacle labels name that no flight shows whole (src/corpus/obstacles: a landing roll from its take-off
// to standing again, a wall run's steps, a wall kick, a hang, a climb up from a hang onto a top), as spans: X.labels,
// [{ kind, from, to, height }] in s (height: m the labels measured the move rising to)
export const LABELLED = ['roll', 'wall-run', 'wall-kick', 'hang', 'climb-up'];
const labelledSpans = (X) => (X.labels ?? []).filter((m) => LABELLED.includes(m.kind)).map((m) => [Math.round(m.from * FPS), Math.min(X.length - 1, Math.round(m.to * FPS)), undefined, undefined, undefined, undefined, undefined, undefined, { kind: m.kind, ...(m.height !== undefined && { height: m.height }) }]);
// stopping: from STOP.moving m/s or more to standing still (under STOP.still m/s for STOP.settled s, every foot down at
// its end) within STOP.within s; the span runs from the last moment at pace to the first of the stillness, so it holds
// the braking steps and the shuffle into a stand
const STOP = { moving: 0.6, still: 0.15, settled: 0.5, within: 1.6 };
function stopSpans(X) {
  const n = X.length, C = X[0].length, P = CONTACT_POINTS.length, speed = (i) => Math.hypot(X[i][0], X[i][1]), out = [], settled = Math.round(STOP.settled * FPS);
  for (let j = 1; j + settled < n; j++) {
    if (speed(j - 1) < STOP.still || speed(j) >= STOP.still) continue;
    let still = true; for (let k = j; k < j + settled && still; k++) still = speed(k) < STOP.still;
    if (!still || X[j + settled].slice(C - P).some((c) => c < 0.5)) continue;
    let i = j; while (i > 0 && j - i < STOP.within * FPS && speed(i) < STOP.moving) i--;
    if (speed(i) >= STOP.moving) out.push([i, j, undefined, undefined, undefined, undefined, true]);
    j += settled;
  }
  return out;
}
// speeding up from a stand: from under START.from m/s, forward speed rising START.gain m/s or more within START.within s
// (a run backwards turned forward is no start); the span runs from where it starts to rise to where it levels off, at
// most START.within s on
const START = { gain: 1, within: 1.5, rising: 0.05, from: 0.5 };
function startSpans(X) {
  const n = X.length, w = Math.round(START.within * FPS), out = [], ahead = (i) => X[Math.min(n - 1, i)][0], rising = (k) => ahead(k + 3) > ahead(k) + START.rising, still = (k) => Math.hypot(X[k][0], X[k][1]) < START.from;
  for (let i = 0; i + 3 < n; i++) {
    if (!still(i) || ahead(i + w) - ahead(i) < START.gain || !rising(i)) continue;
    let j = i; while (j < i + w && j + 3 < n && rising(j)) j++;
    if (ahead(j) - ahead(i) >= START.gain) { out.push([i, j, undefined, undefined, undefined, undefined, undefined, true]); i = j + FPS / 2; }
  }
  return out;
}
// reaching: an arm held out (shoulder to wrist REACH.straight of its length or more) and raised (REACH.raised rad or more
// from hanging) for REACH.least s or more while the body is nearly still (under REACH.still m/s); each with its reach:
// the hand, and where the wrist got to at the peak (the arm straightest), from where the body stood as the reach began
// (m ahead, up over the support, and to the side: + toward the body's left, as the skeleton is built)
const REACH = { straight: 0.85, raised: Math.PI / 4, still: 1, least: 0.15 };
function reachSpans(X) {
  const n = X.length, out = [];
  (X.arms ?? []).forEach((arm, k) => {
    if (!arm) return;
    const reach = (i) => { const [s, w] = arm.at[i], d = [w[0] - s[0], w[1] - s[1], w[2] - s[2]], l = Math.hypot(...d); return l >= REACH.straight * arm.length && Math.acos(Math.max(-1, Math.min(1, -d[1] / l))) >= REACH.raised && Math.hypot(X[i][0], X[i][1]) < REACH.still ? l : 0; };
    for (let i = 0; i < n; i++) {
      if (!reach(i)) continue;
      let j = i, peak = i; while (j < n && reach(j)) { if (reach(j) > reach(peak)) peak = j; j++; }
      if ((j - i) / FPS >= REACH.least) {
        const [px, pz] = X.path[i], h = X.heading[i], w = arm.at[peak][1], dx = w[0] - px, dz = w[2] - pz;
        out.push([i, j, undefined, undefined, { hand: k ? 'left' : 'right', at: [dx * Math.sin(h) + dz * Math.cos(h), w[1] - X.support[i], dx * Math.cos(h) - dz * Math.sin(h)], peak: (peak - i) / (j - i) }]);
      }
      i = j;
    }
  });
  return out;
}
// picking up and putting down: both hands low (under LIFT.low m over the support) and in front, as far apart as
// something held (LIFT.gap), with the hips down LIFT.crouch m or more, for LIFT.least s or more; a pick when the hands
// hold (in front, at LIFT.held m or more, as far apart) LIFT.after s later and did not before, a put the other way; each
// with its lift: the kind, where the hands' midpoint got to at the lowest (from where the body stood as it began: m ahead,
// up over the support, to the right) and how far apart they were
const LIFT = { low: 0.5, gap: [0.3, 1.1], crouch: 0.2, least: 0.15, held: 0.55, ahead: 0.25, after: 0.8 };
function liftSpans(X) {
  const n = X.length, [right, left] = X.arms ?? []; if (!right || !left) return [];
  const sorted = Array.from(X, (x) => x[3]).sort((a, b) => a - b), stand = sorted[Math.floor(n * 0.75)], out = [];
  const hands = (i) => {
    const [px, pz] = X.path[i], h = X.heading[i], s = Math.sin(h), c = Math.cos(h), r = right.at[i][1], l = left.at[i][1];
    const local = (w) => [(w[0] - px) * s + (w[2] - pz) * c, w[1] - X.support[i], (w[0] - px) * c - (w[2] - pz) * s];
    return { r: local(r), l: local(l), gap: Math.hypot(r[0] - l[0], r[2] - l[2]) };
  };
  const apart = (k) => k.gap >= LIFT.gap[0] && k.gap <= LIFT.gap[1];
  const low = (i) => { const k = hands(i); return apart(k) && k.r[1] < LIFT.low && k.l[1] < LIFT.low && k.r[0] > LIFT.ahead && k.l[0] > LIFT.ahead && X[i][3] < stand - LIFT.crouch; };
  const holding = (i) => { if (i < 0 || i >= n) return false; const k = hands(i); return apart(k) && k.r[1] >= LIFT.held && k.l[1] >= LIFT.held && k.r[0] > LIFT.ahead && k.l[0] > LIFT.ahead; };
  for (let i = 0; i < n; i++) {
    if (!low(i)) continue;
    let j = i, bottom = i; while (j < n && low(j)) { if (X[j][3] < X[bottom][3]) bottom = j; j++; }
    const after = holding(j + LIFT.after * FPS), before = holding(i - LIFT.after * FPS), kind = after && !before ? 'pick' : before && !after ? 'put' : null;
    if (kind && (j - i) / FPS >= LIFT.least) {
      const [px, pz] = X.path[i], h = X.heading[i], s = Math.sin(h), c = Math.cos(h), r = right.at[bottom][1], l = left.at[bottom][1], m = [(r[0] + l[0]) / 2, (r[1] + l[1]) / 2, (r[2] + l[2]) / 2];
      out.push([i, j, undefined, undefined, undefined, { kind, at: [(m[0] - px) * s + (m[2] - pz) * c, m[1] - X.support[i], (m[0] - px) * c - (m[2] - pz) * s], gap: hands(bottom).gap }]);
    }
    i = j;
  }
  return out;
}
// sitting down and standing up: the hips falling from standing to SEAT.drop m or more below it, or rising back, within
// SEAT.within s, the feet down, over a prop whose top is SEAT.under m below the seated hips (a chair, not a squat over
// nothing); each with the seat: its top over the support, and where it is from the seated hips (m, along the heading
// and to its right)
const SEAT = { drop: 0.3, within: 1.5, under: [0.05, 0.4], stand: 0.08 };
function seatSpans(X) {
  const n = X.length, h = (i) => X[i][3], sorted = Array.from(X, (x) => x[3]).sort((a, b) => a - b), stand = sorted[Math.floor(n * 0.75)], out = [];
  const seatUnder = (i) => {
    const [x, z] = X.path[i];
    for (const b of X.props[i] ?? []) {
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw), ux = x - b.centre[0], uz = z - b.centre[2], top = b.centre[1] + b.size[1] / 2 - X.support[i], below = h(i) - top;
      if (Math.abs(ux * c - uz * s) <= b.size[0] / 2 + 0.15 && Math.abs(ux * s + uz * c) <= b.size[2] / 2 + 0.15 && below >= SEAT.under[0] && below <= SEAT.under[1]) {
        const hd = X.heading[i], dx = b.centre[0] - x, dz = b.centre[2] - z; return { top, at: [dx * Math.sin(hd) + dz * Math.cos(hd), dx * Math.cos(hd) - dz * Math.sin(hd)] };
      }
    }
    return null;
  };
  for (let i = 0; i < n; i++) {
    if (h(i) > stand - SEAT.drop) continue;
    let j = i; while (j < n && h(j) <= stand - SEAT.drop) j++;
    const mid = (i + j) >> 1, chair = seatUnder(mid);
    if (chair) {
      let a = i; while (a > 0 && h(a) < stand - SEAT.stand && i - a < SEAT.within * FPS) a--;
      let b = j - 1; while (b < n - 1 && h(b) < stand - SEAT.stand && b - j < SEAT.within * FPS) b++;
      if (h(a) >= stand - SEAT.stand) out.push([a, i, undefined, { kind: 'sit', ...chair }]);
      if (h(b) >= stand - SEAT.stand) out.push([j - 1, b, undefined, { kind: 'stand', ...chair }]);
    }
    i = j;
  }
  return out;
}
// the nearest prop ahead along heading h from (x, z) within 3 m: its top against the support, the distance to its face
// (the distance to its near face is signed, negative when the body is already over it, as in a vault, whose feet leave
// the ground with the hips past the face; and its depth along the way, face to face)
function boxAhead(props, x, z, h, base) {
  let best = null;
  for (const b of props ?? []) {
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw), over = (d) => { const ux = x + Math.sin(h) * d - b.centre[0], uz = z + Math.cos(h) * d - b.centre[2]; return Math.abs(ux * c - uz * s) <= b.size[0] / 2 && Math.abs(ux * s + uz * c) <= b.size[2] / 2; };
    let near = null; for (let d = -1; d <= 3; d += 0.02) if (over(d)) { near = d; break; }
    if (near === null || (best && near >= best.distance)) continue;
    let far = near; while (far < near + 4 && over(far + 0.02)) far += 0.02;
    best = { distance: near, depth: far - near, height: b.centre[1] + b.size[1] / 2 - base };
  }
  return best ?? { distance: 3, depth: 0, height: 0 };
}
