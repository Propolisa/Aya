// SPDX-License-Identifier: CC0-1.0
// Aya's own proportions, a grown person's, as shares of their height: from general anatomy and published body measurements,
// never from a character's mesh. What a skin does not tell is taken from here, and a skin far off these is taken for
// clothes, hair or gear past the limits FIT allows.

// where each joint stands: [out to its side, up, ahead]
export const JOINTS = {
  Hips: [0, 0.53, 0], Chest: [0, 0.59, 0.002], Chest2: [0, 0.65, 0], Chest3: [0, 0.72, -0.008], Neck: [0, 0.825, -0.012], Head: [0, 0.875, 0.002],
  Collar: [0.018, 0.805, -0.008], Shoulder: [0.108, 0.81, -0.014], Elbow: [0.276, 0.81, -0.014], Wrist: [0.42, 0.81, -0.008],
  Hip: [0.052, 0.52, 0], Knee: [0.05, 0.283, 0.008], Ankle: [0.047, 0.045, -0.014], Toe: [0.056, 0.012, 0.062], ToeEnd: [0.058, 0.01, 0.1],
};
// each finger's knuckle from the wrist, along the arm and ahead, and its length
export const FINGERS = { Thumb: [0.018, 0.02, 0.036], Index: [0.052, 0.015, 0.042], Middle: [0.054, 0.004, 0.047], Ring: [0.051, -0.006, 0.043], Pinky: [0.046, -0.015, 0.034] };

// the trunk from the crotch (0) to the base of the neck (1): [level, half its width, half its depth, its middle ahead of the
// line from the hips to the neck], back at the ribs and the seat and ahead at the waist, as a spine curves
export const TRUNK = [[0, 0.09, 0.054, -0.004], [0.12, 0.099, 0.059, -0.005], [0.3, 0.084, 0.05, 0.003], [0.46, 0.066, 0.044, 0.005], [0.6, 0.073, 0.051, 0.002], [0.74, 0.085, 0.058, -0.003], [0.88, 0.086, 0.049, -0.008], [1, 0.056, 0.036, -0.012]];
export const CROTCH = 0.467, WAIST = 0.46;
// a limb's radius along it: [share of its length, radius]
export const LIMBS = {
  upperArm: [[0, 0.031], [0.35, 0.0265], [1, 0.0205]], forearm: [[0, 0.0215], [0.25, 0.0245], [1, 0.0145]],
  thigh: [[0, 0.055], [0.35, 0.047], [1, 0.0295]], shin: [[0, 0.03], [0.3, 0.0345], [1, 0.0185]], neck: [[0, 0.036], [1, 0.032]],
};
// a head, chin to crown, as a share of the height, its half width and its depth as shares of that, and how high its chin lies
// over the joint it nods on
export const HEAD = { height: 0.13, wide: 0.335, deep: 0.85, chin: -0.004 };
export const HAND = { thick: 0.008, finger: 0.0048 }, FOOT = { width: 0.028, height: 0.036, length: 0.15 };
// (longer than this, of its height, it is a shoe that was measured)
export const SHOE = 0.16;
// (a typical shoe's sole and sides, of its wearer's height: 15 mm and 4. Models' shoes have no inside to read a sole from, and their ankles stand anywhere; an artist's number takes its place)
export const SOLE = 0.009, WALL = 0.0025;

// a value between a table's rows
export function along(table, t, column = 1) {
  const i = Math.max(1, table.findIndex(([x]) => x >= t)), [a, b] = [table[i - 1], table[i] ?? table.at(-1)], s = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0] || 1)));
  return a[column] + (b[column] - a[column]) * s;
}
