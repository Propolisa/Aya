// Named tapes: what a character is asked, frame by frame, in a small world, shared by the tests, the Gym and the
// pictures. Each is a duration, a world (contracts.js World: only the ground here), the intent at time t and the layers
// it needs, if any.
const flat = { ground: () => 0 };
const step = (keys) => (t) => keys.findLast(([at]) => t >= at)?.[1] ?? {};

export const TAPES = {
  'start-run-stop': {
    describe: 'Standing, then walking, running and sprinting ahead, then stopping', duration: 10, world: flat,
    intent: step([[0, { velocity: [0, 0] }], [1, { velocity: [0, 1.4] }], [4, { velocity: [0, 3.5] }], [6, { velocity: [0, 6] }], [8, { velocity: [0, 0] }]]),
  },
  'strafe-backward': {
    describe: 'Facing ahead while stepping right, then backing up', duration: 8, world: flat,
    intent: step([[0, { velocity: [0, 0], facing: 0 }], [1, { velocity: [-1.2, 0], facing: 0 }], [4, { velocity: [0, -1.2], facing: 0 }], [7, { velocity: [0, 0], facing: 0 }]]),
  },
  turn: {
    describe: 'Running ahead, then asked to run back the way it came', duration: 7, world: flat,
    intent: step([[0, { velocity: [0, 3.5] }], [3.5, { velocity: [0, -3.5] }]]),
  },
  mantle: {
    describe: 'Walking up to a ledge a metre high and climbing onto it', duration: 8,
    world: { ground: (x, z) => (z >= 3.6 ? 1 : 0) },
    intent: step([[0, { velocity: [0, 1.4] }]]),
  },
  reach: {
    describe: 'Standing, reaching the right hand out ahead to a point at shoulder height', duration: 4, world: flat,
    intent: step([[0, { velocity: [0, 0] }]]),
    layers: [{ kind: 'reach', name: 'Reach', settings: { part: 'RightWrist', target: [0.25, 1.3, 0.45] }, blend: { time: 0.5, curve: 'smooth' } }],
  },
  slope: {
    describe: 'Walking up a ramp of one in five', duration: 8, world: { ground: (x, z) => Math.max(0, (z - 2) * 0.2) },
    intent: step([[0, { velocity: [0, 1.4] }]]),
  },
};

// a tape played on a character: each frame's answer and what the character plays then, at `rate` frames a second
export function play(character, tape, rate = 60) {
  const dt = 1 / rate, frames = [];
  for (let i = 0; i < Math.round(tape.duration * rate); i++) {
    const t = i * dt, frame = character.update(dt, { intent: tape.intent(t), world: tape.world });
    frames.push({ t, frame, state: character.inspect() });
  }
  return frames;
}
