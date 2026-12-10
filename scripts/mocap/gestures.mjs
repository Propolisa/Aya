// The gestures clip's targets and measures, from Aya's contacts.js on a Mixamo body's joints by name (her in the clip,
// the Character in Aya; HeadLeft a point to the head's left, so its frame turns with it): each target with its way out
// of the body, and for each pose how far each judged hand's end (palm or index tip) lies from its target, in that
// hand's lengths (wrist to middle knuckle)
import { characterTargets, TARGETS, outOf } from '../../src/mocap/contacts.js';
import { basis, torsoOf, hipsOf, mid, sub, fromBasis } from '../../src/mocap/solve.js';

// each pose's contacts: the side, its hand's end and the target
export const JUDGED = { eyes: [['Right', 'palm', 'right eye'], ['Left', 'palm', 'left eye']], mouth: [['Right', 'palm', 'mouth']], lips: [['Right', 'tip', 'mouth']],
  ear: [['Right', 'palm', 'right ear']], salute: [['Right', 'tip', 'right brow']], palms: [['Right', 'palm', 'left hand']], hips: [['Right', 'palm', 'right hip'], ['Left', 'palm', 'left hip']] };
const len = (v) => Math.hypot(...v), palm = (J, side) => mid(J[`${side}Hand`], J[`${side}HandMiddle1`]);
export function targetsOn(J) {
  const j = { LeftShoulder: J.LeftArm, RightShoulder: J.RightArm, LeftHip: J.LeftUpLeg, RightHip: J.RightUpLeg, Head: J.Head };
  const frames = { head: basis(sub(J.HeadLeft, J.Head), sub(J.HeadTop_End, J.Head)), torso: torsoOf(j), hips: hipsOf(j) };
  const points = characterTargets(j, { Right: palm(J, 'Right'), Left: palm(J, 'Left') }, frames, { width: len(sub(J.LeftArm, J.RightArm)), head: len(sub(J.HeadTop_End, J.Head)) });
  return Object.fromEntries(Object.entries(points).map(([id, at]) => [id, { at, out: fromBasis(outOf(TARGETS[id]) ?? [0, 0, -1], frames[TARGETS[id].frame]) }]));
}
export function measured(pose, J) {
  const t = targetsOn(J);
  return (JUDGED[pose] ?? []).map(([side, end, id]) => ({ side, end, id, far: len(sub(end === 'tip' ? J[`${side}HandIndex4`] : palm(J, side), t[id].at)) / len(sub(J[`${side}Hand`], J[`${side}HandMiddle1`])) }));
}
