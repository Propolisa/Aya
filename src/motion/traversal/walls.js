// Walls: a wall ahead too high to climb, kicked off up to its top, and a wall beside the way, met at a shallow angle at
// speed, run along as parkour runners do, from the run's own
// strides: the body carried along the wall on a gravity-true arc (it rises at a take-off speed the approach gives and
// falls at g), its feet planted on the wall one stride after another, for three strides at most; then it falls off the
// wall as any flight does. The World is asked across the way for an upright face; its top and how far it runs on ahead
// decide whether it takes a run. The rule's layers tilt the body off the wall and put the feet on their plants.
import { defineSituation, within } from '../situations.js';
import { roomOn } from './situations.js';
import { CANONICAL_RIGHT } from '../handedness.js';

// (m: the hips' height over the ground a wall is looked for at, the step its run ahead is measured in, the gap the
// hips keep to it, how far past the first hit it may lie further on, a plant's height over the hips' floor and ahead
// of the hips, how far off the wall a sole stands; the most an upright face's normal tips; deg: the most the way meets
// the wall at)
const HIPS = 1, STEP = 0.25, GAP = 0.55, SLACK = 0.3, PLANT = { up: 0.35, ahead: 0.3, off: 0.1 }, UPRIGHT = 0.3, ANGLE = 30;
// (s: a stride on the wall; the most strides; m/s per m/s: the take-off's upward speed from the approach's, within RISE)
const STRIDE = 0.26, STRIDES = 3, LIFT = 0.45, RISE = [1.5, 3.2], G = 9.81;
const LEGS = { 1: ['right_leg', 'left_leg'], [-1]: ['left_leg', 'right_leg'] };

// the upright face `side` of the body (1 right, -1 left) `ahead` m on along the way, within `far` m
function faceBeside(s, world, side, far, ahead = 0) {
  const h = s.look ?? s.heading, from = [s.at[0] + Math.sin(h) * ahead, (s.base ?? 0) + HIPS, s.at[2] + Math.cos(h) * ahead], x = side * CANONICAL_RIGHT;
  const hit = world.ray(from, [Math.cos(h) * x, 0, -Math.sin(h) * x], far);
  return hit && Math.abs(hit.normal[1]) < UPRIGHT ? { ...hit, gap: Math.hypot(hit.at[0] - from[0], hit.at[2] - from[2]) } : null;
}

// the wall beside the body on the rule's side: its side, where it was met, its normal, how high its top stands over the
// ground, the way along it the body runs, how far it runs on ahead and the angle the way meets it at
export function wallBeside(s, world, r) {
  if (!world?.ray) return null;
  const h = s.look ?? s.heading, forward = [Math.sin(h), Math.cos(h)];
  for (const side of r.side === 'right' ? [1] : r.side === 'left' ? [-1] : [1, -1]) {
    const hit = faceBeside(s, world, side, r.distance); if (!hit) continue;
    const n = hit.normal, angle = Math.asin(Math.min(1, Math.abs(forward[0] * n[0] + forward[1] * n[2]))) * 180 / Math.PI;
    const height = world.ground(hit.at[0] - n[0] * 0.05, hit.at[2] - n[2] * 0.05) - (s.base ?? 0);
    let length = 0; while (length < r.width[1] && faceBeside(s, world, side, hit.gap + SLACK, length + STEP)) length += STEP;
    // (the way along the wall the body runs: its tangent on the side of the heading)
    const tangent = [-n[2], n[0]], sign = tangent[0] * forward[0] + tangent[1] * forward[1] < 0 ? -1 : 1, way = [tangent[0] * sign, tangent[1] * sign];
    if (angle <= ANGLE && within(height, r.height) && length >= r.width[0]) return { side, at: hit.at, normal: n, way, gap: hit.gap, height, length, angle };
  }
  return null;
}

// a run along the wall `t` s in: its arc's height, and each stride's plant on the wall for the leg that stands then
function along(w, t) {
  const y = w.rise * t - G * t * t / 2, k = Math.min(Math.floor(t / STRIDE), STRIDES - 1), leg = LEGS[w.side][k % 2];
  return { t, height: y, targets: w.plants[k] ? { [leg]: w.plants[k] } : {} };
}
// where each stride plants: on the wall a stride's travel on, as high as the arc then has the hips, less the leg
function plantsOf(s, w, rise, speed) {
  const n = w.normal, way = w.way, base = s.base ?? 0;
  return Array.from({ length: STRIDES }, (_, k) => {
    const t = (k + 0.5) * STRIDE, d = speed * t + PLANT.ahead, y = rise * t - G * t * t / 2;
    return [w.at[0] + way[0] * d + n[0] * PLANT.off, base + Math.max(0, y) + PLANT.up, w.at[2] + way[1] * d + n[2] * PLANT.off];
  });
}

defineSituation({
  kind: 'wall', label: 'Wall beside', hangs: true, action: 'wall-run',
  describe: 'An upright wall beside the way on the rule\'s side within the distance, its top in the height range and running on ahead for the width range, met at 30 degrees or less in the speed range: run along it on a gravity-true arc for three strides at most',
  find(s, r, world) {
    const was = s.holding?.[r.id];
    if (was) { const t = was.t + (s.dt ?? 0); return t < was.ends ? { ...was, ...along(was, t) } : null; }
    const w = !s.move && wallBeside(s, world, r); if (!w) return null;
    const speed = s.speed ?? 0, rise = Math.min(RISE[1], Math.max(RISE[0], LIFT * speed)), ends = Math.min(2 * rise / G, STRIDES * STRIDE);
    const run = { ...w, rise, ends, base: s.base ?? 0, plants: plantsOf(s, w, rise, speed) };
    return { ...run, ...along(run, 0) };
  },
  cost: () => 0,
  floor: (w) => w.base + Math.max(0, w.height),
  // (along the wall, the hips GAP off it)
  guide: (w) => ({ at: [w.at[0] + w.normal[0] * GAP, w.at[2] + w.normal[2] * GAP], along: w.way, heading: Math.atan2(w.way[0], w.way[1]) }),
});

// (m/s per m/s: the upward speed a kick off the wall gets from the approach's, at most KICK.most; m: the kicking sole's
// height on the wall and how far off it; s after take-off the kick peaks)
const KICK = { share: 0.6, most: 3.5, foot: 0.7, off: 0.04, peak: 0.15 };
// how much higher a kick off the wall lifts a climb run at `speed`: the rise of its upward speed's arc
export const kickOf = (speed) => Math.min(KICK.most, KICK.share * speed) ** 2 / (2 * G);

defineSituation({
  kind: 'kick', label: 'Wall to kick off', aims: true, action: 'wall-kick',
  describe: "A face ahead whose top is in the height range, too high for the rule's climb but within it once a kick off the wall lifts the body by its approach's arc, with room on top: run at, kicked off with a foot and climbed",
  find(s, r, world) {
    const f = s.ledge; if (!f || !within(f.height, r.height) || s.climbable(r.action, f.height)) return null;
    const kick = kickOf(s.speed ?? 0), near = f.edge?.() ?? f.exact(), h = s.look ?? s.heading;
    if (!s.climbable(r.action, f.height - kick) || !roomOn(s, world, f, r)) return null;
    const target = [s.at[0] + Math.sin(h) * (near - KICK.off), (s.base ?? 0) + KICK.foot, s.at[2] + Math.cos(h) * (near - KICK.off)];
    return { ...f, kick, target, part: 'RightAnkle' };
  },
  fits: (face, r, s) => within(face.height, r.height) && (s.climbable?.(r.action, face.height - kickOf(s.speed ?? 0)) ?? true),
  cost: (m, s, k) => Math.abs(m.rise - (k.height - k.kick)) + 0.2 * Math.abs(m.entry - s.speed),
  // (the warp lands the climb on the top, as the kick lifts it; the kicking foot's reach peaks just after take-off, and the
  // floor stays the ground under the body, as any climb's)
  spot: (k, m) => ({ peak: m.lead + KICK.peak, grounded: true }),
});
