// node src/mocap/markers.test.mjs: floor marker sheets found in camera pictures. Sheets lying on a textured floor are
// drawn into a camera's picture through its perspective (supersampled), blurred, dimmed unevenly and given noise as a
// real camera would; each is read as its id with its corners within a fraction of a pixel of the truth, at webcam and
// phone resolutions. A sheet too far away to read, and a picture with none, find none.
import assert from 'node:assert/strict';
import { detectMarkers, cellsOf, CORNERS, CELLS, SIDE } from './markers.js';
import { picturePoint, mulv, centreOf, tmulv } from './triangulate.js';
import { sub, scale, cross, unit, add } from './solve.js';

let seed = 11;
const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = (s) => s * Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());

function camera(from, to, size, f = 1.1) {
  const z = unit(sub(to, from)), x = unit(cross(z, [0, 1, 0])), y = cross(z, x), R = [x, y, z];
  return { R, t: scale(mulv(R, from), -1), f, aspect: size[0] / size[1], size, distortion: [0, 0], principal: [0, 0] };
}
// a sheet face up on the floor: its marker's top left at `at`, turned `turn` about up; its paper (A4) round the marker
const PAPER = { left: 0.025, top: 0.025, right: 0.025, bottom: 0.297 - 0.025 - SIDE };
const sheet = (id, at, turn) => ({ id, at, e1: [Math.cos(turn), 0, Math.sin(turn)], e2: [-Math.sin(turn), 0, Math.cos(turn)] });
const cornersOf = (s) => CORNERS.map(([u, v]) => add(s.at, add(scale(s.e1, u), scale(s.e2, v))));
// the floor's grey where a ray meets it: paper and its marker's cells on a sheet, a mottled floor elsewhere
function floorAt(sheets, X) {
  for (const s of sheets) {
    const d = sub(X, s.at), u = d[0] * s.e1[0] + d[2] * s.e1[2], v = d[0] * s.e2[0] + d[2] * s.e2[2];
    if (u < -PAPER.left || v < -PAPER.top || u > SIDE + PAPER.right || v > SIDE + PAPER.bottom) continue;
    if (u < 0 || v < 0 || u >= SIDE || v >= SIDE) return 235;
    return cellsOf(s.id)[Math.floor(v / SIDE * CELLS) * CELLS + Math.floor(u / SIDE * CELLS)] ? 235 : 25;
  }
  return 110 + 25 * Math.sin(X[0] * 9) * Math.sin(X[2] * 7);
}
// the camera's grey picture of the floor: 3 by 3 samples a pixel, a Gaussian blur of `blur` px, light falling off
// across it to `dim` of itself, and noise of `noise` greys
function pictureOf(cam, sheets, { blur = 0.8, dim = 1, noise = 3 } = {}) {
  const [w, h] = cam.size, C = centreOf(cam), raw = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (const a of [1 / 6, 0.5, 5 / 6]) for (const b of [1 / 6, 0.5, 5 / 6]) {
      const way = tmulv(cam.R, [((x + a) / w - 0.5) * cam.aspect / cam.f, ((y + b) / h - 0.5) / cam.f, 1]);
      s += way[1] < -1e-6 ? floorAt(sheets, add(C, scale(way, -C[1] / way[1]))) : 160;
    }
    raw[y * w + x] = s / 9;
  }
  const blurred = blurOf(raw, w, h, blur), grey = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) { const x = i % w, light = 1 - (1 - dim) * x / w; grey[i] = Math.max(0, Math.min(255, Math.round(blurred[i] * light + gauss(noise)))); }
  return grey;
}
function blurOf(src, w, h, sigma) {
  if (!sigma) return src;
  const r = Math.ceil(sigma * 3), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma))), sum = k.reduce((a, v) => a + v);
  const pass = (a, step, n, along) => { const out = new Float32Array(a.length); for (let i = 0; i < a.length; i++) { const p = along(i); let s = 0; for (let j = -r; j <= r; j++) s += a[i + step * Math.max(-p, Math.min(n - 1 - p, j))] * k[j + r]; out[i] = s / sum; } return out; };
  return pass(pass(src, 1, w, (i) => i % w), w, h, (i) => Math.floor(i / w));
}
// each sheet read and its corners' worst miss (px) from where the truth projects
function check(name, cam, sheets, options) {
  const grey = pictureOf(cam, sheets, options), started = performance.now(), markers = detectMarkers(grey, ...cam.size), took = performance.now() - started;
  const misses = sheets.map((s) => {
    const m = markers.find((x) => x.id === s.id); if (!m) return null;
    return Math.max(...cornersOf(s).map((X, i) => { const p = picturePoint(cam, X); return Math.hypot(m.corners[i][0] - p[0] * cam.size[0], m.corners[i][1] - p[1] * cam.size[1]); }));
  });
  console.log(`${name}: ${markers.length} of ${sheets.length} read in ${took.toFixed(0)} ms, corners within ${misses.map((m) => (m === null ? 'unread' : `${m.toFixed(2)} px`)).join(', ')}`);
  return { markers, misses };
}

const TWO = [sheet(0, [-0.35, 0, -0.1], 0.4), sheet(3, [0.25, 0, 0.15], -0.9)];
// ---- a webcam at 1080 lines, 3 m away at chest height: both sheets, corners within 0.4 px
const webcam = check('1080p webcam, 3 m', camera([0, 1.3, 3], [0, 0, 0], [1920, 1080]), TWO);
assert.ok(webcam.misses.every((m) => m !== null && m < 0.4), 'both sheets read, corners within 0.4 px');
// ---- blurred, dimmed unevenly and noisy, as a dim room is: still read
const dim = check('1080p webcam, blurred and dim', camera([0, 1.3, 3], [0, 0, 0], [1920, 1080]), TWO, { blur: 1.2, dim: 0.45, noise: 6 });
assert.ok(dim.misses.every((m) => m !== null && m < 1.8), 'a blurred, dim picture still reads both, within 1.8 px');
// ---- blurred badly: read where its cells are 8 px or more, a little less exactly
const shaken = check('1080p webcam, blurred badly, 2 m', camera([0, 1.3, 2], [0, 0, 0], [1920, 1080]), TWO, { blur: 2.5, noise: 4 });
assert.ok(shaken.misses.every((m) => m !== null && m < 2), 'badly blurred but near, both read within 2 px');
// ---- a phone at 4K, 4.5 m away from the side: read
const phone = check('4K phone, 4.5 m', camera([3.2, 1.5, 3.2], [0, 0, 0], [3840, 2160], 1.45), TWO);
assert.ok(phone.misses.every((m) => m !== null && m < 0.5), 'a phone far off reads both');
// ---- a 360 line camera 5 m away: the sheets are too small to read, and none is made up
const far = check('360p, 5 m', camera([0, 1.3, 5], [0, 0, 0], [640, 360], 0.9), TWO);
assert.equal(far.markers.length, 0, 'a sheet too small to read is not guessed at');
// ---- no sheet: nothing found
const none = check('no sheet', camera([0, 1.3, 3], [0, 0, 0], [1280, 720]), []);
assert.equal(none.markers.length, 0, 'a bare floor holds no sheet');
console.log('markers ok');
