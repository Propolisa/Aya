// node src/motion/forces.test.mjs: what an arm's joints bear, against what can be worked out by hand
import assert from 'node:assert/strict';
import { carriedBy, hungBy, momentsOf, segmentsOf, swungBy, waterOn } from './forces.js';
import { BODY_MASS } from './masses.js';
import { followed, ofStrength, shared } from './effort.js';
import { afloat, swim, swimmerOf } from './water.js';
import { fixtureModel } from './fixtures/model.mjs';
import { loadModel } from './model.js';

const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a.toFixed(3)}, not ${b.toFixed(3)}`);
// an upper arm hanging, its forearm level ahead of it, a palm 0.08 m past the wrist
const arm = { names: ['RightShoulder', 'RightElbow', 'RightWrist'], parents: [-1, 0, 1] }, at = [[0, 1.4, 0], [0, 1.1, 0], [0, 1.1, 0.25]], segments = [{ bone: 1, m: 1.2, along: 0.5, ends: (p) => [p[1], p[2]] }, { bone: 2, m: 0.45, along: 0, ends: (p) => [p[2], p[2]] }], palm = [{ bone: 2, at: [0, 1.1, 0.33] }], g = 9.81;
const [shoulder, elbow] = momentsOf(arm, segments, at, null, carriedBy(palm, 5), [0, 1]), held = g * (1.2 * 0.125 + 0.45 * 0.25 + 5 * 0.33);
near(Math.hypot(...elbow), held, 1e-9, '5 kg at a bent elbow'); near(Math.hypot(...shoulder), held, 1e-9, 'and at the shoulder over it'); near(-elbow[0], held, 1e-9, 'bending it up');
near(Math.hypot(...momentsOf(arm, segments, at, null, carriedBy(palm, 5, [0, g, 0]), [1])[0]), held + 5 * g * 0.33, 1e-9, 'thrown up at one g');
near(hungBy([{ bone: 2, at: [0, 0, 0] }, { bone: 2, at: [0, 0, 0] }], 75)[0].force[1], (75 * g) / 2, 1e-9, 'a hanging hand has half of all');
assert.deepEqual(momentsOf(arm, segments, at, null, [], [2])[0], [0, 0, 0], 'nothing beyond a wrist but a hand at it');
// a forearm swung about its elbow at a steady rate drawn to it alone; faster and faster, by its own inertia, m l² / 3
{ const l = 0.25, dt = 1e-3, rod = [{ bone: 1, m: 1.2, along: 0.5, ends: (p) => [p[1], p[2]] }], posed = (a) => [[0, 1.4, 0], [0, 1.1, 0], [0, 1.1 + l * Math.sin(a), l * Math.cos(a)]], borne = (turn) => { const frames = [0, 1, 2].map((k) => posed(turn(-k * dt))); return momentsOf(arm, rod, frames[0], swungBy(rod, frames, dt), [], [1])[0]; }, still = borne(() => 0);
  near(borne((t) => 3 * t)[0], still[0], 0.01, 'a steady swing asks no more'); near(borne((t) => 10 * t * t)[0] - still[0], -((1.2 * l * l) / 3) * 20, 0.01, 'one that quickens asks its inertia'); }
// water: a swimmer's bones together take what its body does, and a bent stroke's exaggeration is not in it
{ const model = loadModel((await fixtureModel()).bytes), { skeleton } = model, body = swimmerOf(skeleton), x = new Float64Array(4 + 3 * skeleton.names.length), b = skeleton.names.indexOf('RightShoulder'), swept = (a) => { const y = Float64Array.from(x); y[4 + 3 * b] += a; return body.pose(y); }, was = swept(0), now = swept(0.02);
  const on = (power, dt = 1 / 60) => { const s = { ...afloat([1, 0, 0, 0]), pose: was }; swim(body, s, now, [0, 0, 0], { velocity: null, toward: [0, 0, 0] }, dt, power); return waterOn(body, { ...s, velocity: [0, 0, 0], turning: [0, 0, 0], lifts: s.lifts.map(() => 0), grips: s.grips.map(() => 1) }, was, now, [0, 0, 0], dt); }, size = (l) => Math.hypot(...l.reduce((s, f) => s.map((v, e) => v + f.force[e]), [0, 0, 0]));
  assert.ok(on(1).every((f) => /^Right(Shoulder|Elbow|Wrist)$/.test(skeleton.names[f.bone])), 'only the arm that sweeps is pressed'); near(size(on(1, 1 / 120)) / size(on(1)), 4, 0.05, 'swept twice as fast, pressed four times as hard'); near(size(on(2.5)), size(on(1)), 1e-9, 'power changes nothing');
  assert.ok(segmentsOf(skeleton, BODY_MASS).reduce((s, { m }) => s + m, 0) - BODY_MASS < 1e-9, 'its segments weigh what it does'); }
// shared, a moment is borne whole while there is strength for it, by those that pull its way alone, the better placed the harder; past that, what is left is said
{ const two = [{ arm: 0.05, strength: 600 }, { arm: 0.025, strength: 900 }, { arm: -0.02, strength: 2000 }], borne = ({ effort }) => effort.reduce((s, e, i) => s + (two[i].arm > 0 ? e * two[i].arm * two[i].strength : 0), 0);
  for (const moment of [5, 20, 45]) { const s = shared(moment, two); near(borne(s), moment, 1e-9, `${moment} N m shared`); assert.ok(s.effort[0] >= s.effort[1] && !s.effort[2]); } near(shared(60, two).left, 60 - 52.5, 1e-9, 'more than they have'); assert.ok(shared(-10, two).effort[2] > 0 && !shared(-10, two).effort[0], 'the other way, the others');
  let e = 0; for (let i = 0; i < 12; i++) { const next = followed(e, 1, 1 / 60); assert.ok(next > e && next < 1); e = next; } near(ofStrength(0, 0.1), 1, 1e-12, 'held still, all its strength'); assert.ok(ofStrength(0.3, 0.1) < 0.7 && ofStrength(-0.3, 0.1) > 1.2, 'less as it shortens, more as it is drawn out'); }
console.log('forces: ok');
