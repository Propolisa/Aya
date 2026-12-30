// node exports/scenes/picture.mjs [--shaded] [levels...]: each exported level drawn from one camera, side by side in
// data/exports/scenes/<level>.png. Flat: Babylon (a page of Aya's test server, on the GPU) and Godot draw the GLB with
// each mesh coloured by its tags, the ground green, a tagged solid orange, any other grey, a zone not drawn. --shaded,
// in <level>.shaded.png: the app's own world (viewport/world.js), then Babylon and Godot on the GLB in its look
// (<level>.look.json), with each engine's mean colour difference from the app's over a grid of regions printed as a
// report. The camera is given in the game API's axes and crosses to Godot's through handedness.js.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import sharp from 'sharp';
import { realBrowser, ayaUrl } from '../../scripts/browser.mjs';
import { toEngine } from '../../src/motion/handedness.js';
import { SCENES, exportScene } from './scenes.mjs';
import { GODOT, GODOT_ENV, buildGodot } from '../equivalence/godot.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), OUT = at('../../data/exports/scenes/'), SIZE = [800, 560], FOV = 50, REGIONS = [4, 3];
// each level's camera: from and to, the game API's axes
// (the sun's direction for the flat pictures, the game API's axes)
const SUN = [0.38, -0.77, 0.51];
const CAMERAS = { park: [[-7, 8, -7], [4, 0, 7]], studio: [[7, 9, -5], [-4, 0, 9]], town: [[-30, 30, -30], [0, 0, 5]] };

// Babylon's picture: `draw(arg)` run in a page of Aya's test server with a scene on its canvas (window.scene), then seen from the camera
async function babylon(page, draw, arg, [from, to], file) {
  await page.goto(`${ayaUrl()}/package.json`);
  await page.setViewportSize({ width: SIZE[0], height: SIZE[1] });
  await page.setContent(`<canvas id="c" width="${SIZE[0]}" height="${SIZE[1]}" style="display:block"></canvas>`);
  for (const lib of ['babylonjs/babylon.js', 'babylonjs-loaders/babylonjs.loaders.min.js']) await page.addScriptTag({ url: `/node_modules/${lib}` });
  await page.evaluate(() => { window.scene = new BABYLON.Scene(new BABYLON.Engine(document.getElementById('c'), true, { preserveDrawingBuffer: true })); });
  await page.evaluate(draw, arg);
  await page.evaluate(async ({ from, to, fov }) => {
    const B = BABYLON, camera = new B.UniversalCamera('camera', new B.Vector3(...from), scene);
    camera.setTarget(new B.Vector3(...to)); Object.assign(camera, { fov: (fov * Math.PI) / 180, minZ: 0.1, maxZ: 500 });
    await scene.whenReadyAsync(); for (let i = 0; i < 6; i++) scene.render();
  }, { from, to, fov: FOV });
  await page.locator('#c').screenshot({ path: file });
}

const glbUrl = (name) => `/exports/scenes/${name}.glb`;
const DRAWS = {
  // (each mesh coloured by its tags; a zone is not drawn, as the app lays it)
  flat: async ({ glb, sun }) => {
    const B = BABYLON;
    scene.clearColor = new B.Color4(0.16, 0.16, 0.16, 1);
    (await B.LoadAssetContainerAsync(glb, scene)).addAllToScene();
    const colour = (tags) => (tags.includes('ground') ? [0.36, 0.55, 0.3] : tags.length ? [0.85, 0.55, 0.25] : [0.62, 0.6, 0.56]);
    for (const m of scene.meshes) {
      const tags = m.metadata?.gltf?.extras?.tags ?? [], mat = new B.StandardMaterial(m.name, scene);
      mat.diffuseColor = new B.Color3(...colour(tags)); mat.backFaceCulling = false;
      Object.assign(m, { material: mat, isVisible: !tags.includes('zone') });
    }
    new B.HemisphericLight('sky', new B.Vector3(0, 1, 0), scene).intensity = 0.45;
    new B.DirectionalLight('sun', new B.Vector3(...sun), scene).intensity = 1.1;
  },
  app: async ({ name }) => { (await import('/src/viewport/world.js')).makeWorld(scene, 1, name); },
  shaded: async ({ glb, look }) => {
    (await BABYLON.LoadAssetContainerAsync(glb, scene)).addAllToScene();
    (await import('/src/engines/babylon/look.js')).applyLook(scene, await (await fetch(look)).json());
  },
};

// Godot's picture: harness/picture.tscn in a window far off the screen
function godot(path, [from, to], file, shaded) {
  const v = (p) => toEngine(p).join(',');
  execFileSync(GODOT, ['--path', at('../godot/'), '--resolution', SIZE.join('x'), '--position', '-32000,-32000', 'res://harness/picture.tscn', '--',
    `--glb=${path}`, `--out=${file}`, `--from=${v(from)}`, `--to=${v(to)}`, shaded ? '--shaded' : `--sun=${v(SUN)}`], { env: GODOT_ENV, stdio: 'ignore', timeout: 120000, windowsHide: true });
}

// pictures side by side with their names
async function beside(page, named, file) {
  const src = (f) => `data:image/png;base64,${readFileSync(f).toString('base64')}`;
  await page.setViewportSize({ width: named.length * SIZE[0], height: SIZE[1] + 32 });
  await page.setContent(`<body style="margin:0;background:#222;font:600 18px system-ui;color:#eee"><div id="p" style="display:flex">${named.map(([n, f]) =>
    `<figure style="margin:0"><figcaption style="height:32px;line-height:32px;padding-left:10px">${n}</figcaption><img src="${src(f)}" width="${SIZE[0]}" height="${SIZE[1]}" style="display:block"></figure>`).join('')}</div></body>`);
  await page.locator('#p').screenshot({ path: file });
}

// each picture's mean colour difference from the first's (0-255, all channels) in each region of a REGIONS grid: { mean, worst }
async function differences(files) {
  const [first, ...rest] = await Promise.all(files.map((f) => sharp(f).removeAlpha().resize(...REGIONS, { kernel: 'linear', fastShrinkOnLoad: false }).raw().toBuffer()));
  // (shrunk to the grid first, so each region's mean colour is compared)
  return rest.map((b) => { const d = []; for (let i = 0; i < b.length; i += 3) d.push((Math.abs(b[i] - first[i]) + Math.abs(b[i + 1] - first[i + 1]) + Math.abs(b[i + 2] - first[i + 2])) / 3); return { mean: d.reduce((a, x) => a + x) / d.length, worst: Math.max(...d) }; });
}

const shaded = process.argv.includes('--shaded'), names = process.argv.slice(2).filter((a) => !a.startsWith('--'));
mkdirSync(OUT, { recursive: true });
buildGodot();
const { browser, page } = await realBrowser({ headless: true });
for (const name of names.length ? names : Object.keys(SCENES)) {
  const { path } = await exportScene(name), camera = CAMERAS[name], file = (e) => join(OUT, `${name}.${e}.png`);
  if (!shaded) {
    await babylon(page, DRAWS.flat, { glb: glbUrl(name), sun: SUN }, camera, file('babylon'));
    godot(path, camera, file('godot'), false);
    await beside(page, [['Babylon', file('babylon')], ['Godot', file('godot')]], join(OUT, `${name}.png`));
    console.log(`${name}: ${join(OUT, `${name}.png`)}`);
    continue;
  }
  const files = ['app', 'babylon', 'godot'].map((e) => file(`shaded.${e}`));
  await babylon(page, DRAWS.app, { name }, camera, files[0]);
  await babylon(page, DRAWS.shaded, { glb: glbUrl(name), look: `/exports/scenes/${name}.look.json` }, camera, files[1]);
  godot(path, camera, files[2], true);
  await beside(page, [['App', files[0]], ['Babylon on the GLB', files[1]], ['Godot on the GLB', files[2]]], file('shaded'));
  const [b, g] = await differences(files), f = (d) => `${d.mean.toFixed(1)} (worst region ${d.worst.toFixed(1)})`;
  console.log(`${name}: ${file('shaded')}\n  mean colour difference from the app over ${REGIONS.join('x')} regions: Babylon ${f(b)}, Godot ${f(g)}`);
}
await browser.close();
