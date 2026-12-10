// The Default and Archer graphs in the Node Editor (Motion workspace), as the owner meets them, each framed whole at
// 1400 x 900 and in a window 2400 px wide; then with Finishing open. Prints for each the nodes, the most that show
// whole at once at 100% in the editor, the graph's width to its height, and how many pairs of links cross (CROSSING=1:
// which). Works in copies of the Boxing project (Default) and the Archer example (try-graph-*), removed after. Pictures to <out>/graph-<name>-<width>-<tag>.png. Usage: node scripts/graph-check.mjs <out> [tag]
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from './browser.mjs';

const OUT = process.argv[2] ?? '.', TAG = process.argv[3] ?? 'now';
const PROJECTS = { default: 'data/projects/boxing', archer: 'projects/archer' }, SIZES = [[1400, 900], [2400, 1300]];
const tryOf = (name) => fileURLToPath(new URL(`../data/projects/try-graph-${name}`, import.meta.url));

// the graph framed whole, its numbers printed and its picture saved
async function measure(page, label) {
  const editor = await page.locator('[data-node-editor]').first().boundingBox();
  await page.mouse.move(editor.x + editor.width / 2, editor.y + editor.height / 2); await page.keyboard.press('Home'); await page.waitForTimeout(800);
  const { crossing, ...metrics } = await page.evaluate(() => globalThis.aya.nodes.metrics());
  console.log(`${label}:`, JSON.stringify(metrics), ...(process.env.CROSSING ? [`\n  ${crossing.join('\n  ')}`] : []));
  await page.screenshot({ path: `${OUT}/graph-${label}.png` });
}

for (const [name, from] of Object.entries(PROJECTS)) {
  rmSync(tryOf(name), { recursive: true, force: true });
  cpSync(fileURLToPath(new URL(`../${from}`, import.meta.url)), tryOf(name), { recursive: true, filter: (p) => !p.includes('.recovery') });
}
try {
  for (const [w, h] of SIZES) {
    const { browser, page } = await realBrowser({ size: [w + 20, h + 100], viewport: { width: w, height: h } });
    page.on('pageerror', (e) => console.log('page error:', e.message));
    try {
      for (const name of Object.keys(PROJECTS)) {
        await page.goto(`${ayaUrl()}/?project=try-graph-${name}&workspace=motion`);
        for (const wait of [0, 6000]) { await page.waitForTimeout(wait); await page.waitForFunction(() => globalThis.aya?.nodes?.metrics?.(), null, { timeout: 60000 }); }
        await measure(page, `${name}-${w}-${TAG}`);
        await page.evaluate(() => globalThis.aya.run('node.fold_toggle', { fold: 'finishing' }));
        await page.waitForTimeout(500);
        await measure(page, `${name}-${w}-open`);
        await page.evaluate(() => globalThis.aya.run('ed.undo'));
      }
    } finally { await browser.close(); }
  }
} finally {
  for (const name of Object.keys(PROJECTS)) rmSync(tryOf(name), { recursive: true, force: true });
}
