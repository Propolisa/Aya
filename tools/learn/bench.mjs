// What the learned stage costs a character a frame, in Node and in Chromium at full speed and under CPU throttling (4x
// and 6x, CDP Emulation.setCPUThrottlingRate, a low-end phone's stand-in): the whole runtime with each pipeline, and the
// decompressor alone on each backend (JavaScript f32 and int8, WebAssembly SIMD, WebGPU) at several batch sizes.
// Usage: node tools/learn/bench.mjs <pipeline .json | {}> [more] [--out cost.json] [--no-browser] [--chrome]
//   --chrome: the installed Chrome (headless) in place of Playwright's Chromium, whose WebGPU has no shader compiler here
//   the browser runs the bench page on an Aya dev server (AYA, default http://localhost:5591):
//   npx vite --port 5591 --strictPort
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, builtHash } from '../../src/motion/build.mjs';
import { modelFor, CACHE } from './gym.mjs';
import { networkCosts, runtimeCost } from './bench/cost.mjs';
import { createRequire } from 'node:module';
import { realBrowser } from '../../scripts/browser.mjs';

const here = dirname(fileURLToPath(import.meta.url)), args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const chrome = args.includes('--chrome') && !!args.splice(args.indexOf('--chrome'), 1);
const out = flag('--out'), browserToo = !args.includes('--no-browser') || !args.splice(args.indexOf('--no-browser'), 1);
const AYA = process.env.AYA ?? 'http://localhost:5591', THROTTLES = [1, 4, 6], BATCHES = [1, 16, 64, 256, 1024];
const source = readSource(), pipelines = args.map((a) => (a === '{}' ? { id: 'default', stages: {} } : JSON.parse(readFileSync(a, 'utf8'))));

const results = { node: { runtime: {}, networks: null }, browser: {} };
for (const p of pipelines) {
  const model = await modelFor(p, source);
  results.node.runtime[p.id] = runtimeCost(model, p);
  if (!results.node.networks && model.networks?.decompressor) results.node.networks = await networkCosts(model.networks.decompressor, BATCHES);
  console.log(`[node] ${p.id}: ${results.node.runtime[p.id]} us a character a frame`);
}
if (results.node.networks) console.log(`[node] decompressor, us a character by batch: ${JSON.stringify(results.node.networks)}`);

if (browserToo) {
  const { browser, page } = chrome ? await installedChrome() : await realBrowser({ headless: true }), cdp = await page.context().newCDPSession(page);
  const fsUrl = (file) => `${AYA}/@fs/${file.replace(/\\/g, '/')}`;
  try {
    await page.goto(fsUrl(join(here, 'bench/index.html'))); await page.waitForFunction(() => window.benchReady, null, { timeout: 120000 });
    const models = pipelines.map((p) => ({ id: p.id, pipeline: p, url: fsUrl(join(CACHE, `model-${builtHash(p, source)}.bin`)) }));
    for (const rate of THROTTLES) {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate });
      results.browser[rate] = await page.evaluate((input) => window.bench(input), { models, batches: BATCHES });
      console.log(`[chromium ${rate}x] ${JSON.stringify(results.browser[rate].runtime)} us a character a frame; decompressor ${JSON.stringify(results.browser[rate].networks)}`);
    }
  } finally { await browser.close(); }
}
if (out) writeFileSync(out, JSON.stringify(results, null, 1));

async function installedChrome() {
  const { chromium } = createRequire(import.meta.url)('playwright'), browser = await chromium.launch({ channel: 'chrome', headless: true });
  return { browser, page: await browser.newPage() };
}
