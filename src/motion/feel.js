// Feel: how a runtime's motion reads in the hand, measured the same on any track (metrics.js): where a standing loop
// meets itself, the trunk's lean against the turn rate, and in turns how fast planted feet slide and how much of the turn
// they take by stepping. The corpus is measured the same way (dataLean, dataSteps), so a runtime is judged against it.
import { ROOT, ModelBody, contactOf } from './body.js';
import { methodFor } from './stages.js';
import { SIDES, FOOT, downPoints } from '../checks/frames.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), DEG = 180 / Math.PI;
const box = (v, n) => v.map((_, i) => { let s = 0, c = 0; for (let k = Math.max(0, i - n); k <= Math.min(v.length - 1, i + n); k++) { s += v[k]; c++; } return s / c; });
const quantile = (v, q) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : null; };
const round = (v, d = 2) => (v === null ? null : +v.toFixed(d));
// (SNAP: the snap check's rule, a joint's acceleration past `ratio` times its own 90th percentile and `floor` m/s²)
const SNAP = { ratio: 4, floor: 30 };

// the travel's heading, speed and turn rate a frame, smoothed over `half` frames either side
export function pathOf({ frames }, half = 8) {
  const v = frames.map((f, i) => { const p = frames[Math.max(0, i - 1)], dt = f.dt || 1 / 30; return i ? [(f.at[0] - p.at[0]) / dt, (f.at[2] - p.at[2]) / dt] : [0, 0]; });
  const vx = box(v.map((x) => x[0]), half), vz = box(v.map((x) => x[1]), half), speed = vx.map((x, i) => Math.hypot(x, vz[i])), heading = vx.map((x, i) => Math.atan2(x, vz[i]));
  return { speed, heading, rate: box(heading.map((h, i) => (i && speed[i] > 0.3 ? wrap(h - heading[i - 1]) / (frames[i].dt || 1 / 30) : 0)), half) };
}

// the trunk's lean across the travel, degrees (+ to the left, a left turn's inside), averaged over about a stride
export function leanOf({ names, frames }, path = pathOf({ frames })) {
  const hips = names.indexOf('Hips'), neck = names.indexOf('Neck');
  return box(frames.map((f, i) => { const a = f.joints[hips], b = f.joints[neck], h = path.heading[i]; return Math.atan2((b[0] - a[0]) * Math.cos(h) - (b[2] - a[2]) * Math.sin(h), b[1] - a[1]) * DEG; }), 10);
}

// each joint's acceleration relative to the hips a frame (m/s²), null for the first two
function accels({ names, frames }) {
  const hips = names.indexOf('Hips'), rel = frames.map((f) => f.joints.map((j) => [j[0] - f.joints[hips][0], j[1], j[2] - f.joints[hips][2]]));
  return rel.map((r, i) => (i < 2 ? null : r.map((j, k) => Math.hypot(...j.map((v, d) => v - 2 * rel[i - 1][k][d] + rel[i - 2][k][d])) / (frames[i].dt || 1 / 30) ** 2)));
}
// standing loops' seams after `settle` s: at each loop (a frame whose `phase` wraps), the hardest joint acceleration and
// velocity change; over the whole tape, its pops (frames past the snap rule), the hardest acceleration and the drift
export function seamsOf(track, settle = 1) {
  const { frames, names } = track, from = Math.round(settle / (frames[0]?.dt || 1 / 30)), a = accels(track), dt = frames[1]?.dt || 1 / 30;
  const usual = names.map((_, k) => quantile(a.slice(from).filter(Boolean).map((r) => r[k]), 0.9) ?? 0);
  const worst = (i) => a[i].reduce((w, v, k) => (v > w.accel ? { accel: v, joint: names[k] } : w), { accel: 0, joint: null });
  const loops = frames.flatMap((f, i) => (i > from && i < frames.length - 1 && f.phase !== undefined && f.phase < frames[i - 1].phase - Math.PI ? [i] : []));
  const atLoop = loops.map((i) => { const w = [i, i + 1].map(worst).reduce((x, y) => (y.accel > x.accel ? y : x)); return { frame: i, accel: round(w.accel, 1), kink: round(w.accel * dt, 3), joint: w.joint }; });
  const pops = a.slice(from).filter((r) => r?.some((v, k) => v > SNAP.floor && v > SNAP.ratio * Math.max(usual[k], 1))).length;
  const last = frames.at(-1).at, first = frames[from].at;
  return { loops: loops.length, seam: round(Math.max(0, ...atLoop.map((l) => l.accel)), 1), kink: round(Math.max(0, ...atLoop.map((l) => l.kink)), 3), pops, peak: round(Math.max(0, ...a.slice(from).filter(Boolean).flat()), 1), drift: round(Math.hypot(last[0] - first[0], last[2] - first[2]), 3), atLoop };
}

// each frame where the travel turns faster than `least` rad/s and no move plays (null elsewhere): each foot's slide as the
// slide check reads it (a foot down in both frames, its stillest down point; m/s, null while not down) and its yaw turned
export function turnFrames(track, least = 0.5, path = pathOf(track)) {
  const { frames, names } = track, feet = SIDES.map((side) => FOOT.map((p) => names.indexOf(`${side}${p}`))), yawOf = (f, [toe, ankle]) => Math.atan2(f.joints[toe][0] - f.joints[ankle][0], f.joints[toe][2] - f.joints[ankle][2]);
  return frames.map((f, i) => {
    const p = frames[i - 1], dt = f.dt || 1 / 30;
    if (!i || Math.abs(path.rate[i]) < least || f.move) return null;
    return SIDES.map((side, s) => {
      const was = downPoints(p, side), down = downPoints(f, side).filter((k) => was.includes(k));
      const slide = down.length ? Math.min(...down.map((k) => { const j = feet[s][k]; return Math.hypot(f.joints[j][0] - p.joints[j][0], f.joints[j][2] - p.joints[j][2]) / dt; })) : null;
      return { slide, yaw: Math.abs(wrap(yawOf(f, feet[s]) - yawOf(p, feet[s]))) };
    });
  });
}
// over those frames: how fast planted feet slide (median and 90th percentile), and the share of the feet's turning done
// in the air, stepping, against on the ground, pivoting
export function turningOf(track, least = 0.5, path = pathOf(track)) {
  const feet = turnFrames(track, least, path).filter(Boolean).flat(), slides = feet.flatMap((f) => (f.slide === null ? [] : [f.slide]));
  const air = feet.reduce((a, f) => a + (f.slide === null ? f.yaw : 0), 0), ground = feet.reduce((a, f) => a + (f.slide === null ? 0 : f.yaw), 0);
  return { frames: slides.length, slide: round(quantile(slides, 0.5) ?? 0, 3), slide90: round(quantile(slides, 0.9) ?? 0, 3), steps: round(air / Math.max(1e-9, air + ground)) };
}

// a track's lean against its turn rate: [rate, lean] a moving frame (speed over `moving` m/s)
export const leanCurve = (track, moving = 0.8) => { const path = pathOf(track), lean = leanOf(track, path); return path.rate.flatMap((r, i) => (path.speed[i] > moving && !track.frames[i].move ? [[r, lean[i]]] : [])); };

// the corpus's lean against turn rate: each locomotion cycle of the gaits asked, its mean trunk lean across its heading
// (degrees, + left), turn rate (rad/s, + left) and speed
const GAITS = ['walk', 'jog', 'run', 'sprint'];
export function dataLean(model, gaits = GAITS) {
  const body = new ModelBody(model.skeleton), names = model.skeleton.names, hips = names.indexOf('Hips'), neck = names.indexOf('Neck'), synthesis = methodFor({}, 'synthesis'), x = new Float64Array(model.channels), K = 8;
  return model.actions.filter((a) => gaits.includes(a.id)).flatMap((a) => a.cycles.map((j) => {
    const c = model.cycles.coeffs.subarray(j * model.cycles.stride, (j + 1) * model.cycles.stride); let lean = 0;
    for (let k = 0; k < K; k++) { synthesis.evaluate(model, c, 2 * Math.PI * k / K, x); const at = body.fk(x, [0, 0, 0]).at; lean += Math.atan2(at[neck][0] - at[hips][0], at[neck][1] - at[hips][1]) * DEG / K; }
    return { gait: a.id, speed: c[1 + ROOT.forward], rate: c[1 + ROOT.turn], lean };
  }));
}
// the corpus's step share of turning, by gait: over its cycles turning faster than `least` rad/s, their heading turned
// by their turn channel, the feet's yaw change while swinging against while planted
export function dataSteps(model, least = 0.5, gaits = GAITS.slice(0, 3)) {
  const body = new ModelBody(model.skeleton), names = model.skeleton.names, C = model.channels, synthesis = methodFor({}, 'synthesis'), x = new Float64Array(C), S = 48;
  const feet = [['RightAnkle', 'RightToe', 0, 1], ['LeftAnkle', 'LeftToe', 2, 3]].map(([a, t, ca, ct]) => [names.indexOf(a), names.indexOf(t), contactOf(C, ca), contactOf(C, ct)]);
  return Object.fromEntries(gaits.map((g) => {
    let ground = 0, air = 0;
    for (const j of model.actions.find((a) => a.id === g)?.cycles ?? []) {
      const c = model.cycles.coeffs.subarray(j * model.cycles.stride, (j + 1) * model.cycles.stride), dt = Math.exp(c[0]) / S; if (Math.abs(c[1 + ROOT.turn]) < least) continue;
      let prev = null; body.heading = 0;
      for (let k = 0; k <= S; k++) {
        synthesis.evaluate(model, c, 2 * Math.PI * k / S, x); if (k) body.heading += x[ROOT.turn] * dt;
        const at = body.fk(x, [0, 0, 0]).at, now = feet.map(([a, t, ca, ct]) => ({ yaw: Math.atan2(at[t][0] - at[a][0], at[t][2] - at[a][2]), down: Math.max(x[ca], x[ct]) >= 0.5 }));
        if (prev) now.forEach((n, f) => { const d = Math.abs(wrap(n.yaw - prev[f].yaw)); if (n.down && prev[f].down) ground += d; else air += d; });
        prev = now;
      }
    }
    return [g, round(air / Math.max(1e-9, air + ground))];
  }));
}
