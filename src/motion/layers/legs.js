// Legs set down where a layer wants their ankles, as the ground stage sets them (body.js twoBone, closed form, the knee
// bending ahead): the hips first lowered as far as the lower foot moved down, or as far as a leg needs to reach its goal
// within `reach` of its length beyond what the motion already needs, at most `most` m, on a critically damped spring;
// then each ankle to its goal, its foot tilted toward the ground's normal as near as `tilt` allows while it is near the
// ground. A goal the ankle already meets leaves its leg as the motion has it, as does a leg the frame pins (`f.pinned`:
// ankles a stepped pivot holds).
import { z } from 'zod';
import { twoBone } from '../body.js';
import { chainOf } from '../bones.js';
import { springTo } from '../spring.js';
import { angleOf, distance, fromTo, scaled, qmul, qconj } from '../kinematics.js';
import { carryHeld } from './target.js';

export const legSettings = {
  reach: z.number().min(0.8).max(1).default(0.97).meta({ description: 'The most of its length a leg stretches to before the hips lower' }),
  most: z.number().min(0).max(0.5).default(0.3).meta({ description: 'The most the hips lower, m' }),
  halflife: z.number().positive().max(1).default(0.08).meta({ description: 'Seconds the hips and feet take to settle half way' }),
  tilt: z.number().min(0).max(60).default(25).meta({ description: 'The most a foot tilts to meet the ground, degrees' }),
  foot: z.enum(['kept', 'shin']).default('kept').meta({ description: 'How a foot turns as its leg moves to its goal', descriptions: {
    kept: "It keeps its turn in the world, as a game's foot IK keeps the animated foot, so a planted toe stays where it is",
    shin: 'It turns with the shin, so a toe swings about the ankle as the leg bends' } }),
};

// each leg's hip, knee and ankle, from the skeleton's leg chains
export const legsOf = (skeleton) => ['right_leg', 'left_leg'].map((c) => chainOf(skeleton, c)).filter((l) => l.length === 3)
  .map(([hip, knee, ankle]) => ({ hip, knee, ankle, length: distance(skeleton.rest[knee], [0, 0, 0]) + distance(skeleton.rest[ankle], [0, 0, 0]) }));

// (REST: m an ankle stands over the ground; NEAR: m above that over which a foot no longer tilts to it)
const UP = Float64Array.of(0, 1, 0), REST = 0.08, NEAR = 0.12, Q = new Float64Array(4), Q2 = new Float64Array(4);
// how far the hips must lower for a hip at `hip` to reach `goal` within `most` m
function needed(hip, goal, most) {
  const h = Math.hypot(goal[0] - hip[0], goal[2] - hip[2]), v = hip[1] - goal[1];
  return h >= most ? v : Math.max(0, v - Math.sqrt(most * most - h * h));
}

// `goals`: each leg's ankle goal (world); `down`: how far each goal lies below where the motion has its ankle; `feet`:
// each foot's ground ({ floor: its height, normal }), or null to leave the feet as they are
export function placeLegs(f, legs, goals, down, feet, { reach, most, halflife, tilt, foot }, memory) {
  const pose = f.pose, x = f.x, hips = (memory.hips ??= [0, 0]), pinned = (leg) => !!f.pinned?.has(leg.ankle);
  legs.forEach((leg, i) => { if (pinned(leg)) { goals[i].set(pose.joint[leg.ankle]); down[i] = 0; } });
  let want = 0;
  legs.forEach((leg, i) => {
    const hip = pose.joint[leg.hip], most = reach * leg.length;
    want = Math.max(want, down[i], needed(hip, goals[i], most) - needed(hip, pose.joint[leg.ankle], most));
  });
  springTo(hips, Math.min(most, want), halflife, f.dt);
  if (hips[0] > 1e-6) { pose.raise(x, -hips[0]); f.lift(-hips[0]); }
  const moving = legs.filter((leg, i) => distance(pose.joint[leg.ankle], goals[i]) > 1e-6);
  if (moving.length) {
    const nested = f.body.fk(x, f.body.position), forward = [Math.sin(f.body.heading), 0, Math.cos(f.body.heading)], turns = foot === 'kept' && moving.map((leg) => Float64Array.from(pose.turned[leg.ankle]));
    legs.forEach((leg, i) => moving.includes(leg) && twoBone(x, f.model.skeleton.meanQ, nested, [leg.hip, leg.knee, leg.ankle], goals[i], forward));
    pose.update(x, f.body);
    if (turns) moving.forEach((leg, k) => pose.turn(x, leg.ankle, qmul(Q2, turns[k], qconj(Q, pose.turned[leg.ankle]))));
  }
  if (feet) legs.forEach((leg, i) => {
    if (pinned(leg)) return;
    const near = Math.max(0, Math.min(1, 1 - (pose.joint[leg.ankle][1] - feet[i].floor - REST) / NEAR));
    if (near > 0 && angleOf(fromTo(Q, UP, feet[i].normal)) > 1e-9) pose.turn(x, leg.ankle, scaled(Q, Q, near * f.weight, tilt * Math.PI / 180));
  });
  carryHeld(f);
}

// the ground's normal at (x, z), from its heights `span` m either side
// how far each foot's ground (`floors`) lies above the ground the motion stands on: the ground under the planted foot that
// stands lowest over its own, where the ground stage settled the hips, else the ground under the body (legs and the
// frame's planted feet both right then left)
export function rises(out, f, legs, floors) {
  let anchor = -1, low = Infinity;
  legs.forEach((leg, i) => { const gap = f.pose.joint[leg.ankle][1] - floors[i]; if (f.planted?.[i] && gap < low) { low = gap; anchor = i; } });
  const floor = anchor < 0 ? f.floor : floors[anchor];
  for (let i = 0; i < legs.length; i++) out[i] = floors[i] - floor;
  return out;
}
export const feetOf = (legs) => legs.map(() => ({ floor: 0, normal: new Float64Array(3) }));
// (`riser`: m a side may lie off the height at (x, z) and still be its slope; past it, a step's riser, read from the other side alone)
export function groundNormal(out, ground, x, z, span, riser = Infinity) {
  const at = ground(x, z), kept = (g) => Math.abs(g - at) <= riser;
  const grade = (ahead, behind) => (kept(ahead) && kept(behind) ? (ahead - behind) / (2 * span) : kept(ahead) ? (ahead - at) / span : kept(behind) ? (at - behind) / span : 0);
  const gx = grade(ground(x + span, z), ground(x - span, z)), gz = grade(ground(x, z + span), ground(x, z - span)), l = Math.hypot(gx, 1, gz);
  out[0] = -gx / l; out[1] = 1 / l; out[2] = -gz / l;
  return out;
}
