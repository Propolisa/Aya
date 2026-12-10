// node src/timeline/timeline.test.mjs
import assert from 'node:assert/strict';
import { createTree, ghostFrames } from './tree.js';
import { replay } from './replay.js';
import { layoutOf, metricFrame, pack, unpack } from './frame.js';
import { checks, judge } from '../checks/index.js';
import { Recording, branchesFrom, historyFrom, recordingFrom } from './recording.js';
import { fixtureModel } from '../motion/fixtures/model.mjs';
import { loadModel } from '../motion/model.js';
import { createCharacter } from '../motion/runtime.js';

// a small deterministic runtime: a body steered by its inputs, with a seeded draw in its state
function toyRuntime() {
  let s = { x: 0, v: 0, seed: 7 };
  const draw = () => { s.seed = (s.seed * 1103515245 + 12345) % 2147483648; return s.seed / 2147483648; };
  return {
    step(dt, input) { s.v += (input.push - s.v) * dt * 4 + (draw() - 0.5) * 0.1; s.x += s.v * dt; },
    pose: () => [s.x, s.v],
    save: () => ({ ...s }),
    load: (state) => { s = { ...state }; },
  };
}
const inputAt = (i) => ({ push: Math.sin(i * 0.05) * 3 });
const stepAt = (i) => 1 / 60 + (i % 7) * 0.001;

function play(tree, runtime, from, n) {
  for (let i = from; i < from + n; i++) {
    const dt = stepAt(i), input = inputAt(i);
    runtime.step(dt, input);
    tree.push({ dt, input, pose: runtime.pose(), snapshot: runtime.save });
  }
}
function restore(history, runtime, s) {
  const plan = history.restorePlan(s);
  runtime.load(plan.state);
  for (const [dt, input] of plan.inputs) runtime.step(dt, input);
  return plan;
}

// the window: frames older than its seconds let go; frames found by time
{
  const t = createTree({ stride: 2, seconds: 2, every: 0.25 }), rt = toyRuntime();
  play(t, rt, 0, 600);
  const h = t.path(t.tip);
  assert.ok(h.head() - h.time(h.first) <= 2 + 1e-9, 'keeps no more than its seconds');
  assert.ok(h.head() - h.time(h.first) > 1.9, 'keeps all of its seconds');
  assert.equal(h.end, 600);
  const s = h.frameAt(h.head() - 1);
  assert.ok(h.time(s) <= h.head() - 1 && h.time(s + 1) > h.head() - 1, 'frameAt finds the frame at a time');
  assert.equal(h.frameAt(-5), h.first, 'before the first frame, the first');
  assert.ok(t.snapshots >= 7 && t.snapshots <= 9, `a snapshot every 0.25 s (${t.snapshots})`);
}

// restore to any frame: the snapshot before it and its inputs give the frame exactly
{
  const t = createTree({ stride: 2, seconds: 60, every: 0.25 }), rt = toyRuntime();
  play(t, rt, 0, 900);
  const h = t.path(t.tip);
  for (const s of [h.first + 3, 100, 317, 640, h.end - 1]) {
    const plan = restore(h, rt, s);
    assert.ok(plan.inputs.length < 0.25 * 60 + 2, 'a few inputs at most to simulate');
    assert.deepEqual(Array.from(h.pose(s)), rt.pose().map(Math.fround), `frame ${s} restored exactly`);
  }
}

// resuming from a frame scrubbed back to forks a branch there: what came after stays on its own branch, every frame of
// either chain restores exactly, and play resumed from a branch's newest frame goes on along it
{
  const t = createTree({ stride: 2, seconds: 60, every: 0.25 }), rt = toyRuntime();
  play(t, rt, 0, 300);
  const main = t.path(t.tip), at = 200, oldPose = Array.from(main.pose(250));
  restore(main, rt, at);
  const side = t.fork(main, at);
  assert.notEqual(side, main.id, 'a new branch');
  rt.step(0.05, { push: -9 }); t.push({ dt: 0.05, input: { push: -9 }, pose: rt.pose(), snapshot: rt.save });
  play(t, rt, 202, 98);
  const h = t.path(side);
  assert.equal(h.end, 300, 'its frames follow the fork frame');
  assert.equal(h.owner(at).id, main.id, 'the chain runs through the parent up to the fork');
  assert.deepEqual(Array.from(main.pose(250)), oldPose, 'the play after the fork stays');
  assert.notDeepEqual(Array.from(h.pose(250)), oldPose, 'the branch plays its own');
  assert.ok(Math.abs(h.time(at + 1) - (main.time(at) + 0.05)) < 1e-9, 'its time goes on from the fork');
  for (const [view, s] of [[h, 205], [h, 280], [main, 280], [h, at - 3]]) {
    restore(view, rt, s);
    assert.deepEqual(Array.from(view.pose(s)), rt.pose().map(Math.fround), `branch ${view.id} frame ${s} restored exactly`);
  }
  assert.deepEqual(h.segments().map((g) => [g.id, g.s0, g.s1]), [[main.id, 0, at], [side, at + 1, 299]]);
  assert.equal(t.fork(main, main.end - 1), main.id, 'resumed from its newest frame, a branch goes on');
  const second = t.fork(main, at);
  assert.ok(second !== side && second !== main.id, 'a second fork at the same frame is a branch of its own');
  assert.equal(t.joining(main.id, 1, side, 4), side, 'a range from the parent onto a branch runs along the branch');
  assert.equal(t.joining(second, 1, side, 4), side, 'between siblings, along the later one');
  ghostsAlong(h, main.id, side, h.time(at));
  // a range's edge dragged: the other end kept, along the chain joining them
  const fork = h.time(at), range = { from: fork - 1, to: fork + 1, branch: side };
  assert.deepEqual(t.withEdge(range, 'to', fork + 0.5, main.id), { from: fork - 1, to: fork + 0.5, branch: side }, 'over the parent lane, the end stays on the branch');
  assert.deepEqual(t.withEdge(range, 'from', fork - 2), { from: fork - 2, to: fork + 1, branch: side }, 'the start moved back along the chain');
  assert.deepEqual(t.withEdge(range, 'from', fork + 1.5), { from: fork + 1, to: fork + 1.5, branch: side }, 'dragged past the other end, the ends swap');
  assert.equal(t.withEdge({ from: 1, to: 2, branch: main.id }, 'to', fork + 1, side).branch, side, 'the end dragged onto a branch takes the range along it');
}

// onion skin ghosts: snapped to multiples of their spacing, a small scrub keeps them all and a step past one keeps all
// but one at each end; unsnapped, a small scrub moves them all
function ghostsAlong(h, parent, branch, fork) {
  const every = 0.25, counts = { before: 3, after: 4, every }, keys = (t, snap = true) => ghostFrames(h, t, { ...counts, snap }).map((g) => g.key);
  const t = fork + 0.03, step = Math.floor(t / every) * every;
  const ghosts = ghostFrames(h, t, counts);
  assert.equal(ghosts.length, 7, 'as many ghosts as asked');
  for (const g of ghosts) {
    const multiple = Math.ceil(h.time(g.s) / every - 1e-9) * every;
    assert.ok(h.time(g.s + 1) > multiple + 1e-9, `ghost ${g.key} is the frame at a multiple of ${every} s`);
  }
  assert.deepEqual(ghosts.filter((g) => g.side < 0).map((g) => g.rank), [3, 2, 1], 'ranked from the nearest');
  assert.ok(ghosts.some((g) => g.key.startsWith(`${parent}:`)) && ghosts.some((g) => g.key.startsWith(`${branch}:`)), 'along the chain, across the fork');
  assert.deepEqual(keys(step + 0.2), keys(step + 0.01), 'a scrub within a step keeps every ghost');
  const next = keys(step + every + 0.01), now = keys(step + 0.01), kept = next.filter((k) => now.includes(k));
  assert.equal(kept.length, 6, 'a step on keeps all but one');
  assert.ok(!now.includes(next.at(-1)) && !next.includes(now[0]), 'adding one at the newer end and dropping one at the older');
  assert.equal(keys(step + 0.1, false).filter((k) => keys(step + 0.01, false).includes(k)).length, 0, 'unsnapped, a small scrub moves every ghost');
}

// memory: past its budget, the branches shown least recently let go (never the one played into or shown)
{
  const t = createTree({ stride: 2, seconds: 600, every: 0.25, budget: 1000 }), rt = toyRuntime();
  play(t, rt, 0, 400);
  const main = t.path(t.tip), forks = [100, 200, 300].map((at) => { restore(main, rt, at); const id = t.fork(main, at); play(t, rt, at + 1, 150); return id; });
  t.show(forks[0]);
  restore(main, rt, 350); t.fork(main, 350); play(t, rt, 351, 200);
  const left = t.branches().map((b) => b.id);
  assert.ok(t.count <= 1000, `within its budget (${t.count})`);
  assert.ok(left.includes(forks[0]) && left.includes(t.tip) && left.includes(main.id), 'the branch shown, the one played into and their chains stay');
  assert.ok(!left.includes(forks[1]), 'the least recently shown lets go first');
}

// frames packed and read back, as the checks read them
{
  const layout = layoutOf({ kind: 'body', joints: 3, tips: 1 }), pose = new Float32Array(layout.stride);
  pack(layout, pose, { joints: [[0, 1, 0], [0, 0.1, 0.2], [0.5, 1, 0]], at: [1, 0, 2], heading: 0.5, base: 0.25, contact: [1, 0.5, 0, 0], camera: [1, 2, 3, 4, 5, 6, 7] });
  const u = unpack(layout, pose);
  assert.deepEqual(u.joints[1].map((v) => +v.toFixed(3)), [0, 0.1, 0.2]);
  assert.equal(u.heading, 0.5);
  const f = metricFrame(layout, pose, { dt: 0.02, note: { row: 'walk', move: null }, skeleton: { names: ['Hips', 'RightToe', 'RightWrist'], parents: [-1, 0, 0] }, ground: () => 0 });
  assert.equal(f.contact.RightToe, 0.5);
  assert.equal(f.row, 'walk');
  assert.deepEqual(f.hands, [1]);
}
// a frame with no ground under it (walked off the world) packs, reads back no ground and no hand heights, and every
// check reads it as no ground rather than failing
{
  const names = ['Hips', 'Head', 'LeftAnkle', 'LeftToe', 'RightAnkle', 'RightToe', 'LeftWrist', 'RightWrist'], layout = layoutOf({ kind: 'character', joints: names.length, plausible: true });
  const skeleton = { names, parents: names.map(() => -1) }, frames = Array.from({ length: 30 }, (_, i) => {
    const pose = pack(layout, new Float32Array(layout.stride), { joints: names.map((_, j) => [0.1 * j, 1, i * 0.05]), at: [0, 0, i * 0.05], heading: 0, base: i < 15 ? 0 : null, contact: [1, 1, 1, 1], camera: [0, 0, 0, 0, 0, 0, 1], plausible: null });
    return metricFrame(layout, pose, { dt: 1 / 30, note: null, skeleton, ground: () => null });
  });
  assert.equal(unpack(layout, pack(layout, new Float32Array(layout.stride), { base: null })).base, null);
  assert.equal(frames[20].base, null);
  assert.equal(frames[20].plausibility, null);
  assert.deepEqual(frames[0].hands, [1, 1], 'hands over the ground the frame stands on');
  assert.deepEqual(frames[20].hands, [null, null]);
  const results = judge({ names, parents: skeleton.parents, frames }, [...checks.keys()].map((id) => ({ id, settings: {} })));
  for (const [id, r] of Object.entries(results)) assert.ok(r.problems.every((x) => typeof x === 'string'), id);
}

// a Recording round trip: what is kept from the history, through the schema and JSON, gives the same frames, series and
// readouts; one kept before branches opens; a fork inside the span is kept and opens as a branch of its own
{
  const layout = layoutOf({ kind: 'toy', joints: 1 }), t = createTree({ stride: layout.stride, seconds: 60 }), h = t.path(t.tip), rt = toyRuntime(), WALK = { row: 'walk' }, RUN = { row: 'run' };
  for (let i = 0; i < 240; i++) {
    rt.step(stepAt(i), inputAt(i));
    const pose = pack(layout, new Float32Array(layout.stride), { joints: [[rt.pose()[0], 1, 0]], at: [rt.pose()[0], 0, 0] });
    const s = t.push({ dt: stepAt(i), input: inputAt(i), note: i < 120 ? WALK : RUN, pose, snapshot: rt.save, ...(i % 6 === 0 && { readout: { speed: i } }) });
    h.setValue('speed', s, rt.pose()[1]);
  }
  const checks = [{ id: 'speed', label: 'Speed', unit: 'm/s', limit: 2, settings: {} }];
  const keep = (id, extra = {}) => Recording.schema.parse(JSON.parse(JSON.stringify({ id, name: id, ...recordingFrom(h, 60, 180, { layout, names: ['Hips'], parents: [-1], runtime: 'toy', start: { position: [0, 0, 0], heading: 0 }, checks }), ...extra })));
  const block = keep('r1'), { history: back } = historyFrom(block);
  assert.equal(back.count, 121);
  assert.ok(Math.abs(block.duration - (h.time(180) - h.time(59))) < 1e-9, 'its duration');
  for (const j of [0, 50, 120]) {
    assert.deepEqual(Array.from(back.pose(j)), Array.from(h.pose(60 + j)), `frame ${j} as kept`);
    assert.ok(Math.abs(back.time(j) - (h.time(60 + j) - h.time(59))) < 1e-9, `frame ${j}'s time`);
    assert.equal(back.value('speed', j), h.value('speed', 60 + j), `series at ${j}`);
    assert.deepEqual(back.input(j), inputAt(60 + j));
  }
  assert.equal(back.note(30).row, 'walk'); assert.equal(back.note(100).row, 'run');
  assert.ok(block.notes.filter(Boolean).length <= 2, 'a note is kept where it changes');
  assert.deepEqual(back.readout(5), { speed: 60 }, 'the readout kept at or before a frame');
  assert.deepEqual(block.branches, [], 'one kept without forks is the tree that never forks');
  const { branches: _, readouts: __, ...old } = block;
  assert.equal(historyFrom(Recording.schema.parse(old)).history.count, 121, 'one kept before branches opens');

  t.fork(h, 150);
  for (let i = 0; i < 40; i++) { const s = t.push({ dt: 0.02, input: { push: i }, pose: pack(layout, new Float32Array(layout.stride), { at: [i, 0, 0] }) }); t.path(t.tip).setValue('speed', s, -i); }
  const side = t.tip, forked = keep('r2', { branches: branchesFrom(t, h, 60, 180, ['speed']) });
  assert.equal(forked.branches.length, 1); assert.equal(forked.branches[0].fork, 90);
  const opened = historyFrom(forked), branch = opened.tree.branches().find((b) => b.parent !== null), view = opened.tree.path(branch.id);
  assert.equal(view.count, 91 + 40, "the branch's chain: the frames up to its fork and its own");
  assert.ok(Math.abs(view.time(91) - (back.time(90) + 0.02)) < 1e-9, "it goes on from its fork's time");
  assert.equal(view.value('speed', 91 + 39), -39, 'with its series');
  assert.deepEqual(Array.from(view.pose(100)), Array.from(t.path(side).pose(160)), 'and its frames');
}

// a Character restores exactly too: its saved state and the inputs since give the same pose
{
  const model = loadModel((await fixtureModel()).bytes), character = createCharacter(model), world = { ground: () => 0 };
  const t = createTree({ stride: model.skeleton.names.length * 4, seconds: 60, every: 0.25 }), h = t.path(t.tip);
  const intent = (i) => ({ velocity: [Math.sin(i / 40) * 2, 1.2 + Math.cos(i / 25)], ...(i % 97 === 50 && { action: 'jump' }) });
  for (let i = 0; i < 360; i++) t.push({ dt: stepAt(i), input: intent(i), pose: character.update(stepAt(i), { intent: intent(i), world }).pose, snapshot: character.save });
  for (const s of [40, 177, 301]) {
    const plan = h.restorePlan(s); character.load(plan.state);
    let pose = null; for (const [dt, input] of plan.inputs) pose = character.update(dt, { intent: input, world }).pose;
    assert.deepEqual(Array.from(pose ?? []).map(Math.fround), plan.inputs.length ? Array.from(h.pose(s)) : [], `the Character's frame ${s} restored exactly`);
  }
}

// settings versions: a toy runtime whose gain is its setting, each version a gain
{
  const gains = { a: 1, b: 2.5, c: 0.2 };
  const runtime = (rt) => ({ configure: (v) => { rt.gain = gains[v]; }, load: rt.load, step: (dt, input) => { rt.step(dt, { push: input.push * rt.gain }); return { pose: rt.pose(), snapshot: rt.save }; } });
  const playAs = (t, rt, v, from, n) => { for (let i = from; i < from + n; i++) { const dt = stepAt(i), input = inputAt(i); rt.step(dt, { push: input.push * gains[v] }); t.push({ dt, input, pose: rt.pose(), snapshot: rt.save, settings: v }); } };
  const restoreAs = (view, rt, s) => { const r = runtime(rt), plan = view.restorePlan(s); r.configure(view.settingsAt(plan.from)); r.load(plan.state); for (const [dt, input] of plan.inputs) r.step(dt, input); return rt.pose(); };
  const drain = (steps) => { let n = 0; for (const _ of steps) n++; return n; };

  // a settings fork replays the parent's later inputs under the new settings, beside the parent, and diverges
  const t = createTree({ stride: 2, seconds: 60, every: 0.25 }), rt = toyRuntime();
  playAs(t, rt, 'a', 0, 300);
  const main = t.path(t.tip), at = 150, before = Array.from(main.pose(250));
  const side = t.branchOff(main, at, 'b'), h = t.path(side);
  assert.equal(t.tip, main.id, 'play does not go into a settings fork');
  assert.equal(drain(replay(main, at, main.end - 1, 'b', runtime(rt), (k, f) => assert.equal(t.append(side, f), k))), 149);
  assert.equal(h.end, 300, 'it replays every later frame');
  for (const k of [151, 220, 299]) assert.deepEqual(h.input(k), main.input(k), 'with the parent inputs');
  assert.deepEqual(Array.from(main.pose(250)), before, 'the parent keeps its future');
  assert.ok(Math.abs(h.pose(299)[0] - main.pose(299)[0]) > 0.5, 'the new settings diverge');
  assert.equal(h.settingsAt(at), 'a', 'up to the fork, the parent settings');
  assert.equal(h.settingsAt(at + 1), 'b', 'after it, its own');
  assert.deepEqual((({ settings, replays }) => ({ settings, replays }))(t.branches().find((b) => b.id === side)), { settings: 'b', replays: main.id }, 'the chart knows its settings and what it replays');

  // each branch restores with its own settings
  for (const [view, s] of [[h, 260], [main, 260], [h, 160]]) assert.deepEqual(restoreAs(view, rt, s).map(Math.fround), Array.from(view.pose(s)), `branch ${view.id} frame ${s} under its settings`);

  // recompute rewrites the fore frames in place under the new settings, and lets go of the frames past them (never
  // before a fork off the branch)
  const fore = 80, from = 100, old = Array.from(main.pose(140));
  t.restyle(main, from, 'c'); t.cut(main.id, from + fore + 1);
  assert.equal(main.end, from + fore + 1, 'the frames past the fore frames let go');
  assert.equal(drain(replay(main, from, main.end - 1, 'c', runtime(rt), (k, f) => main.write(k, f))), fore);
  assert.notDeepEqual(Array.from(main.pose(140)), old, 'the fore frames are recomputed');
  assert.equal(main.settingsAt(from), 'a'); assert.equal(main.settingsAt(from + 1), 'c');
  assert.deepEqual(restoreAs(main, rt, 170).map(Math.fround), Array.from(main.pose(170)), 'a recomputed frame restores under its settings');
  t.cut(main.id, from + 10);
  assert.equal(main.end, at + 1, 'a cut stops at the frame a branch forks from');
}

console.log('timeline: all passed');
