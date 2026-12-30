// Bone masks: which bones a layer or a style moves, as bone groups or a hierarchy pick (a bone and every bone below it).
// An empty mask is the whole body.
import { z } from 'zod';
import { bestFit, mapOf } from './skeleton.js';

// the body's groups, each the Skeleton chains it is made of (skeleton.js), so a mask reads the same on any skeleton
export const BONE_GROUPS = {
  torso: { label: 'Torso', chains: ['pelvis', 'spine'] },
  head: { label: 'Head', chains: ['head'] },
  left_arm: { label: 'Left Arm', chains: ['left_arm'] },
  right_arm: { label: 'Right Arm', chains: ['right_arm'] },
  left_leg: { label: 'Left Leg', chains: ['left_leg'] },
  right_leg: { label: 'Right Leg', chains: ['right_leg'] },
};

// the game skeleton every clip is retargeted to, for picking bones where no model is loaded
export const GAME_SKELETON = {
  names: ['Hips', 'Chest', 'Chest2', 'Chest3', 'Chest4', 'Neck', 'Head', 'RightCollar', 'RightShoulder', 'RightElbow', 'RightWrist', 'LeftCollar', 'LeftShoulder', 'LeftElbow', 'LeftWrist',
    'RightHip', 'RightKnee', 'RightAnkle', 'RightToe', 'LeftHip', 'LeftKnee', 'LeftAnkle', 'LeftToe'],
  parents: [-1, 0, 1, 2, 3, 4, 5, 4, 7, 8, 9, 4, 11, 12, 13, 0, 15, 16, 17, 0, 19, 20, 21],
  // (each joint's offset from its parent at rest, m, as the runtime's model has them)
  rest: [[0, 0, 0], [0, 0.1295, 0], [0, 0.1028, 0], [0, 0.0929, 0], [0, 0.0929, 0], [0, 0.133, 0], [0, 0.0896, 0], [-0.0319, 0.0745, 0], [-0.1579, 0, 0], [-0.3115, 0, 0], [-0.2554, 0, 0],
    [0.0319, 0.0745, 0], [0.1579, 0, 0], [0.3115, 0, 0], [0.2554, 0, 0], [-0.1075, 0, 0], [0, -0.4374, 0], [0, -0.4321, 0], [0, -0.097, 0.1915], [0.1075, 0, 0], [0, -0.4374, 0], [0, -0.4321, 0], [0, -0.097, 0.1915]],
};

export const Mask = z.object({
  groups: z.array(z.enum(Object.keys(BONE_GROUPS))).default([]).meta({ description: 'Bone groups it moves' }),
  bones: z.array(z.string()).default([]).meta({ description: "Bones it moves, each with every bone below it: the rig's own names, or Aya's (Chest, the upper body's first bone)" }),
}).meta({ description: 'The bones it moves; the whole body when none are picked' });
export const NO_MASK = { groups: [], bones: [] };

export const isWholeBody = (mask) => !mask?.groups?.length && !mask?.bones?.length;

// the bones under each bone, itself first
const below = ({ parents }, root) => parents.reduce((out, p, b) => (out.includes(p) ? [...out, b] : out), [root]);

function bonesOf(skeleton, mask) {
  if (isWholeBody(mask)) return new Set(skeleton.names.keys());
  const picked = new Set(mask.bones.flatMap((name) => { const b = boneNamed(skeleton, name); return b < 0 ? [] : below(skeleton, b); }));
  for (const g of mask.groups) for (const b of groupOf(skeleton, g)) picked.add(b);
  return picked;
}

// a skeleton's chains: its own (a Skeleton's, or { names, parents, chains }), else the preset its names fit, found once
const found = new Map();
export function chainsOf(skeleton) {
  if (skeleton.chains) return skeleton.chains;
  const key = skeleton.names.join(' ');
  if (!found.has(key)) found.set(key, bestFit(skeleton.names.map((name, b) => ({ name, parent: skeleton.parents[b] }))).chains);
  return found.get(key);
}
// a bone by name on any skeleton, by index (-1 when none): its own of that name, else the one at the place of Aya's
// canonical bone of that name along the same chain (RightAnkle the right leg's foot, Hips the pelvis), so nodes and the
// runtime name a bone once for every rig
const roles = new WeakMap();
const rolesOf = (skeleton) => roles.get(skeleton) ?? roles.set(skeleton, Object.entries(mapOf(chainsOf(skeleton))).reduce((m, [bone, canonical]) => (m.has(canonical) ? m : m.set(canonical, skeleton.names.indexOf(bone))), new Map())).get(skeleton);
export function boneNamed(skeleton, name) {
  const b = skeleton.names.indexOf(name); return b >= 0 || !skeleton.parents ? b : rolesOf(skeleton).get(name) ?? -1;
}
// a part of the body by Aya's name for it, by index (-1 when none): the bone at its place along the chain, whatever that is
// called, else its own of that name. Mixamo's collarbone is a LeftShoulder too, where Aya's is the joint of the upper arm
export const partNamed = (skeleton, name) => (skeleton.parents && rolesOf(skeleton).get(name)) ?? skeleton.names.indexOf(name);
// a Skeleton chain's bones and goal (the bone its IK places), by the chain's name
export const skeletonChain = (skeleton, id) => chainsOf(skeleton)[id] ?? { bones: [], goal: '' };
const indices = (skeleton, names) => names.map((n) => skeleton.names.indexOf(n)).filter((b) => b >= 0);
// the bones of a group, by index
export const groupOf = (skeleton, group) => (BONE_GROUPS[group]?.chains ?? []).flatMap((id) => indices(skeleton, skeletonChain(skeleton, id).bones));

// the names of the bones every mask given moves, on a skeleton ({ names, parents }), in skeleton order
export function maskedBones(skeleton, ...masks) {
  const sets = masks.map((m) => bonesOf(skeleton, m));
  return skeleton.names.filter((_, b) => sets.every((s) => s.has(b)));
}

// the chains the IK, aim and spring layers name, root to tip, each a part of a Skeleton chain: a limb its goal and the two
// bones above it, a foot its goal and the bone past it. A chain's end is its last bone.
const whole = (id) => (c) => c(id).bones, limb = (id) => (c) => { const { bones, goal } = c(id), g = bones.indexOf(goal); return g < 2 ? [] : bones.slice(g - 2, g + 1); };
const foot = (id) => (c) => { const { bones, goal } = c(id), g = bones.indexOf(goal); return g < 0 ? [] : bones.slice(g, g + 2); };
export const BONE_CHAINS = {
  spine: { label: 'Spine', of: whole('spine') }, head: { label: 'Head', of: whole('head') },
  left_arm: { label: 'Left Arm', of: limb('left_arm') }, right_arm: { label: 'Right Arm', of: limb('right_arm') },
  left_leg: { label: 'Left Leg', of: limb('left_leg') }, right_leg: { label: 'Right Leg', of: limb('right_leg') },
  left_foot: { label: 'Left Foot', of: foot('left_leg') }, right_foot: { label: 'Right Foot', of: foot('right_leg') },
};
export const CHAIN_NAMES = Object.keys(BONE_CHAINS);
// a chain's bone indices on a skeleton, root to tip
export const chainOf = (skeleton, chain) => indices(skeleton, BONE_CHAINS[chain]?.of((id) => skeletonChain(skeleton, id)) ?? []);
// a bone named by a chain (its end) or by its own name; -1 when the skeleton has neither
export const boneOf = (skeleton, ref) => (BONE_CHAINS[ref] ? chainOf(skeleton, ref).at(-1) ?? -1 : boneNamed(skeleton, ref));

// where the Node Editor shows a graph's nodes, by key, where moved from their own place; and the frames grouping them
export const NodeLayout = z.object({
  nodes: z.record(z.string(), z.tuple([z.number(), z.number()])).default({}).meta({ description: 'Where each moved node is, px, by its key' }),
  frames: z.array(z.object({ label: z.string().default('Frame'), nodes: z.array(z.string()).default([]), colour: z.string().optional().meta({ description: "Its tint, a CSS colour; the palette's when none" }) })).default([]).meta({ description: 'Frames grouping nodes, by their keys' }),
  hidden: z.array(z.string()).optional().meta({ description: 'Nodes collapsed to their header (H), by their keys' }),
  folds: z.record(z.string(), z.boolean()).optional().meta({ description: 'Frames folded to one node (true) or open (false) where not as they start, folded: the Pipeline, Behaviours, Finishing and a frame of value nodes made by hand' }),
  sockets: z.record(z.string(), z.string()).optional().meta({ description: "Names given to the sockets where links cross a fold's border, by '<fold>/<socket id>'" }),
  wires: z.record(z.string(), z.boolean()).optional().meta({ description: 'Links drawn as a named variable (true) or a whole wire (false) where not as their length sets, by their ends' }),
  showSockets: z.array(z.string()).optional().meta({ description: 'Nodes shown whole though not selected, every socket and field (Ctrl H), by their keys' }),
});
