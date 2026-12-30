// A store scene stepped on WebGL 2 in a browser as the app steps it, once a frame with each set watched, switched to the
// CPU and back midway: no WebGL error, no warning in the console, and no read of the GPU while it plays (any read
// waits behind the GPU, Chrome's fenced ones too: the frame times' median and 90th percentile are printed beside it).
// Served from the checkout, no dev server.
// node exports/store/clean.mjs [scene, default long-gripped] [frames, default 240]
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { realBrowser } from '../../scripts/browser.mjs';

const name = process.argv[2] ?? 'long-gripped', frames = +(process.argv[3] ?? 240);
const ROOT = fileURLToPath(new URL('../../', import.meta.url)), HOST = 'http://aya.test';
const TYPES = { '.js': 'text/javascript', '.json': 'application/json' };

const { browser, page } = await realBrowser({ headless: true, chrome: true });
const said = [];
page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error' || /WebGL/.test(m.text())) said.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => said.push(`pageerror: ${e.message}`));
page.on('crash', () => said.push('page crashed'));
await page.route(`${HOST}/**`, (r) => {
  const path = new URL(r.request().url()).pathname;
  // (the SDF core resolved from node_modules, as Vite resolves it in the app)
  if (path === '/') return r.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><script type="importmap">${JSON.stringify({ imports: { '@propolisa/sdf/': '/node_modules/@propolisa/sdf/' } })}</script>` });
  r.fulfill({ status: 200, contentType: TYPES[extname(path)] ?? 'application/octet-stream', body: readFileSync(ROOT + path.slice(1)) });
});
await page.goto(`${HOST}/`);
const { errors, ms } = await page.evaluate(async ([name, frames]) => {
  const { storeScene } = await import('/exports/store/replay.js');
  const scene = await (await fetch(`/exports/store/scenes/${name}.json`)).json();
  const data = new Float64Array(await (await fetch(`/exports/store/scenes/${name}.bin`)).arrayBuffer());
  const gl = document.createElement('canvas').getContext('webgl2'), errors = [], ms = [];
  if (!gl) return { errors: ['no WebGL 2'], ms };
  let playing = false, reads = 0;
  for (const name of ['readPixels', 'getBufferSubData', 'clientWaitSync', 'finish']) {
    const was = gl[name].bind(gl);
    gl[name] = (...args) => { if (playing && !(name === 'readPixels' && typeof args[6] === 'number')) reads++; return was(...args); };
  }
  const played = storeScene(scene, data);
  await played.world.useDevice(gl);
  const frame = () => new Promise(requestAnimationFrame);
  let last = performance.now();
  for (let f = 0; f < frames; f++) {
    const middle = f === frames >> 1;
    if (middle) { await played.world.useDevice(null); played.next(); await played.world.useDevice(gl); }
    playing = !middle;
    if (!played.next()) break;
    for (const id of played.world.sets.keys()) played.world.gpu.watched(id, 1e-4);
    playing = false;
    const error = gl.getError();
    if (error) errors.push(`frame ${f}: 0x${error.toString(16)}`);
    await frame();
    if (f > 10 && !middle) ms.push(performance.now() - last);
    last = performance.now();
  }
  if (reads) errors.push(`${reads} reads of the GPU while it played`);
  await played.world.sync();
  return { errors, ms };
}, [name, frames]);
const sorted = ms.sort((a, b) => a - b), at = (q) => sorted[Math.floor(q * (sorted.length - 1))]?.toFixed(1);
await browser.close();
for (const line of [...errors, ...said]) console.log(line);
console.log(`WebGL 2 ${name}, ${frames} frames: ${errors.length} errors, ${said.length} console warnings; frame ${at(0.5)} ms median, ${at(0.9)} ms 90th percentile`);
process.exit(errors.length || said.length ? 1 : 0);
