// Hand Grip: a hand placed on a simple shape and its fingers closed round it (grips.js). The shape is a ball, a rod, a box
// or a surface, set here (its centre where the target says, turned with the target's space) or given live by an input
// (a shape in the world, as a node or an item gives one), so one layer holds a bow's grip, hooks its string, picks up a
// stone or pinches an arrow.
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { chainOf } from '../bones.js';
import { twoBoneIk, fromTo, qmul, rotate, scaled } from '../kinematics.js';
import { targetOf, targetSettings, skip, Vec3 } from './target.js';
import { GRIPS, SHAPES, placeOn, closeFingers, handScale, palmBasisOf, fingersInto } from '../grips.js';
import { seeAim } from './sees.js';

// (the share of the arm's reach eased near full stretch)
const SOFT = 0.04;
const sub = (a, b) => a.map((v, k) => v - b[k]), unit = (a) => { const l = Math.hypot(...a); return l > 1e-9 ? a.map((v) => v / l) : null; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const across = (v, n) => { const d = v[0] * n[0] + v[1] * n[1] + v[2] * n[2]; return v.map((x, k) => x - d * n[k]); };

// a shape given in a bone's frame (`bone`: a thing held, drawn there) placed in the world as the pose has the bone now
function placed(shape, pose, bone) {
  const point = (p) => { const v = Array.from(rotate(new Float64Array(3), pose.turned[bone], p)); return v.map((x, k) => x + pose.joint[bone][k]); };
  const way = (p) => Array.from(rotate(new Float64Array(3), pose.turned[bone], p));
  return { ...shape, ...(shape.centre && { centre: point(shape.centre) }), ...(shape.from && { from: point(shape.from), to: point(shape.to) }),
    ...(shape.at && { at: point(shape.at) }), ...(shape.normal && { normal: way(shape.normal) }), ...(shape.axes && { axes: shape.axes.map(way) }) };
}
// a shape in the world from the layer's settings: its centre where the target is, its axis (a rod's line, a box's up) the
// target's space turns, its size as set; a surface where a ray from the wrist along the palm meets the world
function shapeOf(s, centre, axisEnd, f, palm, wrist) {
  const axis = unit(sub(axisEnd, centre)) ?? [0, 1, 0], [a, b, c] = s.size;
  if (s.shape === 'ball') return { kind: 'ball', centre, radius: a / 2 };
  if (s.shape === 'rod') { const h = b / 2; return { kind: 'rod', from: centre.map((v, k) => v - axis[k] * h), to: centre.map((v, k) => v + axis[k] * h), radius: a / 2 }; }
  if (s.shape === 'box') {
    const right = unit(across(Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1], axis)), ahead = cross(right, axis);
    return { kind: 'box', centre, axes: [right, axis, ahead], half: [a / 2, b / 2, c / 2] };
  }
  const hit = f.world?.ray?.(wrist, palm, s.size[0] || 0.3);
  return hit && { kind: 'surface', at: hit.at, normal: hit.normal };
}

defineLayer({
  kind: 'hand-grip', category: 'contact', stage: 'pose', solves: true,
  describe: 'A hand on a shape (ball, rod, box or surface), its fingers closed round it as the grip has them: hold wraps it, pinch takes it between thumb and fingertips, hook curls round a line, flat lays the hand on it',
  settings: z.object({
    hand: z.enum(['Right', 'Left']).default('Right'),
    grip: z.enum(GRIPS).default('hold').meta({ description: 'How the hand takes it',
      descriptions: { hold: 'Every finger and the thumb wrapped round it: a stone, a handle, a bow', pinch: "Between the thumb and the fingertips: an arrow, a coin", hook: "Three fingers' last joints curled round a line, the thumb tucked: a bow string, a bag's handle", flat: 'The hand laid open on it: a wall, a crate\'s side' } }),
    shape: z.enum(SHAPES).default('ball').meta({ description: 'What it grips, when no geometry input gives it',
      descriptions: { ball: 'A ball: its diameter the size\'s first', rod: 'A rod along the axis: its diameter and length the size\'s first two', box: 'A box, up along the axis: width, height and depth', surface: 'Whatever a ray from the wrist along the palm meets, as far as the size\'s first' } }),
    size: Vec3.default([0.08, 0.3, 0.1]).meta({ description: 'm, as the shape reads it' }),
    ...targetSettings([0.25, 1, 0.4]),
    axis: Vec3.default([0, 1, 0]).meta({ description: "A rod's line or a box's up, in the target's axes" }),
    geometry: z.string().default('').meta({ description: "An input giving the shape in the world, overriding the settings: { kind: 'ball', centre, radius }, { kind: 'rod', from, to, radius }, { kind: 'box', centre, axes, half } or { kind: 'surface', at, normal }, in the world or, with `bone`, in that bone's frame (a thing held there)" }),
    place: z.enum(['hand', 'fingers']).default('hand').meta({ description: 'What moves', descriptions: { hand: 'The hand to the shape, the arm bending, then the fingers round it', fingers: 'Only the fingers, round it from where the hand is' } }),
    from: z.enum(['shoulder', 'palm']).default('shoulder').meta({ description: 'The way the hand comes to it', descriptions: { shoulder: 'From the shoulder toward it', palm: 'The way the palm faces now' } }),
  }),
  make: (s, { skeleton }) => {
    const [a, b, c] = chainOf(skeleton, `${s.hand.toLowerCase()}_arm`).slice(-3), centreOf = targetOf(s, skeleton);
    const axisOf = targetOf({ ...s, target: s.target.map((v, k) => v + s.axis[k]) }, skeleton);
    if (c === undefined || !centreOf || !axisOf) return skip;
    // (the hand's palm and fingers in its bone's frame, as the retarget pose has them: palm down, fingers along the forearm)
    const length = Math.hypot(...skeleton.rest[c]), hand = { palm: [0, -1, 0], fingers: skeleton.rest[c].map((v) => v / length) }, size = handScale(length);
    const centre = new Float64Array(3), end = new Float64Array(3), Q1 = new Float64Array(4), Q2 = new Float64Array(4), V = new Float64Array(3);
    const basisOf = (pose) => palmBasisOf(pose.turned[c], hand);
    return (f) => {
      if (!f.weight) return;
      let pose = f.pose.update(f.x, f.body);
      const wrist = Array.from(pose.joint[c]), [, fingers, palm] = basisOf(pose);
      const given = s.geometry && f.inputs?.[s.geometry], bone = given?.bone ? skeleton.names.indexOf(given.bone) : -1;
      const shape = given?.kind ? (bone >= 0 ? placed(given, pose, bone) : given) : centreOf(f, centre) && axisOf(f, end) && shapeOf(s, Array.from(centre), Array.from(end), f, palm, wrist);
      if (!shape) return;
      if (s.place === 'hand') {
        const from = s.from === 'palm' ? palm : unit(sub(shape.centre ?? shape.from ?? shape.at, pose.joint[a])) ?? palm;
        const placed = placeOn(shape, s.grip, { from, fingers, near: wrist, side: s.hand }); if (!placed) return;
        const goal = wrist.map((v, k) => v + (placed.wrist[k] - v) * f.weight);
        twoBoneIk(pose, f.x, a, b, c, goal, [0, 1, 2].map((k) => pose.joint[b][k] - (pose.joint[a][k] + goal[k]) / 2), SOFT);
        pose = f.pose.update(f.x, f.body);
        // (the palm turned onto the shape, then the fingers about it to their way there)
        const [, y0, z0] = basisOf(pose), [, y, zz] = placed.basis;
        fromTo(Q1, z0, zz); fromTo(Q2, across(Array.from(rotate(V, Q1, y0)), zz), across(y, zz));
        pose.turn(f.x, c, scaled(Q1, qmul(Q1, Q2, Q1), f.weight));
        f.held.push({ bone: c, target: Array.from(pose.joint[c]), weight: 1, reach: 2, share: f.weight }); f.marks.push({ at: placed.centre, kind: 'target' }); seeAim(f, pose.joint[c], placed.centre);
      }
      const closed = closeFingers(shape, s.grip, { wrist: Array.from(pose.joint[c]), basis: basisOf(pose), side: s.hand, size }); if (!closed) return;
      fingersInto(f, s.hand, closed.fingers, f.weight);
    };
  },
});
