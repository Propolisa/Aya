// A Mixamo character (X Bot, as the main demo's default, or another of MODELS) posed by the corpus skeleton each frame,
// by the standard rest-pose retarget: both rest in a T-pose (the skeleton's rest is every local rotation identity), so each model bone
// takes its matching skeleton bone's world rotation, applied to its own bind rotation. The rotation is taken into the
// glTF root's space (as the main demo works there: the root carries glTF's handedness mirror) by conjugating with the
// root's linear part, which leaves a rotation a rotation; each limb follows the skeleton's limb on its own side (the
// skeleton is drawn mirrored). Bones without a match (fingers) keep their bind pose under their parent; the hips also
// take the skeleton's hips' place.
import { MODELS } from '../models/index.js';
export { MODELS, thumbOf } from '../models/index.js';
const Q = () => BABYLON.Quaternion, V = () => BABYLON.Vector3, M = () => BABYLON.Matrix;
// Mixamo bone: the skeleton's bone whose rotation it takes (parents before children)
const MATCH = {
  Hips: 'Hips', Spine: 'Chest', Spine1: 'Chest2', Spine2: 'Chest3', Neck: 'Neck', Head: 'Head',
  ...Object.fromEntries(['Right', 'Left'].flatMap((s) => [[`${s}Shoulder`, `${s}Collar`], [`${s}Arm`, `${s}Shoulder`], [`${s}ForeArm`, `${s}Elbow`], [`${s}Hand`, `${s}Wrist`],
    [`${s}UpLeg`, `${s}Hip`], [`${s}Leg`, `${s}Knee`], [`${s}Foot`, `${s}Ankle`], [`${s}ToeBase`, `${s}Toe`]])),
};
// (the limbs' bones and the next along each, whose direction is the bone's)
const CHILD = {
  ...Object.fromEntries(['Right', 'Left'].flatMap((s) => [[`${s}Arm`, `${s}ForeArm`], [`${s}ForeArm`, `${s}Hand`], [`${s}UpLeg`, `${s}Leg`], [`${s}Leg`, `${s}Foot`], [`${s}Foot`, `${s}ToeBase`]])) };
// a character's meshes and skeleton ({ meshes: its root first, skeletons, animationGroups }, as loaded or as a copy
// instantiated from a loaded container) fitted to `skeleton`: { meshes, pose, show, fade }
export function rigModel(result, skeleton, mask, shadows) {
  result.animationGroups.forEach((g) => g.stop());
  const root = result.meshes[0], meshes = result.meshes;
  // (skinned: the bind bounds do not follow the bones)
  meshes.forEach((m) => { m.alwaysSelectAsActiveMesh = true; m.layerMask = mask; m.receiveShadows = true; shadows?.addShadowCaster(m); });
  const bones = result.skeletons[0].bones, node = (n) => bones.find((b) => b.name.replace(/^.*:/, '') === n)?.getTransformNode();
  const nodes = Object.fromEntries(Object.keys(MATCH).map((k) => [k, node(k)]).filter(([, n]) => n));
  const restWorld = []; skeleton.names.forEach((_, b) => { const p = skeleton.parents[b]; restWorld[b] = p < 0 ? [0, 0, 0] : skeleton.offsets[b].map((x, k) => x + restWorld[p][k]); });
  const at = (n) => { n.computeWorldMatrix(true); return n.getAbsolutePosition(); }, span = (a, b) => V().Distance(at(nodes[a]), at(nodes[b]));
  const restSpan = (a, b) => Math.hypot(...[0, 1, 2].map((k) => restWorld[skeleton.names.indexOf(MATCH[b])][k] - restWorld[skeleton.names.indexOf(MATCH[a])][k]));
  // (the skeleton fitted to the character, never the character to it: the hips' height over the ground is scaled by
  // its legs' length over the skeleton's, so its feet land where the motion puts the skeleton's)
  const legs = (span('RightUpLeg', 'RightLeg') + span('RightLeg', 'RightFoot')) / (restSpan('RightUpLeg', 'RightLeg') + restSpan('RightLeg', 'RightFoot'));
  Object.values(nodes).forEach((n) => { n.rotationQuaternion ??= Q().FromEulerVector(n.rotation); n.computeWorldMatrix(true); });
  root.computeWorldMatrix(true);
  const rootInv = root.getWorldMatrix().clone().invert();
  const rel = (n) => { const m = n.getWorldMatrix().multiply(rootInv), s = new (V())(), r = new (Q())(), p = new (V())(); m.decompose(s, r, p); return { m, r, p }; };
  const bind = Object.fromEntries(Object.entries(nodes).map(([k, n]) => [k, rel(n)]));
  // (the root's linear part, each row brought to unit length and the translation dropped: mirror and turn, no scale)
  const a = root.getWorldMatrix().asArray(), rows = [0, 4, 8].map((i) => { const r = a.slice(i, i + 3), l = Math.hypot(...r); return r.map((x) => x / l); });
  const L = M().FromValues(...rows[0], 0, ...rows[1], 0, ...rows[2], 0, 0, 0, 0, 1), Linv = L.clone().invert();
  // (a world rotation in the root's space: row vectors, p_root = p_world Linv, so R_root = L R Linv)
  const toRoot = (q) => { const R = new (M())(); q.toRotationMatrix(R); return Q().FromRotationMatrix(L.multiply(R).multiply(Linv)); };
  // (sides: the skeleton's numbers are drawn into Babylon's left-handed world as they are, a mirror image, so its bones
  // named right may stand where the model's left do; a limb follows the skeleton's limb on its own side, whatever its
  // name, as measured from both bodies' hips at rest)
  const restLeft = skeleton.offsets[skeleton.names.indexOf('LeftHip')][0] - skeleton.offsets[skeleton.names.indexOf('RightHip')][0];
  const bindLeft = node('LeftUpLeg').getAbsolutePosition().x - node('RightUpLeg').getAbsolutePosition().x;
  const swap = restLeft * bindLeft < 0, side = (name) => (swap ? name.replace(/^(Right|Left)/, (m) => (m === 'Right' ? 'Left' : 'Right')) : name);
  const ix = (n) => skeleton.names.indexOf(n), armature = nodes.Hips.parent;
  // (rest alignment of the limbs, as a retarget pose does: each arm and leg bone's bind turned onto the skeleton's rest
  // direction of the same bone, so a character bound in an A-pose, or with its legs or feet set its own way, moves its
  // limbs as the skeleton does; the spine, neck and collars keep the character's own shape and take the motion's turns)
  const restDir = (a, b) => V().TransformNormal(V().FromArray([0, 1, 2].map((k) => restWorld[ix(side(MATCH[b]))][k] - restWorld[ix(side(MATCH[a]))][k])), Linv).normalize();
  const align = Object.fromEntries(Object.keys(nodes).map((bone) => {
    const child = CHILD[bone]; if (!child || !nodes[child]) return [bone, Q().Identity()];
    const from = bind[child].p.subtract(bind[bone].p).normalize(), to = restDir(bone, child), c = V().Cross(from, to), w = 1 + V().Dot(from, to);
    return [bone, new (Q())(c.x, c.y, c.z, w).normalize()];
  }));

  // pose the model from the skeleton's joints and world rotations ([w, x, y, z] each), standing on `ground`
  function pose(joints, rotations, ground = 0) {
    for (const [bone, n] of Object.entries(nodes)) {
      const q = rotations[ix(side(MATCH[bone]))], R = toRoot(new (Q())(q[1], q[2], q[3], q[0])).multiply(align[bone]).multiply(bind[bone].r);
      if (bone === 'Hips') n.position.copyFrom(V().TransformCoordinates(V().TransformCoordinates(V().FromArray([joints[0][0], ground + (joints[0][1] - ground) * legs, joints[0][2]]), rootInv), rel(armature).m.clone().invert()));
      n.rotationQuaternion.copyFrom(Q().Inverse(rel(n.parent).r).multiply(R)); n.computeWorldMatrix(true);
    }
  }
  // (faded below 1: drawn blended, its own depth laid first so it does not show through itself; glTF's opaque materials
  // ignore visibility otherwise)
  const opaque = new Map(meshes.filter((m) => m.material).map((m) => [m.material, m.material.transparencyMode]));
  let faded = 1; const fade = (v) => {
    if (Math.abs(v - faded) < 0.01) return; faded = v;
    for (const [mat, mode] of opaque) { mat.transparencyMode = v < 1 ? BABYLON.Material.MATERIAL_ALPHABLEND : mode; mat.needDepthPrePass = v < 1; }
    meshes.forEach((m) => (m.visibility = v));
  };
  return { meshes, pose, show: (on) => meshes.forEach((m) => (m.isVisible = on)), fade };
}
