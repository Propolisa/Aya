// node exports/showcase/showcase.mjs [package:scenario...] [--engines=babylon,godot,unity]: a scenario played by each
// engine's runtime on its World and drawn by the engine, from the runtime's follow camera, on the scenario's exported
// level in its look, the demo model posed (Akai). Each engine's frames and digests go to
// data/exports/showcase/<scenario>/<engine>/, its digests compared with Node's on the reference World, and side by side, every other frame, as data/exports/showcase/<scenario>.gif. With no runs named, Default on the town
// (town-yard) and Action Pack on the park (park-actions).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, relative } from 'node:path';
import sharp from 'sharp';
import { installHost } from '../runtime/host.js';
import { GameCharacter, readPackage } from '../../src/motion/game/character.js';
import { play, ready } from '../equivalence/scenario.js';
import { referenceOf } from '../equivalence/reference.mjs';
import { compare } from '../equivalence/compare.js';
import { realBrowser, ayaUrl } from '../../scripts/browser.mjs';
import { filesOf } from './files.mjs';
import { SCENARIOS } from '../equivalence/scenarios.js';
import { GODOT, GODOT_ENV, buildGodot } from '../equivalence/godot.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), ROOT = at('../../'), OUT = join(ROOT, 'data/exports/showcase/');
// (each engine's picture, px; the GIF's frames a second, of the scenario's 30)
const SIZE = [448, 280], FPS = 15, LABEL = 30;
const NAMES = { babylon: 'Babylon', godot: 'Godot', unity: 'Unity' };

const RECORDERS = {
  // a page of Aya's test server drawing it (showcase/babylon.js), each frame's canvas saved
  async babylon(files, name, out) {
    const url = (p) => `/${relative(ROOT, p).replaceAll('\\', '/')}`, { browser, page } = await realBrowser({ headless: true });
    await page.goto(`${ayaUrl()}/package.json`);
    await page.setContent(`<canvas id="c" width="${SIZE[0]}" height="${SIZE[1]}"></canvas>`);
    for (const lib of ['babylonjs/babylon.js', 'babylonjs-loaders/babylonjs.loaders.min.js']) await page.addScriptTag({ url: `/node_modules/${lib}` });
    const given = { level: url(files.level), look: url(files.look), model: url(files.model), rig: files.rig && url(files.rig), pkg: `${ayaUrl()}${url(files.pkg)}/`, scenario: name };
    const frames = await page.evaluate(async (g) => { window.run = await (await import('/exports/showcase/babylon.js')).start(document.getElementById('c'), g); return run.frames; }, given);
    for (let i = 0; i < frames; i++) writeFileSync(join(out, `${String(i).padStart(4, '0')}.png`), Buffer.from((await page.evaluate(() => run.step())).split(',')[1], 'base64'));
    writeFileSync(join(out, 'digests.json'), JSON.stringify(await page.evaluate(() => run.digests())));
    await browser.close();
  },
  // Godot's harness/record.tscn, in a window far off the screen
  godot(files, name, out) {
    buildGodot();
    execFileSync(GODOT, ['--path', at('../godot/'), '--fixed-fps', '30', '--resolution', SIZE.join('x'), '--position', '-32000,-32000', 'res://harness/record.tscn', '--',
      `--glb=${files.level}`, `--model=${files.model}`, ...(files.rig ? [`--rig=${files.rig}`] : []), `--package=${files.pkg}`, `--scenario=${name}`, `--out=${out}`], { env: GODOT_ENV, stdio: 'ignore', timeout: 600000, windowsHide: true });
  },
  // (Unity's player, exports/unity, loaded only when asked for)
  unity: async (files, name, out) => (await import('../unity/record.mjs')).recordUnity(files, name, out, SIZE),
};

// the engines' frames side by side under their names, every other frame, as an animated GIF
async function joined(engines, dirs, file) {
  const label = Buffer.from(`<svg width="${SIZE[0] * engines.length}" height="${LABEL}"><rect width="100%" height="100%" fill="#1d1d1f"/>${engines.map((e, k) =>
    `<text x="${k * SIZE[0] + 10}" y="21" font-family="Segoe UI, sans-serif" font-size="17" font-weight="600" fill="#eee">${NAMES[e]}</text>`).join('')}</svg>`);
  const count = Math.min(...dirs.map((d) => pictures(d).length)), step = 30 / FPS, frames = [];
  for (let i = 0; i < count; i += step) {
    const name = `${String(i).padStart(4, '0')}.png`;
    frames.push(await sharp({ create: { width: SIZE[0] * engines.length, height: SIZE[1] + LABEL, channels: 3, background: '#1d1d1f' } })
      .composite([{ input: label, top: 0, left: 0 }, ...dirs.map((d, k) => ({ input: join(d, name), top: LABEL, left: k * SIZE[0] }))]).png().toBuffer());
  }
  // (a GIF times frames in hundredths: 70, 70 and 60 ms keep 15 a second)
  const delay = frames.map((_, i) => Math.round((1000 * (i + 1)) / FPS / 10) * 10 - Math.round((1000 * i) / FPS / 10) * 10);
  await sharp(frames, { join: { animated: true } }).gif({ delay, loop: 0, effort: 10 }).toFile(file);
}

// an engine's pictures in a run's folder
const pictures = (dir) => readdirSync(dir).filter((f) => f.endsWith('.png'));

// how an engine's run compares with Node's on the reference World
function parity(reference, dir) {
  const run = JSON.parse(readFileSync(join(dir, 'digests.json'), 'utf8')), r = compare(reference, run);
  return `${r.equivalent ? 'equivalent' : `DIFFERS from frame ${Math.min(...Object.values(r.first).filter((f) => f >= 0))}`} to Node, most root ${r.most.root.toExponential(1)} m, pose ${r.most.pose.toExponential(1)}; wrists drawn within ${(1000 * run.wrists).toFixed(2)} mm of where it reckons them`;
}

installHost((path) => { try { return new Uint8Array(readFileSync(path.startsWith('file:') ? fileURLToPath(path) : path)); } catch { return null; } });
// (--model=adam: drawn as; --shoulders=0.88: with a Shoulder Breadth of its rig's own)
const given = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const engines = (process.argv.find((a) => a.startsWith('--engines='))?.slice(10) ?? 'babylon,godot,unity').split(',');
const runs = process.argv.slice(2).filter((a) => !a.startsWith('--')).map((r) => r.split(':'));
for (const [pkg, name] of runs.length ? runs : [['default', 'town-yard'], ['action-pack', 'park-actions']]) {
  const files = await filesOf(pkg, SCENARIOS[name].scene, given('model'), given('shoulders')), dirs = engines.map((e) => join(OUT, name, e)), scenario = SCENARIOS[name];
  const reference = { frames: play(ready(new GameCharacter(await readPackage(pathToFileURL(files.pkg).href))), await referenceOf(scenario), scenario) };
  for (const [k, engine] of engines.entries()) {
    rmSync(dirs[k], { recursive: true, force: true });
    mkdirSync(dirs[k], { recursive: true });
    const t = performance.now();
    await RECORDERS[engine](files, name, dirs[k]);
    console.log(`${name} ${engine}: ${pictures(dirs[k]).length} frames in ${((performance.now() - t) / 1000).toFixed(0)} s, ${parity(reference, dirs[k])}`);
  }
  await joined(engines, dirs, join(OUT, `${name}.gif`));
  console.log(`${name}: ${join(OUT, `${name}.gif`)}`);
}
