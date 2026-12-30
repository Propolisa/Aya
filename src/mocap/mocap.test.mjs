// node src/mocap/mocap.test.mjs: a person's landmarks made from known directions come out as those directions on the
// character (arm up beside the head, forearm bent ahead) on the same side, a palm facing ahead read as ahead,
// and the One Euro filter steadying noise without lagging a held value
import assert from 'node:assert/strict';
import { fixtureModel } from '../motion/fixtures/model.mjs';
import { loadModel } from '../motion/model.js';
import { createCharacter } from '../motion/runtime.js';
import { play } from '../motion/tapes.js';
import { layerKinds } from '../motion/stages.js';
import { ModelBody } from '../motion/body.js';
import { CANONICAL_RIGHT } from '../motion/handedness.js';
import { Pose, toCharacter, rotate } from '../motion/kinematics.js';
import { PRESETS, drivenOf, scaleOf, weightsOf, withScale } from './match.js';
import { follow } from './contacts.js';
import '../motion/layers.js';
import { readFileSync } from 'node:fs';
import { readBvh, skeletonOf, worldPose } from '../corpus/analysis.js';
import { framesOf } from './take.js';
import { feed, publish } from './feed.js';
import { POSE, POSE_FACE, OneEuro, anatomical, handWay, unit, sub, dot, torsoOf, inBasis, fingerWays, touching } from './solve.js';

const model = loadModel((await fixtureModel()).bytes), { skeleton } = model, right = CANONICAL_RIGHT, dt = 1 / 60;
const stood = play(createCharacter(model), { duration: 1, world: { ground: () => 0 }, intent: () => ({ velocity: [0, 0] }) }).at(-1).state;
const body = Object.assign(new ModelBody(skeleton), { heading: stood.heading, position: [stood.position[0], 0, stood.position[2]], base: stood.joints[0][1] - stood.channels[3] });

// a person facing the camera, as points in their own frame (right, up, ahead, m), and as the Pose Landmarker gives them
const person = { RightShoulder: [0.18, 1.45, 0], LeftShoulder: [-0.18, 1.45, 0], RightHip: [0.1, 0.95, 0], LeftHip: [-0.1, 0.95, 0], Nose: [0, 1.65, 0.1], RightEar: [0.07, 1.65, 0], LeftEar: [-0.07, 1.65, 0],
  RightEye: [0.032, 1.68, 0.08], LeftEye: [-0.032, 1.68, 0.08], MouthRight: [0.025, 1.6, 0.08], MouthLeft: [-0.025, 1.6, 0.08],
  LeftElbow: [-0.2, 1.17, 0], LeftWrist: [-0.2, 0.92, 0], RightKnee: [0.1, 0.5, 0.02], LeftKnee: [-0.1, 0.5, 0.02], RightAnkle: [0.1, 0.08, 0], LeftAnkle: [-0.1, 0.08, 0], RightToe: [0.1, 0, 0.15], LeftToe: [-0.1, 0, 0.15],
  // (the right arm up beside the head, the forearm ahead: a wave's start)
  RightElbow: [0.2, 1.73, 0], RightWrist: [0.2, 1.73, 0.27] };
for (const s of ['Right', 'Left']) { const w = person[`${s}Wrist`]; person[`${s}Index`] = [w[0], w[1], w[2] + 0.08]; person[`${s}Pinky`] = [w[0] + (s === 'Right' ? 0.03 : -0.03), w[1] - 0.02, w[2] + 0.07]; }
const camera = ([r, u, a]) => [-r, -u, -a];
const world = Array.from({ length: 33 }, () => [0, 0, 0]), image = Array.from({ length: 33 }, () => [0.5, 0.5, 0]);
for (const [name, i] of Object.entries(POSE)) { world[i] = camera(person[name]); image[i] = [0.5 - person[name][0] / 4, 1 - person[name][1] / 2, 0]; }
const sample = { time: 0, captured: 0, inference: 0, body: { world, image, seen: world.map(() => 1) }, hands: [] };

// ---- the points in the person's own frame, each on its own side
assert.deepEqual(anatomical(sample).body.RightWrist, person.RightWrist);

// ---- the layer turns the character's right arm to the person's
// the layer run frame after frame on the standing pose (`lost(i)`: the right forearm's landmarks unseen on frame i), the
// pose it leaves on each frame
function played(settings, frames = 90, lost = () => false) {
  const k = layerKinds.get('mocap'), run = k.make(k.settings.parse(settings), model), state = {}, poses = [];
  for (let i = 0; i < frames; i++) {
    const seen = world.map((_, j) => (lost(i) && [POSE.RightWrist, POSE.RightIndex, POSE.RightPinky].includes(j) ? 0 : 1)), x = Float64Array.from(stood.channels);
    publish({ ...sample, body: { ...sample.body, seen }, time: i * dt, captured: i * dt * 1000 }); run({ model, x, body, pose: new Pose(skeleton), weight: 1, state, dt, marks: [] });
    poses.push(new Pose(skeleton).update(x, body));
  }
  return poses;
}
const settled = (settings) => played(settings).at(-1);
// (a bone's direction in its torso's frame, the character's or the person's: the layer keeps the arms to the torso)
const inCharacter = (pose, name) => [...toCharacter(new Float64Array(3), pose.joint[skeleton.names.indexOf(name)], body.heading, right)];
const torsoFrame = (at) => torsoOf(Object.fromEntries(['LeftShoulder', 'RightShoulder', 'LeftHip', 'RightHip'].map((n) => [n, at(n)])));
const bone = (pose, a, b) => { const at = (n) => inCharacter(pose, n); return inBasis(unit(sub(at(b), at(a))), torsoFrame(at)); };
const want = (a, b, p = person) => inBasis(unit(sub(p[b], p[a])), torsoFrame((n) => p[n]));
const angle = (u, v) => Math.acos(Math.min(1, dot(u, v))) * 180 / Math.PI;
let pose = settled({});
assert.ok(angle(bone(pose, 'RightShoulder', 'RightElbow'), want('RightShoulder', 'RightElbow')) < 2, `upper arm up: ${angle(bone(pose, 'RightShoulder', 'RightElbow'), want('RightShoulder', 'RightElbow')).toFixed(1)} degrees off`);
assert.ok(angle(bone(pose, 'RightElbow', 'RightWrist'), want('RightElbow', 'RightWrist')) < 2, `forearm ahead: ${angle(bone(pose, 'RightElbow', 'RightWrist'), want('RightElbow', 'RightWrist')).toFixed(1)} degrees off`);
// ---- a forearm the camera loses: held where it was last seen, or eased back to the motion's, never jumping
const forearm = (pose) => bone(pose, 'RightElbow', 'RightWrist'), standing = new Pose(skeleton).update(Float64Array.from(stood.channels), body);
const bend = (pose) => angle(bone(pose, 'RightShoulder', 'RightElbow'), forearm(pose));
const lostAt = (i) => i >= 60;
for (const unseen of ['hold', 'runtime']) {
  const poses = played({ unseen }, 120, lostAt), steps = poses.slice(1).map((p, i) => angle(forearm(p), forearm(poses[i])));
  assert.ok(Math.max(...steps) < 15, `${unseen}: the forearm never jumps when lost (${Math.max(...steps).toFixed(1)} degrees a frame at most)`);
  const end = forearm(poses.at(-1));
  if (unseen === 'hold') assert.ok(angle(end, want('RightElbow', 'RightWrist')) < 2, 'hold keeps the forearm where it was last seen');
  else assert.ok(Math.abs(bend(poses.at(-1)) - bend(standing)) < 2, `runtime eases the elbow back to the motion's bend (${bend(poses.at(-1)).toFixed(1)} against ${bend(standing).toFixed(1)} degrees)`);
}
feed.sample = null;

// ---- a right hand held up, palm to the camera: its palm faces ahead, its fingers up
const hand = Array.from({ length: 21 }, () => [0, 0, 0]);
Object.assign(hand, { 0: [0, 0, 0], 5: [-0.03, 0.09, 0], 9: [0, 0.095, 0], 17: [0.035, 0.08, 0] });
const way = handWay('Right', { body: {}, hands: { Right: hand } });
assert.ok(way.palm[2] > 0.95 && way.along[1] > 0.95, `palm ahead, fingers up: ${way.palm.map((v) => v.toFixed(2))}`);

// ---- a fist closes: a finger whose knuckle the camera under-reads (35, 95 and 90 degrees) bends its knuckle with its
// middle joint and its tip points back at the wrist; a finger bent backward stays straight
const palmBasis = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], rad = Math.PI / 180;
const fingerOf = (angles) => { let at = [0, 0.09, 0], bent = 0; return [at, ...angles.map((a, k) => { bent += a * rad; at = [0, at[1] + [0.045, 0.028, 0.022][k] * Math.cos(bent), at[2] + [0.045, 0.028, 0.022][k] * Math.sin(bent)]; return at; })]; };
const curled = fingerWays(fingerOf([35, 95, 90]), [0, 0, 0], palmBasis), rise = (d) => Math.atan2(d[2], d[1]) / rad;
assert.ok(rise(curled[0]) > 70 && curled[1][1] < -0.5 && curled[2][1] < 0, `a fist closes: ${curled.map((d) => rise(d).toFixed(0)).join(', ')} degrees`);
assert.ok(fingerWays(fingerOf([-10, -40, -30]), [0, 0, 0], palmBasis).every((d) => d[1] > 0.95), 'a finger never bends backward');
// ---- a palm on the chest, facing it, touches it; palms together before the chest (facing each other) do not touch it
assert.ok(touching('chest', [-0.28, 0.02, -0.84], [0, 0, 1]) > 0.9 && touching('chest', [-0.2, -0.59, -0.59], [1, 0, 0]) < 0.1, 'a palm on the chest touches it, a clap does not');

// ---- a palm over the right eye reads as one on the Character: at gesture first its palm lies on the Character's right
// eye as the person's does (hand lengths), at pose first not; the contact eases in, and holds while the hand wavers
const over = { ...person, RightElbow: [0.24, 1.38, 0.2], RightWrist: [0.044, 1.636, 0.11], RightIndex: [0.02, 1.725, 0.1], RightPinky: [0.05, 1.72, 0.1] };
// (the right hand as the Hand Landmarker finds it: open, fingers up, its palm's middle over the eye)
const along = unit([-0.2, 1, 0]), across = [0, 0, 1], handAt = Array.from({ length: 21 }, (_, i) => {
  const finger = Math.floor((i - 1) / 4), joint = (i - 1) % 4, root = over.RightWrist.map((v, k) => v + along[k] * 0.09 + across[k] * 0.02 * (finger - 2));
  return i === 0 ? over.RightWrist : root.map((v, k) => v + along[k] * 0.025 * joint);
});
const pictured = (p) => [0.5 - p[0] / 4, 1 - p[1] / 2, 0];
const seenHand = { world: handAt.map((p) => camera(p.map((v, k) => v - handAt[9][k]))), image: handAt.map(pictured), label: 'Left', score: 1 };
const onEye = (gesture, frames = 60) => {
  const w = Array.from({ length: 33 }, () => [0, 0, 0]);
  for (const [name, i] of Object.entries({ ...POSE, ...POSE_FACE })) w[i] = camera(over[name]);
  const k = layerKinds.get('mocap'), match = { ...PRESETS.wave.match, gesture: { ...PRESETS.wave.match.gesture, right_hand: gesture } };
  const run = k.make(k.settings.parse({ match, ease: 0 }), model), state = {}, weights = [];
  let pose;
  for (let i = 0; i < frames; i++) {
    const x = Float64Array.from(stood.channels);
    publish({ ...sample, body: { ...sample.body, world: w, image: w.map((p) => pictured(camera(p))) }, hands: [seenHand], time: i * dt, captured: i * dt * 1000 });
    run({ model, x, body, pose: new Pose(skeleton), weight: 1, state, dt, marks: [] });
    pose = new Pose(skeleton).update(x, body); weights.push(state.contacts?.Right?.weight ?? 0);
  }
  return { pose, state, weights };
};
const palmOnCharacter = (pose) => { const b = skeleton.names.indexOf('RightWrist'), along = unit([...rotate(new Float64Array(3), pose.turned[b], skeleton.rest[b])]); return pose.joint[b].map((v, k) => v + along[k] * 0.5 * 0.25 * 0.38); };
const first = onEye(1), eye = first.state.touch?.[0];
assert.equal(first.state.contacts.Right.id, 'right eye', `the palm over the right eye reads as a contact (${first.state.contacts.Right.id})`);
const gap = Math.hypot(...sub(palmOnCharacter(first.pose), eye.at)) / eye.length;
assert.ok(gap < 0.5, `gesture first: the Character's palm lies on its right eye (${gap.toFixed(2)} hand lengths)`);
assert.ok(first.weights.slice(1).every((v, i) => v - first.weights[i] < 0.2) && first.weights.at(-1) === 1, 'the contact eases in');
console.log(`palm on the right eye: ${gap.toFixed(2)} hand lengths`);
const posed = onEye(0);
assert.ok(!posed.state.touch, 'pose first: nothing is held');
feed.sample = null;
const c = { weight: 0, field: null }, fieldAt = (k) => ({ k, id: 'right eye', ends: [], ways: {} });
follow(c, fieldAt(1), 0.1); follow(c, fieldAt(1), 1);
assert.equal(c.weight, 1, 'a hand on the body holds fully');
const drawn = [1, 0.8, 0.5, 0.2, 0.05].map((k) => { for (let i = 0; i < 20; i++) follow(c, fieldAt(k), 0.05); return c.weight; });
assert.ok(drawn.every((w, i) => i === 0 || w < drawn[i - 1]) && drawn.at(-1) > 0, `the hold follows how near the hand is (${drawn.map((w) => w.toFixed(2))})`);
const steps = [0.05, 0.2, 0.5, 0.8, 1].flatMap((k) => Array.from({ length: 4 }, () => { const was = c.weight; follow(c, fieldAt(k), 1 / 60); return Math.abs(c.weight - was); }));
assert.ok(steps.every((d) => d < 0.15), 'and never jumps from one frame to the next');
assert.ok(follow(c, null, 0.05).weight < 1 && c.id === 'right eye', 'and eases out where it was once the hand is lost');

// ---- One Euro: a held value comes through, noise is steadied
const f = new OneEuro(1.5, 10), noisy = Array.from({ length: 300 }, (_, i) => 1 + 0.01 * Math.sin(i * 2.1));
const out = noisy.map((v, i) => f.filter(v, i / 30)), spread = (a) => Math.max(...a) - Math.min(...a);
assert.ok(spread(out.slice(100)) < spread(noisy.slice(100)) / 2 && Math.abs(out.at(-1) - 1) < 0.01, 'One Euro steadies noise around a held value');
// ---- a take: the same pose held a second becomes 30 frames on the corpus skeleton, its right forearm the person's way
const bvh = readFileSync(new URL('../../data/mocap/100style/Angry_FW.bvh', import.meta.url), 'utf8'), skel = skeletonOf(readBvh(`${bvh.split('MOTION')[0]}MOTION
Frames: 0
Frame Time: 0.0333333
`).joints);
const frames = framesOf(Array.from({ length: 31 }, (_, i) => ({ ...sample, time: i / 30, size: [1280, 720] })), skel);
assert.equal(frames.length, 31);
const at = worldPose(frames.at(-1), skel).at, j = (n) => at[skel.names.indexOf(n)], rx = Math.sign(j('RightHip')[0] - j('LeftHip')[0]);
const takeForearm = unit(sub(j('RightWrist'), j('RightElbow'))), personForearm = unit(sub(person.RightWrist, person.RightElbow));
assert.ok(angle(takeForearm, [personForearm[0] * rx, personForearm[1], personForearm[2] * Math.sign(j('RightToe')[2] - j('RightAnkle')[2])]) < 3, "the take's right forearm points the person's way");
// the Body Match's one scale per part: animation (0), your pose (1), your touches (2), read back as set
let scaled = { match: PRESETS.hands.match, weights: {} };
const shareAt = (set, part) => scaleOf(drivenOf(set.match, set.weights), part);
for (const v of [0, 0.4, 1, 1.6, 2]) { scaled = withScale(scaled.match, scaled.weights, 'left_hand', v); assert.ok(Math.abs(shareAt(scaled, 'left_hand') - v) < 1e-9, `the scale reads back ${v}`); }
assert.deepEqual([scaled.match.left_hand, withScale(scaled.match, scaled.weights, 'left_hand', 0).match.left_hand, shareAt(withScale(scaled.match, scaled.weights, 'left_hand', 0.5), 'left_hand')], ['positions', 'off', 0.5], 'off at 0, part way in below your pose');
// (one model: Body Match's share is the weights' mean, and setting it keeps a painted gradient)
const painted = { match: PRESETS.wave.match, weights: { LeftShoulder: 0, LeftElbow: 0.5 } };
assert.equal(shareAt(painted, 'left_arm'), 0.25, 'a part reads as its painted mean');
const half = withScale(painted.match, painted.weights, 'left_arm', 0.5), w = weightsOf(half.match, half.weights);
assert.ok(w.LeftShoulder < w.LeftElbow && Math.abs((w.LeftShoulder + w.LeftElbow) / 2 - 0.5) < 1e-9, 'raised to the share, the gradient kept');
assert.equal(shareAt(withScale(painted.match, painted.weights, 'left_arm', 1), 'left_arm'), 1, 'and all the way to your pose');

console.log('mocap ok');
