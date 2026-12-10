// A camera's view of the room, to tell when it moves: a small grey picture's gradients, the person masked out, so light
// changes and someone walking through never read as a move. Two views match by the normalised correlation of their
// gradients, at the shift (picture fractions) they match best within REACH.
export const W = 96, H = 54;
// (the most a view is searched for a shift, picture fractions; the least gradient a pixel counts with, of the strongest)
const REACH = 0.12, FAINT = 0.05;

// a view from a W by H grey picture (0 to 1, row by row) and the box the person fills ([x, y, w, h] picture fractions, or none)
export function sceneOf(grey, person = null) {
  const gx = new Float32Array(W * H), gy = new Float32Array(W * H), used = new Uint8Array(W * H);
  // (the box widened by the pixels a gradient reads beside it)
  const [px, py, pw, ph] = person ? [person[0] - 2 / W, person[1] - 2 / H, person[2] + 4 / W, person[3] + 4 / H] : [2, 2, 0, 0];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, u = x / W, v = y / H;
    if (u >= px && u <= px + pw && v >= py && v <= py + ph) continue;
    gx[i] = grey[i + 1] - grey[i - 1]; gy[i] = grey[i + W] - grey[i - W]; used[i] = 1;
  }
  return { gx, gy, used };
}

// the person's box in a sample, with room for what the points miss (hair, hands, feet); null for none
export function personBox(sample) {
  const points = sample?.body?.image.filter((_, j) => sample.body.seen[j] > 0.3) ?? [], xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  return points.length ? [Math.min(...xs) - 0.08, Math.min(...ys) - 0.12, Math.max(...xs) - Math.min(...xs) + 0.16, Math.max(...ys) - Math.min(...ys) + 0.2] : null;
}
// a grey picture W by H (0 to 1) from anything a canvas draws (a video, a frame), drawn on `canvas`
export function greyOf(source, canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.drawImage(source, 0, 0, W, H);
  const px = ctx.getImageData(0, 0, W, H).data;
  return Float32Array.from({ length: W * H }, (_, i) => (0.299 * px[4 * i] + 0.587 * px[4 * i + 1] + 0.114 * px[4 * i + 2]) / 255);
}

// how alike two views are with b slid by (dx, dy) px: their gradients' normalised correlation over the pixels both use
function alike(a, b, dx, dy) {
  let ab = 0, aa = 0, bb = 0, strongest = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, X = x + dx, Y = y + dy;
    if (X < 1 || Y < 1 || X >= W - 1 || Y >= H - 1) continue;
    const j = Y * W + X; if (!a.used[i] || !b.used[j]) continue;
    ab += a.gx[i] * b.gx[j] + a.gy[i] * b.gy[j]; aa += a.gx[i] ** 2 + a.gy[i] ** 2; bb += b.gx[j] ** 2 + b.gy[j] ** 2;
    strongest = Math.max(strongest, a.gx[i] ** 2 + a.gy[i] ** 2);
  }
  return aa > FAINT * strongest && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}
// how `now` matches `was`: { still: its match unshifted, best: its best match, shift: [x, y] picture fractions the room
// slid by in the picture at the best, unsearched with `search` off }; a view with no detail (dark, covered) matches nothing
export function matchOf(was, now, { search = true } = {}) {
  const still = alike(was, now, 0, 0), rx = Math.round(REACH * W), ry = Math.round(REACH * H);
  if (!search) return { still, best: still, shift: [0, 0] };
  let best = still, at = [0, 0];
  for (let dy = -ry; dy <= ry; dy++) for (let dx = -rx; dx <= rx; dx++) {
    if (!dx && !dy) continue;
    const m = alike(was, now, dx, dy); if (m > best) { best = m; at = [dx, dy]; }
  }
  return { still, best, shift: [at[0] / W, at[1] / H] };
}

// whether a view has detail enough to tell a move by: its gradients' mean square over the pixels it uses past DETAIL
const DETAIL = 2e-5;
export function detailed({ gx, gy, used }) {
  let sum = 0, n = 0;
  for (let i = 0; i < W * H; i++) if (used[i]) { sum += gx[i] ** 2 + gy[i] ** 2; n++; }
  return n > 0 && sum / n > DETAIL;
}

// a view kept as text (its gradients, rounded to bytes) and read back
const BYTE = 127;
export function sceneText({ gx, gy, used }) {
  const bytes = new Uint8Array(3 * W * H);
  for (let i = 0; i < W * H; i++) { bytes[3 * i] = Math.round(Math.max(-1, Math.min(1, gx[i])) * BYTE) + 128; bytes[3 * i + 1] = Math.round(Math.max(-1, Math.min(1, gy[i])) * BYTE) + 128; bytes[3 * i + 2] = used[i]; }
  let text = ''; for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
}
export function sceneFrom(text) {
  const raw = atob(text), gx = new Float32Array(W * H), gy = new Float32Array(W * H), used = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) { gx[i] = (raw.charCodeAt(3 * i) - 128) / BYTE; gy[i] = (raw.charCodeAt(3 * i + 1) - 128) / BYTE; used[i] = raw.charCodeAt(3 * i + 2); }
  return { gx, gy, used };
}
