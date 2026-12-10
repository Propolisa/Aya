// Head portraits of the characters, for small previews: each model at rest with its arms down, head and shoulders from a
// slight three-quarter view under a soft key light, a little fill and a cold rim from behind, its exposure matched to the
// others', on a transparent background. Writes
// public/models/thumbs/<key>-<size>.png for each size. Usage: node scripts/model-thumbs.mjs [key, key ...]
import { readdirSync, writeFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { realBrowser } from './browser.mjs';
import { boneNamed } from '../src/motion/bones.js';

// (the bones it poses, as Aya names them)
const ROLES = { LeftArm: 'LeftShoulder', RightArm: 'RightShoulder', LeftForeArm: 'LeftElbow', RightForeArm: 'RightElbow', Head: 'Head', Neck: 'Neck' };

const here = path.dirname(fileURLToPath(import.meta.url)), MODELS = path.join(here, '../public/models');
const SIZES = [128, 64], RENDER = 512, ORIGIN = 'http://thumbs.local';
const SCRIPTS = { '/babylon.js': 'node_modules/babylonjs/babylon.js', '/loaders.js': 'node_modules/babylonjs-loaders/babylonjs.loaders.min.js' };
const PAGE = `<canvas id="view" width="${RENDER}" height="${RENDER}"></canvas>${Object.keys(SCRIPTS).map((s) => `<script src="${s}"></script>`).join('')}`;

const only = process.argv.slice(2);
const models = readdirSync(MODELS).filter((f) => f.endsWith('.glb')).map((file) => ({ file, key: file.slice(0, -4).toLowerCase() }))
  .filter(({ key }) => !only.length || only.includes(key));

// (runs in the page: the portrait as PNG data URLs, one per size)
// a model's bones, by name and parent, for its roles to be found on any rig
async function bonesOf(file) {
  const scene = new BABYLON.Scene(window.engine ??= new BABYLON.Engine(document.getElementById('view'), true, { preserveDrawingBuffer: true, premultipliedAlpha: true, alpha: true }));
  const { skeletons } = await BABYLON.SceneLoader.ImportMeshAsync('', '/', file, scene), bones = skeletons[0].bones;
  const out = { names: bones.map((b) => b.name.replace(/^.*:/, '')), parents: bones.map((b) => bones.indexOf(b.getParent())) };
  scene.dispose();
  return out;
}

async function portrait({ file, sizes, roles }) {
  const B = BABYLON, V = B.Vector3, up = V.Up();
  window.engine ??= new B.Engine(document.getElementById('view'), true, { preserveDrawingBuffer: true, premultipliedAlpha: true, alpha: true });
  const scene = new B.Scene(engine);
  scene.clearColor = new B.Color4(0, 0, 0, 0);
  const { meshes, skeletons, animationGroups } = await B.SceneLoader.ImportMeshAsync('', '/', file, scene);
  animationGroups.forEach((g) => g.stop());
  const node = (role) => skeletons[0].bones.find((b) => b.name.replace(/^.*:/, '') === roles[role]).getTransformNode();
  const at = (name) => { const n = node(name); n.computeWorldMatrix(true); return n.getAbsolutePosition().clone(); };
  const flat = (v) => new V(v.x, 0, v.z).normalize();

  const left = flat(at('LeftArm').subtract(at('RightArm'))), front = V.Cross(up, left);
  for (const [side, out] of [['Left', left], ['Right', left.negate()]]) {
    const arm = node(`${side}Arm`), toParent = arm.parent.getWorldMatrix().clone().invert();
    const local = (v) => V.TransformNormal(v, toParent).normalize();
    const turn = B.Quaternion.Identity();
    B.Quaternion.FromUnitVectorsToRef(local(at(`${side}ForeArm`).subtract(at(`${side}Arm`))), local(out.scale(0.3).subtract(up).normalize()), turn);
    arm.rotationQuaternion = turn.multiply(arm.rotationQuaternion ?? B.Quaternion.FromEulerVector(arm.rotation));
  }

  const head = at('Head'), top = new V(head.x, Math.max(...meshes.filter((m) => m.getTotalVertices() > 0).map((m) => (m.refreshBoundingInfo({ applySkeleton: true }), m.getBoundingInfo().boundingBox.maximumWorld.y))), head.z), tall = top.y - head.y, chest = at('Neck').y - tall * 0.8, crown = top.y + tall * 0.4;
  const aim = new V((head.x + top.x) / 2, (chest + crown) / 2, (head.z + top.z) / 2), fov = 0.3;
  const toward = (yaw, pitch) => V.TransformNormal(front, B.Matrix.RotationY(yaw)).scale(Math.cos(pitch)).add(up.scale(Math.sin(pitch)));
  const camera = new B.FreeCamera('camera', aim.add(toward(-0.4, 0.08).scale((crown - chest) / 2 / Math.tan(fov / 2))), scene);
  Object.assign(camera, { fov, minZ: tall * 0.1, maxZ: tall * 100 });
  camera.setTarget(aim);
  const light = (kind, name, from, values) => Object.assign(new B[kind](name, kind === 'HemisphericLight' ? from : from.negate(), scene), values);
  const cold = new B.Color3(0.7, 0.84, 1);
  light('HemisphericLight', 'ambient', up, { intensity: 0.5, groundColor: new B.Color3(0.3, 0.3, 0.35) });
  light('DirectionalLight', 'key', toward(-1.1, 0.7), { intensity: 1.6 });
  light('DirectionalLight', 'fill', toward(0.7, 0.1), { intensity: 0.35 });
  for (const yaw of [2.3, -3.1]) light('DirectionalLight', 'rim', toward(yaw, 0.2), { intensity: 10, diffuse: cold, specular: cold });

  await scene.whenReadyAsync();
  scene.render(); scene.render();
  // (exposure matched: the body's mean brightness brought to LIT, a dark outfit lifted, within MIN to MAX)
  const LIT = 105, MIN = 1, MAX = 3, pixels = await engine.readPixels(0, 0, engine.getRenderWidth(), engine.getRenderHeight());
  let sum = 0, count = 0;
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] > 230) { sum += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]; count++; }
  const exposure = Math.min(MAX, Math.max(MIN, (LIT / (sum / count)) ** 2.2));
  scene.imageProcessingConfiguration.exposure = exposure;
  // (its shaders recompile for an exposure other than 1)
  scene.render(); await scene.whenReadyAsync();
  scene.render(); scene.render();
  let picture = engine.getRenderingCanvas();
  const out = [];
  while (picture.width > sizes.at(-1)) {
    const half = Object.assign(document.createElement('canvas'), { width: picture.width / 2, height: picture.height / 2 }), g = half.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(picture, 0, 0, half.width, half.height);
    picture = half;
    if (sizes.includes(half.width)) out[sizes.indexOf(half.width)] = half.toDataURL('image/png');
  }
  scene.dispose();
  return { pictures: out, exposure };
}

const { browser, page } = await realBrowser({ headless: true, viewport: { width: RENDER, height: RENDER } });
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.route(`${ORIGIN}/**`, (route) => {
  const url = new URL(route.request().url()).pathname;
  if (url === '/') return route.fulfill({ contentType: 'text/html', body: PAGE });
  route.fulfill({ path: SCRIPTS[url] ? path.join(here, '..', SCRIPTS[url]) : path.join(MODELS, path.basename(url)) });
});
await page.goto(`${ORIGIN}/`);
for (const { file, key } of models) {
  const skeleton = await page.evaluate(bonesOf, file);
  const roles = Object.fromEntries(Object.entries(ROLES).map(([role, aya]) => [role, skeleton.names[boneNamed(skeleton, aya)]]));
  const { pictures, exposure } = await page.evaluate(portrait, { file, sizes: SIZES, roles });
  pictures.forEach((data, i) => writeFileSync(path.join(MODELS, 'thumbs', `${key}-${SIZES[i]}.png`), Buffer.from(data.split(',')[1], 'base64')));
  console.log(`${key}: exposure ${exposure.toFixed(2)}`);
}
await browser.close();
