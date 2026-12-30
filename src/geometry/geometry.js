// A geometry stack (a Character's characters[id].geometry, kinds.js) over a loaded model. Each enabled entry's graphs are
// built and their output's triangles given to the model's meshes (the vertices are kept, so skinning and the face rig
// hold), its parts added. When the stack, the cage or the model changes, all is taken off (each mesh given back its own
// triangles, the parts removed) and applied again, each entry handed what it was (so a simulation carries on). A kind
// fitted by the face cage waits for it; one that fades (Cloth) eases out when disabled before it is taken off. The
// model's file is never written.
import { shallowReactive, toRaw } from 'vue';
import { restMeshes, toRest } from '../motion/engines/babylon-face.js';
import { cageInside, meshFor } from '../clips/gnm-head.js';
import { geometryKinds, FITTING } from './registry.js';
import { stepBody, simulateBody, drawStack } from './body.js';
import { skinOf } from './cloth/babylon.js';
import { builtIn } from '../core/doc.js';

const B = () => globalThis.BABYLON;
// the collections its kinds read (Fabrics, Wearables), as they are now: the open project's (kinds.js), none in a game
let collections = () => ({});
export const useCollections = (of) => { collections = of; };
// a part placed in the model's space (at, the axes it faces by, its size), held by the Head bone so it moves with it: the
// head as it is in rest pose, as the model's space is, however the model is posed or moved now (the next frame poses it)
// (each world matrix from the root down, as they are now: a node's own, alone, would take its parents' from the last frame)
const worldNow = (node) => { const chain = []; for (let n = node; n; n = n.parent) chain.unshift(n); chain.forEach((n) => n.computeWorldMatrix(true)); return node.getWorldMatrix(); };
function placer(bound) {
  toRest(bound);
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

// the entries of a stack held off while the model is edited under them (a map painted): `of(edits)` gives a key naming
// them and whether an entry is held, or null
let holding = () => null;
export const holdGeometry = (of) => { holding = of ?? (() => null); };

// why each entry applies to nothing on the model it was last applied over (by the entry as stored), for the stack's UI
export const geometryIssues = shallowReactive(new Map());
export const issueOf = (entry) => geometryIssues.get(toRaw(entry)) ?? null;
// whether a bound model still waits for an entry a worker makes, or for its whole stack
export const isFitting = (bound) => !!bound && (!bound.geometry || bound.geometry.edits.some((e) => issueOf(e) === FITTING));

// a mesh's own triangles (its pieces' whole set, whatever they hide) and a mesh given triangles (its pieces hiding theirs)
const ownOf = (bound, mesh) => bound.pieces?.indicesOf?.(mesh) ?? Array.from(mesh.getIndices() ?? []);
const give = (bound, mesh, indices) => (bound.pieces?.rebase ? bound.pieces.rebase(mesh, indices) : mesh.setIndices(indices));

// the stack taken off a bound model: its meshes' own triangles back, its parts gone
export function takeOff(bound) {
  const g = bound.geometry; if (!g) return;
  for (const [mesh, indices] of g.originals) give(bound, mesh, indices);
  for (const a of g.applied) a.kind.dispose?.(a);
  for (const a of g.applied) for (const p of a.parts) { if (!p.shared) { (p.mesh.material?.albedoTexture ?? p.mesh.material?.diffuseTexture)?.dispose(); p.mesh.material?.dispose(); } p.mesh.dispose(); }
  bound.geometry = null;
}
// a cage as points, from points or as stored (xyz flat)
const pointsOf = (c) => (typeof c[0] === 'number' ? Array.from({ length: c.length / 3 }, (_, i) => [c[3 * i], c[3 * i + 1], c[3 * i + 2]]) : c);
// whether an entry applies: enabled, or fading out from having applied (until it has faded)
const applies = (e, kind, was) => e.enabled !== false || (kind.fades && was?.applied.some((a) => a.name === e.name && a.kind === kind && !a.faded));
function apply(bound, edits, source, was, held, model) {
  const g = { edits, source, held, originals: new Map(), applied: [], uses: usesOf(edits) };
  const live = edits.filter((e) => !held?.has(e) && geometryKinds.has(e.kind) && applies(e, geometryKinds.get(e.kind), was) && (source || !geometryKinds.get(e.kind).cage));
  if (!live.length) return g;
  const cage = source && pointsOf(source), mesh = cage && meshFor(cage), scene = bound.model.meshes[0].getScene(), shared = {};
  let rest = null, place = null;
  for (const e of live) {
    const kind = geometryKinds.get(e.kind), parsed = kind.settings.parse(e.settings ?? {}), settings = kind.resolved?.(parsed) ?? parsed;
    const ctx = { cage, inside: source && cageInside.get(source), mesh, settings, scene, bound, model, edits, shared, name: e.name, enabled: e.enabled !== false, was: was?.applied.find((a) => a.name === e.name && a.kind === kind) ?? null,
      get rest() { return (rest ??= restMeshes(bound)); }, get place() { return (place ??= placer(bound)); }, own: (mesh) => g.originals.get(mesh) ?? ownOf(bound, mesh) };
    geometryIssues.set(toRaw(e), kind.issue?.(ctx) ?? null);
    for (const { mesh, graph } of kind.edit?.(ctx) ?? []) {
      if (!g.originals.has(mesh)) { g.originals.set(mesh, ownOf(bound, mesh)); mesh.setIndices(g.originals.get(mesh)); }
      graph.build();
      const indices = graph.vertexData.indices; graph.dispose();
      if (indices.length !== mesh.getTotalIndices()) mesh.setIndices(indices);
    }
    g.applied.push({ name: e.name, kind, settings, on: ctx.enabled, parts: kind.parts?.(ctx) ?? [], state: ctx.state ?? null, faded: false });
  }
  for (const mesh of g.originals.keys()) give(bound, mesh, Array.from(mesh.getIndices()));
  return g;
}
// the collections its kinds read (a kind's uses), as they are now: a change to one applies it again
const usesOf = (edits) => [...new Set(edits.map((e) => geometryKinds.get(e.kind)?.uses).filter(Boolean))].map((c) => [c, collections()[c]]);
// A bound model's geometry stack (`edits` as stored, `cage` its face cage as stored or as points, in the model's space;
// null for a stack with no kind fitted by it), applied again if the stack or the cage changed (model: the key of the
// model the stack is over, as the Body names it). Stepped by `look` ({ face, shapes, target, dt, clock, skinOf, alpha }:
// body.js), its skin Babylon's where look gives none: a motion step simulates it (simulateGeometry), a frame draws it
// (drawGeometry, simulated first when just applied), or both (stepGeometry). The face to play, as its kinds leave it
function appliedOn(bound, edits, cage, model) {
  const was = bound.geometry, held = holding(edits);
  const fresh = !was || was.edits !== edits || was.source !== cage || was.held?.key !== held?.key || was.stale || was.uses.some(([c, v]) => collections()[c] !== v) || was.applied.some((a) => a.faded);
  if (fresh) { takeOff(bound); bound.geometry = apply(bound, edits, cage, was, held, model); }
  if (bound.geometry.fabrics !== collections().fabrics) fabricsOn(bound.geometry, collections().fabrics);
  return fresh;
}
const asked = (bound, look) => ({ ...look, seen: seen(bound), skinOf: look.skinOf ?? skinOf });
export function stepGeometry(bound, edits, cage, look, model = '') {
  appliedOn(bound, edits, cage, model);
  return stepBody(bound.geometry, asked(bound, look));
}
export function simulateGeometry(bound, edits, cage, look, model = '') {
  appliedOn(bound, edits, cage, model);
  simulateBody(bound.geometry, asked(bound, look));
}
export function drawGeometry(bound, edits, cage, look, model = '') {
  if (appliedOn(bound, edits, cage, model)) return stepBody(bound.geometry, asked(bound, { ...look, dt: 0, alpha: 1 }));
  return drawStack(bound.geometry, look);
}
// each simulated entry's Fabric values, as the project's Fabrics are now (else the built-in it names)
function fabricsOn(g, fabrics) {
  g.fabrics = fabrics;
  for (const a of g.applied) if (a.state && a.settings.fabric) a.state.fabric = fabrics?.[a.settings.fabric] ?? builtIn('fabrics', a.settings.fabric);
}
// whether a bound model is worth simulating: in its camera's view and within FAR of it
const FAR = 40, ROOM = 1.2;
function seen(bound) {
  const mesh = bound.model.meshes.find((m) => m.skeleton), camera = mesh?.getScene().activeCamera; if (!camera) return true;
  // (where the body is: its skeleton's root, as the model's own root stays where it was placed)
  const at = mesh.skeleton.bones[0].getAbsolutePosition(mesh).add(new (B().Vector3)(0, 0.5, 0));
  if (B().Vector3.Distance(at, camera.globalPosition) > FAR) return false;
  return B().Frustum.GetPlanes(mesh.getScene().getTransformMatrix()).every((p) => p.dotCoordinate(at) > -ROOM);
}
// whether a stack needs the face cage: an entry applying of a kind fitted by it
export const needsCage = (edits) => edits.some((e) => e.enabled !== false && geometryKinds.get(e.kind)?.cage);
