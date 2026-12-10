// node src/checks/checks.test.mjs: each quality check on synthetic frames with known answers
import assert from 'node:assert/strict';
import { checks, evaluator, series, judge } from './index.js';
import { liveChecks } from './live.js';
import { useBabylon, babylonWorld, levelWorld } from '../engines/babylon/index.js';

const FPS = 30, NAMES = ['Hips', 'Head', 'LeftAnkle', 'LeftToe', 'RightAnkle', 'RightToe', 'LeftWrist', 'RightWrist'];
const REST = [[0, 1, 0], [0, 1.6, 0], [-0.1, 0.1, 0], [-0.1, 0, 0.15], [0.1, 0.1, 0], [0.1, 0, 0.15], [-0.3, 1, 0], [0.3, 1, 0]];
const DOWN = { LeftAnkle: 1, LeftToe: 1, RightAnkle: 1, RightToe: 1 }, UP = { LeftAnkle: 0, LeftToe: 0, RightAnkle: 0, RightToe: 0 };
// a body standing at `at` each frame, both feet down unless `frame` changes it
const track = (n, at, frame = () => ({}), names = NAMES, rest = REST, parents = names.map(() => -1)) => ({
  names, parents,
  frames: Array.from({ length: n }, (_, i) => {
    const p = at(i), f = { dt: 1 / FPS, at: p, base: 0, contact: { ...DOWN }, move: null, joints: rest.map((r) => [r[0] + p[0], r[1] + p[1], r[2] + p[2]]) };
    return Object.assign(f, frame(i, f));
  }),
});
const one = (t, id, settings, world) => judge(t, [{ id, settings }], world)[id];

// every check is registered with its settings' defaults as its preset
for (const id of ['speed', 'snap', 'accel', 'jerk', 'kept', 'float', 'slide', 'stride', 'intersect', 'against', 'commit', 'jolt', 'turned', 'falls', 'asked-speed', 'cadence']) assert.ok(checks.get(id)?.settings.parse({}), id);

// a root gliding at constant speed has no acceleration, and its speed is its speed
const steady = track(90, (i) => [0, 0, 2 * i / FPS], () => ({ contact: {} }));
assert.ok(series(steady, [{ id: 'accel' }]).accel.slice(3).every((a) => Math.abs(a) < 1e-9));
assert.ok(series(steady, [{ id: 'speed' }]).speed.slice(1).every((v) => Math.abs(v - 2) < 1e-9));
assert.equal(one(steady, 'accel').summary.worst, 0);
assert.deepEqual(Object.values(judge(steady, [...checks.keys()].map((id) => ({ id })))).flatMap((c) => c.problems), []);

// a root swaying smoothly keeps its jerk low; one whose speed jumps 6 m/s in a frame is one jerk, its run of frames as one
assert.ok(one(track(60, (i) => [0, 0, 3 * Math.sin(i / 20)]), 'jerk').summary.worst < 20);
const kicked = one(track(60, (i) => [0, 0, i < 30 ? 0 : 0.2 * (i - 30)]), 'jerk');
assert.equal(kicked.summary.spikes.length, 1); assert.ok(kicked.summary.worst > 3000); assert.match(kicked.problems.join(), /1 jerks/);

// the live evaluator gives the series' values frame by frame; out of order, a check needing frames before starts again
const live = evaluator([{ id: 'accel' }, { id: 'speed' }]), skeleton = { names: steady.names, parents: steady.parents }, frames = steady.frames.map((f) => ({ ...f, skeleton }));
const values = frames.map((f, i) => live(f, frames[i - 1] ?? null, null));
assert.deepEqual(values.map((v) => v.accel), series(steady, [{ id: 'accel' }]).accel);
assert.equal(live(frames[50], frames[49], null).accel, null);

// a planted foot that moves 1 cm a frame at 30 fps slides 0.3 m/s; the other, still, slides none
const slid = (i, f) => { f.joints[2][2] += 0.01 * i; f.joints[3][2] += 0.01 * i; }, sliding = track(60, () => [0, 0, 0], slid);
const [left, right] = one(sliding, 'slide').summary;
assert.equal(left.median, 0.3); assert.equal(left.p90, 0.3); assert.equal(right.p90, 0); assert.equal(left.down, 59);
assert.match(one(sliding, 'slide').problems.join(), /left foot slides 0.3 m\/s/);
// a foot in the air does not count; one rolling over its still toe does not slide; one known by its ankle alone does
assert.equal(one(track(60, () => [0, 0, 0], (i, f) => { slid(i, f); f.contact.LeftToe = f.contact.LeftAnkle = 0; }), 'slide').summary[0].down, 0);
assert.equal(one(track(60, () => [0, 0, 0], (i, f) => { f.joints[2][2] += 0.01 * i; }), 'slide').summary[0].p90, 0);
assert.equal(one(track(60, () => [0, 0, 0], (i, f) => { slid(i, f); f.contact = { LeftAnkle: 1, RightAnkle: 1 }; }), 'slide').summary[0].p90, 0.3);

// the head jumping 20 cm within a frame is a pose snap; moving smoothly it is none
const [snap] = one(track(40, () => [0, 0, 0], (i, f) => { if (i >= 20) f.joints[1][0] += 0.2; }), 'snap').summary;
assert.equal(snap.frame, 20); assert.equal(snap.joint, 'Head'); assert.ok(snap.ratio > 4);
assert.deepEqual(one(track(40, () => [0, 0, 0], (i, f) => { f.joints[1][0] += 0.005 * i; }), 'snap').summary, []);

// 0.3 s with no foot down: hovering hips float, falling hips (gravity's 9.81 m/s^2) do not
const flight = (fall) => track(30, () => [0, 0, 0], (i, f) => {
  if (i < 10 || i >= 19) return; const t = (i - 10) / FPS;
  f.contact = { ...UP }; f.joints[0][1] += 1.5 * t - fall * t * t / 2;
});
const hover = one(flight(0), 'float').summary;
assert.equal(hover.length, 1); assert.equal(hover[0].frame, 10); assert.equal(hover[0].seconds, 0.3); assert.equal(hover[0].accel, 0);
assert.deepEqual(one(flight(9.81), 'float').summary, []);
// hands planted on a surface carry the body, as on a ledge; a hand in the air does not
const leaning = (hand) => track(30, () => [0, 0, 0], (i, f) => { const g = flight(0).frames[i]; Object.assign(f, { contact: g.contact, joints: g.joints, hands: [hand, 0.9] }); });
assert.deepEqual(one(leaning(0.04), 'float').summary, []);
assert.equal(one(leaning(0.3), 'float').summary.length, 1);
// feet held 20 cm over the ground for 0.3 s float with the World, which sees them off it; feet held on it do not
const flat = { ground: () => 0 }, lifted = track(30, () => [0, 0, 0], (i, f) => { if (i >= 10 && i < 19) for (const j of [2, 3, 4, 5]) f.joints[j][1] += 0.2; });
assert.equal(one(lifted, 'float', {}, flat).summary.length, 1);
assert.deepEqual(one(lifted, 'float').summary, []);
assert.deepEqual(one(track(30, () => [0, 0, 0]), 'float', {}, flat).summary, []);
// with the World, a hand gripping a ledge's edge carries the body though its wrist hangs before the face; one 30 cm off does not
const nearest = (p) => { const n = [p[0], Math.min(1.2, Math.max(0, p[1])), Math.max(0.5, p[2])], d = p.map((v, k) => v - n[k]), l = Math.hypot(...d) || 1; return { depth: -l, normal: d.map((v) => v / l) }; };
const ledge = { ground: (x, z) => (z >= 0.5 ? 1.2 : 0), overlap: (a, b, r) => { const n = nearest(a); return { ...n, depth: r + n.depth }; } };
const gripping = (z) => track(30, () => [0, 0, 0], (i, f) => { const g = flight(0).frames[i]; Object.assign(f, { contact: g.contact, joints: g.joints.map((j, k) => (k >= 6 ? [j[0], 1.25, z] : j)) }); });
assert.deepEqual(one(gripping(0.43), 'float', {}, ledge).summary, []);
assert.equal(one(gripping(0.2), 'float', {}, ledge).summary.length, 1);
assert.equal(one(gripping(0.43), 'float', { hands: 'wrist' }, ledge).summary.length, 1);
// a flight the hands catch on the lip while the hips still rise is a jump to a grip; one caught once they stopped rising floats
const level = track(30, () => [0, 0, 0]), caught = (rise) => track(30, () => [0, 0, 0], (i, f) => { const g = flight(0).frames[i]; Object.assign(f, { contact: g.contact, joints: level.frames[i].joints.map((j, k) => (k >= 6 ? [j[0], 1.25, i < 17 ? 0.2 : 0.43] : k ? j : [j[0], j[1] + Math.min(i, 17) * rise, j[2]])) }); });
assert.deepEqual(one(caught(0.05), 'float', {}, ledge).summary, []);
assert.equal(one(caught(0), 'float', {}, ledge).summary.length, 1);

// a move entered at 3 m/s that falls to 1.5 m/s keeps half its speed
let z = 0; const slowed = track(40, (i) => [0, 0, (z += (i < 20 ? 3 : 1.5) / FPS)], (i) => (i >= 20 ? { move: { kind: 'onto', clip: 'a' } } : {}));
const [h] = one(slowed, 'kept').summary;
assert.equal(h.frame, 20); assert.equal(h.before, 3); assert.equal(h.kept, 0.5);
assert.equal(one(slowed, 'kept').score, 0.5);
assert.match(one(slowed, 'kept').problems.join(), /hesitation entering onto a/);

// strides at 4 m/s: a footfall every 10 frames, alternate feet 1.33 m apart along the way and 0.2 m across
const running = track(61, (i) => [0, 0, 4 * i / FPS], (i, f) => { f.contact = { ...UP, [`${Math.floor(i / 10) % 2 ? 'Left' : 'Right'}Toe`]: 1 }; });
const strides = judge(running, [{ id: 'stride', settings: { speed: 2.5 } }]).stride.summary;
assert.ok(strides.steps >= 4); assert.equal(strides.step, 1.35); assert.equal(strides.rate, 3); assert.equal(strides.speed, 4);
assert.equal(one(running, 'stride').summary.steps, 0);

// intersection: a leg (hip, knee, ankle, toe; a 0.44 m thigh, an adult's) standing by a box 0.4 m high
const LEG = ['Hips', 'RightHip', 'RightKnee', 'RightAnkle', 'RightToe'], BONES = [-1, 0, 1, 2, 3];
const legAt = (x, toe = 0) => track(3, () => [x, 0, 0], () => ({}), LEG, [[0.1, 1, 0], [0, 0.94, 0], [0, 0.5, 0], [0, 0.1, 0], [0, toe, 0.19]], BONES);
const box = (face) => ({ name: 'block', x: face + 1, z: 0, width: 2, depth: 2, height: 0.4, yaw: 0 }), clear = await levelWorld({ boxes: [box(0.2)] }), inside = await levelWorld({ boxes: [box(-0.005)] });
// the shin (0.045 m thick) with its bone 5 mm inside the box's face reads 5 cm through it
const into = one(legAt(0), 'intersect', {}, inside).summary;
assert.ok(Math.abs(into.depth - 0.05) < 1e-6); assert.equal(into.part, 'right shin'); assert.equal(into.into, 'block'); assert.equal(into.frames, 3);
assert.deepEqual(series(legAt(0), [{ id: 'intersect' }], clear).intersect, [0, 0, 0]);
// the same box turned a quarter about y is the same box
assert.ok(Math.abs(one(legAt(0), 'intersect', {}, await levelWorld({ boxes: [{ ...box(-0.005), width: 2, depth: 2, yaw: Math.PI / 2 }] })).summary.depth - 0.05) < 1e-6);
// within the tolerance is touching; a part left out does not count
assert.equal(one(legAt(0), 'intersect', { tolerance: 0.06 }, inside).summary.frames, 0);
assert.equal(one(legAt(0), 'intersect', { parts: ['thigh', 'foot'] }, inside).summary.frames, 0);
// a planted foot touches the ground by design, but sinking 3 cm into it counts; in the air its thickness counts too
assert.equal(one(legAt(-0.5, 0.005), 'intersect', {}, clear).summary.frames, 0);
const sunk = one(legAt(-0.5, -0.03), 'intersect', {}, clear).summary;
assert.ok(Math.abs(sunk.depth - 0.03) < 1e-6); assert.equal(sunk.part, 'right foot'); assert.equal(sunk.into, 'the ground');
assert.ok(one(track(3, () => [0, 0, 0], () => ({ contact: UP }), LEG, legAt(-0.5, -0.015).frames[0].joints, BONES), 'intersect', {}, clear).summary.depth > 0.02);
// sloped ground (a ground mesh rising one in one along x): depth along its normal
const B = await useBabylon(), scene = new B.Scene(new B.NullEngine()), hill = B.MeshBuilder.CreateGround('slope', { width: 20, height: 20, updatable: true }, scene);
hill.updateVerticesData(B.VertexBuffer.PositionKind, hill.getVerticesData(B.VertexBuffer.PositionKind).map((v, i, at) => (i % 3 === 1 ? at[i - 1] : v)));
hill.refreshBoundingInfo(); hill.metadata = { tags: ['ground'] };
const slope = babylonWorld(scene);
assert.ok(Math.abs(one(legAt(0.5, 0.005), 'intersect', { parts: ['foot'], planted: [] }, slope).summary.depth - (0.5 - 0.005) / Math.SQRT2 - 0.01) < 0.01);
// the live hook reads each frame of a playing character in its world, the parts through it with their capsules
const leg = legAt(0), legFrame = { ...leg.frames[0], skeleton: { names: leg.names, parents: leg.parents } };
const [shin] = liveChecks([{ id: 'intersect' }, { id: 'speed' }])(legFrame, inside).intersect.through;
assert.equal(shin.part, 'right shin'); assert.ok(Math.abs(shin.radius - 0.045) < 1e-9);
// the ground and boxes a world gives are what is tested; with no world, nothing is
assert.equal(series(legAt(0), [{ id: 'intersect' }]).intersect[0], null);
// control: running back against a held stick counts once the stick has held half a second; a commit is timed from the
// stick's ask; a fall off a top the stick points along is unintended, one it points off is meant
const back = track(60, (i) => [0, 0, -2 * i / FPS], () => ({ asked: [0, 2] }));
assert.ok(one(back, 'against').summary.seconds > 1 && one(back, 'against').summary.reversals === 1);
const jumps = track(60, (i) => [0, 0, 2 * i / FPS], (i) => ({ asked: [0, 2], move: i >= 30 && i < 40 ? { kind: 'jump', clip: 'leap' } : null }));
assert.equal(one(jumps, 'commit', { from: 0.5 }).summary.seconds, 0.5);
const top = await levelWorld({ boxes: [{ name: 'top', x: 0, z: 0, width: 2, depth: 20, height: 1, yaw: 0 }] });
const off = (stick) => track(60, (i) => [0.9 + Math.max(0, i - 20) * 0.01, 0, i * 0.05], (i, f) => ({ asked: stick, base: f.at[0] > 1 ? 0 : 1 }));
assert.equal(one(off([0, 1.5]), 'falls', {}, top).summary.falls, 1);
assert.equal(one(off([1.5, 0.3]), 'falls', {}, top).summary.falls, 0);
// speed kept and cadence: a run making the asked 3.5 m/s at its gait's rate keeps both; one held to 1 m/s, its legs still
// at the run's rate, falls short of the speed and steps far too quickly for it (slow motion)
const cycling = (speed, hz) => track(150, (i) => [0, 0, speed * i / FPS], (i) => ({ asked: [0, 3.5], phase: (2 * Math.PI * hz * i / FPS) % (2 * Math.PI) }));
const worst = (t, id) => one(t, id).summary.worst, held = cycling(1, 1.66);
assert.ok(Math.abs(worst(cycling(3.5, 1.66), 'asked-speed') - 1) < 0.01 && Math.abs(worst(cycling(3.5, 1.66), 'cadence') - 1) < 0.05);
assert.ok(one(held, 'asked-speed').problems.length && worst(held, 'cadence') > 1.5 && one(held, 'cadence').problems.length);
console.log('checks: all passed');
