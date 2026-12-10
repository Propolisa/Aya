// Drag and drop seen: in the Clips workspace, Akai in its Clip viewport, a Library clip dragged onto the Clip editor (a
// strip where it falls) and another onto the 3D Viewport (a Clip layer on Akai); then a video file from the system held
// over the Mocap editor. Pictures to <out>/dnd-*.png.
// Usage: node scripts/dnd-check.mjs <out folder>
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from './browser.mjs';

const OUT = process.argv[2] ?? '.', KEY = 'claude-check/dnd';
// (what the check makes, cleared before and after it)
const clear = () => { for (const at of ['../data/global/clips/claude-check', '../data/projects/try-dnd']) rmSync(fileURLToPath(new URL(at, import.meta.url)), { recursive: true, force: true }); };
clear();
const { browser, page } = await realBrowser({ headless: true, viewport: { width: 1400, height: 900 } });
page.on('pageerror', (e) => console.log('page error:', e.stack.split(/\n/).slice(0, 5).join(' / ')));
page.on('console', (m) => { if (m.type() === 'error' || /Vue warn]: Unhandled/.test(m.text())) console.log('console:', m.text().slice(0, 300)); });
await page.goto(`${ayaUrl()}/?project=try-dnd&workspace=clips`);
await page.waitForFunction(() => globalThis.aya?.clips?.global(), null, { timeout: 120000 });
const run = (name, input) => page.evaluate(([n, i]) => globalThis.aya.clips.run(n, i).then((r) => r ?? null, (e) => `error: ${e.message}`), [name, input]);

// the Clip viewport runs; the Properties area shows the Library
await page.waitForFunction(() => globalThis.aya.views?.().length > 0, null, { timeout: 120000, polling: 500 });
const id = await page.evaluate(() => globalThis.aya.defaultCharacter());
console.log('model:', await run('data.set', { path: `characters["${id}"].model`, value: 'akai' }));
await run('clip.new', { key: KEY }); await run('clip.open', { clip: KEY });
const areas = await run('screen.areas', {}), props = areas.areas.find((a) => a.editor === 'properties')?.id;
console.log('browser:', await run('screen.space_type_set_or_cycle', { space_type: 'motion_browser', area: props }));
await page.waitForSelector('[data-select="motions"] [data-key]', { timeout: 60000 });
await page.waitForTimeout(3000);

const box = async (sel) => (await page.locator(sel).first().boundingBox());
async function drag(from, to, shot) {
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  for (let k = 1; k <= 12; k++) await page.mouse.move(from.x + (to.x - from.x) * k / 12, from.y + (to.y - from.y) * k / 12);
  await page.waitForTimeout(400);
  if (shot) await page.screenshot({ path: `${OUT}/${shot}` });
  console.log('label:', await page.locator('[data-drag-label]').textContent().catch(() => 'none'));
  await page.mouse.up(); await page.waitForTimeout(1500);
}
const cards = page.locator('[data-select="motions"] [data-key]'), keyOf = (i) => cards.nth(i).getAttribute('data-key');
const card = async (i) => { const b = await cards.nth(i).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const strips = await box('[data-clip-strips]');
// (another Clip than the one open: a Clip holds no strip of itself)
const first = (await page.locator('[data-select="motions"] [data-key]').evaluateAll((els, own) => els.map((e) => e.dataset.key), KEY)).findIndex((k) => k !== KEY);
console.log('first:', await keyOf(first));
await drag(await card(first), { x: strips.x + 260, y: strips.y + 60 }, 'dnd-clip-editor.png');
console.log('rows:', await page.evaluate(() => JSON.stringify(globalThis.aya.clips.rows().map((r) => [r.label, r.items.map((i) => [i.label, +i.start.toFixed(2)])]))));
const view = await box('canvas');
console.log('second:', await keyOf(first + 1));
await drag(await card(first + 1), { x: view.x + view.width / 2, y: view.y + view.height / 2 }, 'dnd-viewport.png');
// (the Default Character is linked: the drop asks for a local copy, then adds the layer to it)
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/dnd-local-copy.png` });
await page.locator('[data-dialog] button').filter({ hasText: /Make Local Copy|OK/ }).last().click().catch(() => console.log('no dialog'));
await page.waitForTimeout(1500);
const chars = await run('data.get', { path: 'characters' });
console.log('characters:', JSON.stringify(Object.entries(chars).map(([k, c]) => [k, c.model, !!c.link, c.layers?.filter((l) => l.kind === 'clip').map((l) => l.settings.clip)])));
console.log('layers:', JSON.stringify((await run('data.get', { path: `characters["${id}"].layers` }))?.filter?.((l) => l.kind === 'clip').map((l) => l.settings.clip)));
await page.waitForTimeout(3000);
await page.screenshot({ path: `${OUT}/dnd-playing.png` });

// a video from the system, held over the Mocap editor
await run('screen.workspace_set', { workspace: 'mocap' });
await page.waitForTimeout(2500);
const mocap = await box('[data-mocap-video]');
console.log('system:', await page.evaluate(({ x, y }) => {
  const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(8)], 'wave.webm', { type: 'video/webm' }));
  document.elementFromPoint(x, y).dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }));
  return new Promise((done) => setTimeout(() => done(document.querySelector('[data-drag-label]')?.textContent), 100));
}, { x: mocap.x + mocap.width / 2, y: mocap.y + mocap.height / 2 }));
await page.screenshot({ path: `${OUT}/dnd-system.png` });
await browser.close();
clear();
