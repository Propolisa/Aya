// A Character's geometry stack (characters[id].geometry, kinds.js) over its loaded model. Each enabled entry's graphs are
// built and their output's triangles given to the model's meshes (the vertices are kept, so skinning and the face rig
// hold), its parts added on their bones. When the stack, the cage or the model changes, all is taken off (each mesh given
// back its own triangles, the parts removed) and applied again. The model's file is never written.
import { restMeshes } from '../motion/engines/babylon-face.js';
import { FACE_POINTS } from '../clips/face-cage.js';
import { geometryKinds } from './kinds.js';

const B = () => globalThis.BABYLON;
// a part placed in the model's space (at, the axes it faces by, its size), held by the Head bone so it moves with it
// (each world matrix from the root down, as they are now: a node's own, alone, would take its parents' from the last frame)
const worldNow = (node) => { const chain = []; for (let n = node; n; n = n.parent) chain.unshift(n); chain.forEach((n) => n.computeWorldMatrix(true)); return node.getWorldMatrix(); };
function placer(bound) {
  const root = worldNow(bound.model.meshes[0]), head = bound.nodeOf('Head');
  const headInModel = worldNow(head).multiply(root.clone().invert()), toHead = headInModel.clone().invert();
  return (mesh, { at, across, up, ahead, size }) => {
    const turn = new (B().Matrix)(); B().Matrix.FromXYZAxesToRef(B().Vector3.FromArray(across), B().Vector3.FromArray(up), B().Vector3.FromArray(ahead), turn);
    const local = B().Matrix.Scaling(size, size, size).multiply(turn).multiply(B().Matrix.Translation(...at)).multiply(toHead);
    mesh.parent = head; mesh.rotationQuaternion = new (B().Quaternion)();
    local.decompose(mesh.scaling, mesh.rotationQuaternion, mesh.position);
    mesh.layerMask = bound.model.meshes[0].layerMask;
  };
}

// the stack taken off a bound model: its meshes' own triangles back, its parts gone
export function takeOff(bound) {
  const g = bound.geometry; if (!g) return;
  for (const [mesh, indices] of g.originals) mesh.setIndices(indices);
  for (const a of g.applied) for (const p of a.parts) { (p.mesh.material?.albedoTexture ?? p.mesh.material?.diffuseTexture)?.dispose(); p.mesh.material?.dispose(); p.mesh.dispose(); }
  bound.geometry = null;
}
// a cage as points, from points or as stored (xyz flat)
const pointsOf = (c) => (c.length === FACE_POINTS * 3 && typeof c[0] === 'number' ? Array.from({ length: FACE_POINTS }, (_, i) => [c[3 * i], c[3 * i + 1], c[3 * i + 2]]) : c);
function apply(bound, edits, source) {
  const g = { edits, source, originals: new Map(), applied: [] }, live = edits.filter((e) => e.enabled !== false && geometryKinds.has(e.kind));
  if (!live.length) return g;
  const cage = pointsOf(source), scene = bound.model.meshes[0].getScene(), rest = restMeshes(bound), place = placer(bound);
  for (const e of live) {
    const kind = geometryKinds.get(e.kind), settings = kind.settings.parse(e.settings ?? {}), ctx = { cage, settings, rest, scene, place, own: (mesh) => g.originals.get(mesh) ?? mesh.getIndices() };
    for (const { mesh, graph } of kind.edit?.(ctx) ?? []) {
      if (!g.originals.has(mesh)) g.originals.set(mesh, Array.from(mesh.getIndices() ?? []));
      graph.build();
      const indices = graph.vertexData.indices; graph.dispose();
      if (indices.length !== mesh.getTotalIndices()) mesh.setIndices(indices);
    }
    g.applied.push({ kind, settings, parts: kind.parts?.(ctx) ?? [] });
  }
  return g;
}
// One frame of a bound model's geometry stack (`edits` as stored, `cage` its face cage as stored or as points, in the
// model's space): applied again if the stack or the cage changed, then its parts moved by `look` ({ face, shapes, target },
// kinds.js). The face to play, as its kinds leave it
export function stepGeometry(bound, edits, cage, look) {
  const g = bound.geometry;
  if (!g || g.edits !== edits || g.source !== cage) { takeOff(bound); bound.geometry = apply(bound, edits, cage); }
  let face = look?.face ?? null;
  for (const a of bound.geometry.applied) face = a.kind.step ? a.kind.step(a.parts, { ...look, face }, a.settings) ?? face : face;
  return face;
}
