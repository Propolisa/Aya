// The Babylon.js game a Ready to play export writes: a Vite project that plays the first Character on a lit ground with
// the keyboard and mouse or a pad, posed on its model and followed by its camera, as exports/showcase/babylon.js draws it.

// its files by path below the game's project, for the export's Characters by id: it plays the first, drawn as the glTF
// named `model` beside its package
export function babylonGame(s, project, [id], model) {
  const served = `${s.packages}/${id}/`.replace(/^public\//, '');
  return {
    'package.json': `${JSON.stringify({ name: project.toLowerCase().replace(/[^a-z0-9-]+/g, '-'), private: true, type: 'module',
      scripts: { dev: 'vite', build: 'vite build' }, dependencies: { babylonjs: '^8.32.0', 'babylonjs-loaders': '^8.32.0' }, devDependencies: { vite: '^8.3.8' } }, null, 2)}\n`,
    'index.html': html(id),
    'main.js': main(s, served, model),
  };
}

const html = (id) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${id}</title>
  <style>
    html, body { margin: 0; height: 100%; overflow: hidden; background: #8cadcc; }
    #game { display: block; width: 100%; height: 100%; outline: none; touch-action: none; }
    #controls { position: fixed; left: 12px; bottom: 12px; padding: 8px 12px; border-radius: 6px; background: #000a; color: #fff;
      font: 12px/1.5 system-ui, sans-serif; pointer-events: none; }
    #clips { position: fixed; right: 12px; top: 12px; display: flex; flex-direction: column; gap: 4px; max-height: 80vh; overflow: auto; }
    #clips button { padding: 4px 10px; border: 0; border-radius: 6px; background: #000a; color: #fff; font: 12px/1.5 system-ui, sans-serif; cursor: pointer; }
    #controls b { display: inline-block; min-width: 5em; margin-right: 8px; color: #fd6; font-weight: 600; }
  </style>
</head>
<body>
  <canvas id="game"></canvas>
  <div id="clips"></div>
  <div id="controls"></div>
  <script type="module" src="./main.js"></script>
</body>
</html>
`;

const main = (s, served, model) => `// A Babylon.js game made by Aya's export, playing ${served} with the keyboard and mouse or a pad. Aya writes this file
// again on each Ready to play export: copy it to make the game your own.
import * as BABYLON from 'babylonjs';
import 'babylonjs-loaders';
import { GameCharacter, babylonBody, babylonFace, babylonWorld, browserDevices, createPlayer, drawProps, frameTime, modelSkeleton, morphsOf, piecesOf, propFile } from './${s.code}/aya-runtime.js';

// (Aya's runtime reads Babylon as a global)
globalThis.BABYLON = BABYLON;
const PACKAGE = new URL('${served}', document.baseURI).href;
// (drawn as the export's Backend says, or a page's ?backend=webgl2|webgpu|auto when testing: WebGPU where the browser
// has it, else WebGL 2)
const BACKEND = new URLSearchParams(location.search).get('backend') ?? '${s.backend}';
async function engineOn(canvas) {
  const gpu = BACKEND !== 'webgl2' && (await BABYLON.WebGPUEngine.IsSupportedAsync);
  if (BACKEND === 'webgpu' && !gpu) console.warn('WebGPU is not available here: drawing with WebGL 2');
  if (!gpu) return new BABYLON.Engine(canvas, true);
  const engine = new BABYLON.WebGPUEngine(canvas);
  await engine.initAsync();
  return engine;
}
const canvas = document.getElementById('game'), engine = await engineOn(canvas), scene = new BABYLON.Scene(engine);
scene.clearColor = new BABYLON.Color4(0.55, 0.68, 0.8, 1);
new BABYLON.HemisphericLight('sky', new BABYLON.Vector3(0.3, 1, 0.2), scene).intensity = 0.6;
// (the sun's shadows cover 30 m around the view, moved with it)
const sun = Object.assign(new BABYLON.DirectionalLight('sun', new BABYLON.Vector3(-0.4, -1, 0.5), scene), { autoUpdateExtends: false, shadowFrustumSize: 30 });
const shadows = new BABYLON.ShadowGenerator(2048, sun);
shadows.useBlurExponentialShadowMap = true;

// the level: a ground and a staircase of blocks, 0.4 m to 2 m, tagged for the Character's World
function block(name, [width, height, depth], at, color, tags) {
  const mesh = BABYLON.MeshBuilder.CreateBox(name, { width, height, depth }, scene);
  mesh.position.set(...at);
  mesh.material = Object.assign(new BABYLON.StandardMaterial(name, scene), { diffuseColor: new BABYLON.Color3(...color), specularColor: BABYLON.Color3.Black() });
  mesh.metadata = { tags };
  mesh.receiveShadows = true;
  return mesh;
}
block('ground', [200, 1, 200], [0, -0.5, 0], [0.36, 0.45, 0.32], ['ground']);
for (let i = 0; i < 5; i++) shadows.addShadowCaster(block(\`block \${i}\`, [1.4, 0.4 * (i + 1), 3], [-(6 + i * 1.4), 0.2 * (i + 1), 4], [0.72, 0.7, 0.66], []));
const world = babylonWorld(scene);

// the Character from its package, drawn as its model, its bones posed each frame by the Player
const character = await GameCharacter.load(PACKAGE);
character.prepare();
const loaded = await BABYLON.LoadAssetContainerAsync(\`\${PACKAGE}${model}\`, scene);
loaded.addAllToScene();
loaded.animationGroups.forEach((g) => g.stop());
loaded.meshes.forEach((m) => { m.isPickable = false; m.alwaysSelectAsActiveMesh = true; shadows.addShadowCaster(m); });
const rig = character.pkg.data.skeleton ?? modelSkeleton(loaded), player = createPlayer(character, { rig });
// (the model's mesh pieces, which its nodes read, hide and lay as props; its Body's cloth, braids and Wearables, on this
// engine's GPU where it has one)
const pieces = piecesOf(loaded.meshes, rig), props = {};
character.dress(pieces.list);
const byName = new Map(loaded.skeletons[0].bones.map((b) => [b.name, b.getTransformNode()]));
const face = await babylonFace(character, { model: { meshes: loaded.meshes }, nodeOf: (part) => byName.get(player.bone(part)) ?? null, pieces, morphs: morphsOf(loaded.meshes) });
const body = babylonBody(character, loaded, scene, pieces.rebase);
while (body.build());
const bones = player.names.map((n) => byName.get(n) ?? null), hips = byName.get(player.hips);
bones.forEach((n) => { if (n) n.rotationQuaternion ??= BABYLON.Quaternion.FromEulerVector(n.rotation); });
player.placed.forEach((name, i) => byName.get(name)?.position.copyFromFloats(...player.places.subarray(3 * i, 3 * i + 3)));
const camera = new BABYLON.UniversalCamera('camera', BABYLON.Vector3.Zero(), scene);
Object.assign(camera, { minZ: 0.05, maxZ: 1000 });
scene.activeCamera = camera;

// the controls hint: each Input Action and its keys, from the package's Input Maps
const rows = player.controls('keyboard').groups.flatMap((g) => g.rows).filter((r) => r.bindings.keyboard?.length);
document.getElementById('controls').append(...rows.map((r) => {
  const line = document.createElement('div'), keys = document.createElement('b');
  keys.textContent = r.bindings.keyboard.map((b) => b.names.join(' ')).join(', ');
  line.append(keys, r.label);
  return line;
}), 'Click to turn the view with the mouse. Esc lets go.');

// the Clips it plays by name over what it does: character.playClip('wave')
document.getElementById('clips').append(...character.clips.map(({ name }) => {
  const button = document.createElement('button');
  button.textContent = name;
  button.onclick = () => character.playClip(name);
  return button;
}));

const devices = browserDevices(canvas);
engine.runRenderLoop(() => {
  const dt = frameTime(scene), out = player.step(dt, devices.read(), world);
  bones.forEach((n, i) => n?.rotationQuaternion.set(out.local[4 * i], out.local[4 * i + 1], out.local[4 * i + 2], out.local[4 * i + 3]));
  hips?.position.set(...out.hips);
  pieces.hide(out.frame.hidden ?? []);
  drawProps(props, scene, out.frame.props, { ...out.bones, pieces, file: (asset) => PACKAGE + propFile(asset) });
  face.step(out.frame);
  body.step(dt);
  camera.position.set(...out.eye);
  camera.upVector.set(...out.up);
  camera.setTarget(new BABYLON.Vector3(...out.target));
  camera.fov = out.fov;
  sun.position.set(out.target[0] + 16, 40, out.target[2] - 20);
  scene.render();
});
addEventListener('resize', () => engine.resize());
`;
