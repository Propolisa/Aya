// node src/mocap/moved.test.mjs: a camera moved after calibration is noticed and placed again. Its view of a room
// matches itself through someone walking past and a dimmer light, not once the room slides in its picture, and then
// tells by how much; a camera bumped a few degrees and centimetres is turned back from that slide and fitted again to
// points it sees, to where it truly is.
import assert from 'node:assert/strict';
import { W, H, sceneOf, matchOf, sceneText, sceneFrom, detailed } from './scene.js';
import { relocated, turnedBy, placedAfresh } from './relocate.js';
import { rotation, mulm, mulv, tmulv, picturePoint, centreOf } from './triangulate.js';
import { add } from './solve.js';
import { looked, moves, aside, moveGuide, sheetsPlaced, seen } from './moved.js';

let seed = 3;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// a room: soft blobs and a few hard edges, `slid` [x, y] picture fractions across
const blobs = Array.from({ length: 40 }, () => ({ x: random(), y: random(), r: 0.02 + 0.08 * random(), v: random() }));
function room(slid = [0, 0], light = 1, person = null) {
  const grey = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W - slid[0], v = y / H - slid[1];
    let g = 0.3 + 0.2 * (u > 0.5) + 0.1 * (v > 0.7);
    for (const b of blobs) g += b.v * 0.4 * Math.exp(-((u - b.x) ** 2 + ((v - b.y) * H / W) ** 2) / b.r ** 2);
    if (person && x / W > person[0] && x / W < person[0] + person[2] && y / H > person[1] && y / H < person[1] + person[3]) g = 0.9 * random();
    grey[y * W + x] = g * light;
  }
  return grey;
}
const box = [0.4, 0.2, 0.15, 0.7], was = sceneOf(room());

const walked = matchOf(was, sceneOf(room([0, 0], 1, box), box), { search: false });
assert.ok(walked.still > 0.9, `someone walking past leaves the view matching (${walked.still.toFixed(2)})`);
const dim = matchOf(was, sceneOf(room([0, 0], 0.6)), { search: false });
assert.ok(dim.still > 0.95, `a dimmer light leaves the view matching (${dim.still.toFixed(2)})`);
const slid = matchOf(was, sceneOf(room([0.06, -0.04])));
assert.ok(slid.still < 0.6, `a slid room no longer matches unshifted (${slid.still.toFixed(2)})`);
assert.ok(slid.best > 0.85, `it matches again at its shift (${slid.best.toFixed(2)})`);
assert.ok(Math.abs(slid.shift[0] - 0.06) < 0.015 && Math.abs(slid.shift[1] + 0.04) < 0.025, `the shift is found (${slid.shift.map((v) => v.toFixed(3))})`);
const covered = matchOf(was, sceneOf(new Float32Array(W * H)), { search: false });
assert.ok(covered.still < 0.1, 'a covered camera matches nothing');
const kept = matchOf(was, sceneFrom(sceneText(was)), { search: false });
assert.ok(kept.still > 0.98, `a view kept as text reads back (${kept.still.toFixed(3)})`);

// a camera 3 m from points spread round the middle of a room, then bumped
const cam = { R: rotation([0.1, Math.PI, 0.02]), t: [0, 0, 0], f: 1.2, aspect: 16 / 9, distortion: [0.05, 0], principal: [0, 0] };
cam.t = mulv(cam.R, [-0.3, -1.4, 3]).map((v) => -v);
const points = Array.from({ length: 40 }, () => [random() * 2 - 1, random() * 1.8, random() * 2 - 1]);
const bumped = { ...cam, R: mulm(rotation([0.03, -0.05, 0.01]), cam.R) };
bumped.t = add(mulv(rotation([0.03, -0.05, 0.01]), cam.t), [0.04, -0.02, 0.05]);
const pairs = points.map((X) => ({ X, at: picturePoint(bumped, X) })).filter((p) => p.at);
const found = relocated(cam, pairs);
const afresh = placedAfresh({ ...cam, R: rotation([0, 2, 0]), t: [1, 0, 4] }, { pairs });
const afreshOff = Math.hypot(...centreOf(afresh.cam).map((v, k) => v - centreOf(bumped)[k]));
assert.ok(afreshOff < 0.002 && afresh.spread < 1e-3, `and placed afresh with no start near it (${(afreshOff * 1000).toFixed(1)} mm off)`);
const off = Math.hypot(...centreOf(found.cam).map((v, k) => v - centreOf(bumped)[k]));
assert.ok(found.miss < 1e-4 && off < 0.002, `a bumped camera is fitted to where it is (miss ${found.miss.toExponential(1)}, ${(off * 1000).toFixed(1)} mm off)`);
const noisy = relocated(cam, pairs.map((p, k) => ({ ...p, at: k % 7 ? p.at.map((v) => v + (random() - 0.5) * 0.004) : [random(), random()] })));
const noisyOff = Math.hypot(...centreOf(noisy.cam).map((v, k) => v - centreOf(bumped)[k]));
assert.ok(noisyOff < 0.03, `and through noise and wrong points (${(noisyOff * 1000).toFixed(0)} mm off)`);

// a camera only turned: the room's slide in its picture turns it back
const yawed = { ...cam, R: mulm(rotation([0.02, 0.04, 0]), cam.R), t: mulv(rotation([0.02, 0.04, 0]), cam.t) };
const middle = add(centreOf(cam), tmulv(cam.R, [0, 0, 3])), [a, b] = [picturePoint(cam, middle), picturePoint(yawed, middle)];
const back = turnedBy(cam, [b[0] - a[0], b[1] - a[1]]), miss = Math.hypot(...picturePoint(back, middle).map((v, k) => v - b[k]));
assert.ok(miss < 0.003, `the slide turns the camera to show the room where it now shows (${miss.toFixed(4)} off)`);

// the whole round: a camera watched, bumped, held still, then placed again from two marker sheets it sees
const sheetsAt = [[-0.5, 0, 1], [0.6, 0, -0.4]].flatMap((o) => [[0, 0, 0], [0.16, 0, 0], [0.16, 0, 0.16], [0, 0, 0.16]].map((c) => add(o, c)));
let keptText = null, placedCam = null, t = 0;
const look = (scene, seen = null) => looked('phone', 'Phone', scene, keptText ? { ...cam, scene: keptText } : cam, { keep: (text) => { keptText = text; }, place: (c) => { placedCam = c; }, sheets: seen, now: (t += 1000) });
look(sceneOf(new Float32Array(W * H).fill(0.5)));
assert.ok(!keptText && !detailed(sceneOf(new Float32Array(W * H).fill(0.5))), 'a bare view is not kept to judge moves by');
look(sceneOf(room()));
assert.ok(keptText, 'its first view of the room is kept with the rig');
for (let k = 0; k < 3; k++) look(sceneOf(room([0, 0], 0.9, box), box));
assert.ok(!aside('phone'), 'it stays in while someone walks past');
const slidRoom = sceneOf(room([0.05, 0.02]));
look(slidRoom); look(slidRoom);
assert.equal(moves.phone?.state, 'moved', 'a move that lasts sets it aside');
assert.ok(aside('phone') && moveGuide(3).tone === 'warn', 'and the room is told');
look(slidRoom);
assert.equal(moves.phone.state, 'placing', 'held still, it is placed again');
const seenSheets = [sheetsAt.slice(0, 4), sheetsAt.slice(4)].map((corners) => ({ corners, at: corners.map((X) => picturePoint(bumped, X)) }));
look(slidRoom, seenSheets);
assert.equal(moves.phone.state, 'placed', 'the sheets it sees place it');
const backOff = Math.hypot(...centreOf(placedCam).map((v, k) => v - centreOf(bumped)[k]));
assert.ok(backOff < 0.01 && placedCam.scene, `where it now is (${(backOff * 1000).toFixed(1)} mm off), its new view kept`);
assert.ok(!aside('phone') && moveGuide(3).tone === 'good', 'and it is back in, the room told');

// a sheet put down after calibrating, seen by two cameras, is placed; one moved is placed again; one seen alone waits
const other = { ...cam, id: 'b', t: add(cam.t, [-0.8, 0, 0]) };
const two = [{ ...cam, id: 'a' }, other], sheet = [[0, 0, 0], [0.16, 0, 0], [0.16, 0.16, 0], [0, 0.16, 0]].map((c) => add(middle, c)), seenBy = (cams, X) => Object.fromEntries(cams.map((c) => [c.id, [{ id: 3, corners: X.map((p) => picturePoint(c, p)) }]]));
const added = sheetsPlaced([], seenBy(two, sheet), two);
assert.ok(added?.[0].corners.every((X, c) => Math.hypot(...X.map((v, i) => v - sheet[c][i])) < 0.002), 'a new sheet two cameras see is placed');
assert.equal(sheetsPlaced(added, seenBy(two, sheet), two), null, 'one still where it was is left');
const shifted = sheet.map((X) => add(X, [0.2, 0, 0]));
assert.ok(Math.abs(sheetsPlaced(added, seenBy(two, shifted), two)[0].corners[0][0] - shifted[0][0]) < 0.002, 'one moved is placed again');
assert.equal(sheetsPlaced([], seenBy([two[0]], sheet), two), null, 'one camera alone places none');

// a camera facing a bare wall, bumped, is caught by the others no longer agreeing with it on the person; placed afresh
// from the joints they place, wherever it went
const ring = [0, 2.1, 4.2].map((yaw, k) => ({ id: `c${k}`, R: rotation([0, yaw, 0]), t: [0, -1.2, 3], f: 1.2, aspect: 16 / 9, distortion: [0, 0], principal: [0, 0] }));
const bare = sceneOf(new Float32Array(W * H).fill(0.4)), ringIds = ring.map((c) => c.id), shoved = { ...ring[2], R: mulm(rotation([0.04, 0.06, 0]), ring[2].R) };
shoved.t = add(mulv(rotation([0.04, 0.06, 0]), ring[2].t), [0.1, 0, -0.2]);
const sampleOf = (c, joints) => { const image = new Array(33).fill([2, 2]), on = new Array(33).fill(0); joints.forEach((X, j) => { const at = picturePoint(c, X); if (at) { image[j] = at; on[j] = 1; } }); return { body: { image, seen: on } }; };
const person = (s) => Array.from({ length: 33 }, (_, j) => [Math.cos(s + j) * 0.3 + Math.sin(s) * 0.5, 0.1 + (j % 11) * 0.16, Math.sin(s * 1.3 + j) * 0.3]);
let ringPlaced = null, clock = 0;
const round = (truth, k) => { for (let f = 0; f < 6; f++) seen(ringIds, truth.map((c) => sampleOf(c, person(k + f * 0.3))), ring); for (const c of ring) looked(c.id, c.id, bare, c, { keep: () => {}, place: (p) => { ringPlaced = p; }, now: (clock += 1000) }); };
for (let k = 0; k < 4; k++) round(ring, k);
assert.ok(!Object.keys(moves).some((id) => id.startsWith('c')), 'cameras that agree are left be');
for (let k = 4; k < 20 && moves.c2?.state !== 'placed'; k++) round([ring[0], ring[1], shoved], k);
assert.equal(moves.c2?.state, 'placed', 'the bumped one is set aside and placed again');
const ringOff = Math.hypot(...centreOf(ringPlaced).map((v, k) => v - centreOf(shoved)[k]));
assert.ok(ringOff < 0.01, `where it now is (${(ringOff * 1000).toFixed(1)} mm off)`);
console.log('moved: ok');
