// Pins on the named scene "rocking stance" (2 s at 30 fps: a stance whose hips bob, sway round and creep ahead, so the
// planted right foot skates): the right foot pinned from 0.5 to 1.5 s holds still in the Clip's world, eases in and out
// with no jump in its speed; the
// right hand switched from World to the hips at 1 s keeps its place there (no pop); retiming moves the pin's range with
// its marker; baking keeps the pin in the frames, its node muted or cleared.
import assert from 'node:assert/strict';
import { ClipBody } from './clip.js';
import { GAME_SKELETON } from '../motion/bones.js';
import { pinned, pinnedPose, pinsBaked, pinsOf, spaceSwitched, targetFor, unpinned } from './pin.js';
import { retimeSpan } from './retime.js';
import { compileClip } from './program.js';
import { jointsOf } from './curve-edit.js';
import { duringWeight } from '../motion/stack.js';
import '../motion/layers/two-bone-ik.js';

const FPS = 30, skeleton = { ...GAME_SKELETON, meanQ: GAME_SKELETON.names.map(() => [1, 0, 0, 0]) }, PARTS = ['root', ...GAME_SKELETON.names];
const about = (axis, a) => [Math.cos(a / 2), ...axis.map((v) => v * Math.sin(a / 2))];
const pose = (t) => PARTS.flatMap((p) => (p === 'root' ? [0, 0.85 + 0.03 * Math.sin(4 * t), 0.03 * t] : p === 'Hips' ? about([0, 1, 0], 0.15 * Math.sin(3 * t))
  : p === 'RightHip' ? about([1, 0, 0], 0.2) : p === 'RightKnee' ? about([1, 0, 0], -0.4) : p === 'Chest' ? about([0, 1, 0], 0.3 * Math.sin(2 * t))
  : p === 'RightShoulder' ? about([0, 0, 1], -1) : p === 'RightElbow' ? about([0, 1, 0], 1.2) : [1, 0, 0, 0]));
const rock = ClipBody.parse({ data: { body: { fps: FPS, parts: PARTS, values: Array.from({ length: 2 * FPS }, (_, f) => pose(f / FPS)).flat() } } });
const resolve = () => null, end = (clip, t, bone) => pinnedPose(clip, resolve, t, skeleton).at[skeleton.names.indexOf(bone)];
const cm = (a, b) => Math.hypot(...a.map((v, e) => v - b[e])) * 100;

// the right foot pinned from 0.5 to 1.5 s: still within the range while the hips move
const foot = pinned(rock, resolve, 'right_leg', { range: [0.5, 1.5] }, skeleton), held = end(foot, 0.5, 'RightAnkle');
assert.equal(pinsOf(foot).length, 1); assert.equal(foot.markers.length, 1);
let slip = 0;
for (let t = 0.5; t <= 1.5 + 1e-9; t += 1 / 120) slip = Math.max(slip, cm(end(foot, t, 'RightAnkle'), held));
console.log(`pinned foot strays ${slip.toFixed(4)} cm over the range; the hips travel ${cm(end(rock, 0.5, 'Hips'), end(rock, 1.5, 'Hips')).toFixed(1)} cm`);
assert.ok(slip < 0.1);
// eased in and out: its weight smooth, and the foot's speed changing a frame no more than the motion's own does
assert.equal(duringWeight([0.5, 1.5], 0.1, 0.4), 0); assert.equal(duringWeight([0.5, 1.5], 0.1, 0.5), 1);
const jump = (clip) => { const at = Array.from({ length: 2 * 120 }, (_, i) => end(clip, i / 120, 'RightAnkle')), v = at.slice(1).map((p, i) => cm(p, at[i]) * 120 / 100); return Math.max(...v.slice(1).map((x, i) => Math.abs(x - v[i]) * 120)); };
console.log(`the foot's speed change a step (m/s a s): free ${jump(rock).toFixed(2)}, pinned ${jump(foot).toFixed(2)}`);
assert.ok(jump(foot) < 3 * jump(rock));

// the right hand pinned, then switched to the hips at 1 s: no pop there, where keeping the target as numbers would jump
const hand = pinned(rock, resolve, 'right_arm', { range: [0.5, 1.5] }, skeleton), { clip: switched, pop } = spaceSwitched(hand, resolve, 'right_arm', 1, { space: 'socket', socket: 'Hips' }, skeleton);
console.log(`space switch pop: ${pop.kept.toFixed(2)} cm kept as numbers, ${pop.measured.toFixed(4)} cm measured again`);
assert.ok(pop.measured < 0.01 && pop.kept > 1);
assert.equal(switched.markers.length, 2); assert.equal(switched.markers[0].end, 1);
// after it, the hand rides with the hips
const offset = (t) => { const p = pinnedPose(switched, resolve, t, skeleton); return targetFor('socket', 'Hips', p.at[skeleton.names.indexOf('RightWrist')], p, skeleton); };
assert.ok(cm(offset(1.2), offset(1.45)) < 0.1, 'held by the hips');

// retimed (its start slowed to last twice as long, by a Time Warp), the pin's range plays later with its marker
const later = retimeSpan(foot, [0, 0.5], [0, 1]);
const range = compileClip(later, resolve).ranges[pinsOf(later)[0].during.marker];
assert.ok(Math.abs(range[0] - 1) < 2e-3 && Math.abs(range[1] - 2) < 2e-3, `the range plays at ${range}`);
let slipped = 0;
for (let t = 1; t <= 2 - 1e-9; t += 1 / 60) slipped = Math.max(slipped, cm(end(later, t, 'RightAnkle'), held));
assert.ok(slipped < 0.1, `retimed, the foot still holds: ${slipped}`);

// baked: the frames hold the foot, the pin muted, or cleared
const baked = pinsBaked(foot, resolve, FPS, skeleton), frame = (d, f) => jointsOf(d, d.values.slice(f * d.values.length / (2 * FPS), (f + 1) * d.values.length / (2 * FPS)), skeleton).at[skeleton.names.indexOf('RightAnkle')];
assert.ok(cm(frame(baked.data.body, 45), held) < 0.1); assert.equal(baked.layers[0].enabled, false);
assert.equal(pinsBaked(foot, resolve, FPS, skeleton, { clear: true }).layers.length, 0);
// unpinned: its node and the marker made for it gone
assert.deepEqual([unpinned(foot, 'right_leg').layers.length, unpinned(foot, 'right_leg').markers.length], [0, 0]);
console.log('pin: ok');
