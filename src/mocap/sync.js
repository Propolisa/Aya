// Each camera beside the main one kept in step with it live. Calibration solves how much later a camera stamps its
// frames once, but phones and webcams drift by tens of ms over a session, so every FIT_EVERY s the offset is fitted
// again over the last WINDOW s: the one, within SPAN s of the calibrated one, at which the camera's rays best meet the
// main camera's. The offset read with follows the fit on a spring, so it never jumps.
import { around, seesJoint, rayOf } from './triangulate.js';

export const WINDOW = 5, FIT_EVERY = 1.5, SPAN = 0.08;
// (how far apart two rays may pass before a joint counts no worse (m); joints the fit needs to be trusted; the
// spring's rate, 1/s)
const MISS = 0.1, ENOUGH = 20, RATE = 1.5;

// how far apart two rays pass (m): one from C along d (a unit), the other from E along e (any length)
function apart(C, d, E, e) {
  const nx = d[1] * e[2] - d[2] * e[1], ny = d[2] * e[0] - d[0] * e[2], nz = d[0] * e[1] - d[1] * e[0], across = Math.hypot(nx, ny, nz);
  const gx = E[0] - C[0], gy = E[1] - C[1], gz = E[2] - C[2];
  if (across < 1e-9) return Math.hypot(gy * d[2] - gz * d[1], gz * d[0] - gx * d[2], gx * d[1] - gy * d[0]);
  return Math.abs(gx * nx + gy * ny + gz * nz) / across;
}
// the offset (s) in [lo, hi] at which a camera's samples, read at each main sample's moment plus it, best meet the
// main camera's: { offset, miss: the mean gap (m), joints } or null where too few joints are seen by both. Only the
// FASTEST joints count (a still joint says nothing of time), each camera's rays found once and the side's read between
// its samples on the line, at every EVERY'th main sample. `whole`: a main sample the side has none round counts as a
// miss, so an offset can't win by leaving most of the take out
const FASTEST = 6, EVERY = 4;
export function offsetFit(mains, sides, [main, side], [lo, hi], whole = false) {
  const list = sides.filter((x) => x.body);
  if (list.length < 4) return null;
  const moved = list[0].body.image.map((_, j) => list.slice(1).reduce((sum, x, n) => sum + Math.hypot(x.body.image[j][0] - list[n].body.image[j][0], x.body.image[j][1] - list[n].body.image[j][1]), 0));
  const joints = moved.map((m, j) => [m, j]).sort((x, y) => y[0] - x[0]).slice(0, FASTEST).map(([, j]) => j);
  const raysOf = (cam, x) => { const rays = []; for (const j of joints) rays[j] = seesJoint(x.body, j) && rayOf({ cam, at: x.body.image[j] }); return rays; };
  const sideRays = list.map((x) => ({ time: x.time, rays: raysOf(side, x) })), mainRays = mains.filter((m, n) => m.body && n % EVERY === 0).map((m) => ({ time: m.time, rays: raysOf(main, m) }));
  const e = [0, 0, 0], missAt = (offset) => {
    let sum = 0, count = 0;
    for (const m of mainRays) {
      const { a, b, k } = around(sideRays, m.time + offset);
      if (k === null) { if (whole) { sum += MISS * joints.length; count += joints.length; } continue; }
      for (const j of joints) {
        const r = m.rays[j], p = a.rays[j], q = b.rays[j]; if (!r || !p || !q) continue;
        for (let c = 0; c < 3; c++) e[c] = p.d[c] + (q.d[c] - p.d[c]) * k;
        sum += Math.min(MISS, apart(r.C, r.d, p.C, e)); count++;
      }
    }
    return { offset, miss: count >= ENOUGH ? sum / count : Infinity, joints: count };
  };
  // (a coarse look every STEP s, then golden-section search round the best)
  const STEP = 0.01, coarse = Array.from({ length: Math.round((hi - lo) / STEP) + 1 }, (_, k) => missAt(lo + k * STEP));
  let best = coarse.reduce((a, b) => (b.miss < a.miss ? b : a));
  if (!Number.isFinite(best.miss)) return null;
  const G = (Math.sqrt(5) - 1) / 2;
  let a = Math.max(lo, best.offset - STEP), b = Math.min(hi, best.offset + STEP);
  for (let k = 0; k < 10; k++) {
    const c = b - G * (b - a), d = a + G * (b - a), [mc, md] = [missAt(c), missAt(d)];
    if (mc.miss < md.miss) { b = d; if (mc.miss < best.miss) best = mc; } else { a = c; if (md.miss < best.miss) best = md; }
  }
  return best;
}

// A video's start where it is not known, as an upload's: how much later (s) a camera's samples, read from 0, run than
// the main camera's, found within SEARCH s from the main camera's FIRST s after the first SEARCH s it sees the body (so
// the side has samples round each of them however late it began); 0 where they can't tell
export const SEARCH = 3;
const FIRST = 10;
export function startOf(mains, sides, cams) {
  const from = (mains.find((m) => m.body)?.time ?? 0) + SEARCH, base = cams[1].offset ?? 0;
  const fit = offsetFit(mains.filter((m) => m.time >= from && m.time < from + FIRST), sides, cams, [base - SEARCH, base + SEARCH], true);
  return fit ? base - fit.offset : 0;
}

// A camera's clock: the offset it is read at, following the fitted one on a critically damped spring
export const clockOf = (offset) => ({ base: offset, at: offset, speed: 0, target: offset, fitted: -Infinity, now: null });
// the clock's offset at a moment (s), the spring stepped on to it
export function stepped(clock, now) {
  const dt = clock.now === null ? 0 : Math.min(0.1, Math.max(0, now - clock.now)), pull = RATE * RATE * (clock.target - clock.at) - 2 * RATE * clock.speed;
  clock.speed += pull * dt; clock.at += clock.speed * dt; clock.now = now;
  return clock.at;
}
// the clock fitted again where FIT_EVERY s have passed since it last was, from the main camera's and its own samples
export function refit(clock, now, mains, sides, cams) {
  if (now - clock.fitted < FIT_EVERY) return;
  clock.fitted = now;
  const fit = offsetFit(mains.filter((m) => m.time > now - WINDOW), sides, cams, [clock.base - SPAN, clock.base + SPAN]);
  if (fit) clock.target = fit.offset;
}
