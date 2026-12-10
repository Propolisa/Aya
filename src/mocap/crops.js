// Where a part's crop lies in a picture ([x, y, w, h] px): from a body's joints by name, whichever engine found them, or
// from the part's own last points while they are sure.
import { jointsOf } from './keypoints.js';

// (how sure a point must be to place a box, and a part's points on average to place its next crop)
export const POINT = 0.3, SURE = 0.3;
// (the room round the face MediaPipe's face detector wants in its picture)
const HEAD_ROOM = 1.7;

// the box round a part's points that are sure enough; null when too few are, or they lie on one spot
export function boxAround({ image, seen }) {
  const sure = image.filter((_, k) => seen[k] >= POINT);
  if (sure.length < 3) return null;
  const xs = sure.map((p) => p[0]), ys = sure.map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
  return w >= 2 && h >= 2 ? [x, y, w, h] : null;
}
export const isSure = (part) => !!part && part.seen.reduce((a, b) => a + b, 0) / part.seen.length >= SURE;
const square = ([cx, cy], side) => [cx - side / 2, cy - side / 2, side, side];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// a body's joint by name ({ image, seen, layout }), null where it has none sure enough
function joint(body, name) {
  const k = jointsOf(body.layout)[name];
  return k !== undefined && body.seen[k] >= POINT ? body.image[k] : null;
}
// a hand's box from its forearm: the hand reaches about as far past the wrist as the forearm is long
export function handFromBody(body, side) {
  const w = joint(body, `${side}_wrist`), e = joint(body, `${side}_elbow`);
  return w && e ? square([w[0] + 0.4 * (w[0] - e[0]), w[1] + 0.4 * (w[1] - e[1])], 1.3 * dist(w, e)) : null;
}
// the face's box from the head's joints, sized by the ears, eyes or shoulders, whichever shows it largest, times `room`
export function faceFromBody(body, room = 1) {
  const head = ['nose', 'left_eye', 'right_eye', 'left_ear', 'right_ear'].map((n) => joint(body, n)).filter(Boolean);
  if (!head.length) return null;
  const span = (name) => { const a = joint(body, `left_${name}`), b = joint(body, `right_${name}`); return a && b ? dist(a, b) : 0; };
  const centre = [0, 1].map((c) => head.reduce((s, p) => s + p[c], 0) / head.length);
  return square(centre, room * Math.max(1.3 * span('ear'), 3 * span('eye'), 0.55 * span('shoulder')));
}
// the face's box in a picture ([W, H] px) from a body found in it (points 0 to 1, MediaPipe's 33 unless it says), as
// fractions of the picture, with the room MediaPipe's face detector wants
export function headBox(body, [W, H]) {
  const box = faceFromBody({ layout: 'mp_body33', ...body, image: body.image.map(([x, y]) => [x * W, y * H]) }, HEAD_ROOM);
  return box && [box[0] / W, box[1] / H, box[2] / W, box[3] / H];
}
