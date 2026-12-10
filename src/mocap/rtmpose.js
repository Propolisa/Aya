// RTMPose's arithmetic, apart from running it: where a top-down model's crop lies, its SimCC answer read back into the
// picture, and its answers in the layouts the rest of Aya reads (the body as MediaPipe's 33, a whole body's face and hands).
import { MP_BODY33, SHARED, jointsOf } from './keypoints.js';

// (hands' labels as MediaPipe gives them for a camera's own picture: the person's own side)
export const LABEL = ['Left', 'Right'];

// a box ([x, y, w, h]) grown by 1.25 to the model's aspect ([width, height]), as RTMPose was trained
export function cropOf([x, y, w, h], [iw, ih]) {
  const cx = x + w / 2, cy = y + h / 2, a = iw / ih;
  let sw = w * 1.25, sh = h * 1.25;
  if (sw > sh * a) sh = sw / a; else sw = sh * a;
  return [cx - sw / 2, cy - sh / 2, sw, sh];
}
function peak(data, from, n) {
  let at = 0, best = -Infinity;
  for (let i = 0; i < n; i++) if (data[from + i] > best) { best = data[from + i]; at = i; }
  return [at, best];
}
// each crop's points from SimCC's two axes ({ data, dims: [batch, K, bins] } each, two bins a pixel): the most likely
// place in the picture, and how sure (the two peaks' mean, 0 to 1)
export function decoded(simccX, simccY, crops, [iw, ih]) {
  const [, K, X] = simccX.dims, Y = simccY.dims[2];
  return crops.map(([x, y, w, h], b) => {
    const image = [], seen = [];
    for (let k = 0; k < K; k++) {
      const [ax, vx] = peak(simccX.data, (b * K + k) * X, X), [ay, vy] = peak(simccY.data, (b * K + k) * Y, Y);
      image.push([x + (ax / 2 / iw) * w, y + (ay / 2 / ih) * h]); seen.push(Math.min(1, Math.max(0, (vx + vy) / 2)));
    }
    return { image, seen };
  });
}
// how a picture ([W, H]) is letterboxed into a square model's input: its scale
export const letterbox = ([W, H], [iw, ih]) => Math.min(iw / W, ih / H);

// (RTMPose's score a point counts as seen at, where MediaPipe's visibility counts at a half)
const SEEN_AT = 0.3;
// how sure a part is on MediaPipe's scale, from its points' scores
export const sureness = (seen) => Math.min(1, seen.reduce((a, b) => a + b, 0) / seen.length / (2 * SEEN_AT));
// a body as MediaPipe's 33 points by name, unseen (and at its middle) where it has none, how sure each is on MediaPipe's
// scale
export function asMediaPipe(body) {
  if (!body) return null;
  const named = jointsOf(body.layout), alias = { left_foot_index: 'left_big_toe', right_foot_index: 'right_big_toe' };
  const middle = [0, 1].map((c) => body.image.reduce((s, p) => s + p[c], 0) / body.image.length);
  const pick = (name) => named[name] ?? named[alias[name]];
  return { image: MP_BODY33.map((n) => (pick(n) !== undefined ? body.image[pick(n)] : middle)), seen: MP_BODY33.map((n) => (pick(n) !== undefined ? Math.min(1, body.seen[pick(n)] / (2 * SEEN_AT)) : 0)) };
}
// MediaPipe's body with another engine's points where that one has them (both as MediaPipe's 33): MediaPipe's own 3D kept,
// so the depth one camera gives stays
export const withPoints = (body, other) => (body && other ? { ...body, image: body.image.map((p, j) => (other.seen[j] > 0 ? [other.image[j][0], other.image[j][1], p[2]] : p)), seen: body.seen.map((v, j) => (other.seen[j] > 0 ? other.seen[j] : v)) } : body);
// a whole-body model's face (as the 68) and hands (left first), each as its own part
export function partsOf(body) {
  const pick = (map, layout) => ({ image: map.map((k) => body.image[k]), seen: map.map((k) => body.seen[k]), layout }), { face68, left_hand21, right_hand21 } = SHARED.wholebody133;
  return { face: pick(face68, 'face68'), hands: [left_hand21, right_hand21].map((map, k) => ({ ...pick(map, 'hand21'), label: LABEL[k], score: sureness(map.map((j) => body.seen[j])), side: k })) };
}
