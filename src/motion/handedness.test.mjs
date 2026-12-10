// node src/motion/handedness.test.mjs: each side stays its own from the canonical data to a model in Babylon's
// left-handed world, read in world space on Michelle: the canonical right arm raised raises her right hand on her right,
// the stick to her left turns and takes her left, her right hand reaches a world point on her right, and a person's
// right hand raised before the camera raises hers, and turns either way mirror each other. A second flip anywhere fails
// one of these.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { fixtureModel } from './fixtures/model.mjs';
import { loadModel } from './model.js';
import { createCharacter } from './runtime.js';
import { worldPose } from './runtimes/pipeline.js';
import { turnFromEngine, mirrorClip } from './handedness.js';
import { worldPose as clipPose } from '../corpus/analysis.js';
import { useBabylon, bindSkeleton, applyPose } from '../engines/babylon/index.js';
import { publish } from '../mocap/feed.js';
import { POSE } from '../mocap/solve.js';
import { PRESETS } from '../mocap/match.js';
import './layers.js';

const model = loadModel((await fixtureModel()).bytes), flat = { ground: () => 0 }, dt = 1 / 60;
const B = await useBabylon(); createRequire(import.meta.url)('babylonjs-loaders');
const bytes = readFileSync(fileURLToPath(new URL('../../public/models/Michelle.glb', import.meta.url)));
const scene = new B.Scene(new B.NullEngine());
const loaded = await B.SceneLoader.ImportMeshAsync('', '', `data:model/gltf-binary;base64,${bytes.toString('base64')}`, scene, null, '.glb');
const bound = bindSkeleton(loaded, model.skeleton), nodes = new Map(loaded.skeletons[0].bones.map((b) => [b.name, b.getTransformNode()]));
const at = (n) => { const t = nodes.get(`mixamorig:${n}`); t.computeWorldMatrix(true); return t.getAbsolutePosition().asArray(); };
const unit = (v) => { const l = Math.hypot(...v); return v.map((c) => c / l); }, dot = (a, b) => a.reduce((d, v, k) => d + v * b[k], 0), sub = (a, b) => a.map((v, k) => v - b[k]);
// (her right, from her own hips)
const herRight = () => unit(sub(at('RightUpLeg'), at('LeftUpLeg')));
const onHerRight = (n) => dot(sub(at(n), at('Hips')), herRight());
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
assert.ok(herRight()[0] > 0.9, "her right is +x, Babylon's left-handed right, as she stands at heading 0");

// ---- the canonical right upper arm turned straight up (in world space, taken back to canonical axes)
function rightArmUp(pose) {
  const { names, parents } = model.skeleton, i = names.indexOf('RightShoulder'), w = worldPose(model.skeleton, pose, [0, 0, 0], 0);
  const u = unit(sub(w.joints[names.indexOf('RightElbow')], w.joints[i])), turn = [-u[2], 0, u[0]].map((v) => v / Math.sqrt(2 * (1 + u[1]))).concat(Math.sqrt((1 + u[1]) / 2));
  const p = w.rotations[parents[i]], up = Float32Array.from(pose);
  up.set(turnFromEngine(qmul([-p[0], -p[1], -p[2], p[3]], qmul(turn, w.rotations[i]))), 4 * i);
  return up;
}
const walker = createCharacter(model), standing = walker.update(dt, { intent: { velocity: [0, 0] }, world: flat });
applyPose(bound, rightArmUp(standing.pose), [0, 0, 0], 0);
assert.ok(at('RightHand')[1] > at('Head')[1] && at('LeftHand')[1] < at('Hips')[1], `the canonical right arm raises her right hand over her head (${at('RightHand')[1].toFixed(2)} over ${at('LeftHand')[1].toFixed(2)})`);
assert.ok(onHerRight('RightHand') > 0.1, 'on her right');

// ---- the stick to her left (-x) turns her and takes her there
const start = at('Hips'), left = herRight().map((v) => -v), position = [0, 0, 0];
let heading = 0;
for (let i = 0; i < 150; i++) {
  const frame = walker.update(dt, { intent: { velocity: i < 40 ? [0, 1.3] : [1.3 * left[0], 1.3 * left[2]] }, world: flat });
  frame.root.delta.forEach((d, k) => (position[k] += d)); heading = frame.root.heading;
  applyPose(bound, frame.pose, position, heading);
}
assert.ok(dot(sub(at('Hips'), start), left) > 0.5, 'the stick to her left takes her to her left');
assert.ok(Math.sin(heading) * left[0] + Math.cos(heading) * left[2] > 0.7, `and turns her to face there (heading ${heading.toFixed(2)})`);

// ---- her right hand reaches a world point on her right (a crate's right side), the target given in world axes
const target = [0.45, 0.9, 0.4], reacher = createCharacter(model, { layers: [{ kind: 'reach', name: 'Right Hand', enabled: true, weight: 1, settings: { part: 'RightWrist', space: 'world', target, chain: 3 } }] });
let reached;
for (let i = 0; i < 60; i++) reached = reacher.update(dt, { intent: { velocity: [0, 0] }, world: flat });
applyPose(bound, reached.pose, reacher.inspect().position.map((v) => v ?? 0), reached.root.heading, 0, reached.contacts);
const wrist = reacher.inspect().joints[model.skeleton.names.indexOf('RightWrist')];
assert.ok(Math.hypot(...sub(wrist, target)) < 0.1, `the right wrist on the world target (${wrist.map((v) => v.toFixed(2))})`);
assert.ok(Math.hypot(...sub(at('RightHand'), target)) < 0.15 && onHerRight('RightHand') > 0.2, `her right hand there, on her right (${at('RightHand').map((v) => v.toFixed(2))})`);

// ---- a person facing the camera raises their right hand up and out to their right: hers goes up and out to her right
// (the camera's x right, y down, z away)
const person = { RightShoulder: [0.18, 1.45, 0], LeftShoulder: [-0.18, 1.45, 0], RightHip: [0.1, 0.95, 0], LeftHip: [-0.1, 0.95, 0], Nose: [0, 1.65, 0.1], RightEar: [0.07, 1.65, 0], LeftEar: [-0.07, 1.65, 0],
  RightElbow: [0.42, 1.62, 0], RightWrist: [0.62, 1.82, 0], LeftElbow: [-0.2, 1.17, 0], LeftWrist: [-0.2, 0.92, 0],
  RightKnee: [0.1, 0.5, 0.02], LeftKnee: [-0.1, 0.5, 0.02], RightAnkle: [0.1, 0.08, 0], LeftAnkle: [-0.1, 0.08, 0], RightToe: [0.1, 0, 0.15], LeftToe: [-0.1, 0, 0.15] };
for (const s of ['Right', 'Left']) { const w = person[`${s}Wrist`], out = s === 'Right' ? 1 : -1; person[`${s}Index`] = [w[0] - 0.02 * out, w[1] + 0.08, w[2]]; person[`${s}Pinky`] = [w[0] + 0.03 * out, w[1] + 0.07, w[2]]; }
const camera = ([r, u, a]) => [-r, -u, -a], world = Array.from({ length: 33 }, () => [0, 0, 0]), image = Array.from({ length: 33 }, () => [0.5, 0.5, 0]);
for (const [name, i] of Object.entries(POSE)) { world[i] = camera(person[name]); image[i] = [0.5 - person[name][0] / 4, 1 - person[name][1] / 2, 0]; }
const captured = createCharacter(model, { layers: [{ kind: 'mocap', name: 'Mocap', enabled: true, weight: 1, settings: { match: PRESETS.full.match } }] });
let frame;
for (let i = 0; i < 60; i++) {
  publish({ time: i * dt, captured: i * dt * 1000, inference: 0, body: { world, image, seen: world.map(() => 1) }, hands: [] });
  frame = captured.update(dt, { intent: { velocity: [0, 0] }, world: flat });
}
applyPose(bound, frame.pose, captured.inspect().position.map((v) => v ?? 0), frame.root.heading, 0, frame.contacts, frame.hands);
assert.ok(at('RightHand')[1] > at('RightShoulder')[1] && at('RightHand')[1] > at('LeftHand')[1] + 0.3, `the person's right hand raises her right hand (${at('RightHand')[1].toFixed(2)}, left ${at('LeftHand')[1].toFixed(2)})`);
assert.ok(onHerRight('RightHand') > 0.35, `out on her right (${onHerRight('RightHand').toFixed(2)} m)`);

// ---- a turn to her right and one to her left mirror each other: each takes her its own way, faces there and leans into it
// by about as much (the corpus turns left more often, so not to the centimetre)
const lean = { kind: 'lean', name: 'Lean', enabled: true, weight: 1, settings: {} };
function turned(side) {
  const c = createCharacter(model, { layers: [lean] }), place = [0, 0, 0], turnAt = []; let bank = 0, h = 0;
  for (let i = 0; i < 300; i++) {
    const f = c.update(dt, { intent: { velocity: i < 200 ? [0, 3.5] : [side * 3.5, 0] }, world: flat });
    f.root.delta.forEach((d, k) => (place[k] += d)); h = f.root.heading;
    if (i === 199) turnAt.push(place[0], place[2]);
    const j = c.inspect().joints, head = j[model.skeleton.names.indexOf('Head')], hips = j[model.skeleton.names.indexOf('Hips')];
    if (i >= 200 && i < 260) bank += ((head[0] - hips[0]) * Math.cos(h) - (head[2] - hips[2]) * Math.sin(h)) / 60;
  }
  return { across: place[0] - turnAt[0], on: place[2] - turnAt[1], heading: h, bank };
}
const [toRight, toLeft] = [turned(1), turned(-1)], near = (a, b, within) => Math.abs(a - b) <= within * Math.max(Math.abs(a), Math.abs(b));
assert.ok(toRight.across > 3 && near(toRight.across, -toLeft.across, 0.05) && near(toRight.on, toLeft.on, 0.25), `the turns' paths mirror (${toRight.across.toFixed(2)}, ${toLeft.across.toFixed(2)} m across)`);
assert.ok(near(toRight.heading, -toLeft.heading, 0.02) && toRight.heading > 1.5, `and their headings (${toRight.heading.toFixed(2)}, ${toLeft.heading.toFixed(2)})`);
assert.ok(toRight.bank > 0.03 && toLeft.bank < -0.03 && near(toRight.bank, -toLeft.bank, 0.4), `each leans into its own turn (${toRight.bank.toFixed(3)}, ${toLeft.bank.toFixed(3)} m to her right)`);

// ---- mirrorClip: a clip's mirror twin is the clip reflected in x, each side's bones in the other's place, and twice is itself
const skel = { names: ['Hips', 'LeftHip', 'LeftKnee', 'RightHip', 'RightKnee', 'Chest'], parents: [-1, 0, 1, 0, 3, 0],
  offsets: [[0, 0, 0], [0.1, -0.05, 0], [0, -0.45, 0.02], [-0.1, -0.05, 0], [0, -0.45, 0.02], [0, 0.2, 0]] };
const turn = (k) => { const v = [Math.sin(k), Math.cos(2 * k), Math.sin(3 * k + 1), 1 + Math.cos(k)], l = Math.hypot(...v); return v.map((c) => c / l); };
const clip = [0, 1, 2].map((t) => ({ root: [0.3 + t, 1, 0.2 * t], q: skel.names.map((_, b) => turn(t * 7 + b)) }));
const twin = mirrorClip(clip, skel), close = (a, b) => a.every((v, k) => Math.abs(v - b[k]) < 1e-9);
clip.forEach((f, t) => {
  const was = clipPose(f, skel).at, now = clipPose(twin[t], skel).at;
  skel.names.forEach((n, b) => assert.ok(close(now[skel.names.indexOf(n.replace(/^(Left|Right)/, (s) => (s === 'Left' ? 'Right' : 'Left')))], [-was[b][0], was[b][1], was[b][2]]), `${n} reflected into its partner's place`));
});
assert.ok(mirrorClip(twin, skel).every((f, t) => close(f.root, clip[t].root) && f.q.every((q, b) => close(q, clip[t].q[b]))), 'mirrored twice is the clip');
console.log('handedness: all passed');
