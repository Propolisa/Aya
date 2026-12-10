// node src/mocap/landmarks.test.mjs: corners found again across a turn and shift; landmarks mapped in an irregular space
// (clusters at any distance, a textured floor, things moving through it), only still corners kept; a camera moved
// across it placed again from them alone, and one nudged a degree noticed.
import assert from 'node:assert/strict';
import { featuresOf, matches } from './features.js';
import { looked as mapped, sightings, held, landmarksText, landmarksFrom } from './landmarks.js';
import { placedAfresh } from './relocate.js';
import { looked, moves } from './moved.js';
import { rotation, mulm, mulv, picturePoint, centreOf } from './triangulate.js';
import { add } from './solve.js';

let seed = 11;
const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const g = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

// corners of a picture of rectangles, turned 0.15 rad and shifted, found again where they went
const W = 640, H = 360, rects = Array.from({ length: 120 }, () => [r() * W, r() * H, 6 + r() * 40, 6 + r() * 30, 40 + r() * 200]);
const picture = (a, sx, sy) => { const out = new Uint8Array(W * H), c = Math.cos(a), s = Math.sin(a);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = c * (x - W / 2) + s * (y - H / 2) + W / 2 - sx, v = -s * (x - W / 2) + c * (y - H / 2) + H / 2 - sy;
    let val = 100; for (const [rx, ry, rw, rh, b] of rects) if (u > rx && u < rx + rw && v > ry && v < ry + rh) val = b; out[y * W + x] = Math.max(0, Math.min(255, val + (r() - 0.5) * 10)); } return out; };
const fa = featuresOf(picture(0, 0, 0), W, H), fb = featuresOf(picture(0.15, 20, -12), W, H), found = matches(fa.map((f) => f.bits), fb.map((f) => f.bits));
const [c, s] = [Math.cos(0.15), Math.sin(0.15)], right = found.filter(([i, j]) => { const u = fa[i].at[0] * W - W / 2 + 20, v = fa[i].at[1] * H - H / 2 - 12; return Math.hypot(c * u - s * v + W / 2 - fb[j].at[0] * W, s * u + c * v + H / 2 - fb[j].at[1] * H) < 3; });
assert.ok(found.length > 30 && right.length > 0.6 * found.length, `corners found again (${right.length} of ${found.length} matches right)`);

// an irregular space: clusters at 2 to 7 m every way, a textured floor, and things moving through
const bits = () => Uint32Array.from({ length: 8 }, () => (r() * 2 ** 32) >>> 0);
const clusters = Array.from({ length: 25 }, () => { const a = r() * 2 * Math.PI, d = 2 + r() * 5; return [Math.cos(a) * d, r() * 2.5, Math.sin(a) * d]; });
const still = [...Array.from({ length: 300 }, () => ({ X: [g() * 2.5, 0, g() * 2.5], bits: bits() })), ...clusters.flatMap((o) => Array.from({ length: 20 }, () => ({ X: add(o, [g() * 0.4, g() * 0.4, g() * 0.4]), bits: bits() })))];
const movers = Array.from({ length: 30 }, () => ({ X: [g(), 0.5 + r(), g()], bits: bits() }));
const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const camAt = (C, target = [0, 1, 0]) => { const fw = unit(target.map((v, i) => v - C[i])), down = unit(cross(fw, cross([0, -1, 0], fw))), R = [cross(down, fw), down, fw]; return { R, t: mulv(R, C).map((v) => -v), f: 1.2, aspect: 16 / 9, distortion: [0, 0], principal: [0, 0] }; };
const cams = [camAt([2.5, 1.5, 1]), camAt([-2, 1.2, 2]), camAt([0.5, 1.8, -2.8])];
const flipped = (b, n) => { const out = Uint32Array.from(b); for (let k = 0; k < n; k++) { const i = Math.floor(r() * 256); out[i >> 5] ^= 1 << (i & 31); } return out; };
const cornersSeen = (cam, t) => [...still, ...movers.map((m) => ({ ...m, X: add(m.X, [Math.sin(t + m.X[0]) * 0.8, 0, Math.cos(t * 1.3) * 0.8]) }))].flatMap((p) => {
  const q = picturePoint(cam, p.X); if (r() < 0.25 || !q || q[0] < 0 || q[0] > 1 || q[1] < 0 || q[1] > 1) return [];
  return [{ at: [q[0] + g() * 0.002 / cam.aspect, q[1] + g() * 0.002], bits: flipped(p.bits, Math.floor(r() * 30)) }];
});
let marks = [];
for (let look = 0; look < 6; look++) ({ marks } = mapped(marks, cams.map((cam, k) => ({ id: `c${k}`, cam, features: cornersSeen(cam, look) }))));
const kept = marks.filter(held), astray = kept.filter((m) => !still.some((p) => Math.hypot(...p.X.map((v, i) => v - m.X[i])) < 0.03));
assert.ok(kept.length > 60 && astray.length < 0.05 * kept.length, `still corners mapped (${kept.length}, ${astray.length} astray)`);

// a camera moved across the space, with no person and no sheet, placed again from the landmarks kept
const across = camAt([-1, 1, -2.5], [0.5, 1, 0.5]), sighted = sightings(landmarksFrom(landmarksText(marks)), [{ id: 'm', cam: cams[2], features: cornersSeen(across, 9) }]).m;
const fit = placedAfresh(cams[2], { pairs: sighted.map((o) => ({ X: o.mark.X, at: o.at })) }), off = Math.hypot(...centreOf(fit.cam).map((v, i) => v - centreOf(across)[i]));
assert.ok(off < 0.03 && fit.spread < 0.01, `a camera moved across is placed from the landmarks alone (${(off * 1000).toFixed(0)} mm off)`);

// a camera nudged a degree, its room too plain to tell by, noticed by the landmarks it misses
const bare = { gx: new Float32Array(96 * 54), gy: new Float32Array(96 * 54), used: new Uint8Array(96 * 54) }, Q = rotation([0, 0.017, 0]);
const nudged = { ...cams[1], R: mulm(Q, cams[1].R), t: mulv(Q, cams[1].t) };
const round = (truth, k) => looked('c1', 'c1', bare, cams[1], { keep() {}, place() {}, marks: sightings(kept, [{ id: 'x', cam: cams[1], features: cornersSeen(truth, k) }]).x, now: 1000 * k });
for (let k = 0; k < 5; k++) round(cams[1], k);
assert.ok(!moves.c1, 'a still camera is left be');
for (let k = 5; k < 7; k++) round(nudged, k);
assert.equal(moves.c1?.state, 'moved', 'one nudged a degree is noticed');
console.log('landmarks: ok');
