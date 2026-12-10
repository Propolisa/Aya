// Time selections and key boxes seen, as a user meets them: on a keyed Clip, a Ctrl drag on the Clip editor's ruler
// selects 0.5 to 1 s; Alt dragging its end to 1.5 s with R on retimes the keys in it and ripples those after; in the
// Graph Editor, every key selected and the box's end dragged out scales them in time; on a captured Clip an Alt drag
// says why it cannot retime. Works in a copy of the Boxing project (try-span), removed after. Pictures to
// <out>/span-*.png. Usage: node scripts/span-check.mjs <out folder>
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from './browser.mjs';

const OUT = process.argv[2] ?? '.', TRY = fileURLToPath(new URL('../data/projects/try-span', import.meta.url));
rmSync(TRY, { recursive: true, force: true });
cpSync(fileURLToPath(new URL('../data/projects/boxing', import.meta.url)), TRY, { recursive: true, filter: (p) => !p.includes('.recovery') });
const { browser, page } = await realBrowser({ size: [1500, 950], viewport: { width: 1480, height: 860 } });
page.on('pageerror', (e) => console.log('page error:', e.message));
const yaw = (a) => [Math.cos(a / 2), 0, Math.sin(a / 2), 0];
const KEYS = [0, 0.5, 1, 1.5, 2], swing = (t) => yaw(0.8 * Math.sin(Math.PI * t));
const fcurves = [0, 1, 2, 3].map((index) => ({ part: 'RightShoulder', index, keys: KEYS.map((t) => ({ t, v: swing(t)[index] })) }));
try {
  await page.goto(`${ayaUrl()}/?project=try-span&workspace=clips`);
  for (const wait of [0, 6000]) { await page.waitForTimeout(wait); await page.waitForFunction(() => globalThis.aya?.clips?.global(), null, { timeout: 120000 }); }
  const run = (name, input) => page.evaluate(([n, i]) => globalThis.aya.clips.run(n, i).then((r) => r ?? null, (e) => `error: ${e.message}`), [name, input]);
  const keyTimes = () => page.evaluate(() => globalThis.aya.clips.shown().data.body.fcurves[1].keys.map((k) => +k.t.toFixed(3)));
  const span = () => page.evaluate(() => JSON.stringify(globalThis.aya.clips.editor.span));
  console.log(await run('data.new', { collection: 'clips', id: 'swing', values: { data: { body: { fps: 30, parts: ['RightShoulder'], values: [], fcurves, frames: 61 } } } }));
  console.log(await run('clip.open', { clip: 'swing' }), await run('graph.mode_set', { mode: 'clip' }));
  await page.waitForTimeout(1500);
  const ruler = await page.locator('[data-clip-strips] + [data-keymap="Clip Scrub"]').first().boundingBox();
  const xOf = (t) => page.evaluate((tt) => document.querySelector('[data-clip-strips]').getBoundingClientRect().left + globalThis.aya.markers.pxAt(tt), t);
  const y = ruler.y + ruler.height / 2;
  // a Ctrl drag on the ruler: the selection, its ends snapped to frames
  await page.mouse.move(await xOf(0.5), y); await page.keyboard.down('Control'); await page.mouse.down();
  await page.mouse.move(await xOf(1.003), y, { steps: 6 }); await page.mouse.up(); await page.keyboard.up('Control');
  console.log('span:', await span(), 'keys', JSON.stringify(await keyTimes()));
  // its end, Alt dragged to 1.5 s with R on: the keys in it retimed, those after rippled
  await page.mouse.move(await xOf(1), y + 60); await page.waitForTimeout(100);
  await page.mouse.down(); await page.keyboard.down('Alt'); await page.mouse.move(await xOf(1.25), y + 60, { steps: 4 });
  await page.keyboard.press('r'); await page.mouse.move(await xOf(1.5), y + 60, { steps: 4 });
  await page.screenshot({ path: `${OUT}/span-retime.png` });
  await page.mouse.up(); await page.keyboard.up('Alt'); await page.waitForTimeout(400);
  console.log('retimed span:', await span(), 'keys', JSON.stringify(await keyTimes()));
  // the Graph Editor: every key selected, the box's end dragged from 2.5 s to 3.5 s
  const curves = await page.locator('[data-clip-curves]').boundingBox();
  await page.mouse.move(curves.x + curves.width / 3, curves.y + curves.height / 2); await page.keyboard.press('a'); await page.waitForTimeout(300);
  const edge = page.locator('[data-key-box-edge="to"]'), box = await edge.boundingBox();
  console.log('key box end at', box && Math.round(box.x));
  const gx = (t) => page.evaluate((tt) => document.querySelector('[data-clip-curves]').getBoundingClientRect().left + globalThis.aya.markers.pxAt(tt), t);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(await gx(3.5) + (box.x + box.width / 2 - await gx(2.5)), box.y + box.height / 2, { steps: 6 });
  await page.screenshot({ path: `${OUT}/span-keybox.png` });
  await page.mouse.up(); await page.waitForTimeout(400);
  console.log('stretched keys', JSON.stringify(await keyTimes()));
  // a captured Clip: an Alt drag of the selection's end says why it cannot retime
  console.log(await run('data.new', { collection: 'clips', id: 'walk', values: { tracks: [{ strips: [{ clip: '100style/Proud_FW.bvh' }] }] } }));
  await run('clip.open', { clip: 'walk' });
  for (let k = 0; k < 60 && !(await page.evaluate(() => globalThis.aya.clips.rows()[0]?.items[0]?.length > 0)); k++) await page.waitForTimeout(1000);
  console.log(await run('clip.bake', { path: 'clips["walk"]' }), await page.evaluate(() => Object.keys(globalThis.aya.clips.shown().data)));
  await run('clip.span_set', { from: 0.5, to: 1 }); await page.waitForTimeout(500);
  await page.mouse.move(await xOf(1), y + 60); await page.mouse.down(); await page.keyboard.down('Alt');
  await page.mouse.move(await xOf(1.4), y + 60, { steps: 4 }); await page.mouse.up(); await page.keyboard.up('Alt'); await page.waitForTimeout(400);
  console.log('toast:', await page.evaluate(() => [...document.querySelectorAll('body *')].map((e) => e.childElementCount ? '' : e.textContent).find((t) => /Time Warp/.test(t)) ?? 'none'));
  await page.screenshot({ path: `${OUT}/span-refused.png` });
} finally {
  await browser.close();
  rmSync(TRY, { recursive: true, force: true });
}
