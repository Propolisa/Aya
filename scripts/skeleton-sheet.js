// The Skeleton pictures, drawn in a page of Aya's dev server (skeleton-sheet.html, run by skeleton-pictures.mjs): each
// Mixamo character bound by its detected Skeleton and posed by the canonical motion on the same tapes, a cell each, the
// canonical skeleton drawn over it in lines; and a table of the measured numbers.
import { useBabylon, bindSkeleton, applyPose } from '../src/engines/babylon/index.js';
import { loadModel } from '../src/motion/model.js';
import { createCharacter } from '../src/motion/runtime.js';
import { worldPose } from '../src/motion/runtimes/pipeline.js';
import { TAPES } from '../src/motion/tapes.js';
import { rigFromGltf, detectSkeleton } from '../src/motion/skeleton.js';

const B = await useBabylon(); await import('babylonjs-loaders');
const CELL = [300, 330], css = getComputedStyle(document.documentElement), colour = (v, f) => css.getPropertyValue(v).trim() || f;
const canvas = Object.assign(document.createElement('canvas'), { width: CELL[0], height: CELL[1] });
const engine = new B.Engine(canvas, true, { preserveDrawingBuffer: true }), scene = new B.Scene(engine);
scene.clearColor = B.Color4.FromHexString(`${colour('--view-back', '#393939').slice(0, 7)}ff`);
new B.HemisphericLight('sky', new B.Vector3(0.3, 1, -0.4), scene).intensity = 1.1;
const ground = B.MeshBuilder.CreateGround('ground', { width: 40, height: 40 }, scene);
ground.material = Object.assign(new B.StandardMaterial('floor', scene), { diffuseColor: new B.Color3(0.32, 0.33, 0.35), specularColor: B.Color3.Black() });
const camera = new B.ArcRotateCamera('camera', 0, 1.3, 3.4, B.Vector3.Zero(), scene); camera.fov = 0.55;
const segments = ({ parents }, joints) => parents.flatMap((p, j) => (p < 0 ? [] : [[B.Vector3.FromArray(joints[p]), B.Vector3.FromArray(joints[j])]]));
const hex = (v, fallback) => B.Color3.FromHexString(/^#[0-9a-f]{6}/i.test(colour(v, '')) ? colour(v, '').slice(0, 7) : fallback), LINES = hex('--select', '#ffa040');

// a tape played on the canonical skeleton up to `until` s: every frame's world pose, contacts and ground
async function played(model, tape, until) {
  const character = createCharacter(model, { layers: (tape.layers ?? []).map((l) => ({ enabled: true, weight: 1, ...l })) }), frames = [];
  for (let t = 0; t < until; t += 1 / 60) {
    const frame = character.update(1 / 60, { intent: tape.intent(t), world: tape.world }), state = character.inspect();
    frames.push({ pose: frame.pose, at: state.position, heading: frame.root.heading, contacts: frame.contacts ?? {}, aims: state.marks.filter((m) => m.kind === 'target').map((m) => m.at) });
  }
  return frames;
}

// one cell: the character posed at the last frame (the frames before played through its binding, whose feet hold),
// the canonical skeleton's lines and the reach aims over it
function cell(model, bound, frames, ledge) {
  bound.binding.reset();
  let out = null;
  for (const f of frames) out = applyPose(bound, f.pose, f.at, f.heading, (x, z) => ledge(x, z), f.contacts);
  const last = frames.at(-1), { joints } = worldPose(model.skeleton, last.pose, last.at, last.heading);
  overlay.lines = B.MeshBuilder.CreateLineSystem('canonical', { lines: segments(model.skeleton, joints), instance: overlay.lines });
  overlay.aim.isVisible = last.aims.length > 0; if (last.aims.length) overlay.aim.position = B.Vector3.FromArray(last.aims[0]);
  camera.setTarget(new B.Vector3(out.hips[0], out.hips[1] - 0.1, out.hips[2])); Object.assign(camera, { alpha: Math.PI / 2 - last.heading - 1.1, beta: 1.3, radius: 3.4 });
  scene.render();
  return canvas.toDataURL('image/png');
}

const overlay = {};
// the contact sheet: a row per tape, a column per character
export async function sheet({ characters, tapes }) {
  const model = loadModel(new Uint8Array(await (await fetch('/api/model/first-cut')).arrayBuffer()));
  const loaded = [];
  for (const c of characters) {
    const bytes = new Uint8Array(await (await fetch(`/models/${c.file}`)).arrayBuffer());
    const mesh = await B.SceneLoader.ImportMeshAsync('', '', bytes, scene, null, '.glb');
    loaded.push({ ...c, bound: bindSkeleton(mesh, model.skeleton, 0x0fffffff, null, detectSkeleton(rigFromGltf(bytes), c.key)) });
  }
  // (the canonical skeleton's lines and the reach aim, made once so they are ready when drawn)
  overlay.lines = Object.assign(B.MeshBuilder.CreateLineSystem('canonical', { lines: segments(model.skeleton, model.skeleton.rest.map(() => [0, 0, 0])), updatable: true }, scene), { color: LINES, renderingGroupId: 1 });
  overlay.aim = Object.assign(B.MeshBuilder.CreateSphere('aim', { diameter: 0.07 }, scene), { renderingGroupId: 1 });
  await scene.whenReadyAsync();
  const shots = [];
  for (const { id, label, until } of tapes) {
    const tape = TAPES[id], frames = await played(model, tape, until);
    const box = id === 'mantle' && Object.assign(B.MeshBuilder.CreateBox('ledge', { width: 3, height: 1, depth: 8 }, scene), { position: new B.Vector3(frames.at(-1).at[0], 0.5, 7.6), material: ground.material });
    const row = [];
    for (const c of loaded) {
      loaded.forEach((o) => o.bound.model.show(o === c));
      row.push(cell(model, c.bound, frames, tape.world.ground));
    }
    box && box.dispose();
    shots.push({ label, row });
  }
  return shots;
}
window.skeletonSheet = sheet;
window.skeletonSheetReady = true;
