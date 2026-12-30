// What a character costs a frame: stacks played on the named tapes, interpreted and compiled, in microseconds a frame.
// Plain code, so the same measure runs in Node and in a browser (cost.mjs).
import { createCharacter } from './runtime.js';
import { TAPES } from './tapes.js';
import { PRESETS } from './presets.js';
import './layers.js';

const named = (layers) => layers.map((l, i) => ({ name: `${l.kind}.${i}`, settings: {}, ...l }));
export const COST_STACKS = {
  none: [],
  ...Object.fromEntries(Object.entries(PRESETS).map(([id, p]) => [id, p.layers])),
  'reach and balance': [{ kind: 'reach', settings: { part: 'RightWrist' } }, { kind: 'balance' }],
  'every fix': ['two-bone-ik', 'chain-ik', 'foot-placement', 'look-at', 'stride-warp', 'orientation-warp', 'slope-warp', 'spring-bones', 'hands', 'pose', 'lean', 'copy-bone', 'transform-bone'].map((kind) => ({ kind })),
};

// microseconds a frame over every named tape at `rate` frames a second, after one tape to warm up
function perFrame(model, layers, interpret, rate) {
  const dt = 1 / rate, play = (tape) => { const c = createCharacter(model, { layers, interpret }); for (let i = 0; i < tape.duration * rate; i++) c.update(dt, { intent: tape.intent(i * dt), world: tape.world }); };
  play(TAPES.turn);
  let frames = 0; const start = performance.now();
  for (const tape of Object.values(TAPES)) { play(tape); frames += Math.round(tape.duration * rate); }
  return (performance.now() - start) * 1000 / frames;
}

// each stack's cost interpreted and compiled, the least of `rounds` taken in turn (other work on the machine only adds):
// { stack, interpreted, compiled } in µs a frame
export const costTable = (model, stacks = COST_STACKS, { rate = 60, rounds = 3 } = {}) => Object.entries(stacks).map(([stack, layers]) => {
  const runs = Array.from({ length: rounds }, () => [true, false].map((interpret) => perFrame(model, named(layers), interpret, rate)));
  return { stack, interpreted: Math.min(...runs.map(([i]) => i)), compiled: Math.min(...runs.map(([, c]) => c)) };
});
