// The skin a picture gave a head, as it is laid on (figure.js pictured), and as a file of its own: how each place of that head's skin
// is seen in the picture, and of the picture only what is about the face.
import { markRaw } from 'vue';
import { packed, unpacked } from '@/wearables/kept.js';
import { viewport } from '@/viewport/stage.js';
import { distanceTo } from '../aya/detail.js';
import { creator } from './creator.js';

const AROUND = 0.02, SQUARE = 0.15, REACH = 0.012, FINE = 0.95;
/** laid on from now on: `canvas` the picture, `at`, `faces` and `beard` of a place of the skin `own`, `of` whose head it is */
export function layPhoto(canvas, { at, faces }, beard, of, own) {
  const b = globalThis.BABYLON, texture = new b.DynamicTexture('a photo', { width: canvas.width, height: canvas.height }, viewport.scene, true); texture.getContext().drawImage(canvas, 0, 0); texture.update(false); texture.photo = true;
  const was = creator.photo; if (was) setTimeout(() => was.texture.dispose(), 5000); creator.photo = markRaw({ texture, canvas, at, faces, beard, of, own });
}
/** the skin now laid on as a file: { of, points, indices, seen: across and down the crop, how squarely it faces and how grown over it is, four a corner, picture } */
export async function skinFile({ canvas, at, faces, beard, of, own: { positions: P, normals: N, indices } }) {
  const count = P.length / 3, seen = new Float32Array(4 * count), box = [1, 1, 0, 0];
  for (let v = 0; v < count; v++) { const p = [P[3 * v], P[3 * v + 1], P[3 * v + 2]], n = [N[3 * v], N[3 * v + 1], N[3 * v + 2]], [x, y] = at(p), f = faces(p, n); seen.set([x, y, f, f > SQUARE ? beard(p, n) : 0], 4 * v); if (f > SQUARE && x >= 0 && y >= 0 && x <= 1 && y <= 1) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); } }
  const [left, top] = [box[0] - AROUND, box[1] - AROUND].map((q) => Math.max(0, q)), [right, low] = [box[2] + AROUND, box[3] + AROUND].map((q) => Math.min(1, q)), x0 = Math.floor(left * canvas.width), y0 = Math.floor(top * canvas.height), w = Math.ceil(right * canvas.width) - x0, h = Math.ceil(low * canvas.height) - y0, crop = new OffscreenCanvas(w, h); crop.getContext('2d').drawImage(canvas, -x0, -y0);
  for (let v = 0; v < count; v++) { seen[4 * v] = (seen[4 * v] * canvas.width - x0) / w; seen[4 * v + 1] = (seen[4 * v + 1] * canvas.height - y0) / h; }
  return new File([packed({ of, points: Float32Array.from(P), indices: Uint32Array.from(indices), seen, picture: new Uint8Array(await (await crop.convertToBlob({ type: 'image/webp', quality: FINE })).arrayBuffer()) })], 'face.skin');
}
/** such a file's skin laid on again */
export async function laySkin(bytes) {
  const { of, points, indices, seen, picture } = unpacked(bytes), bitmap = await createImageBitmap(new Blob([picture], { type: 'image/webp' })), canvas = new OffscreenCanvas(bitmap.width, bitmap.height); canvas.getContext('2d').drawImage(bitmap, 0, 0);
  const P = Array.from({ length: points.length / 3 }, (_, v) => [points[3 * v], points[3 * v + 1], points[3 * v + 2]]), near = distanceTo([{ points: P, indices }], 1, 0.004, REACH), flat = []; for (let t = 0; t < indices.length; t += 3) { const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]].map((v) => P[v]), u = b.map((q, e) => q - a[e]), w = c.map((q, e) => q - a[e]); if (Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) >= 1e-14) flat.push(t); }
  // (what the corners of the triangle nearest a place are told, as far as it is to each)
  let last = null, told = null; const of4 = (p) => { if (p === last) return told; last = p; const q = near(...p); if (!q) return (told = [-1, -1, -1, 0]); const t = flat[q.t], v = [0, 1, 2].map((k) => indices[t + k]), [a, b, c] = v.map((k) => P[k]), u = b.map((s, e) => s - a[e]), w = c.map((s, e) => s - a[e]), d = q.hit.map((s, e) => s - a[e]), dot = (m, n) => m[0] * n[0] + m[1] * n[1] + m[2] * n[2], uu = dot(u, u), uw = dot(u, w), ww = dot(w, w), du = dot(d, u), dw = dot(d, w), over = uu * ww - uw * uw || 1, j = (ww * du - uw * dw) / over, k = (uu * dw - uw * du) / over; return (told = [0, 1, 2, 3].map((e) => (1 - j - k) * seen[4 * v[0] + e] + j * seen[4 * v[1] + e] + k * seen[4 * v[2] + e])); };
  layPhoto(canvas, { at: (p) => of4(p).slice(0, 2), faces: (p) => of4(p)[2] }, (p) => of4(p)[3], of, null);
}
