// Skeletons, as Unreal's IK Rig: a character's bones and rest pose, its named chains (each with the bone its IK places),
// a retarget pose and a map onto the skeleton its motion is made on: Aya's canonical skeleton by default, as the learned
// pipelines and the corpus are; a pipeline its nodes animate plays on the character's own (motionSkeleton). Presets
// read a rig by its names and hierarchy; skeleton-retarget.js plays one skeleton's motion on another, as Unreal's IK
// Retargeter does.
import { z } from 'zod';
import { defineType } from '../core/doc.js';
import { qmul, qconj, qrot } from '../corpus/analysis.js';

const Vec3 = z.tuple([z.number(), z.number(), z.number()]), Vec4 = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const SIDES = ['Left', 'Right'], FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
// ({S} a side's name, {s} its letter, as Rigify's .L and .R, {l} in lower case, as Unreal's _l and _r)
const sided = (side, names) => names.map((n) => n.replace('{S}', side).replace('{s}', side[0]).replace('{l}', side[0].toLowerCase()));
const chainId = (side, part) => `${side.toLowerCase()}_${part.toLowerCase()}`;

// the chains a skeleton may name, in solving order: the body's, then the fingers'
export const BODY = ['pelvis', 'spine', 'head', 'left_arm', 'right_arm', 'left_leg', 'right_leg'];
export const FINGER_CHAINS = SIDES.flatMap((s) => FINGERS.map((f) => chainId(s, f)));
export const CHAINS = [...BODY, ...FINGER_CHAINS];
export const chainLabel = (id) => ({ pelvis: 'Pelvis', spine: 'Spine', head: 'Neck and Head' }[id] ?? id.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' '));
export const sideOf = (chain) => (chain.startsWith('left_') ? 1 : chain.startsWith('right_') ? -1 : 0);
export const limbOf = (chain) => chain.replace(/^(left|right)_/, '');

export const IK = { off: 'Rotations only', always: 'Its goal always where the motion\'s is (feet)', contact: 'Its goal where the motion\'s is while it touches something (hands)' };
const Bone = z.object({ name: z.string(), parent: z.number().int(), at: Vec3, rotation: Vec4.meta({ description: 'xyzw' }) });
export const Chain = z.object({
  bones: z.array(z.string()).default([]).meta({ description: 'Its bones, root first' }),
  goal: z.string().default('').meta({ description: 'The bone its IK places: a hand or a foot' }),
  ik: z.enum(Object.keys(IK)).default('off').meta({ description: 'When its IK places its goal', descriptions: IK }),
});
export const BENDS = { found: "The plane the motion's limb bends in, leaning to its pole as it straightens, found again each frame", kept: 'As found, but eased from the plane of the frame before as the limb nears straight, where that plane is ill defined, so a straight knee or elbow never flips' };
export const SPREADS = { interpolated: "Each bone turns as the canonical chain does at its share of the chain's length, between the two canonical bones there, as Unreal's interpolated FK chains", mapped: 'Each bone turns as the canonical bone it is mapped to' };
export const RELEASES = { eased: 'Over its contact as that fades, from holding to letting go, so the foot leaves the ground without a jolt', cut: 'At once as its contact ends' };
export const POSES = { T: 'Pelvis, spine and neck as modelled (the canonical as the corpus stands), arms out level, legs straight down, feet ahead', A: 'As T, arms 45 degrees down' };
const Retarget = z.object({
  pose: z.enum(Object.keys(POSES)).default('T').meta({ description: 'The pose its limbs are turned to before the motion is transferred', descriptions: POSES }),
  offsets: z.record(z.string(), Vec3).default({}).meta({ description: 'Per chain, a turn in degrees on top of the pose: about the side, up and forward axes, mirrored on the right' }),
  bend: z.enum(Object.keys(BENDS)).default('kept').meta({ description: 'The plane a limb with IK bends in', descriptions: BENDS }),
  spread: z.enum(Object.keys(SPREADS)).default('interpolated').meta({ description: 'How a chain of a different bone count than the canonical one turns', descriptions: SPREADS }),
  release: z.enum(Object.keys(RELEASES)).default('eased').meta({ description: "How a planted foot's hold lets go as the motion lifts it", descriptions: RELEASES }),
});

export const Skeleton = defineType({
  name: 'Skeleton', collection: 'skeletons',
  describe: 'A character\'s bones, its named chains, its retarget pose and its map onto Aya\'s canonical skeleton, as Unreal\'s IK Rig and IK Retargeter',
  doc: 'skeleton.detect reads a model\'s bones and fills one from the preset that fits (Mixamo under any prefix, Aya canonical); a Character names it as its skeleton. skeleton.preset refills the chains and map from a preset; skeleton.map and skeleton.chain edit them. Each mapped bone takes its canonical bone\'s turn from the retarget pose; chains with IK place their goal where the motion\'s is.',
  schema: z.object({
    preset: z.string().default('').meta({ description: 'The preset it was detected as or filled from' }),
    model: z.string().default('').meta({ description: 'The model its bones were read from' }),
    bones: z.array(Bone).default([]).meta({ description: 'Its bones in the model\'s space at rest, parents first' }),
    armature: z.object({ at: Vec3, rotation: Vec4, scale: z.number() }).default({ at: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 })
      .meta({ description: 'The space its root bone is in' }),
    floor: z.number().default(0).meta({ description: 'Where its feet stand at rest, m up' }),
    shoulders: z.number().min(0.6).max(1.4).default(1).meta({ title: 'Shoulder Breadth', description: 'How long its collarbones are, 1 as modelled: its arms sit so much closer or farther apart, the skin following' }),
    shouldersAhead: z.number().min(-0.1).max(0.1).default(0).meta({ title: 'Shoulders Ahead', unit: 'm', step: 0.005, precision: 3, description: 'How far ahead of where its model has them its arms sit, the skin following. A model bound with its arms out has its shoulders drawn back: on people they lie level with the hips or a little ahead, the back well behind the arms' }),
    shouldersUp: z.number().min(-0.1).max(0.1).default(0).meta({ title: 'Shoulders Up', unit: 'm', step: 0.005, precision: 3, description: 'How far over where its model has them its arms sit, the skin following: below 0 lets down the shoulders of a model that shrugs' }),
    chains: z.record(z.string(), Chain).default({}).meta({ description: 'Its named chains' }),
    map: z.record(z.string(), z.string()).default({}).meta({ description: 'Each bone\'s canonical bone, whose turn it takes' }),
    retarget: Retarget.prefault({}),
    hand: z.object({
      curl: z.number().min(-30).max(90).default(18).meta({ description: 'Each finger joint\'s bend in the neutral hand, degrees' }),
      thumb: z.number().min(-30).max(90).default(10).meta({ description: 'Each thumb joint\'s bend in the neutral hand, degrees' }),
    }).default({ curl: 18, thumb: 10 }).meta({ description: 'The neutral hand fingers follow when no motion drives them' }),
  }),
});

// Presets, registered like stage methods, so Rigify or a generic biped is one more: its root bone's name, its chains by
// bone name (a prefix or namespace before each is found), each limb's goal bone and IK
export const presets = new Map();
/** @param {{ id: string, label: string, describe: string, root: string, chains: Record<string, string[]>, goals: Record<string, string>, ik: Record<string, string>, floor?: number, neutral?: Record<string, number>, turns?: Record<string, number> }} p */
export const definePreset = (p) => (presets.set(p.id, p), p);
const limbs = (arm, leg) => Object.fromEntries(SIDES.flatMap((s) => [[chainId(s, 'arm'), sided(s, arm)], [chainId(s, 'leg'), sided(s, leg)]]));
const goalsOf = (arm, leg) => Object.fromEntries(SIDES.flatMap((s) => [[chainId(s, 'arm'), sided(s, [arm])[0]], [chainId(s, 'leg'), sided(s, [leg])[0]]]));
const LIMB_IK = Object.fromEntries(SIDES.flatMap((s) => [[chainId(s, 'arm'), 'contact'], [chainId(s, 'leg'), 'always']]));

// how a preset's skeletons stand: each axial bone's pitch forward of upright, degrees, by name
export function standingOf(id) {
  const { neutral = {}, chains } = presets.get(id); let lean = 0; return Object.fromEntries(['pelvis', 'spine', 'head'].flatMap((c) => chains[c]).map((name) => [name, (lean += neutral[name] ?? 0)]));
}

definePreset({
  id: 'aya', label: 'Aya canonical', describe: 'Aya\'s canonical skeleton: 100STYLE\'s 23 bones, which every motion is made on',
  root: 'Hips', floor: -0.01,
  // (the corpus's standing posture, as Default stands: each axial bone's bend forward from the one before, the pelvis'
  // from upright, degrees; a preset without one stands as its rigs were modelled)
  neutral: { Hips: -9.8, Chest: 7.6, Chest2: 3.4, Chest3: 3.4, Chest4: 2.6, Neck: 16.4, Head: -5.7 },
  // (how far each axial bone turns about the spine each way, degrees, as anatomy has it: a turn shared along it takes these shares)
  turns: { Chest: 5, Chest2: 10, Chest3: 12, Chest4: 12, Neck: 40, Head: 40 },
  chains: { pelvis: ['Hips'], spine: ['Chest', 'Chest2', 'Chest3', 'Chest4'], head: ['Neck', 'Head'],
    ...limbs(['{S}Collar', '{S}Shoulder', '{S}Elbow', '{S}Wrist'], ['{S}Hip', '{S}Knee', '{S}Ankle', '{S}Toe']) },
  goals: goalsOf('{S}Wrist', '{S}Ankle'), ik: LIMB_IK,
});
definePreset({
  id: 'mixamo', label: 'Mixamo', describe: 'Mixamo characters: mixamorig bones under any prefix or namespace (mixamorig1:), fingers when present',
  root: 'Hips',
  chains: { pelvis: ['Hips'], spine: ['Spine', 'Spine1', 'Spine2'], head: ['Neck', 'Head'],
    ...limbs(['{S}Shoulder', '{S}Arm', '{S}ForeArm', '{S}Hand'], ['{S}UpLeg', '{S}Leg', '{S}Foot', '{S}ToeBase']),
    ...Object.fromEntries(SIDES.flatMap((s) => FINGERS.map((f) => [chainId(s, f), [1, 2, 3].map((k) => `${s}Hand${f}${k}`)]))) },
  goals: goalsOf('{S}Hand', '{S}Foot'), ik: LIMB_IK,
});

definePreset({
  id: 'rigify', label: 'Rigify', describe: "Blender's Rigify deform bones (DEF-), as Quaternius' characters and many game rigs have them, fingers when present",
  root: 'hips',
  chains: { pelvis: ['hips'], spine: ['spine.001', 'spine.002', 'spine.003'], head: ['neck', 'head'],
    ...limbs(['shoulder.{s}', 'upper_arm.{s}', 'forearm.{s}', 'hand.{s}'], ['thigh.{s}', 'shin.{s}', 'foot.{s}', 'toe.{s}']),
    ...Object.fromEntries(SIDES.flatMap((s) => FINGERS.map((f) => [chainId(s, f), [1, 2, 3].map((k) => `${f === 'Thumb' ? 'thumb' : `f_${f.toLowerCase()}`}.0${k}.${s[0]}`)]))) },
  goals: goalsOf('hand.{s}', 'foot.{s}'), ik: LIMB_IK,
});

definePreset({
  id: 'unreal', label: 'Unreal mannequin', describe: "Unreal Engine's mannequin bones (pelvis, spine_01, thigh_l), as Quaternius' second animation library has them, fingers when present",
  root: 'pelvis',
  chains: { pelvis: ['pelvis'], spine: ['spine_01', 'spine_02', 'spine_03'], head: ['neck_01', 'Head'],
    ...limbs(['clavicle_{l}', 'upperarm_{l}', 'lowerarm_{l}', 'hand_{l}'], ['thigh_{l}', 'calf_{l}', 'foot_{l}', 'ball_{l}']),
    ...Object.fromEntries(SIDES.flatMap((s) => FINGERS.map((f) => [chainId(s, f), [1, 2, 3].map((k) => `${f.toLowerCase()}_0${k}_${s[0].toLowerCase()}`)]))) },
  goals: goalsOf('hand_{l}', 'foot_{l}'), ik: LIMB_IK,
});
definePreset({
  id: 'soma', label: 'SOMA', describe: "NVIDIA's SOMA body (GEM-X, Kimodo, BONES-SEED): Mixamo-like names with a three-bone spine, a two-bone neck, the thigh as {S}Leg and four-bone fingers",
  root: 'Hips',
  chains: { pelvis: ['Hips'], spine: ['Spine1', 'Spine2', 'Chest'], head: ['Neck1', 'Neck2', 'Head'],
    ...limbs(['{S}Shoulder', '{S}Arm', '{S}ForeArm', '{S}Hand'], ['{S}Leg', '{S}Shin', '{S}Foot', '{S}ToeBase']),
    ...Object.fromEntries(SIDES.flatMap((s) => FINGERS.map((f) => [chainId(s, f), (f === 'Thumb' ? [1, 2, 3] : [1, 2, 3, 4]).map((k) => `${s}Hand${f}${k}`)]))) },
  goals: goalsOf('{S}Hand', '{S}Foot'), ik: LIMB_IK,
});

// a rig's bones fitted to a preset under one prefix: each chain's bones found, each below the one before
function fit(bones, preset, prefix) {
  const index = new Map(bones.map((b, i) => [b.name, i])), above = (i, j) => { for (let p = bones[i].parent; p >= 0; p = bones[p].parent) if (p === j) return true; return false; };
  const chains = {}, missing = []; let found = 0, wanted = 0;
  for (const [id, names] of Object.entries(preset.chains)) {
    const at = names.map((n) => index.get(prefix + n)), present = at.filter((i, k) => i !== undefined && at.slice(0, k).every((j) => j === undefined || above(i, j)));
    if (BODY.includes(id)) { wanted += names.length; found += present.length; if (present.length < names.length) missing.push(...names.filter((n, k) => !present.includes(at[k])).map((n) => prefix + n)); }
    if (!present.length) continue;
    const goal = preset.goals[id] ? prefix + preset.goals[id] : '';
    chains[id] = Chain.parse({ bones: present.map((i) => bones[i].name), goal: present.some((i) => bones[i].name === goal) ? goal : '', ik: preset.ik[id] ?? 'off' });
  }
  return { preset: preset.id, prefix, chains, missing, score: found / wanted };
}

// a rig's bones fitted to a preset under the prefix that fits best: every prefix before a bone named as its root is tried
const NONE = { preset: '', prefix: '', chains: {}, missing: [], score: 0 };
export const fitPreset = (bones, preset) => bones.filter((b) => b.name.endsWith(preset.root)).map((b) => fit(bones, preset, b.name.slice(0, -preset.root.length))).sort((a, b) => b.score - a.score)[0] ?? NONE;
// the preset a rig's bones fit best
export const bestFit = (bones) => [...presets.values()].map((p) => fitPreset(bones, p)).sort((a, b) => b.score - a.score)[0] ?? NONE;

// each bone of the chains both name to the canonical bone at the same place along its chain
export function mapOf(chains, canonical = presets.get('aya')) {
  return Object.fromEntries(Object.entries(chains).flatMap(([id, { bones }]) => {
    const chain = canonical.chains[id], to = chain?.bones ?? chain; if (!to?.length) return [];
    return bones.map((name, i) => [name, to[bones.length > 1 ? Math.round(i * (to.length - 1) / (bones.length - 1)) : 0]]);
  }));
}

// a Skeleton's values from a rig ({ bones, armature, floor }, as rigFromGltf reads one) and the model it is
// read from: the preset that fits, its chains and the map
export function detectSkeleton(rig, model = '') {
  const found = bestFit(rig.bones);
  return Skeleton.schema.parse({ id: model, name: model, preset: found.preset, model, ...rig, chains: found.chains, map: mapOf(found.chains) });
}

// what a Skeleton leaves out: body chains with bones missing, the body bones no canonical bone drives, the bones in no
// chain (tips kept at rest under their parent, the rest following theirs) and the finger chains (the neutral hand)
export function reportOf(skeleton) {
  const chained = new Set(Object.values(skeleton.chains).flatMap((c) => c.bones)), parents = new Set(skeleton.bones.map((b) => b.parent));
  const loose = skeleton.bones.filter((b) => !chained.has(b.name) && !(b.name in skeleton.map));
  const missing = BODY.filter((id) => !skeleton.chains[id]?.bones.length);
  const undriven = BODY.flatMap((id) => skeleton.chains[id]?.bones ?? []).filter((n) => !skeleton.map[n]);
  return {
    preset: skeleton.preset, mapped: Object.keys(skeleton.map).length, missing, undriven,
    tips: loose.filter((b) => !parents.has(skeleton.bones.indexOf(b))).map((b) => b.name),
    extra: loose.filter((b) => parents.has(skeleton.bones.indexOf(b))).map((b) => b.name),
    fingers: FINGER_CHAINS.filter((id) => skeleton.chains[id] && !skeleton.chains[id].bones.some((n) => skeleton.map[n])),
  };
}
export const isComplete = (report) => !report.missing.length && !report.undriven.length;
export const reportLine = (r) => `${presets.get(r.preset)?.label ?? 'No preset'}: ${r.mapped} mapped${r.missing.length ? `, ${r.missing.length} chains missing` : ''}${r.undriven.length ? `, ${r.undriven.length} undriven` : ''}, ${r.tips.length + r.extra.length} unmapped`;

// the arms' first bones of a Skeleton, by index, and the Skeleton with them as far apart and ahead as its shoulders are
export const armRoots = ({ bones, chains }) => ['left_arm', 'right_arm'].flatMap((id) => {
  const arm = chains[id]?.bones ?? [], upper = arm.indexOf(chains[id]?.goal) - 2; return upper > 0 ? [bones.findIndex((b) => b.name === arm[upper])] : [];
});
/** the bones that sit elsewhere than the model's file has them, by index: the arms' first, and their collarbones where the girdle goes with them */
export const reproportionedBones = (skeleton) => { const roots = armRoots(skeleton); return skeleton.shouldersAhead || skeleton.shouldersUp ? roots.flatMap((i) => [skeleton.bones[i].parent, i]) : roots; };
export const reproportioned = ({ shoulders = 1, shouldersAhead = 0, shouldersUp = 0 }) => shoulders !== 1 || shouldersAhead !== 0 || shouldersUp !== 0;
export function proportioned(skeleton) {
  if (!reproportioned(skeleton)) return skeleton;
  const { shoulders = 1, shouldersAhead = 0, shouldersUp = 0 } = skeleton, bones = skeleton.bones.map((b) => ({ ...b })), roots = armRoots(skeleton), { ahead, up } = waysOf(skeleton, roots);
  const moved = (root, by) => { const below = new Set([root]); bones.forEach((b, i) => { if (below.has(b.parent)) below.add(i); }); for (const i of below) bones[i].at = bones[i].at.map((v, k) => v + by[k]); };
  for (const root of roots) {
    const collar = bones[root].parent;
    moved(root, bones[root].at.map((v, k) => (v - bones[collar].at[k]) * (shoulders - 1)));
    // (ahead and up the whole girdle goes, collarbone, shoulder and arm as one: the arm alone would leave its shoulder's skin behind)
    moved(collar, ahead.map((v, k) => v * shouldersAhead + up[k] * shouldersUp));
  }
  return { ...skeleton, bones };
}
// the ways ahead and up of a Skeleton at rest: ahead square to its arms' roots and to the way up to them from its first bone
function waysOf({ bones }, [left, right]) {
  if (right === undefined) return { ahead: [0, 0, 0], up: [0, 0, 0] };
  const [l, r, from] = [bones[left].at, bones[right].at, bones[0].at], unit = (v) => { const long = Math.hypot(...v) || 1; return v.map((c) => c / long); };
  const square = (a, b) => unit([0, 1, 2].map((k) => a[(k + 1) % 3] * b[(k + 2) % 3] - a[(k + 2) % 3] * b[(k + 1) % 3])), across = l.map((v, k) => v - r[k]);
  const ahead = square(across, l.map((v, k) => (v + r[k]) / 2 - from[k])); return { ahead, up: square(ahead, across) };
}

// Aya's canonical skeleton ({ names, parents, rest offsets }, as a model file has it) as a Skeleton: its T-pose, each
// bone's frame the world's but the head's, turned as the corpus holds it standing (the preset's neutral, summed down the
// spine) so it faces ahead as a character's modelled head does; its floor under its toes
export function canonicalSkeleton({ names, parents, rest }) {
  const at = []; names.forEach((_, b) => { at[b] = parents[b] < 0 ? [...rest[b]] : rest[b].map((v, k) => v + at[parents[b]][k]); });
  const { neutral = {}, floor: under, chains } = presets.get('aya'), head = chains.head.at(-1);
  const pitch = (b) => (b < 0 ? 0 : pitch(parents[b]) + (neutral[names[b]] ?? 0) * Math.PI / 360), facing = pitch(names.indexOf(head));
  const bones = names.map((name, b) => ({ name, parent: parents[b], at: at[b], rotation: name === head ? [Math.sin(facing), 0, 0, Math.cos(facing)] : [0, 0, 0, 1] }));
  const floor = Math.min(...at.map((p) => p[1])) - under;
  return detectSkeleton({ bones, floor }, 'canonical');
}

// a glTF binary's skin as a rig: each joint's name, parent and rest in the scene's space, the space of its root's parent,
// and the floor (the lowest point of its skinned meshes at rest). Scales are taken as uniform.
export function rigFromGltf(bytes) {
  const json = new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true), gltf = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + json)));
  const parent = []; gltf.nodes.forEach((n, i) => (n.children ?? []).forEach((c) => (parent[c] = i)));
  const world = (i) => {
    const n = gltf.nodes[i], local = { at: n.translation ?? [0, 0, 0], rotation: n.rotation ?? [0, 0, 0, 1], scale: n.scale?.[0] ?? 1 };
    return parent[i] === undefined ? local : compose(world(parent[i]), local);
  };
  const joints = gltf.skins[0].joints, order = [...joints].sort((a, b) => depth(parent, a) - depth(parent, b));
  const bones = order.map((i) => { const w = world(i); return { name: gltf.nodes[i].name, parent: order.indexOf(parent[i]), at: w.at, rotation: w.rotation }; });
  const root = parent[order[0]], skinned = gltf.nodes.filter((n) => n.skin !== undefined && n.mesh !== undefined);
  const floor = Math.min(...skinned.flatMap((n) => gltf.meshes[n.mesh].primitives.map((p) => gltf.accessors[p.attributes.POSITION].min[1])));
  return { bones, armature: root === undefined ? { at: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 } : world(root), floor };
}
const depth = (parent, i) => (parent[i] === undefined ? 0 : 1 + depth(parent, parent[i]));
// a parent's transform and a child's local one ({ at, rotation xyzw, scale }) as the child's
function compose(p, c) {
  const [x, y, z, w] = p.rotation, [cx, cy, cz, cw] = c.rotation, v = c.at.map((a) => a * p.scale);
  const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
  const turned = [v[0] + w * t[0] + y * t[2] - z * t[1], v[1] + w * t[1] + z * t[0] - x * t[2], v[2] + w * t[2] + x * t[1] - y * t[0]];
  return { at: p.at.map((a, k) => a + turned[k]), scale: p.scale * c.scale,
    rotation: [w * cx + x * cw + y * cz - z * cy, w * cy - x * cz + y * cw + z * cx, w * cz + x * cy - y * cx + z * cw, w * cw - x * cx - y * cy - z * cz] };
}

// a Skeleton as the runtime plays on it: its bones from its pelvis down ({ names, parents, rest: each joint's offset in
// its parent's frame, meanQ: each bone's turn at rest in its parent's, the pelvis' in the model, [w, x, y, z] }), the
// pelvis placed by the runtime as the canonical hips are; `block` the Skeleton itself, mapped onto itself
export function motionSkeleton(block) {
  const all = block.bones, pelvis = all.findIndex((b) => b.name === block.chains.pelvis?.bones[0]);
  if (pelvis < 0) throw new Error(`the Skeleton "${block.name ?? block.id}" names no pelvis`);
  const under = (i) => { for (let p = i; p >= 0; p = all[p].parent) if (p === pelvis) return true; return false; };
  const kept = all.flatMap((_, i) => (under(i) ? [i] : [])), turn = (i) => { const [x, y, z, w] = all[i].rotation; return [w, x, y, z]; };
  const parents = kept.map((i) => kept.indexOf(all[i].parent));
  const rest = kept.map((i, b) => (parents[b] < 0 ? [0, 0, 0] : qrot(qconj(turn(all[i].parent)), all[i].at.map((v, k) => v - all[all[i].parent].at[k]))));
  const meanQ = kept.map((i, b) => (parents[b] < 0 ? turn(i) : qmul(qconj(turn(all[i].parent)), turn(i))));
  const names = kept.map((i) => all[i].name);
  // (the Skeleton the retarget reads it as: those bones, in that order)
  const bones = kept.map((i, b) => ({ ...all[i], parent: parents[b] }));
  return { names, parents, rest, meanQ, chains: block.chains, height: all[pelvis].at[1] - block.floor, block: { ...block, bones, map: Object.fromEntries(names.map((n) => [n, n])) } };
}

