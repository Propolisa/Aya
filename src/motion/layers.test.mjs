// node src/motion/layers.test.mjs: each pose-fix layer on known geometry (two-bone IK reaches exactly and stops at
// full stretch, FABRIK meets its target, look-at limits hold, spring bones settle at any frame rate, feet meet uneven
// ground, limbs clear of a wall), the presets, and the compiled program playing exactly what the interpreted stack plays
import { palmBasisOf } from './grips.js';
import assert from 'node:assert/strict';
import { fixtureModel } from './fixtures/model.mjs';
import { loadModel } from './model.js';
import { createCharacter } from './runtime.js';
import { TAPES, play } from './tapes.js';
import { layerKinds, methodFor } from './stages.js';
import { ModelBody, ROOT, rotationOf } from './body.js';
import { CONTACT_RANGES } from './model.js';
import { chainOf, boneOf } from './bones.js';
import { CANONICAL_RIGHT } from './handedness.js';
import { compileStack } from './compile.js';
import { Layer } from './stack.js';
import { PRESETS } from './presets.js';
import { Pose, inBone, rotate, toCharacter, angleOf, qconj, qmul, distance, twoBoneIk } from './kinematics.js';
import './layers.js';
import { levelWorld } from '../engines/babylon/index.js';
import { capsulesOf, scaleOf, endsOf } from '../checks/body.js';
import { Script } from '../scripts/script.js';
import { TEMPLATES } from '../scripts/templates.js';
import { syncScripts, scriptStatus } from '../scripts/run.js';
import { groupLayers } from './groups.js';
import { defineGraph, number, point, valueFor } from './interface.js';
import { keyPose, keysBody } from '../clips/formats.js';
import { ClipBody } from '../clips/clip.js';
import { compileClip } from '../clips/program.js';

const model = loadModel((await fixtureModel()).bytes), { skeleton } = model, DEG = Math.PI / 180, dt = 1 / 60;
const right = CANONICAL_RIGHT, bone = (ref) => boneOf(skeleton, ref);

// a standing pose from the runtime, and a frame over it as the runtime hands a pose layer one
const standing = { duration: 1, world: { ground: () => 0 }, intent: () => ({ velocity: [0, 0] }) };
const stood = play(createCharacter(model), standing).at(-1).state;
const body = Object.assign(new ModelBody(skeleton), { heading: stood.heading, position: [stood.position[0], 0, stood.position[2]], base: stood.joints[0][1] - stood.channels[3] });
const frameOf = (over = {}) => ({
  model, x: Float64Array.from(stood.channels), body, pose: new Pose(skeleton), weight: 1, held: [], marks: [], events: [], state: {}, dt,
  ground: () => 0, floor: 0, planted: [true, true], travel: [0, 0], asked: [0, 0], turnRate: 0, phase: 0, lift: () => {}, ...over,
});
const layerOf = (kind, settings = {}) => { const k = layerKinds.get(kind); return k.make(k.settings.parse(settings), model); };
const posed = (x) => new Pose(skeleton).update(x, body);
// a layer run `frames` times on fresh frames sharing its state, as the runtime runs it frame after frame
function settle(kind, settings, over = {}, frames = 120) {
  const run = layerOf(kind, settings), state = {}; let f;
  for (let i = 0; i < frames; i++) { f = frameOf({ ...over, state, ...(over.each?.(i) ?? {}) }); run(f); }
  return f;
}
const turnBetween = (a, b) => angleOf(qmul(new Float64Array(4), qconj(new Float64Array(4), a), b)) / DEG;

// ---- two-bone IK: a reachable target exactly, an unreachable one at full stretch on the line to it
const [shoulder, elbow, wrist] = chainOf(skeleton, 'right_arm'), at = posed(stood.channels).joint;
const reachable = Array.from(at[wrist], (v, k) => v + [0.08, 0.1, 0.12][k]);
let f = frameOf(); layerOf('two-bone-ik', { space: 'world', target: reachable })(f);
assert.ok(distance(posed(f.x).joint[wrist], reachable) < 1e-9, 'two-bone IK reaches a reachable target exactly');
const far = Array.from(at[shoulder], (v, k) => v + [0.4, 1.5, 1][k]);
f = frameOf(); layerOf('two-bone-ik', { space: 'world', target: far })(f);
const limb = posed(f.x).joint, stretch = distance(at[shoulder], at[elbow]) + distance(at[elbow], at[wrist]), out = limb[wrist].map((v, k) => v - limb[shoulder][k]), toward = far.map((v, k) => v - limb[shoulder][k]);
assert.ok(Math.abs(Math.hypot(...out) - stretch) < 1e-9, 'and stops at full stretch for an unreachable one');
assert.ok(Math.acos(Math.min(1, out.reduce((a, v, k) => a + v * toward[k], 0) / Math.hypot(...out) / Math.hypot(...toward))) < 1e-6, 'pointing at it');
f = frameOf({ weight: 0.5 }); layerOf('two-bone-ik', { space: 'world', target: reachable })(f);
assert.ok(distance(posed(f.x).joint[wrist], at[wrist].map((v, k) => (v + reachable[k]) / 2)) < 1e-9, 'half its weight reaches half way');

// ---- the plausibility stage: a projected two-bone IK leaves its end on its target and the pose no farther from the mean
const { solving } = methodFor({ stages: { plausibility: { method: 'projected', settings: { limit: 0.5, kinds: ['two-bone-ik'] } } } }, 'plausibility'), prior = () => model.covariance.at(stood.latent);
const free = frameOf({ prior }); layerOf('two-bone-ik', { space: 'world', target: reachable })(free);
f = frameOf({ prior }); solving(f, () => layerOf('two-bone-ik', { space: 'world', target: reachable })(f), 'two-bone-ik');
assert.ok(distance(posed(f.x).joint[wrist], reachable) < 0.0011, 'projected, two-bone IK still reaches its target');
assert.ok(prior().distance(f.x) < prior().distance(free.x), `and the pose more plausible: ${prior().distance(f.x).toFixed(3)} against ${prior().distance(free.x).toFixed(3)}`);

// ---- the balance stage: a centre hardly off moves the body hardly, though a hand held is far short of its target
f = frameOf({ prior }); const centre = body.centre(f.x), upright = Array.from(at[bone('head')]);
methodFor({ stages: { balance: { method: 'centre', settings: { corrects: 'beyond' } } } }, 'balance').keep({ body, x: f.x, wanted: [centre[0] + 0.0101, centre[1], centre[2]], held: [{ bone: wrist, target: far, weight: 1, reach: 3 }], prior: prior() });
assert.ok(distance(posed(f.x).joint[bone('head')], upright) < 0.002, 'the balance leaves reaching to the reach');

// ---- FABRIK: a chain's end meets a target within its tolerance, every bone keeping its length
const arm = [skeleton.parents[shoulder], shoulder, elbow, wrist], lengths = (j) => arm.slice(1).map((b, i) => distance(j[arm[i]], j[b]));
f = frameOf(); layerOf('chain-ik', { space: 'world', target: Array.from(at[wrist], (v, k) => v + [0.15, 0.2, 0.1][k]), tolerance: 0.001, iterations: 20 })(f);
const chained = posed(f.x).joint;
assert.ok(distance(chained[wrist], at[wrist].map((v, k) => v + [0.15, 0.2, 0.1][k])) <= 0.001, 'FABRIK meets its target');
lengths(chained).forEach((l, i) => assert.ok(Math.abs(l - lengths(at)[i]) < 1e-9, 'every bone keeps its length'));

// ---- look-at: the look follows a target within the limits, and never past them
const head = bone('head'), pointing = inBone(skeleton, head, [0, 0, 1]);
const lookOf = (x) => { const v = toCharacter(new Float64Array(3), rotate(new Float64Array(3), posed(x).turned[head], pointing), body.heading, right); return [Math.atan2(v[0], v[2]) / DEG, Math.atan2(v[1], Math.hypot(v[0], v[2])) / DEG]; };
const aside = [Math.sin(30 * DEG) * 3, at[head][1] - body.base, Math.cos(30 * DEG) * 3];
const eyeToward = toCharacter(new Float64Array(3), [0, 1, 2].map((k) => [body.position[0], body.base, body.position[2]][k] + rotate(new Float64Array(3), [Math.cos(body.heading / 2), 0, Math.sin(body.heading / 2), 0], [aside[0] * right, aside[1], aside[2]])[k] - at[head][k]), body.heading, right);
assert.ok(Math.abs(lookOf(settle('look-at', { target: aside }).x)[0] - Math.atan2(eyeToward[0], eyeToward[2]) / DEG) < 0.5, 'the head looks at a target 30 degrees aside');
for (const target of [[0, 1.6, -2], [-3, 1.6, 0.2], [0.5, 9, 1], [0.5, -9, 1]]) {
  const [yaw, pitch] = lookOf(settle('look-at', { target, yaw: 70, pitch: 40 }).x);
  assert.ok(Math.abs(yaw) <= 70.5 && Math.abs(pitch) <= 40.5, `look-at limits hold for a target at ${target}: ${yaw.toFixed(1)}, ${pitch.toFixed(1)}`);
}

// ---- spring bones: a stop swings the head, which settles; the same at any frame rate, and stable at a coarse one
function swing(rate, seconds = 2.5) {
  const run = layerOf('spring-bones'), state = {}, step = 1 / rate, angles = [], still = posed(stood.channels).turned[head];
  for (let i = 0; i * step < seconds; i++) {
    const t = i * step, z = 3 * Math.min(t, 1);
    const f = frameOf({ state, dt: step, body: Object.assign(Object.create(body), { position: [body.position[0], 0, body.position[2] + z] }) });
    run(f); angles.push([t, turnBetween(still, new Pose(skeleton).update(f.x, f.body).turned[head])]);
  }
  return { peak: Math.max(...angles.map(([, a]) => a)), end: angles.at(-1)[1] };
}
const swings = [30, 60, 240].map((rate) => swing(rate));
swings.forEach((s) => assert.ok(s.peak > 1 && s.peak <= 20 + 1e-6 && s.end < 0.05, `a stop swings the head ${s.peak.toFixed(2)} degrees, within its limit, then it settles to ${s.end.toFixed(3)}`));
assert.ok(Math.abs(swings[0].peak - swings[2].peak) < 0.2 * swings[2].peak, 'about the same at 30 as at 240 frames a second');
assert.ok(Number.isFinite(swing(4).end) && swing(4).end < 0.5, 'and stable at 4');

// ---- hands: loose at rest, closed at a run; working through water a flipper, its fingers shut together, flattest as its palm
// catches the water; loose again adrift, and air no matter
{
  const pool = { ground: () => -10, markup: () => [{ tags: ['water'], at: [0, 10, 0] }] }, dry = { ground: () => -10 }, bend = (hand) => turnedBy(hand.fingers.middle[0], hand.fingers.middle[2]), fan = (hand) => turnedBy(hand.fingers.index[0], hand.fingers.pinky[0]) * Math.sign(hand.fingers.pinky[0][0] - hand.fingers.index[0][0]);
  const turnedBy = (a, b) => Math.acos(Math.min(1, a.reduce((d, v, k) => d + v * b[k], 0))) / DEG;
  // (as the body goes at `velocity` for a second; `palm` the way the right palm faces as she stands)
  const bent = (world, velocity) => {
    const run = layerOf('hands'), state = {}, step = 1 / 60; let f;
    for (let i = 0; i <= 60; i++) { const by = velocity.map((v) => v * i * step); f = frameOf({ state, dt: step, world, body: Object.assign(Object.create(body), { base: body.base + by[1], position: [body.position[0] + by[0], body.position[1] + by[1], body.position[2] + by[2]] }) }); run(f); }
    return [bend(f.hands.Right), fan(f.hands.Right)];
  };
  const wrist = chainOf(skeleton, 'right_arm').at(-1), palm = Array.from(palmBasisOf(posed(stood.channels).turned[wrist], { palm: [0, -1, 0], fingers: [1, 0, 0] })[2]), along = (v) => palm.map((p) => p * v);
  const [[rest, spread], [running], [pulling, shut], [back, slipped], [adrift, open]] = [[dry, [0, 0, 0]], [dry, [0, 0, 5]], [pool, along(1.5)], [pool, along(-1.5)], [pool, along(0.05)]].map(([world, v]) => bent(world, v));
  const seen = `at rest ${rest.toFixed(0)}, running ${running.toFixed(0)}, pulling ${pulling.toFixed(0)}, coming back ${back.toFixed(0)} degrees`;
  assert.ok(running > 1.5 * rest && pulling < 0.5 * rest && back > 1.3 * pulling && back < rest, `a middle finger bends ${seen}`);
  assert.ok(spread > 5 && shut < 0 && slipped < 0 && open > 0.9 * spread, `fingers shut together as the hand works: ${[spread, shut, slipped, open].map((v) => v.toFixed(1))} degrees apart at rest, pulling, coming back, adrift`);
  assert.ok(Math.abs(adrift - rest) < 1 && Math.abs(bent(dry, along(1))[0] - rest) < 1, 'adrift as at rest, and air no matter');
}

// ---- foot placement and slope warping: one foot on a step, or across a slope, both rest on their own ground as on flat
// ground
const [rightLeg, leftLeg] = ['right_leg', 'left_leg'].map((c) => chainOf(skeleton, c).at(-1)), side = stood.joints[rightLeg][0] > stood.joints[leftLeg][0] ? 1 : -1;
const standOn = (ground) => ({ duration: 2, world: { ground }, intent: () => ({ velocity: [0, 0] }) });
const feetOver = (layers, tape) => { const { joints } = play(createCharacter(model, { layers }), tape).at(-1).state; return [rightLeg, leftLeg].map((b) => joints[b][1] - tape.world.ground(joints[b][0], joints[b][2])); };
// (how far apart the feet stand over their own ground: the ground stage rests the lower one, the stance holds the other)
const off = ([a, b]) => Math.abs(a - b), flat = off([rightLeg, leftLeg].map((b) => stood.joints[b][1]));
for (const [kind, ground] of [['foot-placement', (x) => (Math.sign(x - stood.position[0]) === side ? 0.08 : 0)], ['slope-warp', (x) => 0.3 * (x - stood.position[0]) * side]]) {
  const loose = feetOver([], standOn(ground)), placed = feetOver([{ kind }], standOn(ground));
  assert.ok(off(loose) > 0.05, `${kind}: uneven ground leaves a foot in the air without it (${loose.map((v) => v.toFixed(3))})`);
  assert.ok(off(placed) <= flat + 0.01, `${kind} rests both feet on their own ground as on flat ground (${placed.map((v) => v.toFixed(3))})`);
}
// a foot in the air keeps no floor more than a step from the body's: run off a cliff, it falls with the body
{
  const falls = [{ at: [0, 0], t: 0.3 }, { at: [0, 0], t: 0.3 }], at = (floor) => ({ floor, ground: () => floor, planted: [false, false], footfalls: falls }), over = settle('foot-placement', { floor: 'treads' }, { each: (i) => at(i < 60 ? 0 : -3) }, 70), flat = settle('foot-placement', { floor: 'treads' }, { each: () => at(-3) }, 70);
  for (const foot of ['right_foot', 'left_foot'].map((c) => chainOf(skeleton, c).at(-1))) assert.ok(Math.abs(over.pose.joint[foot][1] - flat.pose.joint[foot][1]) < 0.02, `foot ${foot} where it falls, not at the cliff`);
}
f = settle('foot-placement', {}, {}, 5);
assert.deepEqual(Array.from(f.x), Array.from(stood.channels), 'on flat ground it changes nothing');

// ---- limbs clear: a hand in a wall beside it turns out of it, its shoulder kept; a held hand stays where it is held
{
  const hand = capsulesOf(skeleton).find((c) => c.side === 'right' && c.kind === 'hand'), size = scaleOf(skeleton, at), w = at[wrist];
  const wall = await levelWorld({ boxes: [{ name: 'wall', x: w[0] + right * 0.47, z: w[2], width: 1, depth: 1, height: w[1] + 0.1 }] });
  const depthIn = (x) => wall.overlap(...endsOf(hand, posed(x).joint, size), hand.radius * size)?.depth ?? 0;
  assert.ok(depthIn(stood.channels) > 0.05, `the hand starts in the wall (${depthIn(stood.channels).toFixed(3)} m)`);
  const cleared = settle('limbs-clear', {}, { world: wall, things: {} }, 3);
  assert.ok(depthIn(cleared.x) < 0.01 && distance(posed(cleared.x).joint[shoulder], at[shoulder]) < 1e-9, `limbs-clear turns it out (${depthIn(cleared.x).toFixed(3)} m), the shoulder kept`);
  const held = settle('limbs-clear', {}, { world: wall, things: {}, held: [{ bone: wrist }] }, 3);
  assert.ok(distance(posed(held.x).joint[wrist], w) < 1e-6, 'a held hand stays where it is held');
  wall.dispose();
}

// ---- stride warping: each foot's reach ahead of or behind the hips along the travel scaled
const walk = play(createCharacter(model), { duration: 2, world: { ground: () => 0 }, intent: () => ({ velocity: [0, 1.4] }) }).at(-1).state;
const walkFrame = (over) => frameOf({ x: Float64Array.from(walk.channels), body: Object.assign(Object.create(body), { heading: walk.heading, position: [walk.position[0], 0, walk.position[2]], base: walk.joints[0][1] - walk.channels[3] }), travel: [0, 1.4], ...over });
const strideRun = layerOf('stride-warp', { scale: 1.25, match: false, halflife: 1e-3 }), strided = walkFrame({});
strideRun(strided);
const reachOf = (x, b) => { const j = new Pose(skeleton).update(x, strided.body).joint; return j[b][2] - j[0][2]; };
const plainReach = [rightLeg, leftLeg].map((b) => reachOf(walk.channels, b)), warpedReach = [rightLeg, leftLeg].map((b) => reachOf(strided.x, b));
assert.ok(Math.abs((warpedReach[0] - warpedReach[1]) / (plainReach[0] - plainReach[1]) - 1.25) < 0.03, `stride warping scales the stride (${((warpedReach[0] - warpedReach[1]) / (plainReach[0] - plainReach[1])).toFixed(3)})`);

// ---- orientation warping: a sideways travel turns the hips by the most allowed, the chest keeps facing
const yawOf = (q) => { const v = rotate(new Float64Array(3), q, [0, 0, 1]); return Math.atan2(v[0], v[2]) / DEG; };
const before = posed(stood.channels);
const warpFrame = settle('orientation-warp', { most: 60, least: 0.1 }, { travel: [Math.cos(body.heading) * 2, -Math.sin(body.heading) * 2] }, 200);
const after = posed(warpFrame.x), chest = chainOf(skeleton, 'spine').at(-1);
assert.ok(Math.abs(Math.abs(yawOf(after.turned[0]) - yawOf(before.turned[0])) - 60) < 0.5, 'orientation warping turns the hips by its most');
assert.ok(Math.abs(yawOf(after.turned[chest]) - yawOf(before.turned[chest])) < 0.5, 'and the chest keeps facing');

// ---- lean: into a turn by the angle that balances it, within its most
const leanBy = (over) => turnBetween(before.turned[chest], posed(settle('lean', { turn: 1, accel: 0, most: 30, over }, { travel: [Math.sin(body.heading) * 3, Math.cos(body.heading) * 3], turnRate: 1 }, 200).x).turned[chest]);
const tilt = leanBy('all'), topUp = leanBy('data');
assert.ok(Math.abs(tilt - Math.atan(3 / 9.81) / DEG) < 0.5, `a lean into the turn (${tilt.toFixed(2)} degrees)`);
// (over the data, only what the pose does not lean already)
assert.ok(topUp > 0 && topUp < tilt, `a top-up lean over the pose's own (${topUp.toFixed(2)} of ${tilt.toFixed(2)} degrees)`);
assert.ok(turnBetween(before.turned[chest], posed(settle('lean', { turn: 1, accel: 0, most: 5 }, { travel: [0, 3], turnRate: 1 }, 200).x).turned[chest]) < 5.01, 'within its most');

// ---- a pose by hand: added to the motion, weighted by group, its curve looped without a seam
const localOf = (x, b) => posed(x).turned[b].slice();
f = frameOf(); layerOf('pose', { bones: { head: [20, 0, 0] } })(f);
assert.ok(Math.abs(turnBetween(localOf(stood.channels, head), localOf(f.x, head)) - 20) < 1e-6, 'a pose turns the head 20 degrees');
f = frameOf(); layerOf('pose', { bones: { head: [20, 0, 0] }, groups: { head: 0.5 } })(f);
assert.ok(Math.abs(turnBetween(localOf(stood.channels, head), localOf(f.x, head)) - 10) < 1e-6, 'its head group at half weight turns it half');
const curveAt = (t) => { const run = layerOf('pose', { curves: { head: [[5, 0, 0], [10, 0, 0], [4, 0, 0]] }, period: 1 }), state = { t: t - dt }, g = frameOf({ state }); run(g); return turnBetween(localOf(stood.channels, head), localOf(g.x, head)); };
assert.ok(Math.abs(curveAt(0) - 19) < 1e-6 && Math.abs(curveAt(1) - 1) < 1e-6, 'a curve is its DCT terms summed at its start, alternating at its end');
assert.ok(Math.abs(curveAt(1 - 1e-4) - curveAt(1 + 1e-4)) < 1e-3, 'and loops back without a seam');

// ---- copy and transform a bone
f = frameOf(); layerOf('copy-bone', { from: 'spine', to: 'head', space: 'world' })(f);
assert.ok(turnBetween(posed(f.x).turned[chest], posed(f.x).turned[head]) < 1e-6, 'copy bone: the head turned as the chest is');
f = frameOf(); layerOf('transform-bone', { bone: 'head', rotation: [0, 30, 0] })(f);
assert.ok(Math.abs(turnBetween(localOf(stood.channels, head), localOf(f.x, head)) - 30) < 1e-6, 'transform bone: the head turned 30 degrees');
// (mirror: the left arm raised by a pose ends up as the right arm raised, each joint reflected across the body's middle)
{
  const raised = frameOf(); layerOf('pose', { bones: { left_arm: [0, 0, 60] } })(raised);
  f = frameOf({ x: Float64Array.from(raised.x) }); layerOf('mirror')(f);
  const sideways = (x) => posed(x).joint.map((j) => toCharacter(new Float64Array(3), j.map((v, k) => v - posed(x).joint[0][k]), body.heading, right));
  const [was, now] = [sideways(raised.x), sideways(f.x)], partner = skeleton.names.map((n) => skeleton.names.indexOf(n.replace(/^(Left|Right)/, (s) => (s === 'Left' ? 'Right' : 'Left')))), off = Math.max(...now.map((j, b) => distance(j, [-was[partner[b]][0], was[partner[b]][1], was[partner[b]][2]])));
  assert.ok(off < 1e-6, "mirror: each joint is its partner's reflected");
  const back = frameOf({ x: Float64Array.from(f.x) }); layerOf('mirror')(back);
  assert.ok(Math.max(...back.x.map((v, c) => Math.abs(v - raised.x[c]))) < 1e-9, 'and mirrored twice it is as it was');
}

// ---- the presets: plain layer.add inputs whose stacks play the named tapes
for (const [id, preset] of Object.entries(PRESETS)) {
  const layers = preset.layers.map((l) => ({ ...l, settings: l.settings ?? {} }));
  for (const name of ['start-run-stop', 'slope']) assert.ok(play(createCharacter(model, { layers }), TAPES[name]).every((p) => Array.from(p.frame.pose).every(Number.isFinite)), `${id} plays ${name}`);
}

// ---- the compiler: what can never apply is left out, and the program plays exactly what the interpreted stack plays
const masked = { bones: ['Chest4', 'RightShoulder', 'RightElbow', 'RightWrist', 'RightCollar'] };
const STACKS = {
  solved: [{ kind: 'reach', settings: { part: 'RightWrist' }, ...masked }, { kind: 'balance' }, { kind: 'push-out', weight: 0 }],
  ruled: [{ kind: 'reach', name: 'Grab', rule: 'ledge', settings: { space: 'found', timing: 'grab' } }, { kind: 'lean' }],
  fixes: [
    { kind: 'foot-placement' }, { kind: 'look-at', settings: { target: [1, 1.6, 2] } }, { kind: 'two-bone-ik', ...masked }, { kind: 'chain-ik', enabled: false },
    { kind: 'stride-warp' }, { kind: 'orientation-warp', settings: { source: 'asked' } }, { kind: 'slope-warp' }, { kind: 'spring-bones' },
    { kind: 'pose', settings: { bones: { head: [10, 0, 0] } }, blend: { time: 0.5, curve: 'smooth' } }, { kind: 'lean' }, { kind: 'copy-bone', weight: 0.3 }, { kind: 'transform-bone', settings: { rotation: [0, 10, 0] } },
  ],
};
const named = (layers) => layers.map((l, i) => ({ name: `${l.kind}.${i}`, ...l }));
// (node <test> k/n runs the k-th of n shards of its slowest loop, and the rest of it only as shard 0)
const [shard, shards] = (process.argv[2] ?? '0/1').split('/').map(Number), mine = (list) => list.filter((_, i) => i % shards === shard);
assert.equal(compileStack(model, named(STACKS.solved)).ops.length, 2, 'a layer of no weight is left out');
assert.equal(compileStack(model, named(STACKS.fixes)).ops.length, 11, 'and a disabled one');
const TAPED = { ruled: { mantle: TAPES.mantle } };
const runs = Object.entries(STACKS).flatMap(([stack, layers]) => Object.entries(TAPED[stack] ?? TAPES).map(([name, tape]) => [stack, layers, name, tape]));
for (const [stack, layers, name, tape] of mine(runs)) {
  const interpreted = play(createCharacter(model, { layers: named(layers), interpret: true }), tape), compiled = play(createCharacter(model, { layers: named(layers) }), tape);
  compiled.forEach((c, i) => {
    assert.deepStrictEqual(Array.from(c.frame.pose), Array.from(interpreted[i].frame.pose), `${stack} ${name}: the same pose at frame ${i}`);
    assert.deepStrictEqual(c.frame.root, interpreted[i].frame.root); assert.deepStrictEqual(c.frame.events, interpreted[i].frame.events);
  });
}
if (shard) process.exit(0);
// (a script layer runs in the program as it runs interpreted)
syncScripts({ bend: Script.schema.parse({ id: 'bend', name: 'bend', contract: 'layer', ...TEMPLATES.layer }) });
assert.ok(scriptStatus('bend').ok, 'the layer script loads');
for (const name of ['start-run-stop', 'turn']) {
  const layers = [{ kind: 'bend', name: 'Bend', settings: { bend: 0.6 } }, { kind: 'lean', name: 'Lean' }];
  const interpreted = play(createCharacter(model, { layers, interpret: true }), TAPES[name]), compiled = play(createCharacter(model, { layers }), TAPES[name]);
  compiled.forEach((c, i) => assert.deepStrictEqual(Array.from(c.frame.pose), Array.from(interpreted[i].frame.pose), `a script layer on ${name}: the same pose at frame ${i}`));
  const unbent = play(createCharacter(model, { layers: layers.slice(1) }), TAPES[name]).at(-1).frame.pose;
  assert.ok(compiled.at(-1).frame.pose.some((v, k) => Math.abs(v - unbent[k]) > 1e-3), 'and it bends the pose');
}
// (recompiled on an edit: a disabled layer blends out over its blend time, its state kept)
const edited = createCharacter(model, { layers: named(STACKS.fixes.slice(8, 9)) }), walking = TAPES['start-run-stop'];
for (let i = 0; i < 60; i++) edited.update(dt, { intent: walking.intent(i * dt), world: walking.world });
edited.configure({ layers: named(STACKS.fixes.slice(8, 9)).map((l) => ({ ...l, enabled: false })) });
const fading = [];
for (let i = 60; i < 120; i++) { edited.update(dt, { intent: walking.intent(i * dt), world: walking.world }); fading.push(edited.save().layers[0]); }
assert.ok(fading[0] > 0.9 && fading.at(-1) === 0 && fading.every((v, i) => !i || v <= fading[i - 1]), 'an edit that disables a layer blends it out');
// (Reset State: a spring asked through the view starts afresh and counts it; steady play counts none)
{
  const springy = createCharacter(model, { layers: [{ kind: 'spring-bones', name: 'Spring' }] }), step = (i, view) => springy.update(dt, { intent: { ...walking.intent(i * dt), ...(view && { view }) }, world: walking.world });
  for (let i = 0; i < 60; i++) step(i);
  assert.deepStrictEqual(springy.inspect().resets, { '/Spring': 0 }, 'steady play resets nothing');
  step(60, { isolate: [], viewer: null, see: [], reset: ['/Spring'] });
  assert.equal(springy.inspect().resets['/Spring'], 1, 'a reset asked is counted');
  assert.ok(springy.save().memory[0].offsets.every((o) => o[0] === 0 && o[1] === 0), 'and the spring starts at rest');
}
// two-bone IK eased in by weight: none leaves the arm as it is, and the hand moves on smoothly as the weight grows
{
  const reached = (w) => { const x = Float64Array.from(stood.channels), p = posed(x); twoBoneIk(p, x, shoulder, elbow, wrist, [p.joint[wrist][0], p.joint[wrist][1] + 0.4, p.joint[wrist][2] - 0.2], null, 0, w); return [...p.joint[wrist]]; };
  const hands = Array.from({ length: 21 }, (_, i) => reached(i / 20)), still = at[wrist];
  assert.ok(distance(hands[0], still) < 1e-9, 'weight 0 leaves the arm as it was');
  assert.ok(hands.slice(1).every((h, i) => distance(h, hands[i]) < 0.05), `the hand never jumps as the weight grows (${Math.max(...hands.slice(1).map((h, i) => distance(h, hands[i]))).toFixed(3)} m a step)`);
}

// Latent Synthesis muted: the joints at the mean pose (channels 0), the root as synthesis gives it
{
  const synth = (muted) => {
    const m = methodFor({ stages: { synthesis: { method: 'smooth', settings: {}, muted } } }, 'synthesis'), out = { coeffs: new Float64Array(model.cycles.stride), ranges: new Float64Array(CONTACT_RANGES) };
    m.blend(model, model.cycles.points.slice(0, model.dims), out);
    return m.evaluate(model, out.coeffs, 1.3, new Float64Array(model.channels));
  };
  const [on, off] = [synth(false), synth(true)], joints = (ch) => [...ch.slice(rotationOf(0), rotationOf(skeleton.names.length))];
  assert.ok(joints(off).every((v) => v === 0) && joints(on).some((v) => v !== 0), 'muted, every joint rests at the mean pose');
  assert.deepEqual(Object.values(ROOT).map((c) => off[c]), Object.values(ROOT).map((c) => on[c]), 'and the root travels and stands as synthesis gives it');
}
// muted on a running Character, synthesis swaps in place (no reload): its joints go to the mean pose as it plays on
{
  const c = createCharacter(model), walking = { duration: 1, world: { ground: () => 0 }, intent: () => ({ velocity: [0, 1.2] }) };
  // (the arms and head, which no layer here moves: the legs are the ground layer's)
  const upper = ['RightShoulder', 'RightElbow', 'LeftShoulder', 'LeftElbow', 'Neck', 'Head'].map((n) => skeleton.names.indexOf(n)).filter((b) => b >= 0);
  const turns = () => { const ch = c.inspect().channels; return Math.max(...upper.flatMap((b) => [0, 1, 2].map((k) => Math.abs(ch[rotationOf(b) + k])))); };
  play(c, walking); const live = turns();
  c.configure({ pipeline: { stages: { synthesis: { method: 'smooth', settings: {}, muted: true } } } }); play(c, walking);
  assert.ok(live > 0.05 && turns() < 1e-6, `muting synthesis on a running Character takes effect without a reload (${live.toFixed(2)} to ${turns().toFixed(2)} rad)`);
}

// Graphs as functions: a Group's and a Clip's inputs are the scope their nodes read; a Clip's time map follows one
{
  const look = Layer.parse({ kind: 'look-at', name: 'Look', settings: { chains: ['head'], space: 'input', input: 'at', target: [0, 0, 0], halflife: 0.001 } });
  const group = { at: { layers: [look], inputs: defineGraph({ inputs: { at: point() } }).inputs } };
  const facingOf = (bindings, inputs = {}) => {
    const stack = compileStack(model, groupLayers([{ kind: 'group', name: 'G', weight: 1, enabled: true, mask: {}, settings: { group: 'at', inputs: bindings } }], { groups: group }));
    const x = Float64Array.from(stood.channels), memory = stack.ops.map(() => ({}));
    for (let i = 0; i < 30; i++) stack.pose(x, stack.start(), memory, frameOf({ x, inputs }));
    const p = posed(x), ahead = rotate(new Float64Array(3), p.turned[bone('Head')], inBone(skeleton, bone('Head'), [0, 0, 1]));
    return Math.atan2(...toCharacter(new Float64Array(3), ahead, body.heading, right).filter((_, k) => k !== 1)) / DEG;
  };
  const side = facingOf({ at: { value: [3, 1.6, 2] } }), wired = facingOf({ at: { input: 'look' } }, { look: [body.position[0], 1.6, body.position[2] + 3] });
  assert.ok(side > 30 && Math.abs(wired) < 15, `a group's look-at aims at its input's bound value (${side.toFixed(0)} deg) or the value wired to it (${wired.toFixed(0)} deg)`);
  const use = (id, inputs = {}) => ({ kind: 'group', name: id, weight: 0.5, enabled: true, mask: {}, settings: { group: id, inputs } });
  const nested = { ...group, outer: { layers: [use('at', { at: { input: 'there' } })], inputs: defineGraph({ inputs: { there: point() } }).inputs }, loop: { layers: [look, use('loop')] } };
  const inner = groupLayers([use('outer', { there: { value: [3, 1.6, 2] } })], { groups: nested });
  assert.deepEqual(inner.map((l) => [l.name, l.weight, l.calls.length]), [['outer/at/Look', 0.25, 2]], 'a group within a group plays its layers, weighted by both, called within both');
  assert.deepEqual(groupLayers([use('loop')], { groups: nested }).map((l) => l.name), ['loop/Look'], 'a group that plays itself plays nothing where it would loop');
  const aim = { name: 'Aim', kind: 'smooth', weight: 1, enabled: true, mask: {}, settings: { inputs: { value: { input: 'View.dir' } } } };
  const wiredIn = { aiming: { layers: [aim, { ...look, settings: { ...look.settings, input: 'Aim.value' } }] }, outer: { layers: [use('aiming')] } };
  assert.deepEqual(groupLayers([use('outer')], { groups: wiredIn }).map((l) => l.settings.input ?? l.settings.inputs.value.input), ['View.dir', 'outer/aiming/Aim.value'],
    "a group's wires to its own layers follow them in, its wires to the stack's stay");
  assert.equal(valueFor(number({ min: 0, max: 1 }), 3), 1, 'a number out of its range is clamped');

  const keyed = keyPose(keyPose(keysBody(['Head']), 0, { Head: [1, 0, 0, 0] }), 2, { Head: [Math.cos(0.4), 0, Math.sin(0.4), 0] });
  const clip = ClipBody.parse({ data: { body: keyed }, ...defineGraph({ inputs: { draw: number({ min: 0, max: 1 }) } }), time: { input: 'draw', span: [0, 1], halflife: 0 } });
  const run = layerOf('clip', { clip: 'charge', inputs: { draw: { input: 'pull' } } }), clips = new Map([['charge', compileClip(clip, () => null)]]), state = {}, times = [];
  for (const pull of [0, 0.5, 0.5, 1, 0.5, 0.5]) { for (let i = 0; i < 6; i++) run(frameOf({ clips, state, inputs: { pull } })); times.push(state.t); }
  assert.deepEqual(times.slice(1, 4).map((t) => +t.toFixed(2)), [0.5, 0.5, 1], `a charge's time follows its input as it rises and holds (${times.map((t) => t.toFixed(2))})`);
  assert.ok(times[4] > 1 && times[5] > times[4], 'and plays on from the end of the span once the input falls');
}

// ---- built-in nodes wired as a thrower: the view ray's hit aimed at, a charge drawn while the action is held, a throw
// on its release landing where the ray hit, the Character turned toward it
{
  const wall = 20, world = { ground: () => 0, ray: (from, dir, far) => { const t = (wall - from[2]) / dir[2]; return dir[2] > 0 && t <= far ? { at: from.map((v, k) => v + dir[k] * t), normal: [0, 0, -1], tags: ['target'] } : null; } };
  const node = (kind, name, inputs = {}) => ({ ...Layer.parse({ kind, name, settings: { inputs } }), bones: skeleton.names });
  const wired = (input) => ({ input });
  const layers = [
    node('action', 'Fire', { action: { value: 'fire' }, prompt: { value: 'Draw' } }), node('view-ray', 'View'),
    node('raycast', 'Aim', { from: wired('View.from'), dir: wired('View.dir') }),
    node('charge', 'Draw', { pull: wired('Fire.value') }),
    node('ballistic', 'Arc', { from: { value: [0, 1.5, 0], space: 'world' }, target: wired('Aim.at'), power: wired('Draw.power') }),
    node('projectiles', 'Arrows', { fire: wired('Draw.released'), from: { value: [0, 1.5, 0], space: 'world' }, velocity: wired('Arc.velocity') }),
    node('face-toward', 'Face', { target: wired('Aim.at'), on: wired('Draw.raised'), slack: { value: 10 } }),
  ];
  const camera = { from: [0, 1.7, -2], dir: [0.4, 0.05, 1].map((v, _, a) => v / Math.hypot(...a)) };
  const frames = play(createCharacter(model, { layers }), { duration: 4, world, intent: (t) => ({ velocity: [0, 0], camera, ...(t < 1.2 && { actions: { fire: 1 } }) }) });
  const aimed = frames[30].frame, landed = frames.at(-1).frame.props, arc = frames[60].state;
  assert.equal(aimed.prompts.fire, 'Draw', 'an action with a prompt is offered');
  assert.equal(landed.length, 1, 'one throw on the release');
  const hit = world.ray(camera.from, camera.dir, 80).at, [w, x, y, z] = landed[0].rotation, along = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)];
  const tip = landed[0].at.map((v, k) => v + along[k] * 0.375);
  assert.ok(Math.hypot(...tip.map((v, k) => v - hit[k])) < 0.1, `a full charge lands where the view ray hit (${tip.map((v) => v.toFixed(2))} vs ${hit.map((v) => v.toFixed(2))})`);
  assert.ok(Math.abs(Math.sin(frames[70].state.heading)) > 0.05 && arc, 'the Character turns toward the aim past its slack');
}

console.log('layers: all passed');
