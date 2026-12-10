// What a script may ask, its `ctx`: one per running instance, kept and updated in place each frame so asking costs
// nothing. Queries that run forward kinematics (joint, turn) are the costly ones: a few a frame at most.
import { qmul, qconj, qexp, qlog } from '../corpus/analysis.js';
import { rotationOf } from '../motion/body.js';
import { latest } from '../checks/registry.js';
import { boneNamed } from '../motion/bones.js';

const axisAngle = (axis, angle) => { const s = Math.sin(angle / 2) / (Math.hypot(...axis) || 1); return [Math.cos(angle / 2), axis[0] * s, axis[1] * s, axis[2] * s]; };

export function makeContext(script, inputs, scope = {}) {
  let frame = null, pose = null, skeleton = scope.skeleton ?? (scope.names && { names: scope.names });
  const bones = new Map(), heading = { value: 0 };
  const fk = () => (pose ??= frame.body.fk(frame.x, frame.body.position));
  const ctx = {
    script: { id: script.id, name: script.name },
    // this instance's input values: its settings, as Properties, drivers and links set them
    inputs,
    // seconds since this instance started, and this frame's step
    time: 0, dt: 0,
    // the World contract: ground(x, z), ray(from, dir, far), sweep(radius, from, to), markup(at, radius)
    world: null,
    // the character: position [x, y, z], heading (radians), base (the ground under it, m)
    character: { position: [0, 0, 0], heading: 0, base: 0 },
    // the character's own axes in the world, from its heading
    axes: { right: [-1, 0, 0], up: [0, 1, 0], ahead: [0, 0, 1] },
    // the latest value of every quality check, by id
    checks: latest,
    // a bone's index by name (-1 when the skeleton has none)
    bone: (name) => { if (!skeleton) return -1; if (!bones.has(name)) bones.set(name, boneNamed(skeleton, name)); return bones.get(name); },
    // a joint's place in the world, in the pose as this frame got it
    joint: (name) => { const b = ctx.bone(name); return b < 0 ? null : frame.joints ? frame.joints[b] : fk().at[b]; },
    // a bone (not the hips) turned about an axis in the world by an angle (radians), in a pose layer's pose
    turn(name, axis, angle) {
      const b = ctx.bone(name); if (b <= 0 || !angle) return;
      const { rot } = fk(), { parents, meanQ } = frame.model.skeleton, r = rotationOf(b);
      const local = qmul(qconj(rot[parents[b]]), qmul(axisAngle(axis, angle), rot[b])), v = qlog(qmul(qconj(meanQ[b]), local));
      for (let k = 0; k < 3; k++) frame.x[r + k] = v[k];
      pose = null;
    },
  };
  const placed = (position, h, base) => {
    const c = ctx.character; c.position = position; c.heading = h; c.base = base;
    if (h === heading.value) return;
    heading.value = h; const { right, ahead } = ctx.axes;
    right[0] = -Math.cos(h); right[2] = Math.sin(h); ahead[0] = Math.sin(h); ahead[2] = Math.cos(h);
  };
  const tick = (dt) => { ctx.dt = dt ?? 0; ctx.time += ctx.dt; };
  return {
    ctx,
    // a layer's frame: its world and body, the pose it works on
    layer(f) {
      frame = f; pose = null; tick(f.dt); skeleton ??= f.model.skeleton;
      ctx.world = f.world ?? null;
      if (f.body) placed(f.body.position, f.body.heading, f.body.base);
    },
    // a recorded frame a check reads, and its world
    check(f, world) {
      frame = f; tick(f.dt); ctx.world = world ?? null; skeleton ??= f.skeleton ?? null;
      placed(f.at, f.heading ?? ctx.character.heading, f.base ?? 0);
    },
  };
}
