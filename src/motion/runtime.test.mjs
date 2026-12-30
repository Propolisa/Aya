// node src/motion/runtime.test.mjs: the runtime plays the named tapes the same every time, from a saved state as from
// the start, never jumps further between frames than the data itself does, and its layers do what they say
import assert from 'node:assert/strict';
import { fixtureModel, source } from './fixtures/model.mjs';
import { cycleRecord } from './learned/records.js';
import './methods/analysis.js';
import { loadModel } from './model.js';
import { createCharacter } from './runtime.js';
import { TAPES, play } from './tapes.js';
import { methodFor } from './stages.js';
import { Frame } from './contracts.js';
import { recordCharacter, worldPose } from './runtimes/pipeline.js';
import { judge } from '../checks/index.js';
import { ModelBody, twoBone } from './body.js';
import { flightState } from './methods/flight.js';
import { takeoffGap, marksOf } from './methods/warp.js';

const model = loadModel((await fixtureModel()).bytes), C = model.channels, dt = 1 / 60;
const same = (a, b, what) => a.forEach((f, i) => { assert.deepEqual(Array.from(f.frame.pose), Array.from(b[i].frame.pose), `${what}: pose at frame ${i}`); assert.deepEqual(f.frame.root, b[i].frame.root); assert.deepEqual(f.frame.events, b[i].frame.events); });
// the model's own frame stages, and beside them each alternative the Gym compares
const withStage = (stage, method, settings = {}) => ({ stages: { ...model.header.pipeline, [stage]: { method, settings } } });
const PIPELINES = {
  model: undefined, inertial: withStage('transition', 'inertial'), matched: withStage('transition', 'matched'), synced: withStage('transition', 'matched', { sync: true }),
  reach: withStage('warp', 'reach'), timed: withStage('warp', 'timed'), steered: withStage('warp', 'warped', { stride: 0.25 }), kept: withStage('warp', 'warped', { keep: true }),
  feet: withStage('ground', 'feet'), prior: withStage('ground', 'locked', { solve: 'prior' }), clip: withStage('flight', 'clip'), airborne: withStage('flight', 'airborne'),
};
const character = (pipeline) => createCharacter(model, { pipeline });
// (node <test> k/n runs the k-th of n shards of its slowest loop, and the rest of it only as shard 0)
const [shard, shards] = (process.argv[2] ?? '0/1').split('/').map(Number), mine = (list) => list.filter((_, i) => i % shards === shard);

for (const [variant, pipeline] of mine(Object.entries(PIPELINES))) {
  // determinism: the same tape gives the same frames
  for (const [name, tape] of Object.entries(TAPES)) same(play(character(pipeline), tape), play(character(pipeline), tape), `${variant} ${name}`);
  Frame.parse(play(character(pipeline), TAPES.mantle)[30].frame);

  // save and load: a character loaded from a state saved mid-tape plays on as the one that kept going
  const tape = TAPES['start-run-stop'], half = Math.round(tape.duration / 2 / dt);
  const frames = play(character(pipeline), tape), resumed = character(pipeline), first = character(pipeline);
  for (let i = 0; i < half; i++) first.update(dt, { intent: tape.intent(i * dt), world: tape.world });
  resumed.load(JSON.parse(JSON.stringify(first.save())));
  for (let i = half; i < frames.length; i++) assert.deepEqual(Array.from(resumed.update(dt, { intent: tape.intent(i * dt), world: tape.world }).pose), Array.from(frames[i].frame.pose), `${variant} resumed frame ${i}`);
}

// continuity: no joint channel changes its velocity between frames more than the data's own cycles and moves do
const accel = (rows) => { let worst = 0; for (let i = 1; i + 1 < rows.length; i++) for (let c = 4; c < C - 4; c++) worst = Math.max(worst, Math.abs(rows[i + 1][c] - 2 * rows[i][c] + rows[i - 1][c]) / dt / dt); return worst; };
const synthesis = methodFor({}, 'synthesis'); let data = 0;
for (let j = 0; j < model.cycles.count; j++) {
  const c = model.cycles.coeffs.subarray(j * model.cycles.stride, (j + 1) * model.cycles.stride), period = Math.exp(c[0]);
  data = Math.max(data, accel(Array.from({ length: Math.ceil(period / dt) + 2 }, (_, i) => synthesis.evaluate(model, c, 2 * Math.PI * i * dt / period, new Float64Array(C)))));
}
// (the corpus's cycles too, their toes as recorded, which the model rests)
for (const cy of methodFor({}, 'analysis')(source).cycles) { const c = Float64Array.from(cycleRecord(cy, model.terms)); data = Math.max(data, accel(Array.from({ length: Math.ceil(cy.period / dt) + 2 }, (_, i) => synthesis.evaluate(model, c, 2 * Math.PI * i * dt / cy.period, new Float64Array(C))))); }
for (const m of model.moves) data = Math.max(data, accel(Array.from({ length: Math.floor(m.duration / dt) }, (_, i) => m.sample(i * dt, new Float64Array(C)))));
for (const [variant, pipeline] of mine(Object.entries(PIPELINES))) for (const [name, t] of Object.entries(TAPES)) { const worst = accel(play(character(pipeline), t).map((f) => f.state.channels)); assert.ok(worst <= data, `${variant} ${name}: ${worst.toFixed(0)} rad/s² against the data's ${data.toFixed(0)}`); }

if (shard) process.exit(0);

// inertial hand-back: the frame after a move ends carries the offset it leaves, which then decays
const handing = character(PIPELINES.inertial), offsets = [], moving = [];
for (let k = 0; k < TAPES.mantle.duration / dt; k++) { handing.update(dt, { intent: TAPES.mantle.intent(k * dt), world: TAPES.mantle.world }); offsets.push(Math.max(...handing.save().inertia.offset.map(([v]) => Math.abs(v)))); moving.push(!!handing.inspect().move); }
const back = moving.findIndex((m, i) => i && moving[i - 1] && !m) + 1;
assert.ok(back > 1 && offsets[back] > 1e-3 && offsets[back + 60] < offsets[back] / 20, 'the hand-back offset decays');

// a move handed back to the gait at a run (its recovery cut short, the gait re-phased): no foot moves further a step
// than the gait's own feet do, by more than a few cm, at 60 and 175 steps a second
const { names } = model.skeleton, hips = names.indexOf('Hips'), feet = ['LeftToe', 'RightToe', 'LeftAnkle', 'RightAnkle'].map((n) => names.indexOf(n));
for (const rate of [60, 175]) {
  const frames = play(character(PIPELINES.inertial), { ...TAPES.mantle, intent: () => ({ velocity: [0, 3.5] }) }, rate), at = [0, 0, 0];
  const relative = frames.map(({ frame }) => { frame.root.delta.forEach((d, k) => (at[k] += d)); const j = worldPose(model.skeleton, frame.pose, at, frame.root.heading).joints; return feet.map((b) => j[b].map((v, k) => v - j[hips][k])); });
  const steps = relative.map((r, i) => (i ? Math.max(...r.map((p, f) => Math.hypot(...p.map((v, k) => v - relative[i - 1][f][k])))) : 0));
  const handed = frames.findIndex((f, i) => i && frames[i - 1].state.move && !f.state.move), most = (from, to) => Math.max(...steps.slice(from, to));
  const near = most(handed, handed + 0.3 * rate), own = most(handed + 0.5 * rate);
  assert.ok(handed > 0 && near <= own + 0.05, `at ${rate} Hz a foot moves ${(near * 100).toFixed(1)} cm a step after the hand-back against the gait's ${(own * 100).toFixed(1)}`);
}

// ballistic flight: with nothing held, the hips fall on gravity from where and as fast as they took off; airborne, they
// land where the lower foot meets the ground
const arcOf = (method, frame) => {
  const flying = methodFor({ stages: { flight: { method } } }, 'flight'), sky = flightState();
  [1, 1.02].forEach((y) => flying.arc(sky, { y, held: true, firm: true, moving: false, flying: false, floor: -1, dt }));
  return Array.from({ length: 30 }, () => 1.02 + flying.arc(sky, { y: 1.02, held: false, firm: false, moving: false, flying: false, floor: -1, dt, ...frame }));
};
assert.ok(Math.abs(arcOf('ballistic')[9] - (1.02 + 1.2 * 10 * dt - 9.81 * (10 * dt) ** 2 / 2)) < 1e-9, 'a ballistic arc');
assert.ok(Math.min(...arcOf('airborne', { floor: -0.05 })) >= 1.02 - 0.05 - 1e-9, 'an airborne arc lands on the ground');
assert.ok(arcOf('ballistic', { moving: true }).every((y) => Math.abs(y - 1.02) < 1e-3), 'nor in a move');

// motion warping: a mantle takes off as far from the face as its recording did
const warping = character(), gaps = [];
for (let k = 0, was = null; k < TAPES.mantle.duration / dt; k++) {
  warping.update(dt, { intent: TAPES.mantle.intent(k * dt), world: TAPES.mantle.world });
  const { move } = warping.save(), m = move && model.moves.find((x) => x.atom === move.atom);
  if (move?.ledge && was && was.t < m.lead && move.t >= m.lead) gaps.push([3.6 - warping.inspect().position[2], takeoffGap(model, m)]);
  was = move;
}
assert.ok(gaps.length === 1 && Math.abs(gaps[0][0] - gaps[0][1]) < 0.05, `take-off ${gaps[0]?.[0].toFixed(2)} m from the face against the recording's ${gaps[0]?.[1].toFixed(2)}`);
// landing on top: a climb whose recording sets its feet at the lip carries each onto the top, 10 cm past its face by its
// footfall and none before it lifts off, and stands on the top from its first footfall
const climb = model.moves.find((m) => m.kind === 'mantle' && m.rise > 2), climbed = marksOf(model, climb);
const landing = (setting) => methodFor({ stages: { warp: { method: 'warped', settings: { face: 'legs', landing: setting } } } }, 'warp');
const fit = { model, faceAt: (d) => [0, d, 0, 1], ahead: ([, z]) => z, speed: () => 2, depth: () => 2, phaseOf: () => 0, room: () => Infinity }, plan = (w) => ({ ...w.start(fit, climb, { ledge: { exact: 1, distance: 1, height: 2.1 }, speed: 2 }), approach: null, t: 0, base: 0 });
const carriedAt = (w, move, t) => w.step(fit, climb, Object.assign(move, { t }), dt);
const onTop = landing('top'), climbing = plan(onTop);
climbed.falls.forEach((f, k) => {
  assert.ok(f && f.z + carriedAt(onTop, climbing, f.t).feet[k] - climbed.clear >= 0.099, `foot ${k} lands ${(f.z - climbed.clear).toFixed(2)} m past the face as recorded, carried onto the top`);
  assert.equal(carriedAt(onTop, climbing, f.from).feet[k], 0, 'nor carried before it lifts off');
});
assert.ok(!carriedAt(onTop, climbing, climbed.land - dt).onTop && carriedAt(onTop, climbing, climbed.land).onTop, 'the top its floor from its first footfall');
assert.ok(!carriedAt(landing('recorded'), plan(landing('recorded')), climbed.land).feet, 'as recorded, no foot is carried');

// the closed-form leg: its ankle comes within 5 mm of any target within reach, bending the way it bends now
const legBody = new ModelBody(model.skeleton), bone = (n) => model.skeleton.names.indexOf(n), leg = ['RightHip', 'RightKnee', 'RightAnkle'].map(bone);
Object.assign(legBody, { position: [0, 0, 0], base: 0, heading: 0.4 });
for (let k = 0; k < 50; k++) {
  const x = Float64Array.from({ length: C }, (_, c) => (c >= 4 && c < C - 4 ? Math.sin(c * 7.1 + k) * 0.3 : c === 3 ? 0.9 : 0)), pose = legBody.fk(x, legBody.position);
  const target = pose.at[leg[2]].map((v, i) => v + Math.cos(k * 3.7 + i) * 0.08), reach = Math.hypot(...pose.at[leg[1]].map((v, i) => v - pose.at[leg[0]][i])) + Math.hypot(...pose.at[leg[2]].map((v, i) => v - pose.at[leg[1]][i]));
  if (Math.hypot(...target.map((v, i) => v - pose.at[leg[0]][i])) > 0.95 * reach) continue;
  twoBone(x, model.skeleton.meanQ, pose, leg, target, [Math.sin(0.4), 0, Math.cos(0.4)]);
  assert.ok(Math.hypot(...legBody.fk(x, legBody.position).at[leg[2]].map((v, i) => v - target[i])) < 0.005, 'the ankle on its target');
}

// foot locking: planted feet slide a fraction of what they do unlocked; a standing character says its feet are down at once
const slide = (pipeline, tape) => judge(recordCharacter(character(pipeline), model.skeleton, { start: { position: [0, 0, 0], heading: 0 }, frames: Array.from({ length: Math.round(tape.duration / dt) }, (_, i) => [dt, tape.intent(i * dt)]) }, tape.world), [{ id: 'slide' }]).slide.summary;
for (const [name, t] of Object.entries(TAPES)) { const loose = slide(PIPELINES.feet, t); slide(undefined, t).forEach((f, k) => assert.ok(f.down && f.p90 < loose[k].p90 / 2, `${name} ${f.foot} foot: ${f.p90} m/s locked against ${loose[k].p90}`)); }
for (const pipeline of Object.values(PIPELINES)) assert.ok(character(pipeline).update(dt, { intent: { velocity: [0, 0] }, world: { ground: () => 0 } }).events.some((e) => e.kind === 'footfall'), 'feet down from the first frame');

// layers: a reach brings the hand to its target and says so; a style moves only the bones it names
const standing = { duration: 2, world: { ground: () => 0 }, intent: () => ({ velocity: [0, 0] }) };
const still = play(createCharacter(model), standing).at(-1).state, wrist = model.skeleton.names.indexOf('RightWrist');
const target = still.joints[wrist].map((v, k) => v + [0.1, 0.15, 0.1][k]);
const reaching = play(createCharacter(model, { layers: [{ kind: 'reach', settings: { part: 'RightWrist', space: 'world', target } }] }), standing);
assert.ok(Math.hypot(...reaching.at(-1).state.joints[wrist].map((v, k) => v - target[k])) < 0.03, 'the hand reaches its target');
assert.ok(reaching.some((f) => f.frame.events.some((e) => e.kind === 'contact')), 'and says so');
const walking = { duration: 2, world: { ground: () => 0 }, intent: () => ({ velocity: [0, 1.4] }) }, style = [...model.styles.keys()][0];
// (crossfaded back from the start, so the gait's phase is the same whatever the spine does: an inertial hand-back picks
// the phase nearest the whole pose)
const crossfaded = PIPELINES.matched, plain = play(createCharacter(model, { pipeline: crossfaded }), walking).at(-1).state.channels;
const styled = play(createCharacter(model, { pipeline: crossfaded, layers: [{ kind: 'style', settings: { style }, bones: ['Chest', 'Chest2', 'Neck', 'Head'] }] }), walking).at(-1).state.channels;
const moved = (b) => [0, 1, 2].some((k) => Math.abs(styled[4 + 3 * model.skeleton.names.indexOf(b) + k] - plain[4 + 3 * model.skeleton.names.indexOf(b) + k]) > 1e-9);
assert.ok(moved('Chest') && !moved('RightKnee'), 'the style moves the spine, not the legs');
// modes: it goes on as another while its conditions hold and comes back, neither its pose nor its height jumping, and plays on from a save the same; set going in the air, it falls from there
{
  const modes = [{ name: 'Fast', model, setup: {}, when: [{ if: 'speed', is: 'above', value: 2 }], until: [{ if: 'speed', is: 'below', value: 1 }], enters: 0.4, leaves: 0.4 }], made = () => createCharacter(model, { modes }), world = { ground: () => 0 }, ask = (i) => ({ intent: { velocity: [0, i < 90 ? 3 : 0] }, world });
  // (set anew as it runs, as an edit does, whose modes name their Characters: it still goes on as them)
  { const c = made(); let f; c.configure({ modes: [{ ...modes[0], character: 'fast' }] }); for (let i = 0; i < 80; i++) f = c.update(1 / 60, ask(i)); c.configure({ modes: [{ ...modes[0], character: 'fast' }] }); assert.equal(f.root.mode, 'Fast', 'set anew, it still goes on as another'); }
  const played = (c, from, to) => Array.from({ length: to - from }, (_, i) => c.update(dt, ask(from + i))), all = played(made(), 0, 240), names = all.map((f) => f.root.mode), on = names.indexOf('Fast'), off = names.indexOf('', on);
  assert.ok(on > 0 && off > 90 && names.slice(off).every((n) => n === ''), 'over once it is fast, back once it is slow, and no more');
  const step = (i) => Math.max(...all[i].pose.map((v, k) => Math.abs(v - all[i - 1].pose[k]))), usual = Math.max(...all.map((_, i) => (i && Math.min(Math.abs(i - on), Math.abs(i - off)) > 20 ? step(i) : 0)));
  for (const i of [on, on + 1, off, off + 1]) assert.ok(step(i) < 1.5 * usual && Math.abs(all[i].root.delta[1]) < 0.03, `no jump at frame ${i}`);
  const first = made(), resumed = made(); played(first, 0, on + 5); resumed.load(JSON.parse(JSON.stringify(first.save())));
  played(resumed, on + 5, 200).forEach((f, i) => assert.ok(f.pose.every((v, k) => Math.abs(v - all[on + 5 + i].pose[k]) < 1e-5), `plays on from a save the same at ${i}`));
  const dropped = made(); dropped.enter({ at: [0, 4, 0], heading: 0, velocity: [0, 1, 0] }); const fell = played(dropped, 200, 212).reduce((y, f) => y + f.root.delta[1], 0); assert.ok(Math.abs(fell - (0.2 - 9.81 * 0.02)) < 0.05, `falls freely (${fell})`);
}
console.log(`runtime: all passed (joint acceleration within the data's ${data.toFixed(0)} rad/s²)`);
