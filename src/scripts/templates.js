// A working placeholder per contract (New Script): the function shape, the inputs it declares and a context query.
const COST = 'Cost: make() runs once per instance; what it returns runs every frame, so make no arrays, objects or closures there.';

const layer = `// A pose layer: it changes the pose each frame, after synthesis.
// ${COST}
// f: x (the channels), body, world, model, dt, weight (the layer's blend, 0 to 1).
// ctx: inputs, time, dt, world, character, axes, checks, bone(name), joint(name), turn(name, axis, angle).
// ctx.joint and ctx.turn run forward kinematics: a few a frame at most.
export const describe = 'Bends the spine forward by an angle';

const SPINE = ['Chest', 'Chest2', 'Chest3', 'Chest4'];

export function make(inputs, ctx) {
  return (f) => {
    const share = inputs.bend * f.weight / SPINE.length;
    // (turns follow the right-hand rule: forward is negative about the right axis)
    for (const name of SPINE) ctx.turn(name, ctx.axes.right, -share);
  };
}
`;

const check = `// A quality check: one value a frame over a played track, for the Gym and the graphs.
// ${COST}
// frame: skeleton, at (the root), joints (in the world, skeleton order), contact, hands, move, dt. prev: the frame before.
// world: ground(x, z) and the solid boxes. ctx: inputs, time, dt, character, checks, bone(name), joint(name).
// Its largest value over a run is its score in the Gym; export a limit to make passing it a problem.
export const describe = 'How high a hand is over the ground under it';
export const unit = 'm';

export function make(inputs, ctx) {
  return (frame, prev, world) => {
    const hand = ctx.joint(inputs.hand);
    if (!hand || !world) return null;
    return hand[1] - (world.ground(hand[0], hand[2]) ?? 0);
  };
}
`;

const situation = `// A rule situation: what calls for an action, and how well a move fits it.
// find runs each frame while the character looks for a move: return what it found, or null. Keep it free of new arrays.
// s: speed, ledge (the face ahead: height, distance), rise(d) (the ground's rise d m ahead).
// rule: the Rule's height, width and distance. ctx: inputs, checks, time.
export const describe = 'A low face ahead, no higher than an input, within the rule\\'s distance';

export function find(s, rule, ctx) {
  const face = s.ledge;
  return face && face.height <= ctx.inputs.most && face.distance <= rule.distance ? face : null;
}

// lower is better
export function cost(move, s, found, ctx) {
  return Math.abs(move.rise - found.height) + 0.2 * Math.abs(move.entry - s.speed);
}
`;

const method = `// A method for the balance stage: make returns what the runtime calls each frame, as the built-in methods do.
// ${COST}
// keep({ body, x, wanted, held, prior }): wanted is where the centre of mass belongs, held what must stay put.
export const describe = 'The centre of mass pulled back over the feet, part of the way';

export function make(inputs, ctx) {
  return {
    keep({ body, x, wanted, held, prior }) {
      if (!wanted) return;
      body.prior = prior;
      const com = body.centre(x);
      if (Math.hypot(wanted[0] - com[0], wanted[2] - com[2]) <= inputs.margin) return;
      const dx = body.solve(x, [{ com: true, target: wanted, weight: 1 }, ...held], 1);
      prior.channels.forEach((c, k) => (x[c] += dx[k] * inputs.strength));
    },
  };
}
`;

const node = `// A node: step runs each frame, reading its inputs and ctx, and gives its outputs; state is its own plain data, kept
// with the Character's so a replay plays it again. The interface below is read without running the script.
// ctx: world (ray, sweep, ground, surface, markup, overlap), time (dt, t), pose (at, rotation, toBone, fromBone), character
// (at, heading, velocity), actions (value, held, pressed, released, heldFor), view (from, dir), emit, faceTo, prompt, see.
import { add } from 'aya';

export const node = {
  label: 'Hover Point',
  inputs: { height: { type: 'number', default: 2, description: 'm over the Character' } },
  outputs: { at: 'point' },
};

export function step(ctx, inputs, state) {
  return { at: add(ctx.character.at, [0, inputs.height, 0]) };
}
`;

const module = `// A module: helpers the other scripts import by relative path, import { half } from './helpers.js'
export const half = (v) => v / 2;
`;

const range = (min, max) => ({ min, max });
export const TEMPLATES = {
  node: { sources: { js: node } },
  layer: { stage: 'pose', sources: { js: layer }, interface: { inputs: [{ name: 'bend', type: 'number', default: 0.3, ...range(-1, 1), description: 'Radians the spine bends forward' }] } },
  check: { sources: { js: check }, interface: { inputs: [{ name: 'hand', type: 'enum', values: ['RightWrist', 'LeftWrist'], default: 'RightWrist', description: 'The hand measured' }] } },
  situation: { sources: { js: situation }, interface: { inputs: [{ name: 'most', type: 'number', default: 0.8, ...range(0, 3), description: 'The highest face it takes, m' }] } },
  method: { stage: 'balance', sources: { js: method }, interface: { inputs: [
    { name: 'margin', type: 'number', default: 0.01, ...range(0, 0.2), description: 'm the centre of mass may drift before it is pulled back' },
    { name: 'strength', type: 'number', default: 0.5, ...range(0, 1), description: 'How much of the way it is pulled back each frame' }] } },
  module: { sources: { js: module } },
};
