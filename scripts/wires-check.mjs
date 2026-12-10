// The wires of the Archer example in the Node Editor (Motion workspace, 1400 x 900), folded and with Finishing and
// Archery open: the Wire Types legend on, the buses and variables drawn, which wires flash while F draws the bow and as
// it is let go, a value wire's live readout on hover and Alt click making it a variable, a fold selected fanning its
// buses out (and its bus socket hovered), each fold's height, and a fold's socket renamed in place. Works in a copy (try-wires-archer), removed after. Pictures to
// <out>/wires-<name>.png. Usage: node scripts/wires-check.mjs <out>
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from './browser.mjs';

const OUT = process.argv[2] ?? '.', TRY = fileURLToPath(new URL('../data/projects/try-wires-archer', import.meta.url));
rmSync(TRY, { recursive: true, force: true });
cpSync(fileURLToPath(new URL('../projects/archer', import.meta.url)), TRY, { recursive: true, filter: (p) => !p.includes('.recovery') });

// what the editor draws: its buses, variables and wires by type
const drawn = (page) => page.evaluate(() => ({
  buses: [...document.querySelectorAll('[data-bus-count]')].map((b) => +b.dataset.busCount),
  variables: [...new Set([...document.querySelectorAll('[data-variable]')].map((v) => v.textContent.trim()))],
  wires: document.querySelectorAll('[data-wire]').length,
  folds: Object.fromEntries(['frame:0', 'finishing'].map((k) => [k, Math.round(document.querySelector(`[data-node="${k}"]`)?.getBoundingClientRect().height / globalThis.aya.nodes.metrics().zoom)])),
}));
// the wires that flash over `ms`, sampled each frame
const flashes = (page, ms) => page.evaluate((ms) => new Promise((done) => {
  const seen = new Set(), end = performance.now() + ms;
  const tick = () => {
    for (const p of document.querySelectorAll('[data-wire]')) if (p.getAttribute('stroke') === 'white') seen.add(p.dataset.wire);
    for (const p of document.querySelectorAll('[data-variable]')) if (p.dataset.flash) seen.add(p.dataset.variable);
    performance.now() < end ? requestAnimationFrame(tick) : done([...seen]);
  };
  tick();
}), ms);
async function frameAll(page) {
  const editor = await page.locator('[data-node-editor]').first().boundingBox();
  await page.mouse.move(editor.x + editor.width / 2, editor.y + editor.height / 2); await page.keyboard.press('Home'); await page.waitForTimeout(800);
}

// F (aim) draws while held and R (fire) looses (the keyboard drives Play only with the pointer over the 3D Viewport)
async function drawAndRelease(page, label) {
  const view = await page.locator('#view').boundingBox();
  await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
  await page.keyboard.down('KeyF');
  const drawing = await flashes(page, 1500);
  await page.screenshot({ path: `${OUT}/wires-${label}-draw.png` });
  await page.keyboard.press('KeyR'); await page.keyboard.up('KeyF');
  const released = await flashes(page, 1500);
  console.log(`${label} flash on Draw:`, JSON.stringify(drawing));
  console.log(`${label} flash on Release:`, JSON.stringify(released));
}
// a value wire read out, hovered half way along
async function hover(page, label) {
  const hit = await page.evaluate(() => {
    const p = [...document.querySelectorAll('[data-wire-hit][data-type="value"]')].sort((a, b) => b.getTotalLength() - a.getTotalLength())[0];
    if (!p) return null; const at = p.getPointAtLength(p.getTotalLength() / 2), m = p.getScreenCTM(); return [at.x * m.a + m.e, at.y * m.d + m.f, p.dataset.wireHit];
  });
  if (!hit) return console.log(`${label}: no value wire to hover`);
  await page.mouse.move(hit[0], hit[1]); await page.waitForTimeout(300);
  console.log(`${label} hover ${hit[2]} ->`, await page.locator('[data-wire-readout]').textContent().catch(() => null));
  await page.screenshot({ path: `${OUT}/wires-${label}-hover.png` });
  await page.keyboard.down('Alt'); await page.mouse.click(hit[0], hit[1]); await page.keyboard.up('Alt'); await page.waitForTimeout(300);
  console.log(`${label} after Alt click:`, JSON.stringify(await drawn(page)));
  await page.evaluate(() => globalThis.aya.run('ed.undo'));
}

const { browser, page } = await realBrowser({ size: [1420, 1000], viewport: { width: 1400, height: 900 } });
page.on('pageerror', (e) => console.log('page error:', e.message));
try {
  await page.goto(`${ayaUrl()}/?project=try-wires-archer&workspace=motion`);
  for (const wait of [0, 6000]) { await page.waitForTimeout(wait); await page.waitForFunction(() => globalThis.aya?.nodes?.metrics?.(), null, { timeout: 60000 }); }
  await page.evaluate(() => globalThis.aya.run('node.wire_types_toggle'));
  await frameAll(page);
  console.log('folded:', JSON.stringify(await drawn(page)));
  await page.screenshot({ path: `${OUT}/wires-folded.png` });

  await drawAndRelease(page, 'folded');
  await hover(page, 'folded');

  // (a fold selected fans its buses out; a socket where wires cross its border renamed in place)
  await page.evaluate(() => globalThis.aya.run('node.select', { nodes: ['finishing'] })); await page.waitForTimeout(300);
  console.log('Finishing selected:', JSON.stringify(await drawn(page)));
  await page.screenshot({ path: `${OUT}/wires-fanned.png` });
  await page.evaluate(() => globalThis.aya.run('node.select', { nodes: [] }));
  const busSocket = await page.locator('[data-socket^="finishing|in|bus:"]').first().boundingBox();
  await page.mouse.move(busSocket.x + busSocket.width / 2, busSocket.y + busSocket.height / 2); await page.waitForTimeout(300);
  console.log('bus socket hovered:', JSON.stringify(await drawn(page)));
  await page.screenshot({ path: `${OUT}/wires-bus-hover.png` });
  await page.mouse.move(5, 300); await page.waitForTimeout(300);
  const renamed = await page.locator('[data-key="frame:0"] [data-rename]').first().getAttribute('data-rename');
  await page.locator(`[data-key="frame:0"] [data-rename="${renamed}"]`).dblclick();
  await page.keyboard.press('Control+A'); await page.keyboard.type('Aim Point'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  console.log('renamed:', await page.locator(`[data-key="frame:0"] [data-rename="${renamed}"]`).textContent(), JSON.stringify(await page.evaluate(() => globalThis.aya.nodes.graph().character.ui.sockets)));

  for (const fold of ['finishing', 'frame:0']) await page.evaluate((fold) => globalThis.aya.run('node.fold_toggle', { fold }), fold);
  await page.waitForTimeout(500); await frameAll(page);
  console.log('open:', JSON.stringify(await drawn(page)));
  await page.screenshot({ path: `${OUT}/wires-open.png` });
  await drawAndRelease(page, 'open');
} finally {
  await browser.close();
  rmSync(TRY, { recursive: true, force: true });
}
