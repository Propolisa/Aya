// node src/mocap/rig.test.mjs: several cameras from synthetic data. A person runs and vaults (real motion capture) before
// three cameras round them; each camera sees their joints as the Pose Landmarker would (picture points with a few pixels' noise,
// some missed or far off, and a rougher 3D body of its own). The rig calibrated from them finds the cameras, and the
// joints placed from every camera are nearer the truth than one camera's own 3D body. A harder rig adds what real
// cameras do: each stamps its frames later than the main one, its lens bends and its picture is off centre, the hips and
// shoulders each sees are off its own way; it is still found, floor and all. Printed marker sheets on the floor and walls
// give the rig its exact size and floor, place cameras that barely share a view of the person, or every camera with no
// person at all; a sheet moved, bent or printed at the wrong size, and a camera that sees none, are told plainly.
import assert from 'node:assert/strict';
import { calibrate } from './calibrate.js';
import { MODEL, apply, sizeOf } from './sheets.js';
import { SIDE } from './markers.js';
import { fuse, rebase, centreOf, mulv, tmulv, picturePoint, around, sampleAround, levelOf } from './triangulate.js';
import { readFileSync } from 'node:fs';
import { sub, add, scale, cross, unit, mid, dot } from './solve.js';
import { readBvh, skeletonOf, worldPose, qrot } from '../corpus/analysis.js';
import { SOURCES, retarget } from '../corpus/retarget.js';
import { standingOf } from '../motion/skeleton.js';

let seed = 7;
const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = (s) => s * Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());

// The person: three takes of a real parkour run up a wall and back (hhtools Parkour PKO010, in the corpus), each trimmed
// to 1.5 s of standing either side and joined where they stand, turned and moved to carry on from the last; 26 s within
// a few metres, its joints' acceleration smooth through the joins and no part through another. On the corpus skeleton at
// 30 frames a second, centred on the origin. Each frame's Pose Landmarker points: the skeleton's joints, the face's and
// hands' and feet's points hung from their bones; some face mesh points; and the way the head faces.
const CLIPS = ['D0429_PKO010_04_Sk00_105', 'D0429_PKO010_05_Sk00_106', 'D0429_PKO010_06_Sk00_107'], FPS = 30, STAND = 45, BLEND = 15;
const corpus = (path) => readFileSync(new URL(`../../data/mocap/${path}.bvh`, import.meta.url), 'utf8');
// (the person filmed stands as they were recorded, whatever stance the corpus gives Aya)
SOURCES.filmed = { ...SOURCES.parkour, stands: ['Chest', 'Chest2', 'Chest3', 'Chest4', 'Neck', 'Head'].map((name) => standingOf('aya')[name]) };
const skel = skeletonOf(readBvh(`${corpus('100style/Angry_FW').split('MOTION')[0]}MOTION
Frames: 0
Frame Time: 0.0333333
`).joints);
const bone = (name) => skel.names.indexOf(name), rest = worldPose({ root: [0, 0, 0], q: skel.names.map(() => [1, 0, 0, 0]) }, skel).at;
// (the skeleton's rest axes: the person's left, up and ahead)
const LEFT = unit(sub(rest[bone('LeftHip')], rest[bone('RightHip')])), UP = [0, 1, 0], AHEAD = cross(LEFT, UP);
const restWay = ([l, u, a]) => add(add(scale(LEFT, l), scale(UP, u)), scale(AHEAD, a));
// (Pose Landmarker points by bone, and where from it: [left, up, ahead] m in the bone's rest axes)
const HUNG = { 0: ['Head', [0, 0.06, 0.11]], 1: ['Head', [0.015, 0.1, 0.09]], 2: ['Head', [0.032, 0.1, 0.085]], 3: ['Head', [0.048, 0.1, 0.075]], 4: ['Head', [-0.015, 0.1, 0.09]],
  5: ['Head', [-0.032, 0.1, 0.085]], 6: ['Head', [-0.048, 0.1, 0.075]], 7: ['Head', [0.075, 0.08, 0]], 8: ['Head', [-0.075, 0.08, 0]], 9: ['Head', [0.025, 0.02, 0.095]], 10: ['Head', [-0.025, 0.02, 0.095]],
  27: ['LeftAnkle', [0, -0.06, 0]], 28: ['RightAnkle', [0, -0.06, 0]], 29: ['LeftAnkle', [0, -0.08, -0.06]], 30: ['RightAnkle', [0, -0.08, -0.06]], 31: ['LeftToe', [0, -0.02, 0.06]], 32: ['RightToe', [0, -0.02, 0.06]] };
const AT = { 11: 'LeftShoulder', 12: 'RightShoulder', 13: 'LeftElbow', 14: 'RightElbow', 15: 'LeftWrist', 16: 'RightWrist', 23: 'LeftHip', 24: 'RightHip', 25: 'LeftKnee', 26: 'RightKnee' };
// (the hand's points from the wrist along the forearm: pinky, index, thumb, as [along, ahead] m)
const HAND = { 17: [0.07, -0.02], 19: [0.08, 0.02], 21: [0.04, 0.04] };
const MESH = { 1: [0, 0.06, 0.115], 9: [0, 0.11, 0.1], 33: [-0.045, 0.1, 0.08], 133: [-0.015, 0.1, 0.09], 263: [0.045, 0.1, 0.08], 362: [0.015, 0.1, 0.09], 61: [-0.025, 0.02, 0.095], 291: [0.025, 0.02, 0.095], 152: [0, -0.04, 0.09] };
// p turned by a about an axis through o
const about = (p, o, axis, a) => { const v = sub(p, o), c = Math.cos(a), s = Math.sin(a), k = unit(axis); return add(o, add(add(scale(v, c), scale(cross(k, v), s)), scale(k, (1 - c) * dot(k, v)))); };
function landmarksOf({ at, rot }) {
  const hung = (b, o) => add(at[bone(b)], qrot(rot[bone(b)], restWay(o))), body = [];
  for (const [j, [b, o]] of Object.entries(HUNG)) body[j] = hung(b, o);
  for (const [j, b] of Object.entries(AT)) body[j] = at[bone(b)];
  for (const [side, wrist, elbow] of [[0, 15, 13], [1, 16, 14]]) for (const [j, [along, ahead]] of Object.entries(HAND)) {
    body[+j + side] = add(add(body[wrist], scale(unit(sub(body[wrist], body[elbow])), along)), scale(qrot(rot[bone(side ? 'RightWrist' : 'LeftWrist')], AHEAD), ahead));
  }
  return { body, mesh: Object.fromEntries(Object.entries(MESH).map(([i, o]) => [i, hung('Head', o)])), ahead: qrot(rot[bone('Head')], AHEAD) };
}
// a pose's points each moved by f, its way turned by `turn`; two poses mixed
const movedBy = (pose, f, turn = (v) => v) => ({ body: pose.body.map(f), mesh: Object.fromEntries(Object.entries(pose.mesh).map(([i, p]) => [i, f(p)])), ahead: turn(pose.ahead) });
const mixed = (a, b, k) => { const mix = (p, q) => add(p, scale(sub(q, p), k)); return { body: a.body.map((p, j) => mix(p, b.body[j])), mesh: Object.fromEntries(Object.entries(a.mesh).map(([i, p]) => [i, mix(p, b.mesh[i])])), ahead: mix(a.ahead, b.ahead) }; };
const HIPS = (p) => mid(p[23], p[24]), facingOf = (pose) => { const l = sub(pose.body[23], pose.body[24]); return Math.atan2(l[0], l[2]); };
// a take's frames from STAND before it moves to STAND after it stops (its first frames are a reference pose)
function trimmed(take) {
  const start = HIPS(take[0].body), moving = take.map((p) => Math.hypot(...sub(HIPS(p.body), start)) > 0.05), last = HIPS(take.at(-1).body);
  const settled = take.map((p) => Math.hypot(...sub(HIPS(p.body), last)) > 0.05);
  return take.slice(Math.max(0, moving.indexOf(true) - STAND), settled.lastIndexOf(true) + STAND);
}
const joined = CLIPS.reduce((all, name) => {
  const take = trimmed(retarget(corpus(`parkour/${name}`), skel, FPS, 'filmed').frames.slice(2).map((f) => landmarksOf(worldPose(f, skel))));
  if (!all.length) return take;
  const turn = facingOf(all.at(-1)) - facingOf(take[0]), pivot = HIPS(take[0].body), to = HIPS(all.at(-1).body), shift = [to[0] - pivot[0], 0, to[2] - pivot[2]];
  const placed = take.map((p) => movedBy(p, (q) => add(about(q, pivot, UP, turn), shift), (v) => about(v, [0, 0, 0], UP, turn)));
  const eased = (i) => { const u = (i + 1) / (BLEND + 1); return u * u * (3 - 2 * u); };
  return [...all.slice(0, -BLEND), ...placed.slice(0, BLEND).map((p, i) => mixed(all[all.length - BLEND + i], p, eased(i))), ...placed.slice(BLEND)];
}, []);
const middle = [0, 2].map((c) => joined.reduce((a, p) => a + HIPS(p.body)[c], 0) / joined.length);
const poses = joined.map((p) => movedBy(p, (q) => [q[0] - middle[0], q[1], q[2] - middle[1]]));
const SECONDS = (poses.length - 1) / FPS;
// the person at time t (s), between the clip's frames; held at its ends
function personAt(t) {
  const u = Math.max(0, Math.min(poses.length - 1.001, t * FPS)), i = Math.floor(u);
  return mixed(poses[i], poses[i + 1], u - i);
}
// a camera at `from` looking at `to` (x right, y down, z ahead), f in picture heights, its lens and clock
function camera(from, to, { f = 1.1, size = [1280, 720], distortion = [0, 0], principal = [0, 0], delay = 0 } = {}) {
  const z = unit(sub(to, from)), x = unit(cross(z, [0, 1, 0])), y = cross(z, x), R = [x, y, z];
  return { R, t: scale(mulv(R, from), -1), f, aspect: size[0] / size[1], size, distortion, principal, delay };
}
const around3 = (lens = []) => [0, 90, 200].map((deg, k) => ({ ...camera([4 * Math.sin(deg * Math.PI / 180), 1.3, 4 * Math.cos(deg * Math.PI / 180)], [0, 1, 0], lens[k]), id: `cam${k}`, label: `Camera ${k + 1}` }));
const TRUE = around3();
const HARD = around3([{ distortion: [-0.12, 0.02] }, { distortion: [-0.18, 0.03], principal: [-0.015, 0.01], delay: 0.025 }, { distortion: [-0.06, 0], principal: [0.02, 0.012], delay: 0.06 }]);
// (how far off a camera sees a joint that lies inside the body, picture heights: a bias that turns as the person turns
// to it, and as much noise again)
const INSIDE = { 11: 0.008, 12: 0.008, 23: 0.008, 24: 0.008, 13: 0.004, 14: 0.004, 25: 0.004, 26: 0.004 };
// what a camera's Pose Landmarker gives for the person: picture points with `noise` (picture heights), now and then
// missed (`miss`) or far off; a 3D body about the hips in the camera's axes, as one camera's is mostly off as a whole
// (turned and tilted a few degrees, a little the wrong size), each joint a little besides, more in depth. `inside`:
// the hips and shoulders seen off as each camera has them; `face`: the face mesh where it faces the camera
function seenBy(cam, { body: p, mesh, ahead }, { noise = 0.004, miss = 0.08, wild = 0.03, inside = false, face = false } = {}) {
  const image = [], world = [], seen = [], turn = gauss(4 * Math.PI / 180), tilt = gauss(3 * Math.PI / 180), size = 1 + gauss(0.04), C = centreOf(cam), toward = sub(C, p[0]), facing = Math.atan2(ahead[2] * toward[0] - ahead[0] * toward[2], ahead[0] * toward[0] + ahead[2] * toward[2]);
  p.forEach((X, j) => {
    const at = picturePoint(cam, X), off = random() < wild ? 0.08 : 0, vague = inside && INSIDE[j] ? [Math.cos(facing + j), Math.sin(facing + j)].map((b) => INSIDE[j] * b + gauss(INSIDE[j])) : [0, 0];
    image[j] = [at[0] + (gauss(noise) + vague[0]) / cam.aspect + off, at[1] + gauss(noise) + vague[1] + off, 0];
    world[j] = add(about(about(scale(mulv(cam.R, sub(X, HIPS(p))), size), [0, 0, 0], [0, 1, 0], turn), [0, 0, 0], [1, 0, 0], tilt), [gauss(0.015), gauss(0.015), gauss(0.04)]);
    seen[j] = random() < miss ? 0.2 : 0.95;
  });
  const faced = face && dot(ahead, unit(toward)) > 0.4;
  return { body: { image, world, seen }, ...(faced && { face: { image: Object.entries(mesh).reduce((a, [i, X]) => { const at = picturePoint(cam, X); a[i] = [at[0] + gauss(noise / 2) / cam.aspect, at[1] + gauss(noise / 2), 0]; return a; }, []) } }) };
}
// each camera's samples ({ time, body, face, sharp }) of a person over `times`, at `rate` a second from its own phase,
// stamped `delay` s late; every `sharp`th one from the offline pass (less noise, the face read)
function filmed(personAt, cams, { seconds = SECONDS, rate = 10, phase = 0, sharp = 0, ...options } = {}) {
  return cams.map((cam, k) => Array.from({ length: Math.floor(seconds * rate) }, (_, i) => {
    const t = i / rate + k * phase, keep = sharp && i % sharp === 0, s = seenBy(cam, personAt(t), keep ? { ...options, noise: 0.0025, face: true } : options);
    return { time: t + cam.delay, truth: t, ...s, ...(keep && { sharp: true }) };
  }));
}
const truthOf = (cams) => rebase({ cameras: cams }, 0);
// what the rig is off by: px, each camera's place (cm), focal, offsets (ms) and the floor's up (degrees) and height (cm)
function report(name, rig, cams, took) {
  const truth = truthOf(cams), placesOff = rig.cameras.map((c, k) => Math.hypot(...sub(centreOf(c), centreOf(truth.cameras[k]))));
  const up = mulv(cams[0].R, [0, 1, 0]), floor = rig.floor && [Math.acos(Math.min(1, dot(rig.floor.up, up))) * 180 / Math.PI, (rig.floor.height - 1.3) * 100];
  console.log(`${name}: calibrated in ${took.toFixed(0)} ms, error ${rig.error} px (${rig.errors.join(', ')}), cameras off by ${placesOff.map((d) => (d * 100).toFixed(1)).join(', ')} cm, focal ${rig.cameras.map((c) => c.f.toFixed(3)).join(', ')},`
    + ` offsets ${rig.cameras.map((c) => (c.offset * 1000).toFixed(0)).join(', ')} ms, distortion ${rig.cameras.map((c) => c.distortion.map((v) => v.toFixed(2)).join('/')).join(', ')}`
    + `${floor ? `, floor ${floor[0].toFixed(1)}° and ${floor[1].toFixed(1)} cm off` : ''}; ${rig.quality}: ${rig.hint}`);
  return { placesOff, floor };
}
const timed = (tracks, cams, height = 0, grabs = []) => { const started = performance.now(), rig = calibrate(tracks, cams.map(({ id, label, size }) => ({ id, label, size })), height, grabs); return { rig, took: performance.now() - started }; };
const JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const sampleOf = (s) => s && { time: s.time, captured: s.time * 1000, body: s.body, hands: [] };
// each fused body's joints' mean distance from the truth (m), about the hips in the main camera's axes (level ones with
// a floor), as the live view matches the cameras: each other camera's samples read at the main one's moment
function jointError(tracks, rig, cams, personAt, n) {
  const placed = rebase(rig, 0), level = rig.floor && n > 1 ? levelOf(mulv(cams[0].R, [0, 1, 0])) : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const d = tracks[0].flatMap((main) => {
    const samples = [main, ...tracks.slice(1, n).map((list, k) => sampleAround(around(list, main.time + placed.cameras[k + 1].offset)))].map(sampleOf);
    const body = n === 1 ? main.body : fuse(samples, { ...placed, cameras: placed.cameras.slice(0, n) }).body, p = personAt(main.truth).body;
    return JOINTS.map((j) => Math.hypot(...sub(body.world[j], mulv(level, mulv(cams[0].R, sub(p[j], HIPS(p)))))));
  });
  return d.reduce((a, v) => a + v, 0) / d.length;
}
const cm = (list) => list.map((e, n) => `${n + 1}: ${(e * 100).toFixed(1)}`).join(', ');
const errors = (tracks, rig, cams, personAt) => [1, 2, 3].map((n) => jointError(tracks, rig, cams, personAt, n));

// a part run alone with `node rig.test.mjs <part>`, so the gate runs them at once
const only = process.argv[2], parts = [];
const part = (name, run) => { parts.push(name); if (!only || only === name) run(); };
// (the person's height, as calibrate takes it from their eyes over their ankles)
const TALL = Math.abs(mid(poses[0].body[2], poses[0].body[5])[1] - mid(poses[0].body[27], poses[0].body[28])[1]) / 0.897;
const taken = filmed(personAt, TRUE), HARDLY = { rate: 15, phase: 0.021, inside: true };

// ---- calibrated from the clip at 10 frames a second, the cameras found to within a few centimetres
part('plain', () => {
const { rig, took } = timed(taken, TRUE), { placesOff } = report('plain', rig, TRUE, took);
measured('plain, no sheets, limbs', rig, TRUE, took);
assert.equal(rig.quality, 'good');
assert.ok(rig.error < 5, `the views agree within a few pixels (${rig.error} px)`);
assert.ok(placesOff.every((d) => d < 0.2) && placesOff.reduce((a, d) => a + d) / 2 < 0.15, 'each camera 4 m away is found within 20 cm, 15 cm on average');
assert.ok(rig.coverage.every((c) => c > 0.8) && rig.together > 0.9, 'every camera saw the person, though they run out of view at times');

// ---- joints placed from every camera nearer the truth than the main camera's own 3D body
const later = filmed((t) => personAt(t + 0.05), TRUE, { seconds: SECONDS - 0.1, rate: 5 }), [one, two, three] = errors(later, rig, TRUE, (t) => personAt(t + 0.05));
const clean = errors(filmed((t) => personAt(t + 0.05), TRUE, { seconds: SECONDS - 0.1, rate: 5, miss: 0, wild: 0 }), rig, TRUE, (t) => personAt(t + 0.05));
console.log(`plain: mean joint error by cameras (cm): ${cm([one, two, three])}; without missed or wild points ${cm(clean)}`);
assert.ok(two < one * 0.8 && three < one * 0.65, 'two cameras place the joints nearer than one, three nearer still');

// ---- a joint only one camera sees hangs from its anchor as that camera has it
const lone = later.map((list, k) => (k ? list.map((s) => ({ ...s, body: { ...s.body, seen: s.body.seen.map((v, j) => (j === 16 ? 0 : v)) } })) : list));
const loneWrist = lone[0].map((main, n) => { const p = personAt(main.truth + 0.05).body; return Math.hypot(...sub(fuse(lone.map((l) => sampleOf(l[n])), rig).body.world[16], mulv(TRUE[0].R, sub(p[16], HIPS(p))))); });
const loneOff = loneWrist.reduce((a, v) => a + v, 0) / loneWrist.length;
console.log(`a wrist one camera sees: ${(loneOff * 100).toFixed(1)} cm`);
assert.ok(loneOff < 0.12, 'a joint one camera sees is still placed');

// ---- one camera, or no rig to speak of, is the main camera's sample as it was
const alone = sampleOf(later[0][0]);
assert.equal(fuse([alone, null, null], rig), alone);
assert.equal(fuse([alone], rig), alone);
});

// ---- cameras that stamp late, bent lenses, off-centre pictures, vague hips and shoulders: still found
part('hard', () => {
const hard = timed(filmed(personAt, HARD, { ...HARDLY, sharp: 5 }), HARD), off = report('hard', hard.rig, HARD, hard.took);
const hardLater = filmed((t) => personAt(t + 0.05), HARD, { ...HARDLY, seconds: SECONDS - 0.1, rate: 5 }), hardErrors = errors(hardLater, hard.rig, HARD, (t) => personAt(t + 0.05));
const trueErrors = errors(hardLater, { cameras: HARD.map((c) => ({ ...c, offset: c.delay })) }, HARD, (t) => personAt(t + 0.05));
console.log(`hard: mean joint error by cameras (cm): ${cm(hardErrors)}; with the true rig ${cm(trueErrors)}`);
assert.ok(hard.rig.quality !== 'poor' && hard.rig.error < 5, `the views agree within a few pixels (${hard.rig.error} px)`);
assert.ok(off.placesOff.every((d) => d < 0.25), 'each camera is found within 25 cm');
assert.ok(hard.rig.cameras.every((c, k) => Math.abs(c.offset - HARD[k].delay) < 0.015), 'each camera\'s clock is found within 15 ms');
assert.ok(off.floor[0] < 3 && Math.abs(off.floor[1]) < 8, 'the floor is found within 3 degrees and 8 cm');
assert.ok(hardErrors[2] < trueErrors[2] * 1.1, 'three cameras place the joints about as near as the true rig does, as their vague hips let it');

// ---- the rig seen from another camera puts that one at the origin, its clock the rig's
const fromSecond = rebase(hard.rig, 1), second = fromSecond.cameras[1];
assert.ok(Math.hypot(...second.t) < 1e-9 && Math.abs(second.R[0][0] - 1) < 1e-9 && second.offset === 0, 'rebased, camera 2 is the origin');
assert.ok(Math.hypot(...sub(tmulv(second.R, [1, 2, 3]), [1, 2, 3])) < 1e-9);
assert.ok(Math.abs(fromSecond.floor.height - hard.rig.floor.height) < 0.1, 'the floor is as far below camera 2, at the same height');

});

// ---- a camera looking the same way as the main one is told it adds no depth
part('told', () => {
const twin = calibrate([taken[0], taken[0]], [TRUE[0], { ...TRUE[0], id: 'twin', label: 'Twin' }]);
assert.ok(twin.quality === 'poor' && /adds no depth/.test(twin.hint), twin.hint);
// ---- cameras that never see the person together are told so
const apart = calibrate([taken[0], taken[1].map((s) => ({ ...s, body: null }))], TRUE.slice(0, 2));
assert.ok(!apart.cameras && /never saw you/.test(apart.hint), apart.hint);
// ---- the person's height sets the rig's size: taller, the cameras farther in proportion
const sized = [1.7, 1.87].map((m) => Math.hypot(...calibrate(taken.slice(0, 2), TRUE.slice(0, 2), m).cameras[1].t));
assert.ok(Math.abs(sized[1] / sized[0] - 1.1) < 0.01, `the rig scales with the height given: ${(sized[1] / sized[0]).toFixed(3)}`);

});

// ---- Marker sheets. A sheet { id, R, t } lies on the floor (x along its top edge, y down it, z into the paper) or on a
// wall; each camera reads it in `grabs` grabs, its corners with `noise` px of noise at the camera's own resolution, where
// all four lie in the picture, its face turns to the camera and it is at least 18 px across (what the detector reads)
const flat = (id, x, z, turn = 0, side = SIDE) => ({ id, side, R: [[Math.cos(turn), -Math.sin(turn), 0], [0, 0, -1], [Math.sin(turn), Math.cos(turn), 0]], t: [x, 0, z] });
// a sheet taped upright `r` m from the middle at `deg` round, `y` m up, facing out that way
const upright = (id, deg, r, y) => { const d = [Math.sin(deg * Math.PI / 180), 0, Math.cos(deg * Math.PI / 180)]; return { id, side: SIDE, R: [[d[2], 0, -d[0]], [0, -1, 0], [-d[0], 0, -d[2]]], t: [r * d[0], y, r * d[2]] }; };
const onWall = (id, x, y, z) => ({ id, side: SIDE, R: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], t: [x, y, z] });
const cornersOf = (sheet, lift = 0) => MODEL.map((X, i) => add(apply(sheet, scale(X, sheet.side / SIDE)), [0, i === 2 ? lift : 0, 0]));
function grabbed(cams, sheets, { grabs = 3, noise = 0.5, moved = null, lift = {} } = {}) {
  return cams.map((cam) => Array.from({ length: grabs }, (_, g) => sheets.flatMap((sheet) => {
    const corners = cornersOf(sheet, lift[sheet.id]).map((X) => (moved === sheet.id && g === 1 ? add(X, [0.08, 0, 0]) : X)), at = corners.map((X) => picturePoint(cam, X));
    const px = at.map((p) => p && [p[0] * cam.size[0], p[1] * cam.size[1]]), faces = dot(sheet.R.map((r) => -r[2]), unit(sub(centreOf(cam), sheet.t))) > 0.15;
    if (!faces || px.some((p) => !p || p[0] < 4 || p[1] < 4 || p[0] > cam.size[0] - 4 || p[1] > cam.size[1] - 4)) return [];
    if (sizeOf(cam, at) * cam.size[1] < 18) return [];
    return [{ id: sheet.id, corners: px.map(([x, y]) => [(x + gauss(noise)) / cam.size[0], (y + gauss(noise)) / cam.size[1]]) }];
  })));
}
// how far the rig's size is off (its cameras' distances from the main one over the truth's) and its floor (degrees, cm)
function measured(name, rig, cams, took) {
  const truth = truthOf(cams), size = rig.cameras.slice(1).map((c, k) => Math.hypot(...centreOf(c)) / Math.hypot(...centreOf(truth.cameras[k + 1])) - 1);
  const placesOff = rig.cameras.map((c, k) => Math.hypot(...sub(centreOf(c), centreOf(truth.cameras[k]))));
  const up = mulv(cams[0].R, [0, 1, 0]), floor = rig.floor && [Math.acos(Math.min(1, dot(rig.floor.up, up))) * 180 / Math.PI, (rig.floor.height - centreOf(cams[0])[1]) * 100];
  console.log(`${name}: ${took.toFixed(0)} ms, size off by ${size.map((d) => (d * 100).toFixed(2)).join(', ')}%, cameras off by ${placesOff.map((d) => (d * 100).toFixed(1)).join(', ')} cm, floor ${floor ? `${floor[0].toFixed(2)}° and ${floor[1].toFixed(1)} cm` : 'none'} off, sheets ${JSON.stringify(rig.sheets)}; ${rig.quality}: ${rig.hint}`);
  return { size: Math.max(...size.map(Math.abs)), placesOff, floor };
}
const HD = (cams) => cams.map((c) => ({ ...c, size: [1920, 1080] })), UHD = (cams) => cams.map((c) => ({ ...c, size: [3840, 2160] }));
// (sheets on the floor round where the person stands, each read by every camera: cameras at chest height see the floor
// at a slant, so these are 4K phones)
const FLOOR = [flat(0, 0.5, 1.2, 0.3), flat(1, -1.2, 0.6, -0.4), flat(2, 0.6, -1.2, 1.2), flat(3, -0.2, -0.3, 0.7)];

// ---- floor sheets seen by 4K phones give the plain rig its size within 1% and its floor within half a degree and a centimetre
// (over ten noise draws the size was within 0.74% and every camera within 6.1 cm)
const plainUHD = UHD(TRUE);
part('sheets', () => {
const withSheets = timed(taken, plainUHD, 0, grabbed(plainUHD, FLOOR)), plainSheets = measured('plain, sheets', withSheets.rig, plainUHD, withSheets.took);

assert.ok(plainSheets.size < 0.01, 'sheets give the rig its size within 1%');
assert.ok(plainSheets.floor[0] < 0.5 && Math.abs(plainSheets.floor[1]) < 1, 'and its floor within half a degree and a centimetre');
assert.ok(plainSheets.placesOff.every((d) => d < 0.08), 'and every camera within 8 cm');
assert.deepEqual(withSheets.rig.sheets.floor.sort(), [0, 1, 2, 3]);
});
// ---- and the hard rig's, its lenses bent and clocks late
part('hard-sheets', () => {
const hardUHD = UHD(HARD), hardSheets = timed(filmed(personAt, hardUHD, { ...HARDLY, sharp: 5 }), hardUHD, 0, grabbed(hardUHD, FLOOR)), hardSized = measured('hard, sheets', hardSheets.rig, hardUHD, hardSheets.took);
assert.ok(hardSized.size < 0.015 && hardSized.floor[0] < 1 && Math.abs(hardSized.floor[1]) < 1.5 && hardSized.placesOff.every((d) => d < 0.14), 'the hard rig too: size within 1.5%, floor within a degree and 1.5 cm, cameras within 14 cm');
});
// ---- one sheet only the main camera sees: the size from that camera's height above it, within 2.5%; the floor its plane
part('one-sheet', () => {
const near = [flat(0, 0.3, 1.2, 0.2)], nearGrabs = grabbed(plainUHD, near).map((g, k) => (k ? g.map(() => []) : g));
const single = timed(taken, plainUHD, 0, nearGrabs), singleSized = measured('one sheet, one camera', single.rig, plainUHD, single.took);
assert.ok(singleSized.size < 0.025 && singleSized.floor[0] < 1 && Math.abs(singleSized.floor[1]) < 2.5, 'one camera\'s sheet sizes the rig within 2.5%, its floor within a degree and 2.5 cm');
});
// ---- HD webcams at chest height, sheets taped upright round the middle: the size within 2.5%, every camera within
// 20 cm, and the floor from the feet, as no sheet lies on it
part('upright', () => {
const UPRIGHT = [upright(0, 45, 1.2, 1), upright(1, 145, 1.2, 1), upright(2, 250, 1.2, 1), upright(3, 310, 1.2, 1)], deskHD = HD(TRUE);
const desk = timed(taken, deskHD, 0, grabbed(deskHD, UPRIGHT)), deskSized = measured('chest-height HD, upright sheets', desk.rig, deskHD, desk.took);
assert.ok(desk.rig.sheets.used.length >= 2 && !desk.rig.sheets.floor.length && /floor from your feet/.test(desk.rig.hint), `upright sheets give size, never the floor: ${desk.rig.hint}`);
assert.ok(deskSized.size < 0.025 && deskSized.placesOff.every((d) => d < 0.2) && deskSized.floor[0] < 1 && Math.abs(deskSized.floor[1]) < 2, 'upright sheets size and place chest-height webcams');
});
// ---- no sheet: the person's height sizes it
part('height', () => {
const byHeight = timed(taken, plainUHD, TALL), heightSized = measured('no sheet, height', byHeight.rig, plainUHD, byHeight.took);
console.log(`(the person ${TALL.toFixed(2)} m tall)`);
assert.ok(heightSized.size < 0.04 && byHeight.rig.sheets.used.length === 0, 'without sheets the height sizes the rig');

});

// ---- a room: four 4K phones high in its corners, sheets on the floor between them and one on a wall, the person seen by
// each camera a quarter of the time with little overlap; and the same with no person at all: the sheets place every
// camera within 5 cm, the size within 0.5%, the floor within half a degree and 3 cm
const ROOM = UHD([[3, 2.1, 2.5], [-3, 2.1, 2.5], [-3, 2.1, -2.5], [3, 2.1, -2.5]].map((from, k) => ({ ...camera(from, [0, 0.6, 0]), id: `room${k}`, label: `Camera ${k + 1}` })));
const ROOM_SHEETS = [flat(0, 0, 1.9, 0.1), flat(1, -2, 0, 1.4), flat(2, 0.1, -2.1, -0.2), flat(3, 2, 0.1, 0.7), onWall(4, -0.1, 1.4, -3)];
const empty = ROOM.map(() => [{ time: 0, body: null }]);
part('room', () => {
const quarter = filmed(personAt, ROOM).map((list, k) => list.map((s) => (Math.abs(s.truth / SECONDS * 4 - k - 0.5) < 0.6 ? s : { ...s, body: null })));
const room = timed(quarter, ROOM, 0, grabbed(ROOM, ROOM_SHEETS)), roomSized = measured('room, barely shared', room.rig, ROOM, room.took);
assert.ok(room.rig.sheets.bySheets && roomSized.placesOff.every((d) => d < 0.05) && roomSized.size < 0.005 && roomSized.floor[0] < 0.5 && Math.abs(roomSized.floor[1]) < 3, 'the room\'s sheets place every camera');
assert.ok(room.rig.quality !== 'poor' && /Size and floor from 5 sheets/.test(room.rig.hint), room.rig.hint);
});
part('room-alone', () => {
const bare = timed(empty, ROOM, 0, grabbed(ROOM, ROOM_SHEETS)), bareSized = measured('room, sheets alone', bare.rig, ROOM, bare.took);
assert.ok(bare.rig.sheets.bySheets && bareSized.placesOff.every((d) => d < 0.06) && bareSized.size < 0.005 && bareSized.floor[0] < 0.5, 'sheets alone place every camera');
assert.ok(/sheets alone placed every camera/.test(bare.rig.hint), bare.rig.hint);
assert.ok(!bare.rig.sheets.floor.includes(4), 'the wall sheet is not taken for floor');
});
// ---- the same room seen by HD webcams, its sheets far and small: every sheet kept, as none is bent, and the cameras
// placed within 8% of their distance from the main one, the farthest 7.8 m away
part('room-hd', () => {
const ROOM_HD = HD(ROOM), far = timed(empty, ROOM_HD, 0, grabbed(ROOM_HD, ROOM_SHEETS)), farSized = measured('room in HD, sheets alone', far.rig, ROOM_HD, far.took);
assert.ok(!far.rig.sheets.left.length && !far.rig.sheets.moved.length, `far sheets seen small are kept: ${far.rig.hint}`);
assert.ok(farSized.placesOff.slice(1).every((d, k) => d < 0.08 * Math.hypot(...centreOf(truthOf(ROOM_HD).cameras[k + 1]))), `far HD cameras placed within 8% of their distance: ${far.rig.hint}`);
});

// ---- told plainly: a sheet moved between grabs, a sheet not lying flat, sheets printed small, a camera that sees none,
// cameras neither the person nor a sheet links
part('moved', () => {
const moved = timed(taken, plainUHD, 0, grabbed(plainUHD, FLOOR, { moved: 1 }));
assert.ok(moved.rig.sheets.moved.includes(1) && /Sheet 2 moved or is not flat/.test(moved.rig.hint) && measured('a sheet moved', moved.rig, plainUHD, moved.took).size < 0.011, moved.rig.hint);
const bent = timed(taken, plainUHD, 0, grabbed(plainUHD, FLOOR, { lift: { 0: 0.06 } }));
assert.ok(bent.rig.sheets.left.includes(0) && /Sheet 1 moved or is not flat/.test(bent.rig.hint) && measured('a sheet bent', bent.rig, plainUHD, bent.took).size < 0.012, bent.rig.hint);
});
part('shrunk', () => {
const SHRUNK = FLOOR.map((s) => ({ ...s, side: SIDE * 0.9 })), shrunk = timed(taken, plainUHD, TALL, grabbed(plainUHD, SHRUNK));
assert.ok(/disagree by/.test(shrunk.rig.hint), `a sheet printed at 90% is told: ${shrunk.rig.hint}`);
});
part('blind', () => {
const oneBlind = timed(taken, plainUHD, 0, grabbed(plainUHD, FLOOR).map((g, k) => (k === 2 ? g.map(() => []) : g)));
assert.ok(/Camera 3 sees no sheet/.test(oneBlind.rig.hint), oneBlind.rig.hint);
const unlinked = calibrate([taken[0], taken[1].map((s) => ({ ...s, body: null }))], plainUHD.slice(0, 2), 0, grabbed(plainUHD.slice(0, 2), FLOOR).map((g, k) => (k ? g.map(() => []) : g)));
assert.ok(!unlinked.cameras && /shares no sheet/.test(unlinked.hint), unlinked.hint);
});
if (only && !parts.includes(only)) throw new Error(`no part ${only}: ${parts.join(', ')}`);
console.log(`rig ok${only ? ` (${only})` : ''}`);
