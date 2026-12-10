// Characters playing generated motions, for the motions gallery: one engine and scene for every view (a card's canvas
// or the enlarged view's), each character's file loaded once and copied per view (model.js rigModel), each view its
// own place on the ground SPACING m from the others and its own camera, drawn into its canvas by the engine's views.
// A motion comes as the game skeleton's world poses (the page converts each clip as training reads it), in the canonical
// axes, taken into the engine's (handedness.js).
import { targetSkeleton } from '../corpus/retarget.js';
import { MODELS, rigModel } from './pose-model.js';
import { theme } from './theme.js';
import { toEngine, turnToEngine } from '../motion/handedness.js';
import { context2d } from '@/ui/canvas.js';

const SPACING = 200, REACH = 40; // (m between views' places; m a view's camera sees, so it never sees another's)
let stage = null;
function makeStage() {
  const work = document.createElement('canvas'); work.width = 640; work.height = 480;
  const engine = new BABYLON.Engine(work, true, { preserveDrawingBuffer: true }), scene = new BABYLON.Scene(engine);
  // (opaque: each view is copied over its canvas's last frame, so any transparency leaves trails)
  scene.clearColor = BABYLON.Color4.FromHexString(theme.card + 'ff');
  new BABYLON.HemisphericLight('sky', new BABYLON.Vector3(0, 1, 0), scene).intensity = 0.8;
  new BABYLON.DirectionalLight('sun', new BABYLON.Vector3(-0.4, -1, 0.5), scene).intensity = 0.6;
  // (the ground: lines every 10 cm faint, 50 cm and 1 m stronger, each out to its own reach so the fine ones never crowd
  // into a band in the distance; one grid, an instance of it at each view's place)
  const ink = (a) => new BABYLON.Color4(0.35, 0.35, 0.33, a), lines = [], colors = [];
  for (const [step, alpha, R] of [[0.1, 0.15, 3], [0.5, 0.35, 8], [1, 0.6, 20]]) for (let v = -R; v <= R + 1e-6; v += step) {
    lines.push([new BABYLON.Vector3(v, 0, -R), new BABYLON.Vector3(v, 0, R)], [new BABYLON.Vector3(-R, 0, v), new BABYLON.Vector3(R, 0, v)]); colors.push([ink(alpha), ink(alpha)], [ink(alpha), ink(alpha)]);
  }
  const grid = BABYLON.MeshBuilder.CreateLineSystem('grid', { lines, colors, useVertexAlpha: true }, scene); grid.isVisible = false;
  scene.activeCamera = new BABYLON.FreeCamera('idle', BABYLON.Vector3.Zero(), scene);
  engine.runRenderLoop(() => { if (engine.views?.length) scene.render(); });
  return { engine, scene, grid, containers: {}, skeleton: targetSkeleton(), places: [] };
}

// a view drawn into `canvas`: show(poses, each { at, rot } of the game skeleton per frame; character key of model.js
// MODELS), frame(a frame index), dispose()
export function characterView(canvas) {
  stage ??= makeStage();
  const { engine, scene } = stage, free = stage.places.indexOf(null), place = free >= 0 ? free : stage.places.length; stage.places[place] = true;
  const origin = [place * SPACING, 0, 0], grid = stage.grid.createInstance('grid'); grid.position.x = origin[0];
  const camera = new BABYLON.ArcRotateCamera('camera', -Math.PI / 2 + 0.6, 1.2, 4, new BABYLON.Vector3(origin[0], 0.9, 0), scene); camera.maxZ = REACH; camera.lowerRadiusLimit = 1.5;
  context2d(canvas);
  engine.registerView(canvas, camera);
  let model = null, key = null, frames = [], gone = false;
  return {
    async show(poses, character) {
      const data = await stage.skeleton, skeleton = { ...data, offsets: data.offsets.map(toEngine) };
      frames = poses.map(({ at, rot }) => ({ at: at.map(toEngine).map(([x, y, z]) => [x + origin[0], y, z]), rot: rot.map(([w, x, y, z]) => [w, ...turnToEngine([x, y, z, w]).slice(0, 3)]) }));
      if (key === character) return; key = character;
      const container = await (stage.containers[character] ??= BABYLON.SceneLoader.LoadAssetContainerAsync('models/', MODELS[character].file, scene));
      const copy = container.instantiateModelsToScene((name) => `view${place}:${name}`, false, { doNotInstantiate: true }), root = copy.rootNodes[0]; // (named apart: copies named alike have their bones linked to another copy's nodes)
      const next = rigModel({ meshes: [root, ...root.getChildMeshes(false)], skeletons: copy.skeletons, animationGroups: copy.animationGroups }, skeleton, camera.layerMask, null);
      if (gone) { next.meshes[0].dispose(); return; }
      model?.meshes[0].dispose(); model = next; // (the old one kept posed until the new one is in)
    },
    frame(t) {
      const f = frames[Math.max(0, Math.min(frames.length - 1, Math.round(t)))]; if (!f || !model) return;
      model.pose(f.at, f.rot, 0); camera.target.set(f.at[0][0], 0.9, f.at[0][2]);
    },
    // (the camera turned by dragging the canvas, in the enlarged view; turned by `turn` radians in the others)
    control: (on) => (on ? camera.attachControl(canvas, true) : camera.detachControl()),
    turn: (by) => { camera.alpha -= by; },
    dispose() { gone = true; engine.unRegisterView(canvas); camera.dispose(); grid.dispose(); model?.meshes[0].dispose(); stage.places[place] = null; },
  };
}
