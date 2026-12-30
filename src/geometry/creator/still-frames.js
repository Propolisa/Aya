// SPDX-License-Identifier: CC0-1.0
// One finer picture from many frames of a face held still: each laid over the one that is kept, by how its small patches have moved, and
// averaged where they agree. What a camera's noise and a film's packing hide in any one frame shows in all of them together. Its colours stay that one frame's.
// (CRISP: how much is sharpened, by how much finer it is made: small footage is soft, and a sharp film needs little. ALIKE: how far off, of 255, a frame may be and count, or NOISY times what the NEXT frames to it are off by, where a film is noisier than that)
const PATCH = 8, STEP = 4, LEVELS = 4, TURNS = 8, ALIKE = 5, NOISY = 1.5, NEXT = 3, AGREE = 4, SOFT = 1.6, CRISP = [0, 0.3, 1.2], OWN = 5, MOST = 40;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const grey = ({ data, width, height }) => { const g = new Float32Array(width * height); for (let i = 0; i < g.length; i++) g[i] = 0.299 * data[4 * i] + 0.587 * data[4 * i + 1] + 0.114 * data[4 * i + 2]; return { g, w: width, h: height }; };
const half = ({ g, w, h }) => { const W = w >> 1, H = h >> 1, out = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = 2 * y * w + 2 * x; out[y * W + x] = (g[i] + g[i + 1] + g[i + w] + g[i + w + 1]) / 4; } return { g: out, w: W, h: H }; };
const pyramid = (image) => { const all = [grey(image)]; while (all.length < LEVELS) all.push(half(all.at(-1))); return all; };
const between = ({ g, w, h }, x, y) => { x = clamp(x, 0, w - 1.001); y = clamp(y, 0, h - 1.001); const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, k = j * w + i; return (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + w] * (1 - u) + g[k + w + 1] * u) * v; };
/** `planes` of a picture, each softened as far as `by` */
function softened(plane, w, h, by) {
  const n = Math.ceil(3 * by), k = Array.from({ length: 2 * n + 1 }, (_, i) => Math.exp(-((i - n) ** 2) / (2 * by * by))), sum = k.reduce((a, b) => a + b), across = new Float32Array(plane.length), out = new Float32Array(plane.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -n; i <= n; i++) s += k[i + n] * plane[y * w + clamp(x + i, 0, w - 1)]; across[y * w + x] = s / sum; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -n; i <= n; i++) s += k[i + n] * across[clamp(y + i, 0, h - 1) * w + x]; out[y * w + x] = s / sum; } return out;
}
/** how far each place of `to`, a pyramid, has gone in `from`: { x, y }, coarse first, a patch at a time by its own slopes, then every place by the patches over it that fit it best */
function movedIn(from, to) {
  let flow = null;
  for (let l = LEVELS - 1; l >= 0; l--) {
    const A = to[l], B = from[l], { w, h, g } = A, X = new Float32Array(w * h), Y = new Float32Array(w * h), W = new Float32Array(w * h), was = flow, dx = new Float32Array(PATCH * PATCH), dy = new Float32Array(PATCH * PATCH);
    for (let py = 0; py <= h - PATCH; py += STEP) for (let px = 0; px <= w - PATCH; px += STEP) {
      let u = 0, v = 0; if (was) { const i = clamp((py + 4) >> 1, 0, was.h - 1) * was.w + clamp((px + 4) >> 1, 0, was.w - 1); u = 2 * was.x[i]; v = 2 * was.y[i]; } const u0 = u, v0 = v;
      let a = 0, b = 0, c = 0, mean = 0; for (let j = 0; j < PATCH; j++) for (let i = 0; i < PATCH; i++) { const x = px + i, y = py + j, k = y * w + x, gx = (g[y * w + Math.min(w - 1, x + 1)] - g[y * w + Math.max(0, x - 1)]) / 2, gy = (g[Math.min(h - 1, y + 1) * w + x] - g[Math.max(0, y - 1) * w + x]) / 2; dx[j * PATCH + i] = gx; dy[j * PATCH + i] = gy; a += gx * gx; b += gx * gy; c += gy * gy; mean += g[k]; }
      mean /= PATCH * PATCH; a += 8; c += 8; const det = a * c - b * b, d = new Float32Array(PATCH * PATCH);
      for (let t = 0; t < TURNS; t++) { let m = 0; for (let j = 0; j < PATCH; j++) for (let i = 0; i < PATCH; i++) m += d[j * PATCH + i] = between(B, px + i + u, py + j + v); m /= PATCH * PATCH; let r = 0, s = 0; for (let j = 0; j < PATCH; j++) for (let i = 0; i < PATCH; i++) { const q = j * PATCH + i, e = d[q] - m - (g[(py + j) * w + px + i] - mean); r += dx[q] * e; s += dy[q] * e; } const mu = (c * r - b * s) / det, mv = (a * s - b * r) / det; u -= mu; v -= mv; if (mu * mu + mv * mv < 1e-4) break; }
      if (Math.hypot(u - u0, v - v0) > PATCH / 2) { u = u0; v = v0; }
      for (let j = 0; j < PATCH; j++) for (let i = 0; i < PATCH; i++) { const x = px + i, y = py + j, k = y * w + x, e = Math.abs(between(B, x + u, y + v) - g[k]), q = 1 / Math.max(1, e); X[k] += q * u; Y[k] += q * v; W[k] += q; }
    }
    for (let k = 0; k < W.length; k++) if (W[k]) { X[k] /= W[k]; Y[k] /= W[k]; } flow = { x: softened(X, w, h, 1.5), y: softened(Y, w, h, 1.5), w, h };
  }
  return flow;
}
// (a colour between a picture's pixels, by the four about it each way: Catmull and Rom's)
const cubic = (t) => [((2 - t) * t - 1) * t / 2, ((3 * t - 5) * t * t + 2) / 2, (((4 - 3 * t) * t + 1) * t) / 2, ((t - 1) * t * t) / 2];
function laidOver({ data, width: w, height: h }, flow, times) {
  const W = w * times, H = h * times, out = [0, 1, 2].map(() => new Float32Array(W * H)), at = (f, x, y) => between({ g: f, w, h }, x, y);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const sx = (x + 0.5) / times - 0.5, sy = (y + 0.5) / times - 0.5, qx = sx + (flow ? at(flow.x, sx, sy) : 0), qy = sy + (flow ? at(flow.y, sx, sy) : 0), i = Math.floor(qx), j = Math.floor(qy), kx = cubic(qx - i), ky = cubic(qy - j); let r = 0, g = 0, b = 0; for (let n = 0; n < 4; n++) { const row = clamp(j + n - 1, 0, h - 1) * w; for (let m = 0; m < 4; m++) { const o = 4 * (row + clamp(i + m - 1, 0, w - 1)), f = kx[m] * ky[n]; r += f * data[o]; g += f * data[o + 1]; b += f * data[o + 2]; } } const k = y * W + x; out[0][k] = r; out[1][k] = g; out[2][k] = b; }
  return out;
}
/** the picture `frames` [{ data, width, height }] of a face make about frame `kept`, `times` as fine: { data, width, height, used } */
export function finerOf(frames, kept, times = 2) {
  const own = frames[kept], { width: w, height: h } = own, W = w * times, H = h * times, to = pyramid(own), base = laidOver(own, null, times), sum = [0, 1, 2].map(() => new Float32Array(W * H)), all = new Float32Array(W * H);
  const others = frames.map((f, i) => ({ f, i })).filter(({ i }) => i !== kept).sort((a, b) => Math.abs(a.i - kept) - Math.abs(b.i - kept)).slice(0, MOST - 1);
  const over = (f) => { const laid = laidOver(f, movedIn(pyramid(f), to), times), off = new Float32Array(W * H); for (let k = 0; k < off.length; k++) off[k] = (Math.abs(laid[0][k] - base[0][k]) + Math.abs(laid[1][k] - base[1][k]) + Math.abs(laid[2][k] - base[2][k])) / 3; return { laid, near: softened(off, W, H, AGREE) }; };
  const add = ({ laid, near }) => { for (let k = 0; k < all.length; k++) { const q = near ? Math.exp(-((near[k] / alike) ** 2)) : 1; all[k] += q; for (let e = 0; e < 3; e++) sum[e][k] += q * laid[e][k]; } };
  const next = others.slice(0, NEXT).map(({ f }) => over(f)), alike = Math.max(ALIKE, NOISY * Math.min(...next.map(({ near }) => near.toSorted()[near.length >> 1])));
  add({ laid: base }); next.forEach(add); for (const { f } of others.slice(NEXT)) add(over(f));
  const data = new Uint8ClampedArray(4 * W * H).fill(255); for (let e = 0; e < 3; e++) { const m = sum[e].map((v, k) => v / all[k]), soft = softened(m, W, H, SOFT), crisp = m.map((v, k) => v + CRISP[times] * (1 - 1 / all[k]) * (v - soft[k])), tint = softened(crisp.map((v, k) => base[e][k] - v), W, H, OWN * times / 2); for (let k = 0; k < m.length; k++) data[4 * k + e] = crisp[k] + tint[k]; }
  return { data, width: W, height: H, used: others.length + 1 };
}
