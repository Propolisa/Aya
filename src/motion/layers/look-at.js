// Look-at and aim: a chain shares the turn toward a target, within limits
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { chainOf, CHAIN_NAMES } from '../bones.js';
import { CANONICAL_RIGHT } from '../handedness.js';
import { springTo } from '../spring.js';
import { drawnJoints, fromCharacter, fromTo, inBone, meanPose, qconj, qexp, qmul, rotate, scaled, sub, toCharacter } from '../kinematics.js';
import { boneOf } from '../bones.js';
import { BoneRef, Vec3, targetOf, targetSettings, skip } from './target.js';
import { seeAim } from './sees.js';
import { presets } from '../skeleton.js';

// (BEHIND: how far off a trunk's front, degrees, what it looks at starts to draw it less, and draws it no more)
const DEG = Math.PI / 180, BEHIND = [120, 170], AHEAD = Float64Array.of(0, 0, 1);
// a point held by a bone: right, up and ahead of it as the mean pose holds it
const Held = z.object({ socket: BoneRef('RightWrist', 'The bone holding it'), at: Vec3.default([0, 0, 0]),
  input: z.string().default('').meta({ description: "A point input in the bone's own frame (a node's toBone) it is held at instead, while given" }) });
const yawOf = (v) => Math.atan2(v[0], v[2]), pitchOf = (v) => Math.atan2(v[1], Math.hypot(v[0], v[2]));

defineLayer({
  kind: 'look-at', category: 'constraint', stage: 'pose',
  describe: "The head, or an aimed bone, turned toward a target, as Unreal's Look At: the turn from where it points to the target is shared out along its chains (the spine takes some, the end bone the rest), so the body turns with it, each bone no further than it can (the aya preset's turns: a spine never twists past what a back does, the rest left for the body to turn); the direction is kept within yaw and pitch limits of the character's facing and follows the target on a critically damped spring",
  settings: z.object({
    ...targetSettings([0, 1.6, 2], 'head'),
    chains: z.array(z.enum(CHAIN_NAMES)).default(['spine', 'head']).meta({ description: 'The chains that share the turn, root to end; the last bone is the one that points' }),
    spread: z.number().min(0).max(1).default(0.4).meta({ description: 'The share of the turn the bones before the last take between them, each by how far it can turn (the neck more than the back); the last takes the rest' }),
    axis: z.enum(['facing', 'bone', 'between']).default('facing').meta({ description: 'Which way the last bone points',
      descriptions: { facing: 'The way the character faces in the mean pose (a head, the eyes)', bone: 'Along the bone from its parent (a forearm holding a weapon)',
        between: 'From one held point to another, as the model draws them (an arrow from the string hand to the bow hand)' } }),
    from: Held.default({ socket: 'RightWrist', at: [0, 0, 0], input: '' }).meta({ description: 'Where a `between` axis starts' }),
    to: Held.default({ socket: 'LeftWrist', at: [0, 0, 0], input: '' }).meta({ description: 'Where a `between` axis points through' }),
    within: z.enum(['character', 'trunk']).default('character').meta({ description: 'What it may turn within its limits of', descriptions: { character: 'The way the character faces, upright',
      trunk: 'The trunk its chains grow from, however it lies: a swimmer or a climber, whose neck turns so far and no further. What lies behind it draws the look less and less' } }),
    yaw: z.number().min(0).max(180).default(70).meta({ description: "The most it looks to either side of the character's facing, degrees" }),
    pitch: z.number().min(0).max(90).default(40).meta({ description: 'The most it looks up, and down unless Down says, degrees' }),
    down: z.number().min(0).max(90).optional().meta({ description: 'The most it looks down, degrees (a head kept from hanging, its eyes on the ground only as the body bends): as Pitch when unset' }),
    halflife: z.number().positive().max(2).default(0.12).meta({ description: 'Seconds the look takes to follow its target half way' }),
  }),
  make: (s, { skeleton }) => {
    const bones = s.chains.flatMap((c) => chainOf(skeleton, c)), end = bones.at(-1), aim = targetOf(s, skeleton), right = CANONICAL_RIGHT;
    if (end === undefined || !aim) return skip;
    const mean = meanPose(skeleton), parent = skeleton.parents[end];
    const along = s.axis === 'bone' && parent >= 0 ? sub(new Float64Array(3), mean.joint[end], mean.joint[parent]) : Float64Array.of(0, 0, 1), pointing = inBone(skeleton, end, along);
    const ends = s.axis === 'between' && [s.from, s.to].map(({ socket, at, input }) => { const b = boneOf(skeleton, socket); return b >= 0 && { b, input, at: inBone(skeleton, b, fromCharacter(new Float64Array(3), at, 0, right)) }; });
    if (ends && !ends.every(Boolean)) return skip;
    // (the axis's points as drawn now, and the way from the first to the second)
    const points = [new Float64Array(3), new Float64Array(3)];
    const heldAt = (f, pose, joints, { b, at, input }, out) => { rotate(out, pose.turned[b], f.inputs?.[input] ?? at); for (let k = 0; k < 3; k++) out[k] += joints[b][k]; return out; };
    const axisOf = (out, f, pose) => { if (!ends) return rotate(out, pose.turned[end], pointing); const joints = drawnJoints(f, pose); ends.forEach((e, i) => heldAt(f, pose, joints, e, points[i])); return sub(out, points[1], points[0]); };
    const turns = presets.get('aya').turns, range = (b) => turns[skeleton.names[b]] ?? 10, before = bones.slice(0, -1).reduce((sum, b) => sum + range(b), 0);
    const shares = Float64Array.from(bones, (b, i) => (bones.length === 1 ? 1 : i < bones.length - 1 ? s.spread * range(b) / before : 1 - s.spread));
    const target = new Float64Array(3), looking = new Float64Array(3), wanted = new Float64Array(3), direction = new Float64Array(3), q = new Float64Array(4), turn = new Float64Array(4);
    const limited = (v, most, least = most) => Math.max(-least * DEG, Math.min(most * DEG, v)), down = s.down ?? s.pitch;
    const root = s.within === 'trunk' ? skeleton.parents[bones[0]] : -1, upright = root >= 0 && qconj(new Float64Array(4), mean.turned[root]), lies = new Float64Array(4), back = new Float64Array(4);
    // the way to look within what the trunk's neck allows: the shortest turn from its front, eased
    const fromTrunk = (f, pose) => {
      qmul(lies, pose.turned[root], upright); const [x, y, z] = rotate(direction, qconj(back, lies), wanted), l = Math.hypot(x, y, z) || 1, across = Math.hypot(x, y) || 1, angle = Math.acos(Math.max(-1, Math.min(1, z / l)));
      const drawn = angle * Math.max(0, Math.min(1, (BEHIND[1] * DEG - angle) / ((BEHIND[1] - BEHIND[0]) * DEG))), turned = [-y / across * drawn, x / across * drawn];
      const over = Math.max(1, Math.hypot(turned[0] / ((turned[0] < 0 ? s.pitch : down) * DEG || 1), turned[1] / (s.yaw * DEG || 1))), look = (f.state.look ??= turned.map((v) => [v / over, 0]));
      look.forEach((v, i) => springTo(v, turned[i] / over, s.halflife, f.dt));
      return rotate(wanted, lies, rotate(direction, qexp(back, look[0][0], look[1][0], 0), AHEAD));
    };
    return (f) => {
      if (!aim(f, target)) return;
      const pose = f.pose.update(f.x, f.body), heading = f.body.heading;
      const axis = axisOf(looking, f, pose); sub(wanted, target, ends ? points[1] : pose.joint[end]);
      if (root >= 0) {
        fromTo(q, axisOf(looking, f, pose), fromTrunk(f, pose)); if (!f.weight) return;
        for (let i = 0; i < bones.length; i++) pose.turn(f.x, bones[i], scaled(turn, q, shares[i] * f.weight, range(bones[i]) * DEG));
        f.marks.push({ at: Array.from(target), kind: 'target' }); seeAim(f, pose.joint[end], target); return;
      }
      toCharacter(wanted, wanted, heading, right);
      toCharacter(looking, axis, heading, right);
      const look = (f.state.look ??= [[yawOf(looking), 0], [pitchOf(looking), 0]]);
      springTo(look[0], limited(yawOf(wanted), s.yaw), s.halflife, f.dt); springTo(look[1], limited(pitchOf(wanted), s.pitch, down), s.halflife, f.dt);
      if (!f.weight) return;
      const yaw = limited(look[0][0], s.yaw), pitch = limited(look[1][0], s.pitch, down);
      direction[0] = Math.sin(yaw) * Math.cos(pitch); direction[1] = Math.sin(pitch); direction[2] = Math.cos(yaw) * Math.cos(pitch);
      fromTo(q, axisOf(looking, f, pose), fromCharacter(wanted, direction, heading, right));
      for (let i = 0; i < bones.length; i++) pose.turn(f.x, bones[i], scaled(turn, q, shares[i] * f.weight, range(bones[i]) * DEG));
      // (a `between` axis turned once more from where the turn moved its points, so it passes through the target)
      if (ends) {
        const moved = f.pose.update(f.x, f.body);
        fromTo(q, axisOf(looking, f, moved), sub(wanted, target, points[1]));
        for (let i = 0; i < bones.length; i++) moved.turn(f.x, bones[i], scaled(turn, q, shares[i] * f.weight, range(bones[i]) * DEG));
      }
      f.marks.push({ at: Array.from(target), kind: 'target' }); seeAim(f, pose.joint[end], target);
    };
  },
});
