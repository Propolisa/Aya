// A glTF's animations as body Clips, for any rig a skeleton preset fits (skeleton.js), each animation sampled at FPS
// through its node tree. On the rig's own bones as they are, or on the game skeleton: each game bone given its rig bone's
// turn away from the rig's T-pose in the world (rotation transfer, as Unreal's retargeter does between two T-poses), a
// game bone the rig lacks halfway between its neighbours', the root at the rig's hips scaled by the legs' length. Plain
// data, so Node and the page read the same. glTF faces +z with y up and its right at -x, as the game skeleton does.
import { qmul, qconj, qrot, contactOf, CONTACT_POINTS } from '../corpus/analysis.js';
import { slerp } from '../checks/rotations.js';
import { GAME_SKELETON } from '../motion/bones.js';
import { bestFit, mapOf, detectSkeleton, motionSkeleton, rigFromGltf } from '../motion/skeleton.js';
import { bindRetarget } from '../motion/skeleton-retarget.js';
import { toEngine, fromEngine, turnToEngine, turnFromEngine } from '../motion/handedness.js';

const FPS = 30;
const wxyz = ([x, y, z, w]) => [w, x, y, z], xyzw = ([w, x, y, z]) => [x, y, z, w];

// a GLB's JSON and its binary chunk
export function readGlb(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), length = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)));
  return { json, bin: bytes.subarray(28 + length), bytes };
}
const SIZES = { SCALAR: 1, VEC3: 3, VEC4: 4 };
const accessorOf = ({ json, bin }, i) => {
  const a = json.accessors[i], v = json.bufferViews[a.bufferView], n = SIZES[a.type], at = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  return Float32Array.from(new Float32Array(bin.buffer.slice(at, at + a.count * n * 4)));
};

// (a channel's value at time t: linear, a rotation the short way; a cubic spline's value keys only)
function sampled({ times, values, n, path, cubic }, t) {
  const at = (k) => Array.from(values.subarray((cubic ? 3 * k + 1 : k) * n, (cubic ? 3 * k + 1 : k) * n + n));
  if (t <= times[0]) return at(0);
  const last = times.length - 1; if (t >= times[last]) return at(last);
  let k = 0; while (times[k + 1] < t) k++;
  const u = (t - times[k]) / (times[k + 1] - times[k]), a = at(k), b = at(k + 1);
  if (path === 'rotation') { const q = slerp(wxyz(a), wxyz(b), u); return [q[1], q[2], q[3], q[0]]; }
  return a.map((v, i) => v + (b[i] - v) * u);
}

// the rig: its skinned bones by name and parent, and each node's rest
export function rigOf(glb) {
  const { json } = glb, parent = new Map();
  json.nodes.forEach((n, i) => (n.children ?? []).forEach((c) => parent.set(c, i)));
  const joints = json.skins[0].joints, bones = joints.map((i) => ({ name: json.nodes[i].name, parent: joints.indexOf(parent.get(i) ?? -1) }));
  const order = []; const visit = (i) => { order.push(i); (json.nodes[i].children ?? []).forEach(visit); };
  json.nodes.forEach((_, i) => { if (!parent.has(i)) visit(i); });
  const rest = json.nodes.map((n) => ({ t: n.translation ?? [0, 0, 0], r: wxyz(n.rotation ?? [0, 0, 0, 1]), s: n.scale ?? [1, 1, 1] }));
  return { bones, joints, parent, order, rest };
}
// every node in the world at time t of an animation (its channels by node), parents first
export function worldAt(rig, channels, t) {
  const world = [];
  for (const i of rig.order) {
    const local = { ...rig.rest[i] };
    for (const c of channels.get(i) ?? []) { const v = sampled(c, t); if (c.path === 'rotation') local.r = wxyz(v); else if (c.path === 'translation') local.t = v; else local.s = v; }
    const p = rig.parent.has(i) ? world[rig.parent.get(i)] : { at: [0, 0, 0], r: [1, 0, 0, 0], s: [1, 1, 1] };
    world[i] = { at: qrot(p.r, local.t.map((v, k) => v * p.s[k])).map((v, k) => v + p.at[k]), r: qmul(p.r, local.r), s: local.s.map((v, k) => v * p.s[k]) };
  }
  return world;
}
export const channelsOf = (glb, animation) => {
  const by = new Map();
  for (const c of animation.channels) {
    const s = animation.samplers[c.sampler], path = c.target.path;
    if (!['rotation', 'translation', 'scale'].includes(path)) continue;
    const list = by.get(c.target.node) ?? by.set(c.target.node, []).get(c.target.node);
    list.push({ path, times: accessorOf(glb, s.input), values: accessorOf(glb, s.output), n: path === 'rotation' ? 4 : 3, cubic: s.interpolation === 'CUBICSPLINE' });
  }
  return by;
};

// the game bones' world turns away from the T-pose, from the rig's world at a frame
function gameTurns(world, rig, from, tpose) {
  const D = GAME_SKELETON.names.map((name) => { const i = from.get(name); return i === undefined ? null : qmul(world[i].r, qconj(tpose[i].r)); });
  const { parents } = GAME_SKELETON, child = (b) => parents.indexOf(b);
  for (let b = 0; b < D.length; b++) if (!D[b]) D[b] = D[child(b)] ? slerp(D[parents[b]], D[child(b)], 0.5) : D[parents[b]];
  return D;
}

// the animations of a GLB (its bytes) as body Clips: { name: { data: { body } }, ... }. On its own rig (`onto` 'own'), as a
// Character on that rig plays them with a pipeline its nodes animate: its bones from the pelvis down, each its own turn,
// the pelvis' in the model. On another Skeleton (`onto` a Skeleton block), the same, retargeted onto it from the rig's
// rest by their chains (skeleton-retarget.js). On the game skeleton ('game'), as the canonical pipelines play them:
// `tpose` names the animation whose first frame is the rig's T-pose (else its rest).
export function clipsOfGlb(bytes, { onto = 'own', tpose = /t-?pose/i } = {}) {
  const glb = readGlb(bytes), rig = rigOf(glb), fit = bestFit(rig.bones);
  if (fit.score < 1) throw new Error(`no skeleton preset fits its rig (best ${fit.preset}, missing ${fit.missing.join(', ')})`);
  const nodeOf = (bone) => rig.joints[rig.bones.findIndex((b) => b.name === bone)];
  const clipOf = onto === 'game' ? gameClip(glb, rig, fit, nodeOf, tpose) : ownClip(glb, nodeOf, onto === 'own' ? null : onto);
  return Object.fromEntries(glb.json.animations.map((animation) => {
    const channels = channelsOf(glb, animation), end = Math.max(...[...channels.values()].flat().map((c) => c.times.at(-1)));
    const worlds = Array.from({ length: Math.max(1, Math.round(end * FPS) + 1) }, (_, f) => worldAt(rig, channels, f / FPS));
    return [animation.name, { data: { body: { fps: FPS, parts: clipOf.parts, values: clipOf.values(worlds) } } }];
  }));
}
// (a frame on a Skeleton from its bones' places and turns in the model, by index: the pelvis' place over the floor and
// its turn, each bone below its own turn)
const ownFrame = (skeleton) => (w) => [...w[0].at.map((v, k) => (k === 1 ? v - skeleton.block.floor : v)),
  ...w.flatMap(({ r }, b) => (b ? qmul(qconj(w[skeleton.parents[b]].r), r) : r))];
// (each frame on the rig's own bones, or retargeted onto `onto`, a Skeleton block)
function ownClip(glb, nodeOf, onto) {
  const block = detectSkeleton(rigFromGltf(glb.bytes)), nodes = motionSkeleton(block).names.map(nodeOf);
  const posed = (worlds) => worlds.map((world) => nodes.map((n) => world[n]));
  if (onto) { const to = retargeter(block, onto); return { parts: to.parts, values: (worlds) => to.values(posed(worlds)) }; }
  const skeleton = motionSkeleton(block), frame = ownFrame(skeleton);
  return { parts: ['root', ...skeleton.names], values: (worlds) => posed(worlds).flatMap(frame) };
}
// A retarget of a body's frames from one Skeleton (block) onto another, as Clips on the second's own bones: each frame
// its bones' places and turns in the model, in its motion skeleton's order, taken into the engine's world, retargeted
// (skeleton-retarget.js) with each foot held where the source's touches the ground (corpus contactOf), and back
export function retargeter(from, onto) {
  const source = motionSkeleton(from), skeleton = motionSkeleton(onto), binding = bindRetarget(onto, source);
  const at = skeleton.names.map((n) => binding.names.indexOf(n)), frame = ownFrame(skeleton);
  const canonical = { names: source.names.map((n) => mapOf(source.chains)[n]) }, points = CONTACT_POINTS.map((p) => source.names[canonical.names.indexOf(p)]);
  return {
    parts: ['root', ...skeleton.names],
    values: (frames) => {
      const { contact } = contactOf(frames.map((w) => w.map((b) => b.at)), canonical, frames.map(() => ({})));
      binding.reset();
      return frames.flatMap((w, f) => {
        const contacts = {}; points.forEach((bone, p) => { if (bone) contacts[bone] = Math.max(contacts[bone] ?? 0, contact[f][p]); });
        const out = binding.pose({ joints: w.map((b) => toEngine(b.at)), rotations: w.map((b) => turnToEngine(xyzw(b.r))) }, { dt: 1 / FPS, contacts });
        return frame(at.map((i) => ({ at: fromEngine(out.joints[i]), r: wxyz(turnFromEngine(xyzw(out.rotations[i]))) })));
      });
    },
  };
}
// (each frame on the game skeleton: its hips scaled by the legs' length, each bone's turn away from the T-pose)
function gameClip(glb, rig, fit, nodeOf, tpose) {
  const from = new Map(Object.entries(mapOf(fit.chains)).map(([bone, game]) => [game, nodeOf(bone)]));
  const posed = glb.json.animations.find((a) => tpose.test(a.name));
  const T = worldAt(rig, posed ? channelsOf(glb, posed) : new Map(), 0);
  const legs = GAME_SKELETON.rest.slice(16, 19).reduce((sum, o) => sum - o[1], 0), scale = legs / (T[from.get('RightHip')].at[1] - T[from.get('RightToe')].at[1]);
  return {
    parts: ['root', ...GAME_SKELETON.names],
    values: (worlds) => worlds.flatMap((world) => { const D = gameTurns(world, rig, from, T); return [...world[from.get('Hips')].at.map((v) => v * scale), ...D.flatMap((q, b) => (GAME_SKELETON.parents[b] < 0 ? q : qmul(qconj(D[GAME_SKELETON.parents[b]]), q)))]; }),
  };
}
