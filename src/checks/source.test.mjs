// node src/checks/source.test.mjs: the source checks and the clip decision on synthetic clips with known answers
import assert from 'node:assert/strict';
import { judgeClip, cleaned, clipTrack } from './clips.js';
import { judge } from './reading.js';

// a chain of hips, neck and head, its head turning about the neck by `yaw(i)` degrees each frame, walking forward
const FPS = 30, skel = { names: ['Hips', 'Neck', 'Head'], parents: [-1, 0, 1], offsets: [[0, 0, 0], [0, 0.5, 0], [0, 0.2, 0]] };
const about = (deg) => { const h = deg * Math.PI / 360; return [Math.cos(h), 0, Math.sin(h), 0]; };
const clip = (n, yaw) => Array.from({ length: n }, (_, i) => ({ root: [0, 1, i * 0.04], q: [[1, 0, 0, 0], about(yaw(i)), [1, 0, 0, 0]] }));
const sway = (i) => 10 * Math.sin(i / 8);

// a clean clip: nothing found, kept whole
const calm = judgeClip(clip(120, sway), skel);
assert.deepEqual([calm.grade, calm.spans, calm.decision.keep, calm.decision.repair], ['clean', [], [0, 120], []]);

// a start whose neck sits twisted 80 degrees for four frames and swings back by frame 6: a transient, trimmed with
// its margin (0.1 s); the range of motion the twist breaks is in the trimmed part
const settling = judgeClip(clip(120, (i) => (i < 4 ? 80 : i < 6 ? 80 - 35 * (i - 3) : sway(i))), skel);
assert.ok(settling.spans.some((s) => s.check === 'transient' && s.from === 0 && s.joints.includes('Neck')));
assert.ok(settling.spans.some((s) => s.check === 'rom' && s.from === 0));
assert.equal(settling.grade, 'fixed'); assert.equal(settling.decision.keep[1], 120); assert.ok(settling.decision.keep[0] >= 6 && settling.decision.keep[0] <= 12);

// a frame mid-clip whose neck jumps 60 degrees and back: a pop, repaired by interpolating across it
const popped = judgeClip(clip(120, (i) => (i === 60 ? sway(i) + 60 : sway(i))), skel);
assert.deepEqual(popped.decision.repair, [[60, 60]]); assert.equal(popped.grade, 'fixed');
const mended = cleaned(clip(120, (i) => (i === 60 ? sway(i) + 60 : sway(i))), popped.decision);
assert.ok(Math.abs(2 * Math.acos(mended[60].q[1][0]) * 180 / Math.PI - Math.abs(sway(60))) < 1);

// a turn past 180 degrees each way wraps without a jump: a quaternion's sign flip is no turn, and a steady spin is no pop
const spun = judgeClip(clip(120, (i) => 3 * i), skel);
assert.ok(!spun.spans.some((s) => ['transient', 'pop', 'flip', 'joint-speed'].includes(s.check)));
const flipped = clip(120, sway); flipped.forEach((f, i) => { if (i % 2) f.q[1] = f.q[1].map((v) => -v); });
assert.deepEqual(judgeClip(flipped, skel).spans.filter((s) => s.check !== 'rom'), []);

// a root jumping 2 m in a frame teleports; frames repeated stand frozen; without rotations the rotation checks read none
const jumped = clip(120, sway); for (let i = 70; i < 120; i++) jumped[i].root = [2, 1, i * 0.04];
assert.ok(judgeClip(jumped, skel).spans.some((s) => s.check === 'teleport' && s.from === 70));
const held = clip(120, (i) => sway(Math.min(i, 100))); held.forEach((f, i) => { if (i > 100) f.root = held[100].root; });
assert.ok(judgeClip(held, skel).spans.some((s) => s.check === 'frozen' && s.to === 119));
const { frames, ...rest } = clipTrack(clip(30, sway), skel, FPS), bare = { ...rest, frames: frames.map(({ rotations, ...f }) => f) };
assert.deepEqual(judge(bare, [{ id: 'transient' }, { id: 'rom' }]).rom.spans, []);
// a run whose planted foot drifts along the travel (a belt run put back over ground at the wrong speed) is flagged by
// its toes; one whose planted foot stands is not
const run = (drift) => ({ names: ['Hips', 'RightToe', 'LeftToe'], parents: [-1, 0, 0], frames: Array.from({ length: 300 }, (_, i) => {
  const t = i / FPS, z = 3 * t, side = Math.floor(t * 3) % 2, planted = (Math.floor(t * 3) / 3) * 3 + 0.5 + drift * (t % (1 / 3));
  const toe = (k) => (k === side ? [0, 0, planted] : [0, 0.2, z + 0.3]);
  return { dt: 1 / FPS, at: [0, 1, z], joints: [[0, 1, z], toe(0), toe(1)] };
}) });
assert.ok(judge(run(0.4), [{ id: 'drift' }]).drift.spans.length > 0);
assert.deepEqual(judge(run(0), [{ id: 'drift' }]).drift.spans, []);
console.log('source checks ok');
