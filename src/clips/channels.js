// Channel kinds, as layer kinds are registered: what a Clip's data holds (a body's bones, a face's points), each part a
// vector or a rotation, and how a strip's mask picks its parts. Compiling, sampling, blending and baking work on parts
// alone, so a new kind (hands, eyes, props) only says what its parts are.
import { z } from 'zod';
import { GAME_SKELETON, Mask, isWholeBody, maskedBones } from '../motion/bones.js';

// a part's type: how many values it keeps, how many its additive difference keeps, and how it blends (program.js)
export const SCALAR = { name: 'scalar', size: 1, delta: 1 }, VEC = { name: 'vec', size: 3, delta: 3 }, QUAT = { name: 'quat', size: 4, delta: 3 };

export const channelKinds = new Map();
/** @param {{ kind: string, describe: string, mask: import('zod').ZodType, typeOf: (part: string) => object, picks: (mask: object, parts: string[]) => Set<string> }} k */
export const defineChannels = (k) => (channelKinds.set(k.kind, k), k);
export const kindOf = (kind) => channelKinds.get(kind) ?? (() => { throw new Error(`no channel kind ${kind}; there are ${[...channelKinds.keys()].join(', ')}`); })();

// The body on the game skeleton: the root's place (m) and each bone's own turn (w, x, y, z), as Takes keep them. A mask
// names bones and groups as a layer's does; the root moves with the hips.
const PARENT = new Map(GAME_SKELETON.names.map((n, b) => [n, GAME_SKELETON.names[GAME_SKELETON.parents[b]]]));
defineChannels({
  kind: 'body', describe: "The root's place and each bone's turn on the game skeleton",
  mask: Mask,
  typeOf: (part) => (part === 'root' ? VEC : QUAT),
  picks: (mask, parts) => {
    if (isWholeBody(mask)) return new Set(parts);
    const bones = parts.filter((p) => p !== 'root'), picked = new Set(maskedBones({ names: bones, parents: bones.map((n) => bones.indexOf(PARENT.get(n))) }, mask));
    if (picked.has('Hips')) picked.add('root');
    return picked;
  },
});

// The face's expression as MediaPipe's Face Landmarker sees it: each of its 478 points' (p0 to p477) offset from a
// neutral face, in the canonical face's frame and eye widths. Drawn on the canonical face (BlueprintPanel.vue) and played
// on a Character's face through its face cage (face-cage.js).
defineChannels({
  kind: 'face', describe: "The face's 478 points' offsets from a neutral face",
  mask: z.object({}).meta({ description: 'The face plays whole' }),
  typeOf: () => VEC,
  picks: (mask, parts) => new Set(parts),
});

// The face's expression as Google's GNM head has it: its 383 expression values (e0 to e382) from the performer's rest,
// which a Character's face cage plays through GNM's expression basis (gnm-face.js), and how shut each eye was seen from
// that rest (closedLeft, closedRight: 1 shut, below 0 opened wider) and how much further its lower lid rose than a
// blink's does (liftLeft, liftRight, of the eye's opening), which GNM's fit leaves out and the lids play (lids.js). It plays whole.
export const EXPRESSION_PARTS = [...Array.from({ length: 383 }, (_, i) => `e${i}`), 'closedLeft', 'closedRight', 'liftLeft', 'liftRight', 'gazePitch', 'gazeYaw'];
defineChannels({
  kind: 'expression', describe: "The face's 383 GNM expression values and each eye's closure",
  mask: z.object({}).meta({ description: 'The expression plays whole' }),
  typeOf: () => SCALAR,
  picks: (mask, parts) => new Set(parts),
});

// The face's expression as the 52 ARKit blend shapes (0 to 1), which a Character's morph targets play by name. A mask
// names regions: a strip may play the mouth of one take and the eyes of another.
export const SHAPES = ['browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'cheekPuff', 'cheekSquintLeft', 'cheekSquintRight',
  'eyeBlinkLeft', 'eyeBlinkRight', 'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight', 'eyeLookOutLeft', 'eyeLookOutRight', 'eyeLookUpLeft',
  'eyeLookUpRight', 'eyeSquintLeft', 'eyeSquintRight', 'eyeWideLeft', 'eyeWideRight', 'jawForward', 'jawLeft', 'jawOpen', 'jawRight', 'mouthClose', 'mouthDimpleLeft',
  'mouthDimpleRight', 'mouthFrownLeft', 'mouthFrownRight', 'mouthFunnel', 'mouthLeft', 'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthPressLeft',
  'mouthPressRight', 'mouthPucker', 'mouthRight', 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper', 'mouthSmileLeft', 'mouthSmileRight',
  'mouthStretchLeft', 'mouthStretchRight', 'mouthUpperUpLeft', 'mouthUpperUpRight', 'noseSneerLeft', 'noseSneerRight', 'tongueOut'];
export const REGIONS = ['brow', 'eye', 'cheek', 'nose', 'jaw', 'mouth', 'tongue'];
defineChannels({
  kind: 'shapes', describe: "The face's 52 ARKit blend shapes, 0 to 1",
  mask: z.object({ regions: z.array(z.enum(REGIONS)).default([]).meta({ description: 'The regions it plays; all when none' }) }),
  typeOf: () => SCALAR,
  picks: ({ regions }, parts) => new Set(regions.length ? parts.filter((p) => regions.some((r) => p.startsWith(r))) : parts),
});

// The hands' fingers: each finger bone's way (thumb, index, middle, ring and pinky, three bones each, 1 nearest the
// palm) as a direction in its palm's basis, as the Mocap layer gives them (src/mocap/solve.js palmBasis: x across the
// knuckles toward the body's right, y from the wrist to the middle knuckle, z out of the palm's front). A Character's
// model poses its finger bones that way (skeleton-retarget.js poseFingers). A mask names the sides it plays.
export const HAND_SIDES = ['Right', 'Left'], HAND_FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
export const handPart = (side, finger, k) => `${side}${finger[0].toUpperCase()}${finger.slice(1)}${k + 1}`;
export const HAND_PARTS = HAND_SIDES.flatMap((side) => HAND_FINGERS.flatMap((finger) => [0, 1, 2].map((k) => handPart(side, finger, k))));
defineChannels({
  kind: 'hands', describe: "Each finger bone's way in its palm's basis",
  mask: z.object({ sides: z.array(z.enum(HAND_SIDES)).default([]).meta({ description: 'The hands it plays; both when none' }) }),
  typeOf: () => VEC,
  picks: ({ sides }, parts) => new Set(sides.length ? parts.filter((p) => sides.some((side) => p.startsWith(side))) : parts),
});

// Point inputs keyed over time, by input name: a place in the Clip's own space (as its body's joints), which its nodes
// read as that input where its player leaves it unwired. An IK target is one (clip-ik.js).
defineChannels({
  kind: 'points', describe: "Point inputs keyed over time, in the Clip's space",
  mask: z.object({}).meta({ description: 'Its points play whole' }),
  typeOf: () => VEC,
  picks: (mask, parts) => new Set(parts),
});

// Data with its low-impact parts dropped: a part that moves less than `tolerance` from its mean (a rotation's angle in
// rad, a value's size) is kept once, in `rest`, and plays still; the part that moves most always stays
export function compressData(kind, data, tolerance = 2e-3) {
  const k = kindOf(kind), types = data.parts.map((p) => k.typeOf(p)), stride = types.reduce((n, t) => n + t.size, 0), n = data.values.length / stride;
  const at = []; types.reduce((a, t, i) => ((at[i] = a), a + t.size), 0);
  const reach = types.map((t, i) => {
    const first = data.values.slice(at[i], at[i] + t.size);
    let most = 0;
    for (let f = 1; f < n; f++) {
      const v = data.values.slice(f * stride + at[i], f * stride + at[i] + t.size);
      most = Math.max(most, t.size === 4 ? 2 * Math.acos(Math.min(1, Math.abs(v.reduce((a, x, e) => a + x * first[e], 0)))) : Math.hypot(...v.map((x, e) => x - first[e])));
    }
    return most;
  });
  const loudest = reach.indexOf(Math.max(...reach)), still = data.parts.map((_, i) => i !== loudest && reach[i] < tolerance && !data.coverage && !data.delta);
  if (!still.some(Boolean)) return data;
  const keep = (i) => !still[i], pick = (f, i) => data.values.slice(f * stride + at[i], f * stride + at[i] + types[i].size);
  return { ...data, parts: data.parts.filter((_, i) => keep(i)), values: Array.from({ length: n }, (_, f) => data.parts.flatMap((_, i) => (keep(i) ? pick(f, i) : []))).flat(),
    rest: { parts: data.parts.filter((_, i) => still[i]), values: data.parts.flatMap((_, i) => (still[i] ? pick(0, i) : [])) } };
}

// corpus frames ({ root, q, w? }: the root's place, each bone's own turn, how sure a capture was of each bone) as body
// data on a skeleton's bone names, the sureness kept as each bone's coverage
export function bodyData(frames, names, fps) {
  const weighed = frames.some((f) => f.w);
  return { fps, parts: ['root', ...names], values: frames.flatMap((f) => [...f.root, ...f.q.flat()]),
    ...(weighed && { coverage: frames.flatMap((f) => [1, ...names.map((_, b) => f.w?.[b] ?? 1)]) }) };
}

// a kind's mask that picks every part
export const wholeMask = (kind) => kindOf(kind).mask.parse({});
export const KindMasks = z.record(z.string(), z.unknown()).default({}).meta({ description: 'Each channel kind\'s mask (body: bones and groups); a kind left out moves whole' });
