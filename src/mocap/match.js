// How the Mocap layer matches each part of the body to the person's, as a figure seen from the front shows it: off, by
// angles (each bone's direction, the Character's proportions free) or by positions (hands and feet placed where the
// person's are, relative to the body and scaled to the Character, the joints between filled by the motion's covariance;
// for a hand, thumb and index touching are held together). Parts are the person's own sides. The face is its expression,
// played through the Character's face cage (on or off, and how much).
import { FACE_REGIONS, faceKey } from '../clips/face-regions.js';

export const PARTS = {
  head: { label: 'Head', bones: ['Neck', 'Head'] },
  torso: { label: 'Torso', bones: ['Chest', 'Chest2', 'Chest3', 'Chest4'] },
  right_arm: { label: 'Right Arm', bones: ['RightShoulder', 'RightElbow'] },
  left_arm: { label: 'Left Arm', bones: ['LeftShoulder', 'LeftElbow'] },
  right_hand: { label: 'Right Hand', bones: ['RightWrist'] },
  left_hand: { label: 'Left Hand', bones: ['LeftWrist'] },
  legs: { label: 'Legs', bones: ['RightHip', 'RightKnee', 'RightAnkle', 'LeftHip', 'LeftKnee', 'LeftAnkle'] },
  face: { label: 'Face', bones: [] },
};
export const MODES = ['off', 'angles', 'positions'];
export const MODE_LABELS = { off: 'Off', angles: 'Angles', positions: 'Positions' };
export const MODE_TIPS = {
  off: 'Plays the animation; the camera leaves it alone',
  angles: 'Copies how your bones point; the Character keeps its own proportions',
  positions: 'Puts hands and feet where yours are on your body, so touches land (hand on face, hands together)',
};
// each part's priority, 0 pose first to 1 gesture first: a hand's contacts hold exactly at gesture first and not at all at
// pose first; a body part gives way to them (under the motion's prior) at gesture first and holds its own pose at pose first
export const GESTURE_TIP = 'Exact pose: each bone copies yours, so a hand may miss the face it touches on a Character of other proportions. Keep touches: a hand on your eyes, lips or other hand stays there on the Character, the body bending to keep it';
// (the hands and arms put the gesture first, the head and torso halfway, the legs their pose)
const GESTURE = { head: 0.5, torso: 0.5, right_arm: 1, left_arm: 1, right_hand: 1, left_hand: 1, legs: 0, face: 0 };
// how the person moving about the room moves the Character: as recorded, or in place, its own motion placing it
export const ROOTS = { recorded: { label: 'Recorded', tip: 'Walks where you walk: your steps across the room and toward the camera move the Character' }, place: { label: 'In Place', tip: 'Stays where its own motion has it; your legs still move' } };
const preset = (on, root = 'place') => ({ ...Object.fromEntries(Object.keys(PARTS).map((p) => [p, on[p] ?? 'off'])), gesture: GESTURE, follow: Object.fromEntries(Object.keys(PARTS).map((p) => [p, 1])), root });
// (stand: where to be for the camera; frame: what the 3D Viewport shows of the Character from in front when the preset is picked, `distance` m away)
export const PRESETS = {
  wave: { label: 'Wave and Gestures', stand: 'Step back until it sees you from the hips up', match: preset({ right_arm: 'angles', left_arm: 'angles', right_hand: 'positions', left_hand: 'positions', face: 'angles' }), frame: { joint: 'Chest4', distance: 1.6 } },
  full: { label: 'Full Body', stand: 'Step back until it sees you head to feet', match: preset({ head: 'angles', torso: 'angles', right_arm: 'positions', left_arm: 'positions', right_hand: 'positions', left_hand: 'positions', legs: 'angles', face: 'angles' }, 'recorded'), frame: { joint: 'Hips', distance: 3.2 } },
  hands: { label: 'Hands Only', stand: 'Hold your hands where it sees them', match: preset({ right_hand: 'positions', left_hand: 'positions' }), frame: { joint: 'Chest4', distance: 1.2, lift: -0.15 } },
  face: { label: 'Face', stand: 'Sit close, lit from in front, and hold a relaxed face for the first second', match: preset({ head: 'angles', face: 'angles' }), frame: { joint: 'Head', distance: 0.6, lift: 0.09 } },
};
// the preset a Match is set to, if any: every part's mode as it sets them
export const presetOf = (match) => Object.keys(PRESETS).find((id) => Object.keys(PARTS).every((part) => (match[part] ?? 'off') === PRESETS[id].match[part]));
export const nextMode = (mode) => MODES[(MODES.indexOf(mode) + 1) % MODES.length];

// One scale per part, as the Body Match shows it: 0 its animation, 1 your pose (bones copy yours), 2 your touches (what
// your hands touch holds, the part giving way); legs stop at your pose. Hands follow by positions so touches land.
export const SCALE = [{ at: 0, label: 'Animation', tip: 'Plays its animation' }, { at: 1, label: 'Your pose', tip: 'Copies how your bones point' },
  { at: 2, label: 'Your touches', tip: 'Keeps what your hands touch (face, the other hand), the body bending to keep it' }];
export const topOf = (part) => (part === 'legs' || part === 'face' ? 1 : 2);
const kindOf = (part) => (part.endsWith('_hand') ? 'positions' : 'angles');
// a part's canonical bones
export const bonesOf = (part) => PARTS[part].bones;
// How much of each part follows the camera has one source: a weight per bone and per region of the face, painted by Paint
// Capture. Body Match is its simpler view: a part's share is its weights' mean, and setting it scales them, a painted
// gradient kept. Body Match alone holds how a part follows (angles or positions, and its touches) and the root. A layer
// with no weight for a bone takes its part's share from its Match (`follow`, 0 when off), as layers made before did.
export const keysOf = (part) => (part === 'face' ? Object.keys(FACE_REGIONS).map(faceKey) : bonesOf(part));
const partOfKey = Object.fromEntries(Object.keys(PARTS).flatMap((part) => keysOf(part).map((k) => [k, part])));
const shareOf = (match, part) => ((match?.[part] ?? 'off') === 'off' ? 0 : match.follow?.[part] ?? 1);
export const weightsOf = (match, weights) => Object.fromEntries(Object.keys(PARTS).flatMap((part) => keysOf(part).map((k) => [k, weights?.[k] ?? shareOf(match, part)])));
// the weights as kept: none where a bone follows as its part's share has it
export const keptWeights = (match, weights) => Object.fromEntries(Object.entries(weights).filter(([k, w]) => !partOfKey[k] || Math.abs(w - shareOf(match, partOfKey[k])) > 1e-3));
// the Match as the weights make it: each part on while any of it follows, its share their mean
export const drivenOf = (match, weights) => {
  const all = weightsOf(match, weights);
  return Object.keys(PARTS).reduce((m, part) => {
    const w = paintedOf(all, part), on = w > 0.02;
    return { ...m, [part]: on ? (m[part] && m[part] !== 'off' ? m[part] : kindOf(part)) : 'off', follow: { ...m.follow, [part]: Math.min(1, w) } };
  }, { ...match });
};
// a part's place on Body Match's scale: 0 its animation, 1 your pose, 2 your touches
export const scaleOf = (match, part) => ((match?.[part] ?? 'off') === 'off' ? 0 : (match.follow?.[part] ?? 1) + ((match.follow?.[part] ?? 1) >= 1 ? match.gesture?.[part] ?? 1 : 0));
// a part set on that scale: its weights brought to the share, its touches past 1
export function withScale(match, weights, part, v) {
  const all = weightsOf(match, weights), was = paintedOf(all, part), share = Math.min(1, v);
  // (lowered toward 0 or raised toward 1 in proportion, so the mean is the share and the gradient stays)
  const toShare = (w) => (share <= was ? (was > 0 ? w * share / was : share) : was < 1 ? 1 - (1 - w) * (1 - share) / (1 - was) : 1);
  const scaled = Object.fromEntries(keysOf(part).map((k) => [k, toShare(all[k])]));
  const next = { ...match, [part]: v > 0 ? (match[part] && match[part] !== 'off' ? match[part] : kindOf(part)) : 'off', follow: { ...match.follow, [part]: share }, gesture: { ...match.gesture, [part]: Math.max(0, v - 1) } };
  return { match: next, weights: keptWeights(next, { ...all, ...scaled }) };
}
// how much of a part Paint Capture takes in (capture-mask.js weights): its bones' mean, the face its regions'
export const paintedOf = (weights, part) => {
  const keys = part === 'face' ? Object.keys(FACE_REGIONS).map(faceKey) : bonesOf(part);
  const values = keys.map((k) => weights?.[k] ?? 1);
  return values.length ? values.reduce((a, v) => a + v, 0) / values.length : 1;
};
