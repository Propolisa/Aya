// The pose sheets, drawn in a page of Aya's dev server (pose-sheet.html, run by pose-sheet.mjs): a Character's model
// posed by frames played in Node, its props drawn and its skeleton in lines over it, shot from `around` degrees to the
// right of the view's direction, level with a bone.
import { useBabylon, bindSkeleton, applyPose } from '../src/engines/babylon/index.js';
import { loadModel } from '../src/motion/model.js';
import { worldPose } from '../src/motion/runtimes/pipeline.js';
import { drawProps } from '../src/playground/props.js';
import { MODELS } from '../src/models/index.js';
import { motionSkeleton } from '../src/motion/skeleton.js';

const B = await useBabylon(); await import('babylonjs-loaders');
const CELL = 480;
const canvas = Object.assign(document.createElement('canvas'), { width: CELL, height: CELL });
const engine = new B.Engine(canvas, true, { preserveDrawingBuffer: true }), scene = new B.Scene(engine);
scene.clearColor = new B.Color4(0.22, 0.22, 0.23, 1);
new B.HemisphericLight('sky', new B.Vector3(0.3, 1, -0.4), scene).intensity = 1.1;
const ground = B.MeshBuilder.CreateGround('ground', { width: 40, height: 40 }, scene);
ground.material = Object.assign(new B.StandardMaterial('floor', scene), { diffuseColor: new B.Color3(0.32, 0.33, 0.35), specularColor: B.Color3.Black() });
const camera = new B.ArcRotateCamera('camera', 0, Math.PI / 2, 2.5, B.Vector3.Zero(), scene); camera.fov = 0.6; camera.minZ = 0.05;
let model = loadModel(new Uint8Array(await (await fetch('/api/model/default')).arrayBuffer())), { names, parents } = model.skeleton;
const file = MODELS[new URLSearchParams(location.search).get('model') ?? 'akai'].file;
const loaded = await B.SceneLoader.ImportMeshAsync('', '', new Uint8Array(await (await fetch(`/models/${file}`)).arrayBuffer()), scene, null, '.glb');
let bound = bindSkeleton(loaded, model.skeleton);
const segments = (joints) => parents.flatMap((p, j) => (p < 0 ? [] : [[B.Vector3.FromArray(joints[p]), B.Vector3.FromArray(joints[j])]]));
const skeletonLines = () => Object.assign(B.MeshBuilder.CreateLineSystem('skeleton', { lines: segments(names.map(() => [0, 0, 0])), updatable: true }, scene), { color: B.Color3.FromHexString('#40d0ff'), renderingGroupId: 1 });
let lines = skeletonLines();
const holder = {};
await scene.whenReadyAsync();

async function shot({ pose, at, heading, props, contacts, hands, look, around, focus, distance, ahead: lead = 0.35, placed }) {
  const posed = new Float32Array(pose), bones = worldPose(model.skeleton, posed, at, heading);
  let out = null;
  for (let k = 0; k < 4; k++) out = applyPose(bound, posed, at, heading, 0, contacts, hands);
  const joints = bound.jointsOf(out, bones.joints);
  drawProps(holder, scene, props, { names, rotations: bones.rotations, joints });
  // (the skeleton as the Character placed it, when given: its legs and hands where its layers set them)
  lines = B.MeshBuilder.CreateLineSystem('skeleton', { lines: segments(placed ?? bones.joints), instance: lines });
  // (the view's way and its right, level; all in the engine's axes, +x right)
  const l = Math.hypot(look[0], look[2]), ahead = [look[0] / l, 0, look[2] / l], right = [ahead[2], 0, -ahead[0]], a = around * Math.PI / 180;
  const from = B.Vector3.FromArray([0, 1, 2].map((k) => Math.cos(a) * ahead[k] + Math.sin(a) * right[k]));
  const centre = B.Vector3.FromArray(joints[names.indexOf(focus)]).add(B.Vector3.FromArray(ahead).scale(lead));
  camera.setTarget(centre); camera.setPosition(centre.add(from.scale(distance)));
  // (a mesh made for this shot, a prop or the skeleton's lines, drawn once its shaders are ready)
  await scene.whenReadyAsync();
  scene.render();
  return canvas.toDataURL('image/png');
}
// poses on a Character's own Skeleton (a block), as a pipeline its nodes animate plays them
window.poseOn = (block) => { model = { skeleton: motionSkeleton(block) }; ({ names, parents } = model.skeleton); bound = bindSkeleton(loaded, model.skeleton); lines.dispose(); lines = skeletonLines(); };
// a level's boxes (exports/equivalence/level.js), drawn round the poses
window.poseLevel = (boxes) => {
  const stone = Object.assign(new B.StandardMaterial('box', scene), { diffuseColor: new B.Color3(0.45, 0.47, 0.52), specularColor: B.Color3.Black() });
  for (const { name, x, z, width, depth, height, yaw = 0 } of boxes) Object.assign(B.MeshBuilder.CreateBox(name, { width, height, depth }, scene), { material: stone, position: new B.Vector3(x, height / 2, z), rotation: new B.Vector3(0, yaw, 0) });
};
window.poseShots = async (frames) => { const out = []; for (const f of frames) out.push({ label: f.label, src: await shot(f) }); return out; };
window.poseGrid = (shots, columns, title) => {
  document.getElementById('out').innerHTML = `<h1>${title}</h1><div class="grid" style="grid-template-columns: repeat(${columns}, 300px)">${shots.map((s) => `<div><img src="${s.src}"><div class="label">${s.label}</div></div>`).join('')}</div>`;
};
window.poseReady = true;
