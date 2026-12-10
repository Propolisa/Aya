// Corners in a camera's picture that another camera, or the same one later, finds again (ORB): FAST corners at a few
// scales, each turned to its patch's brightness centroid and described by 256 brightness comparisons rotated with it,
// so a corner reads alike from another place or turn. Matched by Hamming distance.

// (the width a picture is read at; scales and their step; the brightness step a FAST arc needs; corners kept, spread
// over a GRID of cells; the patch radius a corner is described within)
const WIDTH = 640, SCALES = 3, STEP = 1.5, FAST = 18, KEPT = 600, GRID = [8, 5], PATCH = 15;
// (the 16 pixels round a corner at radius 3)
const CIRCLE = [[0, -3], [1, -3], [2, -2], [3, -1], [3, 0], [3, 1], [2, 2], [1, 3], [0, 3], [-1, 3], [-2, 2], [-3, 1], [-3, 0], [-3, -1], [-2, -2], [-1, -3]];
// (the comparisons: 256 pairs of points in the patch, fixed once)
const PAIRS = (() => {
  let seed = 12345; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const g = () => Math.max(-PATCH + 3, Math.min(PATCH - 3, Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r()) * PATCH / 2.5));
  return Array.from({ length: 256 }, () => [g(), g(), g(), g()]);
})();

// A grey picture's corners (`grey` one byte a pixel, `width` by `height`, `mask` a box [x, y, w, h] in picture
// fractions to skip, such as the person): each { at: [x, y] picture fractions, scale, angle, bits: 8 words }
export function featuresOf(grey, width, height, mask = null) {
  const k = Math.min(1, WIDTH / width);
  let level = resized(grey, width, height, Math.round(width * k), Math.round(height * k));
  const found = [];
  for (let s = 0; s < SCALES; s++) {
    const { data, w, h } = level, smooth = blurred(data, w, h), f = Math.pow(STEP, s);
    for (const [x, y, score] of corners(data, w, h)) {
      const at = [x / w, y / h];
      if (mask && at[0] > mask[0] && at[0] < mask[0] + mask[2] && at[1] > mask[1] && at[1] < mask[1] + mask[3]) continue;
      const angle = angleOf(data, w, x, y);
      found.push({ at, scale: f, angle, score, bits: describe(smooth, w, x, y, angle) });
    }
    if (s < SCALES - 1) level = resized(data, w, h, Math.round(w / STEP), Math.round(h / STEP));
  }
  // (the strongest of each cell, so the corners cover the picture)
  const cells = new Map();
  for (const c of found) { const key = Math.floor(c.at[0] * GRID[0]) + GRID[0] * Math.floor(c.at[1] * GRID[1]); (cells.get(key) ?? cells.set(key, []).get(key)).push(c); }
  const each = Math.ceil(KEPT / (GRID[0] * GRID[1]));
  return [...cells.values()].flatMap((list) => list.sort((a, b) => b.score - a.score).slice(0, each)).map(({ score, ...c }) => c);
}

// a picture resized by area (box filter), { data, w, h }
function resized(src, sw, sh, w, h) {
  if (w === sw && h === sh) return { data: src, w, h };
  const data = new Uint8Array(w * h), fx = sw / w, fy = sh / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sum = 0, n = 0;
    for (let v = Math.floor(y * fy); v < Math.min(sh, Math.ceil((y + 1) * fy)); v++) for (let u = Math.floor(x * fx); u < Math.min(sw, Math.ceil((x + 1) * fx)); u++) { sum += src[v * sw + u]; n++; }
    data[y * w + x] = sum / n;
  }
  return { data, w, h };
}
// a 5 by 5 box blur, so the comparisons read past noise
function blurred(src, w, h) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let d = -2; d <= 2; d++) s += src[y * w + Math.min(w - 1, Math.max(0, x + d))]; tmp[y * w + x] = s / 5; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let d = -2; d <= 2; d++) s += tmp[Math.min(h - 1, Math.max(0, y + d)) * w + x]; out[y * w + x] = s / 5; }
  return out;
}
// FAST-9 corners clear of the patch's edge, each the strongest of its 3 by 3 neighbours: [x, y, score]
function corners(img, w, h) {
  const score = new Float32Array(w * h), m = PATCH + 4;
  for (let y = m; y < h - m; y++) for (let x = m; x < w - m; x++) {
    const p = img[y * w + x], ring = CIRCLE.map(([dx, dy]) => img[(y + dy) * w + x + dx] - p);
    // (a quick reject: of the 4 compass points, at least 3 must be past the step one way)
    const compass = [ring[0], ring[4], ring[8], ring[12]], up = compass.filter((d) => d > FAST).length, down = compass.filter((d) => d < -FAST).length;
    if (up < 3 && down < 3) continue;
    if (arc(ring, (d) => d > FAST) >= 9 || arc(ring, (d) => d < -FAST) >= 9) score[y * w + x] = ring.reduce((s, d) => s + Math.max(0, Math.abs(d) - FAST), 0);
  }
  const out = [];
  for (let y = m; y < h - m; y++) for (let x = m; x < w - m; x++) {
    const s = score[y * w + x]; if (!s) continue;
    let top = true;
    for (let dy = -1; dy <= 1 && top; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && score[(y + dy) * w + x + dx] > s) { top = false; break; }
    if (top) out.push([x, y, s]);
  }
  return out;
}
// the longest run round the ring where `past` holds
function arc(ring, past) {
  let best = 0, run = 0;
  for (let i = 0; i < 32; i++) { run = past(ring[i % 16]) ? run + 1 : 0; if (run > best) best = run; }
  return Math.min(best, 16);
}
// the patch's turn: the way from the corner to its brightness centroid
function angleOf(img, w, x, y) {
  let mx = 0, my = 0;
  for (let dy = -PATCH; dy <= PATCH; dy++) for (let dx = -PATCH; dx <= PATCH; dx++) if (dx * dx + dy * dy <= PATCH * PATCH) { const v = img[(y + dy) * w + x + dx]; mx += dx * v; my += dy * v; }
  return Math.atan2(my, mx);
}
// 256 comparisons in the blurred patch, turned by `angle`, as 8 words of bits
function describe(smooth, w, x, y, angle) {
  const c = Math.cos(angle), s = Math.sin(angle), bits = new Uint32Array(8);
  const at = (u, v) => smooth[Math.round(y + s * u + c * v) * w + Math.round(x + c * u - s * v)];
  PAIRS.forEach(([u1, v1, u2, v2], i) => { if (at(u1, v1) < at(u2, v2)) bits[i >> 5] |= 1 << (i & 31); });
  return bits;
}

// how many of two descriptors' 256 bits differ
export function distance(a, b) {
  let d = 0;
  for (let i = 0; i < 8; i++) { let v = a[i] ^ b[i]; v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); d += (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; }
  return d;
}
// each of `a`'s descriptors matched to its nearest in `b`, kept where it is within MATCH bits and clearly nearer than
// the next (RATIO): [i, j]
const MATCH = 64, RATIO = 0.8;
export function matches(a, b) {
  const out = [];
  a.forEach((x, i) => {
    let best = 257, second = 257, at = -1;
    b.forEach((y, j) => { const d = distance(x, y); if (d < best) { second = best; best = d; at = j; } else if (d < second) second = d; });
    if (best <= MATCH && best < RATIO * second) out.push([i, at]);
  });
  return out;
}
