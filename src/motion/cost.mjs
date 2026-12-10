// The cost table: µs a frame for each stack, interpreted and compiled, on the tests' model; in Node, and with --chromium
// in Playwright's Chromium with its CPU slowed 4 times (a low-end device), the modules served by Aya's dev server.
// Usage: node src/motion/cost.mjs [--chromium http://localhost:5602] [--out table.json] [--stages '{"plausibility": {"method": "projected"}}']
// (--stages: the tests' model built with these stages' methods over its own)
import { writeFileSync } from 'node:fs';
import { fixtureModel } from './fixtures/model.mjs';
import { loadModel } from './model.js';
import { costTable } from './cost.js';

const args = process.argv.slice(2), flag = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const { bytes } = await fixtureModel({ stages: JSON.parse(flag('--stages') ?? '{}') }), server = flag('--chromium'), out = flag('--out');
const show = (where, rows) => { console.log(where); rows.forEach((r) => console.log(`  ${r.stack.padEnd(18)} ${r.interpreted.toFixed(0).padStart(6)} us interpreted ${r.compiled.toFixed(0).padStart(6)} us compiled  ${(r.interpreted / r.compiled).toFixed(1)}x`)); return rows; };

const table = { node: show('Node', costTable(loadModel(bytes))) };
if (server) {
  const { realBrowser } = await import('../../scripts/browser.mjs');
  const { browser, page } = await realBrowser({ headless: true });
  try {
    await page.goto(`${server}/src/motion/cost.js`);
    const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    table.chromium = show('Chromium, CPU 4x slower', await page.evaluate(async (data) => {
      const [{ loadModel: load }, { costTable: cost }] = await Promise.all([import('@/motion/model.js'), import('@/motion/cost.js')]);
      return cost(load(Uint8Array.from(atob(data), (c) => c.charCodeAt(0))), undefined, { rounds: 1 });
    }, Buffer.from(bytes).toString('base64')));
  } finally { await browser.close(); }
}
if (out) writeFileSync(out, JSON.stringify(table, null, 2));
