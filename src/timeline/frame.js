// One frame of the live scene as the Timeline keeps it: what drawing needs, packed into a layout's `stride` numbers so
// thousands of frames sit in one Float32Array. World joints and the root are camera independent; the camera is kept
// beside them so a frame shows as it was seen. rot is the runtime's own: world rotations (w, x, y, z), a
// Character's local pose (x, y, z, w). rel and tips are the rig's skeleton shading and bone tips; plausible, a
// Character's plausibility (the Mahalanobis distance its runtime answers), when its layout keeps one.

import { boneNamed } from '../motion/bones.js';
export const CONTACTS = ['RightAnkle', 'RightToe', 'LeftAnkle', 'LeftToe'];
const WRISTS = ['RightWrist', 'LeftWrist'];

export function layoutOf({ kind, joints, tips = 0, plausible = false, scale = false }) {
  const sizes = { joints: 3 * joints, rot: 4 * joints, rel: joints, tips: 3 * tips, at: 3, heading: 1, base: 1, contact: CONTACTS.length, camera: 7, ...(scale && { scale: 1 }), ...(plausible && { plausible: 1 }) };
  let stride = 0; const offsets = {};
  for (const [name, size] of Object.entries(sizes)) { offsets[name] = [stride, stride + size]; stride += size; }
  return { kind, joints, tips, plausible, scale, stride, offsets };
}

export const field = (layout, pose, name) => pose.subarray(...layout.offsets[name]);
const groups = (values, n) => Array.from({ length: values.length / n }, (_, i) => Array.from(values.subarray(i * n, i * n + n)));

// a packed frame as arrays: joints [[x, y, z]], rot [[4 numbers]], tips, rel, at, heading, base, contact, camera, scale
// (the share of the Time's scale its motion asked: 1 for one kept before it was), plausible
// (a value a frame has none of, such as no ground under it off the world, is kept as NaN and read back as null)
const orNull = (v) => (Number.isNaN(v) ? null : v);
export function unpack(layout, pose) {
  const f = (name) => field(layout, pose, name);
  return { joints: groups(f('joints'), 3), rot: groups(f('rot'), 4), tips: groups(f('tips'), 3), rel: Array.from(f('rel')),
    at: Array.from(f('at')), heading: f('heading')[0], base: orNull(f('base')[0]), contact: Array.from(f('contact')), camera: Array.from(f('camera')), scale: layout.offsets.scale ? f('scale')[0] : 1, plausible: layout.plausible ? orNull(f('plausible')[0]) : null };
}

// a frame's values written into `pose` (a stride's subarray), from the same names unpack gives
export function pack(layout, pose, values) {
  for (const [name, value] of Object.entries(values)) {
    const [from, to] = layout.offsets[name] ?? [], flat = value == null ? Array(to - from).fill(NaN) : typeof value === 'number' ? [value] : value.flat?.() ?? Array.from(value);
    if (from !== undefined) pose.set(flat.slice(0, to - from), from);
  }
  return pose;
}

// a frame as the checks and metrics.js read one (the Gym recorders' frames), with its skeleton ({ names, parents }, one
// shared object); `ground(x, z)` gives the hands' heights
export function metricFrame(layout, pose, { dt, note, skeleton, ground }) {
  const u = unpack(layout, pose), wrists = WRISTS.map((n) => boneNamed(skeleton, n));
  return {
    dt, skeleton, at: u.at, base: u.base, joints: u.joints, row: note?.row ?? null, move: note?.move ?? null, plausibility: u.plausible,
    contact: Object.fromEntries(CONTACTS.map((c, k) => [c, u.contact[k]])),
    hands: wrists.filter((w) => w >= 0).map((w) => { const under = ground?.(u.joints[w][0], u.joints[w][2]) ?? u.base; return under === null ? null : u.joints[w][1] - under; }),
  };
}
