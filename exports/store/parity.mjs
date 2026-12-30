// A recorded store scene stepped once from the CPU's own state on WebGL 2 and on WebGPU, in a real browser: the largest
// gap of a free point over every step stays within ONE_STEP (a dropped contact shows as millimetres).
// node exports/store/parity.mjs [scene, default sophie-walk] [steps, default 200]
import { realBrowser, ayaUrl } from '../../scripts/browser.mjs';

// (f32 rounding, amplified where a 10 mg point hangs between 1e5 N/m springs at rest: 0.205 mm in sophie-walk)
const ONE_STEP = 0.0003;
const name = process.argv[2] ?? 'sophie-walk', steps = +(process.argv[3] ?? 200);
const { browser, page } = await realBrowser({ args: ['--enable-unsafe-webgpu'], viewport: { width: 400, height: 300 } });
await page.goto(`${ayaUrl()}/exports/store/scenes/${name}.json`);
const results = await page.evaluate(async ([name, steps]) => {
  const [{ storeScene }, { GlStore }, { GpuStore }] = await Promise.all([import('/exports/store/replay.js'), import('/src/geometry/cloth/avbd/gl.js'), import('/src/geometry/cloth/avbd/gpu.js')]);
  const scene = await (await fetch(`/exports/store/scenes/${name}.json`)).json();
  const data = new Float64Array(await (await fetch(`/exports/store/scenes/${name}.bin`)).arrayBuffer());
  const gl = document.createElement('canvas').getContext('webgl2');
  const device = await (await navigator.gpu?.requestAdapter())?.requestDevice();
  const gapOf = (a, b) => {
    let most = 0;
    for (let p = 0; p < a.pointCount; p++)
      if (a.mass[p] > 0) most = Math.max(most, Math.hypot(a.x[3 * p] - b.x[3 * p], a.x[3 * p + 1] - b.x[3 * p + 1], a.x[3 * p + 2] - b.x[3 * p + 2]));
    return most;
  };
  const results = {};
  for (const [label, store] of [['WebGL 2', gl && (() => new GlStore(gl))], ['WebGPU', device && (() => new GpuStore(device))]]) {
    if (!store) continue;
    const cpu = storeScene(scene, data), gpu = storeScene(scene, data, store());
    let worst = 0, at = 0;
    for (let s = 1; s <= steps && cpu.next() && gpu.next(); s++) {
      await gpu.world.sync();
      const gap = gapOf(cpu.world.W, gpu.world.W);
      if (gap > worst) [worst, at] = [gap, s];
      for (const [k, v] of Object.entries(cpu.world.W)) if (ArrayBuffer.isView(v)) gpu.world.W[k].set(v); else gpu.world.W[k] = v;
      gpu.world.gpu.load(gpu.world);
    }
    results[label] = { worst, at };
  }
  return results;
}, [name, steps]);
await browser.close();
let ok = Object.keys(results).length > 0;
for (const [label, { worst, at }] of Object.entries(results)) {
  ok &&= worst < ONE_STEP;
  console.log(`${label} ${name}: largest one-step gap ${(worst * 1e3).toFixed(3)} mm at step ${at} (bound ${ONE_STEP * 1e3} mm)`);
}
process.exit(ok ? 0 : 1);
