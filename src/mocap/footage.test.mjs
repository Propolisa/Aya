// node src/mocap/footage.test.mjs: a take whose camera was bumped partway through, read again: the move found in its
// footage at the picture it began, and the camera placed where it then stood from the frames after it settled.
import assert from 'node:assert/strict';
import { W, H } from './scene.js';
import { rigsFromFootage, LOOK } from './footage.js';
import { rotation, mulm, mulv, picturePoint, centreOf } from './triangulate.js';
import { add } from './solve.js';

let seed = 5;
const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const g = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
// each camera's room: blobs, slid [x, y] picture fractions
const roomOf = () => { const blobs = Array.from({ length: 40 }, () => [r(), r(), 0.02 + 0.08 * r(), r()]); return (slid = [0, 0]) => Float32Array.from({ length: W * H }, (_, i) => {
  const u = (i % W) / W - slid[0], v = Math.floor(i / W) / H - slid[1]; let v0 = 0.3 + 0.2 * (u > 0.5);
  for (const [x, y, s, b] of blobs) v0 += b * 0.4 * Math.exp(-((u - x) ** 2 + ((v - y) * H / W) ** 2) / s ** 2); return v0; }); };
const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const camAt = (C) => { const fw = unit([-C[0], 1 - C[1], -C[2]]), down = unit(cross(fw, cross([0, -1, 0], fw))), R = [cross(down, fw), down, fw]; return { R, t: mulv(R, C).map((v) => -v), f: 1.2, aspect: 16 / 9, distortion: [0, 0], principal: [0, 0] }; };
const rig = { floor: null, cameras: [camAt([0.3, 1.4, 3]), camAt([2.8, 1.2, -0.8]), camAt([-2.6, 1.6, -1])] };
const Q = rotation([0.02, 0.04, 0]), bumped = { ...rig.cameras[2], R: mulm(Q, rig.cameras[2].R), t: add(mulv(Q, rig.cameras[2].t), [0.05, 0, 0.03]) };
const BUMP = 5, SETTLED = 5.8, END = 12;
const truthAt = (k, t) => (k === 2 && t >= SETTLED ? bumped : rig.cameras[k]);
// the person walking a loop: 33 joints round the hips
const person = (t) => { const c = [Math.cos(t * 0.5) * 0.8, 0, Math.sin(t * 0.5) * 0.6]; return Array.from({ length: 33 }, (_, j) => add(c, [((j * 37) % 11) / 11 * 0.5 - 0.25, 0.1 + ((j * 7) % 17) / 16 * 1.6, ((j * 53) % 7) / 7 * 0.3 - 0.15])); };
const rooms = rig.cameras.map(roomOf);
const cameras = rig.cameras.map((_, k) => ({
  greys: Array.from({ length: END / LOOK }, (_, n) => { const t = n * LOOK; return { time: t, grey: rooms[k](k !== 2 || t < BUMP ? [0, 0] : t < SETTLED ? [0.04 * (t - BUMP + 0.5), 0.01] : [0.05, 0.02]) }; }),
  samples: Array.from({ length: END * 30 }, (_, n) => {
    const t = n / 30, cam = truthAt(k, t), joints = person(t), image = [], seen = [];
    if (k === 2 && t >= BUMP && t < SETTLED) return { time: t, body: null };
    joints.forEach((X, j) => { const p = picturePoint(cam, X); image[j] = p ? [p[0] + g() * 0.003 / cam.aspect, p[1] + g() * 0.003] : [2, 2]; seen[j] = p && p[0] > 0 && p[0] < 1 && p[1] > 0 && p[1] < 1 ? 0.9 : 0; });
    return { time: t, body: { image, seen } };
  }),
}));
const started = performance.now(), rigs = rigsFromFootage(rig, cameras), took = performance.now() - started;
assert.equal(rigs.length, 2, `the move and its placing found (${rigs.map((c) => c.time).join(', ')})`);
assert.ok(Math.abs(rigs[0].time - BUMP) <= LOOK && !rigs[0].rig.cameras[2], `set aside from the picture it began at (${rigs[0].time} s)`);
const off = Math.hypot(...centreOf(rigs[1].rig.cameras[2]).map((v, i) => v - centreOf(bumped)[i]));
assert.ok(rigs[1].time >= SETTLED - LOOK && rigs[1].time <= SETTLED + LOOK && off < 0.03, `placed from ${rigs[1].time} s where it stood (${(off * 1000).toFixed(0)} mm off)`);
assert.ok(rigsFromFootage(rig, cameras.map((c, k) => (k === 2 ? { ...c, greys: c.greys.map((o) => ({ ...o, grey: rooms[2]() })) } : c))).length === 0, 'a take with no move keeps its rig');
console.log(`footage: ok (${took.toFixed(0)} ms for ${END} s)`);
