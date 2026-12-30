// Clips: the named scene "wave and look" (a right-arm wave, a head turn to the right) composed, nested, added, masked,
// baked and unbaked, each read through the compiled program.
import assert from 'node:assert/strict';
import { ClipBody } from './clip.js';
import { isPose, valuesOf as poseValues, mixed } from './poses.js';
import { compileClip, bakeClip, unbakeClip } from './program.js';
import { clipGraph, problemsOf, shapeOf } from './graph.js';
import { createDoc } from '../core/doc.js';
import { call } from '../core/commands.js';
import { openGlobal, globalBlock, saveGlobal, unsavedGlobal } from '../core/global.js';
import '../core/builtins.js';
import { staged, takeData, takeFrames, takeStage } from './clips.commands.js';
import { GAME_SKELETON } from '../motion/bones.js';
import './influence.commands.js';
import { layerKinds } from '../motion/stages.js';
import '../motion/layers/clip.js';
import { faceData } from './face.js';
import { encodeData, valuesOf } from './spectral.js';
import { bake, editsOf, folded, formatOf, frameCount, keyPose, keyTimes, keysBody, played, removeKeys, setInterpolation, withEdits } from './formats.js';
import { settled } from './fcurve.js';
import { compared, jointPoses } from './reduce.js';
import { resolver, shippedClips } from './library.js';
import { fieldEdited, jointsOf, solverFor } from './curve-edit.js';
import { ikLimbs, ikSynced, targetAt, targetMoved, withIk, withoutIk } from './clip-ik.js';
import { qmul, qconj, qlog } from '../corpus/analysis.js';
import { compressData, SHAPES } from './channels.js';
import { weightOf } from './influence.js';
import { atQuality } from './captured.js';
import { CANONICAL, FACE_POINTS, MIRROR, bindCage, cageFrame, deformCage, mirrored, placed as placeCage, qrot } from './face-cage.js';

const PARTS = ['root', 'Hips', 'Head', 'RightShoulder'], FPS = 30;
const yaw = (a) => [Math.cos(a / 2), 0, Math.sin(a / 2), 0];
// a body clip of `seconds`, each part's value a function of time, replacing (its few bones would add, left auto)
const bodyClip = (seconds, at, influence = { blend: 'replace' }) => ClipBody.parse({ influence, data: { body: { fps: FPS, parts: PARTS, values: Array.from({ length: seconds * FPS }, (_, i) => PARTS.flatMap((p) => at(p, i / FPS))).flat() } } });
const still = (p) => (p === 'root' ? [0, 1, 0] : yaw(0));
const wave = bodyClip(2, (p, t) => (p === 'RightShoulder' ? yaw(Math.sin(2 * Math.PI * t)) : still(p)));
const look = bodyClip(1, (p, t) => (p === 'Head' ? yaw(0.8 * t) : still(p)));
const CLIPS = { 'mine/wave': wave, 'mine/look': look };
const resolve = (key) => CLIPS[key];
const strip = (s) => ({ clip: 'mine/wave', ...s });
const composite = (tracks) => ClipBody.parse({ tracks: tracks.map((strips) => ({ strips: strips.map(strip) })) });

const BASE = Float64Array.from(PARTS.flatMap(still));
const pose = (clip, t) => { const p = compileClip(clip, resolve), k = p.layout.kinds.get('body'), base = Float64Array.from(k.parts.flatMap(still)); return { out: p.poseOver(p.evaluate(t), 'body', base), k }; };
const angleOf = ({ out, k }, part) => { const at = k.at[k.parts.indexOf(part)]; return 2 * Math.atan2(out[at + 2], out[at]); };
const near = (a, b, eps = 1e-3, what = '') => assert.ok(Math.abs(a - b) < eps, `${what} ${a} != ${b}`);

// (a basic clip plays its frames, between them too)
near(angleOf(pose(wave, 0.2), 'RightShoulder'), Math.sin(2 * Math.PI * 0.2), 1e-3, 'wave');
near(angleOf(pose(look, 0.5 + 0.5 / FPS), 'Head'), 0.8 * (0.5 + 0.5 / FPS), 1e-3, 'between frames');

// (strips place clips in time: start, from, speed, repeat; nothing plays outside them)
const placed = composite([[{ start: 1, from: 0.25, to: 0.75, speed: 2, repeat: 3 }]]);
near(angleOf(pose(placed, 1), 'RightShoulder'), 1, 1e-2, 'from');
near(angleOf(pose(placed, 1.25 + 0.125), 'RightShoulder'), Math.sin(2 * Math.PI * 0.5), 1e-3, 'speed and repeat');
near(angleOf(pose(placed, 0.5), 'RightShoulder'), 0, 1e-9, 'before it starts');
near(compileClip(placed, resolve).length, 1.75, 1e-9, 'length');

// (a track over another: the look masked to the head, added over the wave, so the arm still waves)
const story = composite([[{}], [{ clip: 'mine/look', mode: 'add', mask: { body: { groups: ['head'] } } }]]);
const s = pose(story, 0.25);
near(angleOf(s, 'RightShoulder'), 1, 1e-2, 'wave kept'); near(angleOf(s, 'Head'), 0.2, 1e-3, 'look added');

// (an eased strip weighs in: half way through its ease, the smooth curve's half)
near(angleOf(pose(composite([[{ ease: { in: 0.5 } }]]), 0.25), 'RightShoulder'), 0.5, 2e-2, 'eased');

// (nesting is exact: a strip playing a composite plays as its strips would inlined)
const inner = composite([[{ start: 0.5 }], [{ clip: 'mine/look', mode: 'add', start: 0.5 }]]), nested = ClipBody.parse({ tracks: [{ strips: [{ clip: inner, start: 1 }] }] });
const flat = composite([[{ start: 1.5 }], [{ clip: 'mine/look', mode: 'add', start: 1.5 }]]);
for (const t of [1.2, 1.6, 2.1, 2.4]) for (const part of PARTS.slice(1)) near(angleOf(pose(nested, t), part), angleOf(pose(flat, t), part), 1e-6, `nested ${part} at ${t}`);

// (a bake plays as what it baked, additive strips and masks included, and unbakes to it)
const baked = bakeClip(story, resolve);
for (const t of [0.1, 0.4, 0.77]) for (const part of PARTS.slice(1)) near(angleOf(pose(baked, t), part), angleOf(pose(story, t), part), 2e-2, `baked ${part} at ${t}`);
assert.equal(unbakeClip(baked), story);

// (what a clip is made of, for the interface)
assert.deepEqual(shapeOf(wave), { kind: 'basic', references: [], baked: false, kinds: ['body'] });
assert.deepEqual(shapeOf(nested).references.sort(), ['mine/look', 'mine/wave']);
assert.equal(shapeOf(nested).kind, 'composite'); assert.equal(shapeOf(baked).baked, true);
assert.deepEqual([...clipGraph(story, { resolve }).nodes.values()].map((n) => n.kind), ['track', 'clip', 'strip', 'track', 'clip', 'strip', 'output']);

// (a strip whose Clip is missing, or would play itself, plays nothing and says why)
CLIPS['mine/loop'] = composite([[{ clip: 'mine/loop' }], [{ clip: 'mine/gone' }], [{}]]);
near(angleOf(pose(CLIPS['mine/loop'], 0.2), 'RightShoulder'), Math.sin(2 * Math.PI * 0.2), 1e-3, 'the rest still plays');
assert.deepEqual(problemsOf(CLIPS['mine/loop'], resolve, ['mine/loop']), ['mine/loop would play itself: mine/loop > mine/loop', 'no clip mine/gone']);

// (a film of a thousand strips costs what plays now)
const film = composite([Array.from({ length: 1000 }, (_, i) => ({ start: 2 * i }))]), program = compileClip(film, resolve), acc = program.accumulator();
const began = performance.now(); for (let f = 0; f < 600; f++) program.evaluate(f / FPS * 100, acc);
assert.ok((performance.now() - began) / 600 < 0.5, 'a frame of a film within half a millisecond');
// (the commands: a strip baked and unbaked, a followed Clip made the strip's own copy, each one undoable step)
const doc = createDoc(), ctx = { doc };
doc.load({ clips: { 'mine/wave': wave, 'mine/look': look, 'mine/story': story } }); doc.commit?.('load');
const second = 'clips["mine/story"].tracks[1].strips[0]';
call(ctx, 'clip.bake', { path: second });
assert.ok(doc.get(['clips', 'mine/story', 'tracks', 1, 'strips', 0, 'clip']).baked, 'baked');
call(ctx, 'clip.unbake', { path: second });
assert.equal(doc.get(['clips', 'mine/story', 'tracks', 1, 'strips', 0, 'clip']), 'mine/look', 'unbaked to the key it followed');
call(ctx, 'clip.make_local', { path: 'clips["mine/story"].tracks[0].strips[0]' });
assert.deepEqual(shapeOf(doc.get(['clips', 'mine/story'])).references, ['mine/look'], 'the wave is its own copy now');
doc.undo(); assert.deepEqual(shapeOf(doc.get(['clips', 'mine/story'])).references.sort(), ['mine/look', 'mine/wave']);
// (influence set and cleared on a Clip, each one undoable change; a weight of 1 is kept as none)
call(ctx, 'clip.influence_set', { path: 'clips["mine/look"]', weights: { Head: 0.25, Hips: 1 }, blend: 'add' });
assert.deepEqual(doc.get(['clips', 'mine/look', 'influence']), { weights: { Head: 0.25 }, blend: 'add' });
call(ctx, 'clip.influence_clear', { path: 'clips["mine/look"]' });
assert.deepEqual(doc.get(['clips', 'mine/look', 'influence']).weights, {});
doc.undo(); assert.equal(doc.get(['clips', 'mine/look', 'influence']).weights.Head, 0.25, 'undone');
{ // (a take's frames kept once, in its Clip's captured channels, read back as they were)
  const names = GAME_SKELETON.names, frames = Array.from({ length: 3 }, (_, f) => ({ root: [f, 0, 0], q: names.map(() => [1, 0, 0, 0]), w: names.map((_, b) => (b === 2 ? 0.5 : 1)) }));
  const body = takeData({ frames, fps: 30 });
  assert.deepEqual(takeFrames(body), frames, 'frames back from the body as kept');
  doc.set(['takes', 't1'], { id: 't1', count: 3 }); staged.set(takeStage('t1'), { body });
  call(ctx, 'clip.new', { key: 'mocap/t1', take: 't1', here: true });
  const kept = doc.get(['clips', 'mocap/t1']);
  assert.deepEqual(kept.raw.body.values, body.values, 'the take\'s frames as its captured channels'); assert.ok(!('frames' in kept.take) && !staged.has(takeStage('t1')), 'and nowhere else');
}
call(ctx, 'clip.new', { key: 'mine/both' });
assert.equal(call(ctx, 'clip.strip_add', { path: 'clips["mine/both"]', clip: 'mine/wave' }), 'clips["mine/both"].tracks[0].strips[0]');
call(ctx, 'clip.strip_add', { path: 'clips["mine/both"]', clip: 'mine/look', track: 0 });
assert.equal(doc.get(['clips', 'mine/both', 'tracks', 0, 'strips', 1, 'start']), 2, 'after what the track plays');
assert.throws(() => call(ctx, 'clip.strip_add', { path: 'clips["mine/both"]', clip: 'mine/both' }), /would play itself/);
// (in Global: a new Clip is kept there and linked into the project, and an edit within it writes Global)
const written = [];
openGlobal({ clips: { 'shared/wave': wave } }, (c, id, block) => written.push(id));
call(ctx, 'clip.new', { key: 'shared/greet' });
assert.ok(globalBlock('clips', 'shared/greet') && doc.stored.clips['shared/greet'].link, 'kept in Global, linked');
call(ctx, 'clip.strip_add', { path: 'clips["shared/greet"]', clip: 'shared/wave' });
call(ctx, 'data.set', { path: 'clips["shared/greet"].tracks[0].strips[0].speed', value: 2 });
assert.equal(globalBlock('clips', 'shared/greet').tracks[0].strips[0].speed, 2, 'an edit within it edits Global');
// (Global's edits are the project's unsaved edits: written only once saved)
assert.ok(!written.includes('shared/greet') && unsavedGlobal().has('clips/shared/greet'), 'unsaved until Save');
for (const path of unsavedGlobal().keys()) saveGlobal(path);
assert.ok(written.includes('shared/greet') && !unsavedGlobal().size, 'written by Save');
assert.ok(doc.stored.clips['shared/wave'].link, 'a Clip a strip follows is linked too');

// (the clip layer plays a Clip over the motion at its own clock: the look added over a still body turns the head only)
const skeleton = { names: PARTS.slice(1), meanQ: PARTS.slice(1).map(() => [1, 0, 0, 0]) }, kind = layerKinds.get('clip');
const play = kind.make(kind.settings.parse({ clip: 'mine/story', loop: false }), { skeleton }), x = new Float64Array(4 + 3 * 3);
const frame = { x, dt: 0.25, weight: 1, state: {}, clips: new Map([['mine/story', compileClip(story, resolve)]]) };
play(frame);
near(x[4 + 3 * 1 + 1], 0.2, 1e-3, 'head turned by the look'); near(x[4 + 3 * 2 + 1], 1, 1e-2, 'arm placed by the wave');

// (influence: each bone's weight scales its effect, turning as slerp does, in a strip and on the layer alike; left auto,
// a Clip moving only some bones adds its change from its first frame, a whole body replaces)
const halfArm = { blend: 'replace', weights: { RightShoulder: 0.5 } }, halfWave = bodyClip(2, (p, t) => (p === 'RightShoulder' ? yaw(Math.sin(2 * Math.PI * t)) : still(p)), halfArm);
near(angleOf(pose(ClipBody.parse({ tracks: [{ strips: [{ clip: halfWave }] }] }), 0.25), 'RightShoulder'), angleOf(pose(wave, 0.25), 'RightShoulder') / 2, 1e-6, 'a strip weighs each bone');
{
  const x = new Float64Array(4 + 3 * 3), play = kind.make(kind.settings.parse({ clip: 'half' }), { skeleton });
  play({ x, dt: 0.25, weight: 1, state: {}, clips: new Map([['half', compileClip(halfWave, resolve)]]) });
  near(x[4 + 3 * 2 + 1], angleOf(pose(wave, 0.25), 'RightShoulder') / 2, 1e-6, 'the layer weighs each bone');
}
const partial = bodyClip(2, (p, t) => (p === 'RightShoulder' ? yaw(Math.sin(2 * Math.PI * t)) : still(p)), {});
assert.equal(compileClip(partial, resolve).influence.blend, 'add', 'a partial Clip adds');
assert.equal(compileClip(bodyClip(1, still, {}), resolve).influence.blend, 'add', 'any bone it has no channels for counts');
near(angleOf(pose(ClipBody.parse({ tracks: [{ strips: [{ clip: partial, from: 0.25 }] }] }), 0), 'RightShoulder'), 0, 1e-6, 'it adds its change from the first frame it plays');
near(angleOf(pose(ClipBody.parse({ tracks: [{ strips: [{ clip: { ...partial, influence: { blend: 'auto', weights: { RightShoulder: 0.25 } } }, from: 0.25 }] }] }), 0.5), 'RightShoulder'), 0.25 * (angleOf(pose(wave, 0.75), 'RightShoulder') - angleOf(pose(wave, 0.25), 'RightShoulder')), 1e-6, 'added by its weight');

// ---- the face: MediaPipe's canonical face turning 0.4 rad to its left over a second while its jaw opens, as the Face
// Landmarker sees it (x right, y down, z away, in the picture's width), each point jittering by a few thousandths
{
  let seed = 7; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  const S = 0.25, jaw = (i) => (CANONICAL[i][1] < -1 ? Math.min(1, (-1 - CANONICAL[i][1]) / 0.5) : 0);
  const samples = Array.from({ length: 31 }, (_, f) => {
    const t = f / 30, a = 0.4 * t, open = 0.3 * t;
    const image = CANONICAL.map(([x, y, z], i) => {
      const yy = y - open * jaw(i), rx = x * Math.cos(a) + z * Math.sin(a), rz = -x * Math.sin(a) + z * Math.cos(a);
      return [0.5 + rx * S * 9 / 16 + rand() * 0.0015, 0.5 - yy * S + rand() * 0.0015, -rz * S * 9 / 16];
    });
    return { time: t, size: [1600, 900], face: { image, shapes: { jawOpen: t } } };
  });
  const data = faceData(samples, 30), last = (d, part, size = 3) => { const i = d.parts.indexOf(part), stride = d.parts.length * size; return Array.from(valuesOf(size === 3 ? 'face' : 'shapes', d).slice(-stride).slice(i * size, i * size + size)); };
  const turned = [data.body.delta.slice(-6, -3), data.body.delta.slice(-3)].map((v) => Math.hypot(...v));
  near(turned[0] + turned[1], 0.4, 0.06, 'the head turn, split over the neck and head');
  assert.equal(data.face.parts.length, FACE_POINTS, 'every point kept as captured'); assert.ok(!data.face.rest && !data.face.spectral, 'nothing compressed unasked');
  assert.ok(atQuality('face', data.face).rest.parts.length > 250, 'the copy it plays keeps still points once');
  const chin = last(data.face, 'p152');
  near(chin[1], -0.3 * jaw(152), 0.03, 'the chin drops by the jaw opening, in the canonical frame'); near(chin[0], 0, 0.03, 'and does not slide sideways');
  near(last(data.shapes, 'jawOpen', 1)[0], 1, 0.15, 'jaw open as the Landmarker scored it');
  assert.equal(data.shapes.parts.length, SHAPES.length, 'every shape kept as captured');
  { // (a region of the face weighed in the influence: its points and shapes, not the rest)
    const mouthOut = { weights: { 'Face.mouth': 0, 'Face.jaw': 0 } };
    assert.ok(weightOf(mouthOut, 'p13', 'face') < 0.1 && weightOf(mouthOut, 'p10', 'face') > 0.95, 'the lips left out, the forehead kept');
    assert.equal(weightOf(mouthOut, 'jawOpen', 'shapes'), 0); assert.equal(weightOf(mouthOut, 'browInnerUp', 'shapes'), 1); }
  // (the face plays as a Clip: its shapes replace, its head turn adds)
  const p = compileClip(ClipBody.parse({ data }), () => null), acc = p.evaluate(1), s = p.poseOver(acc, 'shapes', new Float64Array(SHAPES.length).fill(0.3));
  near(s[p.layout.kinds.get('shapes').index.get('jawOpen')], 1, 0.15, 'jawOpen played'); near(s[p.layout.kinds.get('shapes').index.get('eyeBlinkLeft')], 0, 1e-6, 'a still shape plays its value');
  const still = compressData('face', { fps: 30, parts: ['p0', 'p1'], values: [0, 0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 1] });
  assert.deepEqual(still.parts, ['p0'], 'the part that moves most always stays');

  // ---- the cage: the canonical face placed on a Character's face (turned, 6 cm between the eyes), binding a skin
  // close over it; the chin's offset moves the skin under the chin, scaled and turned, and the back of the head stays
  assert.equal(MIRROR[33], 263, 'the outer eye corners are mirror partners'); assert.equal(MIRROR[1], 1, 'the nose tip is its own');
  const frame = { q: [Math.cos(0.3), 0, Math.sin(0.3), 0], size: 0.06, centre: [0, 1.6, 0.1] }, cage = placeCage(frame), back = [0, 1.6, -0.1];
  const fitted = cageFrame(cage); near(fitted.size, 0.06, 1e-6, 'its size is its eye width'); near(Math.abs(fitted.q[0]), Math.cos(0.3), 1e-4, 'its turn found');
  const skin = Float32Array.from([...cage[152], ...cage[10], ...back]), bound = bindCage(cage, skin);
  assert.deepEqual(Array.from(bound.verts), [0, 1], 'the face binds, the back of the head does not');
  const offsets = new Float32Array(478 * 3); offsets[3 * 152 + 1] = -0.3;
  const moved = deformCage(bound, fitted, offsets, skin, Float32Array.from(skin));
  near(moved[1] - skin[1], -0.3 * 0.06, 1e-3, 'the chin drops 0.3 eye widths of this face'); near(moved[4] - skin[4], 0, 1e-6, 'the brow stays');
  const m = mirrored(fitted, [0.01, 0, 0]), across = qrot(fitted.q, [1, 0, 0]);
  near(m[0] * across[0] + m[2] * across[2], -0.01 * across[0], 1e-6, 'a mirrored move goes the other way across the face');
}
// ---- formats: one contract for keys, components and samples (formats.js). Each samples as kept, plays through the
// program, and takes a 3D edit of a joint (solver, then writer) in its own form.
{
  const parts = ['root', 'Hips', 'Chest', 'RightShoulder', 'RightElbow'], skeleton = { names: parts.slice(1), parents: [-1, 0, 1, 2], rest: [[0, 0, 0], [0, 0.3, 0], [0.2, 0.2, 0], [0.3, 0, 0]] };
  const turn = (a, axis) => [Math.cos(a / 2), ...axis.map((x) => x * Math.sin(a / 2))];
  const poseAt = (t) => ({ root: [0, 1, 0.2 * t], Hips: turn(0.2 * Math.sin(t), [0, 1, 0]), Chest: turn(0.3 * Math.sin(2 * t), [1, 0, 0]), RightShoulder: turn(0.6 * Math.sin(3 * t), [0, 0, 1]), RightElbow: turn(0.5 + 0.4 * Math.sin(t), [0, 1, 0]) });
  const sampled = { fps: FPS, parts, values: Array.from({ length: 2 * FPS + 1 }, (_, f) => parts.flatMap((p) => poseAt(f / FPS)[p])).flat() };
  const compressed = encodeData('body', sampled);
  let keyed = keysBody(parts, FPS);
  for (const t of [0, 0.5, 1, 1.5, 2]) keyed = keyPose(keyed, t, poseAt(t));
  const valuesNear = (a, b, eps, what) => a.forEach((v, i) => near(Math.abs(v), Math.abs(b[i]), eps, `${what} [${i}]`));
  assert.deepEqual([sampled, compressed, keyed].map((d) => formatOf(d).id), ['samples', 'components', 'keys']);
  valuesNear(Array.from(formatOf(sampled).valuesAt(sampled, 17)), sampled.values.slice(17 * 19, 18 * 19), 1e-12, 'samples as kept');
  valuesNear(Array.from(formatOf(compressed).valuesAt(compressed, 17, null)), sampled.values.slice(17 * 19, 18 * 19), 5e-3, 'components near the samples');
  valuesNear(Array.from(formatOf(keyed).valuesAt(keyed, 30)), parts.flatMap((p) => poseAt(1)[p]), 1e-9, 'keys at a key');
  assert.deepEqual(keyTimes(keyed), [0, 0.5, 1, 1.5, 2]); assert.equal(frameCount('body', keyed), 2 * FPS + 1);
  assert.deepEqual(keyTimes(removeKeys(keyed, 1, ['Chest']), ['Chest']), [0, 0.5, 1.5, 2], 'a key taken out of one part');
  assert.ok(setInterpolation(keyed, ['Hips'], [0.5], 'constant').fcurves.find((c) => c.part === 'Hips').keys[1].interp === 'constant');
  // (a keys body plays only the parts it keys, through the program)
  const shoulderOnly = keyPose(keyPose(keysBody(parts, FPS), 0, { RightShoulder: turn(0, [0, 0, 1]) }), 1, { RightShoulder: turn(0.8, [0, 0, 1]) });
  assert.deepEqual(played('body', shoulderOnly).parts, ['RightShoulder']);
  const program = compileClip(ClipBody.parse({ data: { body: shoulderOnly } }), resolve), k = program.layout.kinds.get('body');
  assert.deepEqual(k.parts, ['RightShoulder']);
  const q = program.poseOver(program.evaluate(1), 'body', Float64Array.from([1, 0, 0, 0])); near(2 * Math.atan2(q[3], q[0]), 0.8, 1e-6, 'its key plays');
  // (an edit moves the elbow as asked where it is gripped, and nothing outside the window, in each format)
  const curve = { joint: 3, unturn: (v) => v }, ask = [0, 0.004, 0.002], bump = (t) => Math.sin((Math.PI * (t - 0.4)) / 0.8) ** 2;
  const field = { window: [0.4, 1.2], at: [0.8], move: (t) => ask.map((x) => x * bump(t)) };
  for (const data of [sampled, compressed, keyed]) {
    const format = formatOf(data), elbow = (d, f) => jointsOf(d, format.valuesAt(d, f), skeleton).at[3];
    const solver = solverFor(data, skeleton, curve, 24), after = fieldEdited(data, solver, curve, field);
    assert.ok(solver.ids.length, `${format.id}: channels move the elbow`);
    // (components move only as their few directions can, so within a share of the move)
    elbow(after, 24).forEach((v, e) => near(v - elbow(data, 24)[e], ask[e], format.id === 'components' ? 0.4 * Math.hypot(...ask) : 0.05 * Math.hypot(...ask), `${format.id}: the elbow moved as asked`));
    elbow(after, 3).forEach((v, e) => near(v, elbow(data, 3)[e], 1e-9, `${format.id}: the elbow stays outside the window`));
    valuesNear(Array.from(format.valuesAt(withEdits(data, editsOf(after)), 24)), Array.from(format.valuesAt(after, 24)), 1e-12, `${format.id}: its edits are what it keeps`);
    const plays = (d) => { const p = compileClip(ClipBody.parse({ data: { body: d } }), resolve); return p.poseOver(p.evaluate(24 / FPS), 'body', new Float64Array(19)); };
    // (let go, the warp is folded into keys: at a tolerance near 0 it plays as held, and keys outside the window are kept)
    const kept = withEdits(after, settled(editsOf(after), FPS, () => 1e-7));
    valuesNear(Array.from(plays(kept)), Array.from(format.valuesAt(after, 24)), 1e-5, `${format.id}: the edit plays once let go`);
    valuesNear(Array.from(formatOf(folded(after)).valuesAt(folded(after), 24)), Array.from(format.valuesAt(after, 24)), 1e-4, `${format.id}: folded as edited`);
  }
  // (a twist turns the elbow about its place and keeps the place, in a mirrored view as in a plain one)
  const twist = [0.03, 0, 0], twistField = { window: [0.4, 1.2], at: [0.8], move: () => [0, 0, 0], turn: (t) => twist.map((x) => x * bump(t)) };
  for (const view of [(v) => v, ([x, y, z]) => [-x, y, z]]) {
    const pose = (d) => jointsOf(d, formatOf(d).valuesAt(d, 24), skeleton), twisted = fieldEdited(sampled, solverFor(sampled, skeleton, curve, 24, { turns: true }), { ...curve, unturn: view }, twistField);
    const turned = qlog(qmul(pose(twisted).rot[3], qconj(pose(sampled).rot[3]))), wanted = view(twist).map((v) => v * view([1, 0, 0])[0]);
    turned.forEach((v, e) => near(v, wanted[e], 0.2 * Math.hypot(...twist), `the elbow turned as asked [${e}]`));
    pose(twisted).at[3].forEach((v, e) => near(v, pose(sampled).at[3][e], 0.002, `the elbow kept its place [${e}]`));
  }
  // (baking between formats keeps what plays)
  for (const [to, eps] of [['samples', 1e-6], ['components', 1e-2], ['keys', 2e-3]]) {
    const baked = bake(keyed, to); assert.equal(formatOf(baked).id, to);
    valuesNear(Array.from(formatOf(baked).valuesAt(baked, 20)), Array.from(formatOf(keyed).valuesAt(keyed, 20)), eps, `keys baked to ${to}`);
  }
  assert.equal(frameCount('body', bake(sampled, 'samples', { fps: 60 })), 4 * FPS + 1, 'samples at another rate');
  // (keyed, as few keys as keep each joint within its tolerance; a body kept as keys never gains any)
  for (const poses of [true, false]) {
    const reduced = bake(sampled, 'keys', { tolerance: { poses } }), keys = reduced.fcurves.reduce((a, c) => a + c.keys.length, 0), worst = compared('body', sampled, played('body', reduced));
    assert.ok(keys < sampled.values.length / 4, `reduced to ${keys} keys`);
    assert.ok(worst.cm <= 0.5 && worst.deg <= 0.5, `reduced within 0.5 cm and 0.5 deg: ${worst.cm.toFixed(3)} cm, ${worst.deg.toFixed(3)} deg`);
  }
  assert.ok(bake(keyed, 'keys').fcurves.reduce((a, c) => a + c.keys.length, 0) <= keyed.fcurves.reduce((a, c) => a + c.keys.length, 0), 'keys never gain keys');
}
// ---- poses: a Clip of one frame, its values the parts it keys, blended along the shortest way
{
  const turn = [Math.cos(0.5), Math.sin(0.5), 0, 0], posed = ClipBody.parse({ data: { body: keyPose({ ...keysBody([]), frames: 1 }, 0, { RightElbow: turn }) } });
  const none = () => null, long = ClipBody.parse({ data: { body: keyPose(keysBody([]), 0, { RightElbow: turn }) } });
  assert.ok(isPose(posed, none) && !isPose(long, none), 'one frame is a pose, a second is not');
  assert.deepEqual(Object.keys(poseValues(posed, none).body), ['RightElbow'], 'a pose keys only its parts');
  near(mixed('body', 'RightElbow', [1, 0, 0, 0], turn, 0.5)[1], Math.sin(0.25), 1e-3, 'half a pose is half its turn');
}
// ---- IK in a Clip: the hand held on its target as the shoulder moves, a straight arm bending the natural way, its
// target keyed at a pose's end (an edit at the Clip's only frame), and the pose kept when IK is cleared
{
  const names = ['Hips', 'Chest', 'LeftShoulder', 'LeftElbow', 'LeftWrist'], skeleton = { names, parents: [-1, 0, 1, 2, 3], rest: [[0, 0, 0], [0, 0.4, 0], [0.2, 0.1, 0], [0.3, 0, 0], [0.25, 0, 0]] };
  const at = (d, n) => jointsOf(d, formatOf(d).valuesAt(d, 0, null), skeleton).at[names.indexOf(n)], sub3 = (a, b) => a.map((v, e) => v - b[e]);
  const pose = ClipBody.parse({ data: { body: keyPose({ ...keysBody([]), frames: 1 }, 0, { root: [0, 1, 0] }) } }), withArm = withIk(pose, 'left_arm', skeleton);
  assert.deepEqual(ikLimbs(withArm), ['left_arm'], 'IK on the left arm');
  at(withArm.data.body, 'LeftWrist').forEach((v, e) => near(targetAt(withArm.data.points, 'left_arm', 0)[e], v, 1e-9, `its target on the hand [${e}]`));
  const reach = [0.25, 1.4, 0.3], moved = { ...withArm, data: { ...withArm.data, points: targetMoved(withArm.data.points, 'left_arm', () => sub3(reach, at(withArm.data.body, 'LeftWrist')), { window: [-Infinity, Infinity], at: [0] }) } };
  const solved = { ...moved, data: { ...moved.data, body: ikSynced(moved, skeleton) } };
  at(solved.data.body, 'LeftWrist').forEach((v, e) => near(v, reach[e], 1e-6, `the hand on its target [${e}]`));
  assert.ok(at(solved.data.body, 'LeftElbow')[1] < 1.5 - 0.05, 'a straight arm bends its elbow down');
  const lowered = { ...solved, data: { ...solved.data, body: keyPose(solved.data.body, 0, { root: [0, 0.9, 0] }) } };
  at(ikSynced(lowered, skeleton), 'LeftWrist').forEach((v, e) => near(v, reach[e], 1e-6, `the hand stays as the body lowers [${e}]`));
  const cleared = withoutIk(solved, 'left_arm');
  assert.ok(!ikLimbs(cleared).length && !cleared.data.points && !cleared.inputs.length, 'cleared, no IK is left');
  at(cleared.data.body, 'LeftWrist').forEach((v, e) => near(v, reach[e], 1e-6, `cleared, the pose stays [${e}]`));
}
// the Clips Aya's people stand in: upright all the way round, their hands by their hips
for (const key of shippedClips) {
  const w = jointPoses(played('body', resolver({})(key).data.body)), at = (p, n) => p[GAME_SKELETON.names.indexOf(n)].at, mid = (p, n) => at(p, `Left${n}`).map((v, e) => (v + at(p, `Right${n}`)[e]) / 2);
  for (const p of w) {
    const [hips, wrists, neck] = [mid(p, 'Hip'), mid(p, 'Wrist'), at(p, 'Neck')], rise = neck[1] - hips[1];
    assert.ok(Math.hypot(neck[0] - hips[0], neck[2] - hips[2]) < rise * Math.tan(10 * Math.PI / 180), `${key}: its trunk within 10 degrees of upright`);
    assert.ok(Math.abs(wrists[2] - hips[2]) < 0.15, `${key}: its hands by its hips`);
  }
}

console.log('clips ok');

{ // (a capture's qualities: computed caches of its raw channels, an edit leaving its data authored)
  const { captureOf, derived, playedData, sigOf } = await import('./captured.js');
  const n = 60, raw = { shapes: { fps: 30, parts: ['jawOpen', 'eyeBlinkLeft'], values: Array.from({ length: n }, (_, f) => [Math.sin(f / 9) * 0.5 + 0.5, f > 30 ? 1 : 0]).flat() } };
  const c = captureOf(raw), clip = { raw, ...c };
  assert.ok(derived(clip, 'shapes'), 'its data made from its capture');
  assert.equal(playedData(clip, 'full').shapes, raw.shapes, 'Full plays the capture itself');
  assert.equal(playedData(clip, 'draft').shapes, clip.data.shapes, 'a quality not made yet plays the next finer one');
  const edited = { ...clip, data: { shapes: { ...clip.data.shapes, fps: 24 } } };
  assert.ok(!derived(edited, 'shapes') && playedData(edited, 'full').shapes === edited.data.shapes, 'an edit leaves it authored, played as it is');
  const moved = { ...clip, raw: { shapes: { ...raw.shapes, values: raw.shapes.values.map((v) => v * 0.9) } } };
  assert.ok(!derived(moved, 'shapes') && sigOf(moved.raw.shapes) !== sigOf(raw.shapes), 'a changed capture no longer matches its data');
  await new Promise((done) => setTimeout(done, 50));
  assert.notEqual(playedData(clip, 'draft').shapes, clip.data.shapes, 'asking for it made it, for the plays after');
// a skin's authored normals: kept at rest, turned as its surface turns, left where nothing moves
{
  const { normalsFollowing } = await import('./face-cage.js');
  const rest = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 9, 0, 0, 10, 0, 0, 9, 1, 0]), indices = [0, 1, 2, 3, 4, 5], authored = Float32Array.from(Array(6).fill([0, 0.6, 0.8]).flat());
  const follow = normalsFollowing(rest, indices, authored, [0, 1, 2]), close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);
  assert.ok(close(follow(rest, authored.slice()), authored), 'authored normals kept at rest');
  const a = 0.7, turn = ([x, y, z]) => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)], turned = Float32Array.from([0, 3, 6].flatMap((i) => turn(rest.slice(i, i + 3))).concat(Array.from(rest.slice(9)))), n = follow(turned, authored.slice());
  assert.ok(close(n.slice(0, 3), turn([0, 0.6, 0.8])) && close(n.slice(9), authored.slice(9)), 'normals turned with their surface');
}
  console.log('captured ok');
}
