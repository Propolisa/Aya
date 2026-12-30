// The Face editor's stage: an engine and scene of its own holding a copy of a Character's model in rest pose, lit
// and seen by a camera of its own; and, for the result beside it, a second copy (its own geometry, on a layer of its
// own) seen by a second camera that follows the first. The editor's canvas draws it through the engine's views, and a cage is fitted on it,
// so the Character in the 3D Viewport plays on meanwhile. The camera navigates as every 3D view's (navigation-keys.js).
import { fileOf } from '@/models/index.js';

const B = () => globalThis.BABYLON;
const cssColour = (token) => getComputedStyle(document.documentElement).getPropertyValue(token).trim().slice(0, 7);
let stage = null;
// the layer the result's copy is drawn on, which only the result's camera sees
export const RESULT = 0x20000000, EDITOR = 0x10000000;

function makeStage() {
  const work = document.createElement('canvas'); work.width = 512; work.height = 512;
  const engine = new (B().Engine)(work, true, { preserveDrawingBuffer: true, stencil: true, alpha: false }), scene = new (B().Scene)(engine);
  // (opaque, and each view cleared before it is copied: else a view keeps its canvas's last frames)
  scene.clearColor = B().Color4.FromHexString(`${cssColour('--view-bg') || cssColour('--region') || '#303030'}ff`);
  new (B().HemisphericLight)('sky', new (B().Vector3)(0, 1, 0.3), scene).intensity = 0.9;
  new (B().DirectionalLight)('key', new (B().Vector3)(-0.3, -0.4, -1), scene).intensity = 0.7;
  const camera = new (B().ArcRotateCamera)('face cage', Math.PI / 2, Math.PI / 2, 1, B().Vector3.Zero(), scene);
  Object.assign(camera, { minZ: 0.005, maxZ: 20, layerMask: ~RESULT >>> 0, metadata: { nearest: 0.03 } });
  scene.activeCamera = camera;
  const result = new (B().ArcRotateCamera)('face cage result', Math.PI / 2, Math.PI / 2, 1, B().Vector3.Zero(), scene);
  Object.assign(result, { minZ: 0.005, maxZ: 20, layerMask: RESULT });
  scene.onBeforeCameraRenderObservable.add((c) => { if (c === result) { result.target.copyFrom(camera.target); result.upVector = camera.upVector; for (const k of ['alpha', 'beta', 'radius', 'mode', 'orthoTop', 'orthoBottom', 'orthoLeft', 'orthoRight']) result[k] = camera[k]; } });
  // (the model's wireframe is drawn after it, tested against its depth; the cage after both, over them)
  scene.setRenderingAutoClearDepthStencil(1, false);
  engine.runRenderLoop(() => { if (engine.views?.length) scene.render(); });
  return { engine, scene, camera, result, models: new Map(), shown: null, pictured: null, turn: Promise.resolve(), view: null, resultView: null };
}
export const cageStage = () => (stage ??= makeStage());

// A Character's drawn model copied onto the stage, alone in view, bound as the face rig needs it: { model: { meshes }, nodeOf }
// (each canonical bone's node by the Character's own binding, found here by its name)
export function stageModel(p) {
  const s = cageStage(); s.shown = p.block.drawn?.model;
  return loadModel(p).then((bound) => { onlyInView(); return bound; });
}
// What `take` makes of the Character's model, alone on the stage until it is done: one at a time, the editor's model
// back after
export function pictured(p, take) {
  const s = cageStage(), turn = s.turn.then(async () => {
    const bound = await loadModel(p);
    s.pictured = p.block.drawn?.model; onlyInView();
    // (in a task of its own: a picture taken while the scene renders a frame comes out empty)
    try { await new Promise((next) => setTimeout(next)); return await take(bound, s.scene); } finally { s.pictured = null; onlyInView(); }
  });
  s.turn = turn.catch(() => {});
  return turn;
}
function onlyInView() {
  const s = cageStage();
  for (const [k, model] of s.models) model.then((b) => { for (const copy of [b, b.result]) copy?.model.meshes[0].setEnabled(k === (s.pictured ?? s.shown)); }, () => {});
}
function loadModel(p) {
  const s = cageStage(), key = p.block.drawn?.model;
  if (!s.models.has(key)) s.models.set(key, B().LoadAssetContainerAsync(fileOf(key), s.scene, { pluginExtension: '.glb' }).then((loaded) => {
    loaded.addAllToScene(); loaded.meshes[0].setEnabled(false);
    loaded.animationGroups.forEach((g) => g.stop());
    // (a skinned mesh's bounds are its unskinned geometry's, so it is always drawn rather than culled by them)
    loaded.meshes.forEach((m) => { m.alwaysSelectAsActiveMesh = true; });
    const named = new Map(loaded.transformNodes.map((n) => [n.name, n]));
    return { loaded, model: { meshes: loaded.meshes }, wire: wireOf(loaded.meshes, s.scene), nodeOf: (name) => named.get(p.bound?.nodeOf(name)?.name) ?? null };
  }));
  return s.models.get(key);
}

// The model's meshes again as a wireframe in the theme's mesh wire colour, sharing their geometry (so a face played on
// them plays on it), hidden until shown; out of the fitting camera's picture, as the cage is
function wireOf(meshes, scene) {
  const m = new (B().StandardMaterial)('face cage wire', scene);
  Object.assign(m, { wireframe: true, disableLighting: true, emissiveColor: B().Color3.FromHexString(cssColour('--mesh-wire')), alpha: 0.7 });
  return meshes.filter((mesh) => mesh.getTotalVertices?.() > 0).map((mesh) => {
    const copy = mesh.clone(`${mesh.name} wire`, mesh.parent, true);
    Object.assign(copy, { material: m, renderingGroupId: 1, isPickable: false, alwaysSelectAsActiveMesh: true, layerMask: 0x10000000 });
    copy.setEnabled(false);
    return copy;
  });
}

// The model copied again for the result, playing a face on its own geometry: { model: { meshes }, nodeOf }, as stageModel's
export async function resultModel(bound) {
  if (bound.result) return bound.result;
  const made = bound.loaded.instantiateModelsToScene((name) => name, false, { doNotInstantiate: true }), root = made.rootNodes[0];
  made.animationGroups.forEach((g) => g.stop());
  const meshes = [root, ...root.getChildMeshes(false)], named = new Map(root.getChildTransformNodes(false).map((n) => [n.name, n]));
  for (const m of meshes) { m.makeGeometryUnique?.(); Object.assign(m, { layerMask: RESULT, alwaysSelectAsActiveMesh: true }); }
  return (bound.result = { model: { meshes }, nodeOf: (name) => named.get(bound.nodeOf(name)?.name) ?? null });
}
// the result's canvas drawn by its camera; null to let it go
export function showResultOn(canvas) {
  const s = cageStage();
  if (s.resultView) s.engine.unRegisterView(s.resultView);
  s.resultView = canvas;
  if (canvas) s.engine.registerView(canvas, s.result, true);
}

// The editor's canvas drawn by the stage's camera and sizing its navigation; null to let it go
export function showOn(canvas) {
  const s = cageStage();
  if (s.view) s.engine.unRegisterView(s.view);
  s.view = canvas;
  if (!canvas) return;
  s.engine.registerView(canvas, s.camera, true);
  s.engine.inputElement = canvas;
}
