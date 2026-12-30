// A camera's landmarks (MediaPipe Pose and Hand Landmarker) as what a skeleton's bones take: each point in the
// character's frame (right, up, ahead), the person's bones as directions in their torso's frame, and a hand's points in
// its palm's frame. Bases are found the same way on the person and on a character, both in a right, up, ahead frame, so
// a direction carries over and each side drives its own.

import { FACE_POINTS, through } from './keypoints.js';

// the Pose Landmarker's points the solve reads, by the canonical joint they stand for
export const POSE = { Nose: 0, LeftEar: 7, RightEar: 8, LeftShoulder: 11, RightShoulder: 12, LeftElbow: 13, RightElbow: 14, LeftWrist: 15, RightWrist: 16,
  LeftPinky: 17, RightPinky: 18, LeftIndex: 19, RightIndex: 20, LeftHip: 23, RightHip: 24, LeftKnee: 25, RightKnee: 26, LeftAnkle: 27, RightAnkle: 28, LeftToe: 31, RightToe: 32 };
// the Hand Landmarker's points
export const HAND = { wrist: 0, index: 5, middle: 9, pinky: 17 };
// the Pose Landmarker's face points a contact reads besides
export const POSE_FACE = { LeftEye: 2, RightEye: 5, MouthLeft: 9, MouthRight: 10 };
export const FINGERS = { thumb: [1, 2, 3, 4], index: [5, 6, 7, 8], middle: [9, 10, 11, 12], ring: [13, 14, 15, 16], pinky: [17, 18, 19, 20] };
// the bones a direction turns: each from its joint to the next
export const LIMBS = ['Right', 'Left'].flatMap((s) => [[`${s}Shoulder`, `${s}Elbow`], [`${s}Elbow`, `${s}Wrist`], [`${s}Hip`, `${s}Knee`], [`${s}Knee`, `${s}Ankle`], [`${s}Ankle`, `${s}Toe`]]);
export const SIDES = ['Right', 'Left'];
// the Face Landmarker's points a contact reads (its 478, the irises last)
export const FACE = FACE_POINTS.mp_face478;

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-9 ? scale(a, 1 / l) : null; };
export const mid = (a, b) => scale(add(a, b), 0.5);

// an orthonormal basis: `across` kept, `up` made square to it, the third their cross product
export function basis(across, up) {
  const x = unit(across), y = x && unit(sub(up, scale(x, dot(up, x))));
  return y ? [x, y, cross(x, y)] : null;
}
export const inBasis = (v, [x, y, z]) => [dot(v, x), dot(v, y), dot(v, z)];
export const fromBasis = (c, [x, y, z]) => add(add(scale(x, c[0]), scale(y, c[1])), scale(z, c[2]));

// a camera point (x right, y down, z away, as MediaPipe's world landmarks, the person facing it) in the person's own
// frame (right, up, ahead): the camera's convention, converted here once
export const fromCamera = ([x, y, z]) => [-x, -y, -z];

// a sample ({ body: { world, image, seen }, hands: [{ world, image, label }], face: { image } }) as named points in the
// character's frame: `body` by canonical joint (`image` the same in the picture), `hands` by side (21 points each, about
// the hand's middle), `seen` each body point's visibility, `inFrame` each hand point's (1 inside the picture, 0 out of
// it), `placed` each hand's points and `face` the Face Landmarker's by name, placed in the body's space from the picture
// (where the Pose Landmarker's own wrist may be far off, the Hand Landmarker's hand is not)
export function anatomical(sample) {
  const body = {}, seen = {}, image = {}, hands = {};
  if (sample.body) for (const [name, i] of Object.entries({ ...POSE, ...POSE_FACE })) {
    body[name] = fromCamera(sample.body.world[i]); seen[name] = sample.body.seen?.[i] ?? 1; image[name] = sample.body.image[i];
  }
  const inFrame = {}, placed = {}, toBody = sample.body && affine(BODY_FIT.map((n) => image[n]), BODY_FIT.map((n) => body[n]));
  for (const hand of sample.hands ?? []) {
    const side = sideOfHand(hand, image);
    if (hands[side]) continue;
    hands[side] = hand.world.map(fromCamera); inFrame[side] = hand.image.map(([x, y]) => +(x >= 0 && x <= 1 && y >= 0 && y <= 1));
    if (toBody) placed[side] = deep(hand.image.map(toBody), hands[side], body[`${side}Wrist`]);
  }
  return { body: sample.body ? body : null, seen, hands, inFrame, placed, image, face: sample.body && sample.face && !sample.face.gnm ? faceOf(sample.face, image, body) : null };
}
// a hand placed from the picture given depth: the picture's plane is the body's, so a hand in front of the face would lie
// on it. Each point's depth is the Pose Landmarker's wrist's, and the point's own from the wrist by the Hand Landmarker
const deep = (points, world, wrist) => (wrist ? points.map((p, i) => [p[0], p[1], wrist[2] + world[i][2] - world[0][2]]) : points);
// (the points the picture is taken to the body's space by: the face's, and the shoulders' and hips' for the rest)
const BODY_FIT = ['Nose', 'LeftEye', 'RightEye', 'MouthLeft', 'MouthRight', 'LeftEar', 'RightEar', 'LeftShoulder', 'RightShoulder', 'LeftHip', 'RightHip'];
// the face's points in the body's space: the picture taken to it by the affine map that best takes the Pose Landmarker's
// face points there (least squares), so a face point lies where the body's face is (`mesh` all of MediaPipe's); and the
// same points in the picture. A face is MediaPipe's 478 unless it names its layout; GNM's is left out, its fit placing it
const FACE_FIT = ['Nose', 'LeftEye', 'RightEye', 'MouthLeft', 'MouthRight', 'LeftEar', 'RightEar'];
function faceOf({ image: points, layout = 'mp_face478' }, image, body) {
  const toBody = affine(FACE_FIT.map((n) => image[n]), FACE_FIT.map((n) => body[n])), map = FACE_POINTS[layout], at = through(points, Object.values(map));
  const named = (f) => Object.fromEntries(Object.keys(map).map((n, k) => [n, f(at[k])]));
  return { world: named(toBody), image: named((p) => p), mesh: layout === 'mp_face478' ? points.map(toBody) : null };
}
// the affine map from picture points (x, y) to points in space that fits pairs best: per axis, least squares over [x, y, 1]
export function affine(from, to) {
  const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  from.forEach(([x, y], i) => { const a = [x, y, 1]; for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) M[r][c] += a[r] * a[c]; for (let k = 0; k < 3; k++) B[k][r] += a[r] * to[i][k]; } });
  const crossed = [cross(M[1], M[2]), cross(M[2], M[0]), cross(M[0], M[1])], det = dot(M[0], crossed[0]) || 1e-12;
  const fit = B.map((b) => crossed.map((row) => dot(row, b) / det));
  return ([x, y]) => fit.map(([a, b, c]) => a * x + b * y + c);
}
// which of the person's hands a detected hand is: the body's wrist nearest it in the picture, else its label (the
// Hand Landmarker labels a picture as if mirrored)
function sideOfHand(hand, image) {
  const w = hand.image[0], far = (s) => (image[`${s}Wrist`] ? Math.hypot(image[`${s}Wrist`][0] - w[0], image[`${s}Wrist`][1] - w[1]) : Infinity);
  const near = far('Right') < far('Left') ? 'Right' : 'Left';
  return Number.isFinite(far(near)) ? near : hand.label === 'Left' ? 'Right' : 'Left';
}

// the torso's basis from a body's joints by name: across from right shoulder to left, up from the hips to the shoulders;
// the hips': across from right hip to left, up as the world's (the camera held level), so the spine's lean carries over
export const torsoOf = (j) => basis(sub(j.LeftShoulder, j.RightShoulder), sub(mid(j.LeftShoulder, j.RightShoulder), mid(j.LeftHip, j.RightHip)));
export const hipsOf = (j) => basis(sub(j.LeftHip, j.RightHip), [0, 1, 0]);
// a hand's basis from its knuckles (in a right, up, ahead frame): across toward the body's right, up from the wrist to
// the middle knuckle, so the third axis leaves the palm on either hand
export const palmBasis = (side, { wrist, index, middle, pinky }) => basis(side === 'Right' ? sub(pinky, index) : sub(index, pinky), sub(middle, wrist));
export const palmOf = (p, side) => palmBasis(side, { wrist: p[HAND.wrist], index: p[HAND.index], middle: p[HAND.middle], pinky: p[HAND.pinky] });

// the hand's way: its fingers (wrist to middle knuckle) and its palm's normal, from the hand's points or, without them,
// the body's wrist, index and little finger
export function handWay(side, { body, hands }) {
  const p = hands[side], [w, index, pinky, fingers] = p ? [p[HAND.wrist], p[HAND.index], p[HAND.pinky], p[HAND.middle]] : [body[`${side}Wrist`], body[`${side}Index`], body[`${side}Pinky`], mid(body[`${side}Index`], body[`${side}Pinky`])];
  const palm = palmBasis(side, { wrist: w, index, middle: fingers, pinky })?.[2], along = unit(sub(fingers, w));
  return along && palm ? { along, palm } : null;
}
// the head's way: ahead from between the ears to the nose, up from the shoulders to the ears
export function headWay({ body: j }) {
  const ears = mid(j.LeftEar, j.RightEar), b = basis(sub(j.LeftEar, j.RightEar), sub(ears, mid(j.LeftShoulder, j.RightShoulder)));
  return b && { along: unit(sub(j.Nose, ears)) ?? b[2], palm: b[1] };
}

export const smooth = (v) => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };
const clamp = (v, [low, high]) => Math.max(low, Math.min(high, v));

// the body's landmarks a hand is placed from: the chest (three tenths of the way from the shoulders to the hips), the
// face (between the ears and the nose) and the pelvis, each with the frame its offsets are read in
export const LANDMARKS = { chest: 'torso', face: 'torso', pelvis: 'hips' };
export const chestOf = (j) => add(scale(mid(j.LeftShoulder, j.RightShoulder), 0.7), scale(mid(j.LeftHip, j.RightHip), 0.3));
export const landmarksOf = (j) => ({ chest: chestOf(j), face: mid(mid(j.LeftEar, j.RightEar), j.Nose), pelvis: mid(j.LeftHip, j.RightHip) });
// where a palm touching a landmark lies, in shoulder widths across and up from it (the camera's depth is too rough to
// say): within `radii` of `centre`, the palm facing it
const TOUCH = { chest: { centre: [0, -0.25], radii: [0.55, 0.65] }, face: { centre: [0, 0], radii: [0.7, 0.7] } };
// palms closer than this many shoulder widths touch, fully under the first
export const PALMS_TOUCH = [0.45, 0.7];
// how surely a palm (its offset from a landmark in shoulder widths, the frame's, and its normal out of the palm) touches it
export function touching(name, offset, normal) {
  const { centre, radii } = TOUCH[name], within = Math.hypot((offset[0] - centre[0]) / radii[0], (offset[1] - centre[1]) / radii[1]);
  const toward = unit(scale(offset, -1));
  return toward ? (1 - smooth((within - 0.85) / 0.3)) * smooth((dot(normal, toward) - 0.3) / 0.3) : 1;
}

// each finger joint's flexion range (radians: knuckle, middle, end), as a hand bends; a knuckle bends at least KNUCKLE of
// its middle joint, as curling fingers do (the hand's first grasp synergy) and as the camera under-reads a fist's knuckles
const FLEX = [[-0.5, 1.6], [0, 1.9], [0, 1.6]], KNUCKLE = 0.75;
// a finger's bones as directions in its palm's basis (across, along, out of the palm), from its points (knuckle to tip)
// and the wrist: the finger's way across the palm, then each joint's flexion (the angle between its two segments, toward
// the palm) within FLEX, turned about the joint's hinge, so a fist closes and a finger never bends backward
export function fingerWays(points, wrist, palm) {
  const [x, y, z] = palm, flat = (v) => sub(v, scale(z, dot(v, z))), segments = points.slice(1).map((p, k) => unit(sub(p, points[k])) ?? y);
  const way = unit(add(flat(segments[0]), scale(unit(flat(sub(points[0], wrist))) ?? y, 0.3))) ?? y;
  const rises = segments.map((s) => Math.atan2(dot(s, z), dot(s, way))), turns = rises.map((r, k) => Math.atan2(Math.sin(r - (rises[k - 1] ?? 0)), Math.cos(r - (rises[k - 1] ?? 0))));
  turns[0] = Math.max(turns[0], KNUCKLE * turns[1]);
  let bent = 0;
  return turns.map((turn, k) => { bent += clamp(turn, FLEX[k]); return inBasis(add(scale(way, Math.cos(bent)), scale(z, Math.sin(bent))), [x, y, z]); });
}

// The One Euro filter (Casiez, Roussel and Vogel 2012): a low pass whose cutoff rises with speed, so a still point
// steadies and a quick one keeps up. One per value; `filter(v, t)` with t in seconds.
export class OneEuro {
  constructor(minCutoff = 1, beta = 0, dCutoff = 1) { Object.assign(this, { minCutoff, beta, dCutoff, x: null, dx: 0, t: 0 }); }
  filter(v, t) {
    if (this.x === null || t <= this.t) { const first = this.x === null; this.x = first ? v : this.x; this.t = t; return this.x; }
    const dt = t - this.t, alpha = (cutoff) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    this.dx += alpha(this.dCutoff) * ((v - this.x) / dt - this.dx);
    this.x += alpha(this.minCutoff + this.beta * Math.abs(this.dx)) * (v - this.x); this.t = t;
    return this.x;
  }
}
// One Euro filters over named points (each a list of [x, y, z]), made as points first appear
// how sure the camera is of a landmark (its visibility) as a share: none under 0.3, fully over 0.7
export const sure = (v) => smooth((v - 0.3) / 0.4);
export function pointFilter(minCutoff, beta) {
  const kept = new Map();
  const one = (key, p, t) => { const f = kept.get(key) ?? kept.set(key, [0, 1, 2].map(() => new OneEuro(minCutoff, beta))).get(key); return f.map((k, i) => k.filter(p[i], t)); };
  return (points, t) => {
    const body = points.body && Object.fromEntries(Object.entries(points.body).map(([n, p]) => [n, one(n, p, t)]));
    const hands = Object.fromEntries(Object.entries(points.hands).map(([s, list]) => [s, list.map((p, i) => one(`${s}${i}`, p, t))]));
    const face = points.face && { ...points.face, world: Object.fromEntries(Object.entries(points.face.world).map(([n, p]) => [n, one(`face ${n}`, p, t)])), mesh: points.face.mesh?.map((p, i) => one(`mesh ${i}`, p, t)) };
    const placed = Object.fromEntries(Object.entries(points.placed ?? {}).map(([s, list]) => [s, list.map((p, i) => one(`placed ${s}${i}`, p, t))]));
    return { ...points, body, hands, face, placed };
  };
}

// (the camera's field of view a picture's place is read with, when it is not calibrated)
const FOV = Math.PI / 3;
// where the person's hips are, in the character's frame (m): placed on the floor by several calibrated cameras (`ground`),
// else across and toward the camera from the picture, up from the lower foot; null without a body
export function rootOf(sample, points, f = 0.5 / Math.tan(FOV / 2)) {
  if (sample.ground) return fromCamera(sample.ground);
  const { image, world } = sample.body, aspect = sample.size ? sample.size[0] / sample.size[1] : 16 / 9;
  const midOf = (list, a, b) => mid(list[POSE[a]], list[POSE[b]]), hips = midOf(image, 'LeftHip', 'RightHip'), shoulders = midOf(image, 'LeftShoulder', 'RightShoulder');
  const seen = Math.hypot((shoulders[0] - hips[0]) * aspect, shoulders[1] - hips[1]), real = Math.hypot(...sub(midOf(world, 'LeftShoulder', 'RightShoulder'), midOf(world, 'LeftHip', 'RightHip')));
  const depth = f * real / Math.max(seen, 1e-3), x = (hips[0] - 0.5) * aspect * depth / f;
  const low = Math.min(...['LeftToe', 'RightToe', 'LeftAnkle', 'RightAnkle'].map((n) => points.body[n][1]));
  const [right, , ahead] = fromCamera([x, 0, depth]);
  return [right, -low, ahead];
}
// a root's One Euro filter, `cutoff` Hz at rest: (v, t) the root filtered
export const rootFilterOf = (cutoff = 0.6) => { const k = [0, 1, 2].map(() => new OneEuro(cutoff, 0.5)); return (v, t) => k.map((f, c) => f.filter(v[c], t)); };
