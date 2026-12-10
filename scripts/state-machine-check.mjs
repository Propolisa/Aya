// Hello's and Action Pack's State Machines in the Node Editor, entered, while the Character plays a scripted jump and a
// punch: a picture of each machine inside and a strip of frames as a transition fires. Works in copies (try-sm-*),
// removed after. Usage: node scripts/state-machine-check.mjs <out> [project...]
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from './browser.mjs';

const OUT = process.argv[2] ?? '.', NAMES = process.argv.slice(3).length ? process.argv.slice(3) : ['hello', 'action-pack'];
const tryOf = (name) => fileURLToPath(new URL(`../data/projects/try-sm-${name}`, import.meta.url));
const aya = (page, name, input) => page.evaluate(([n, i]) => globalThis.aya.run(n, i), [name, input]);

for (const name of NAMES) {
  rmSync(tryOf(name), { recursive: true, force: true });
  cpSync(fileURLToPath(new URL(`../projects/${name}`, import.meta.url)), tryOf(name), { recursive: true });
}
const { browser, page } = await realBrowser({ headless: !!process.env.HEADLESS, size: [1940, 1200], viewport: { width: 1920, height: 1080 } });
page.on('pageerror', (e) => console.log('page error:', e.message));
try {
  for (const name of NAMES) {
    await page.goto(`${ayaUrl()}/?project=try-sm-${name}&workspace=motion`);
    await page.waitForFunction(() => globalThis.aya?.nodes?.graph?.(), null, { timeout: 90000 });
    await page.waitForTimeout(4000);
    if (!await page.locator('[data-node-editor]').count()) { await page.screenshot({ path: `${OUT}/sm-${name}-no-editor.png` }); continue; }
    const editor = await page.locator('[data-node-editor]').first().boundingBox();
    await page.mouse.move(editor.x + editor.width / 2, editor.y + editor.height / 2); await page.keyboard.press('Control+Space'); await page.waitForTimeout(1500);
    const full = await page.locator('[data-node-editor]').first().boundingBox(), shot = (file) => page.screenshot({ path: `${OUT}/sm-${name}-${file}.png`, clip: full }), home = async () => { await page.mouse.move(full.x + full.width / 2, full.y + full.height / 2); await page.keyboard.press('Home'); await page.waitForTimeout(500); };
    
    await home();
    await shot('top');
    await aya(page, 'node.group_edit', { group: 'machine:Body' }).catch((e) => console.log('enter:', e.message));
    await page.waitForTimeout(800);
    await home();
    await shot('body');
    await aya(page, 'character.ask', { velocity: [0, 3], seconds: 3 });
    await page.waitForTimeout(1000);
    await aya(page, 'character.ask', { velocity: [0, 3], actions: { jump: 1 }, seconds: 0.15 });
    for (let i = 0; i < 8; i++) { await page.waitForTimeout(60); await shot(`jump-${i}`); }
    await page.waitForTimeout(1500);
    await aya(page, 'node.group_edit', {});
    await aya(page, 'node.group_edit', { group: 'machine:Upper Body' }).catch((e) => console.log('enter:', e.message));
    await page.waitForTimeout(500);
    await home();
    await aya(page, 'character.ask', { velocity: [0, 0], actions: { attack: 1 }, seconds: 0.15 });
    for (let i = 0; i < 4; i++) { await page.waitForTimeout(150); await shot(`punch-${i}`); }
    // (Action Pack's Body grouped: its top level, then the Sword group, during a sword combo)
    if (name !== 'action-pack') continue;
    const combo = async (label) => { for (let i = 0; i < 6; i++) { if (i % 2 === 0) await aya(page, 'character.ask', { velocity: [0, 0], actions: { heavy: 1 }, seconds: 0.12 }); await page.waitForTimeout(220); await shot(`${label}-${i}`); } };
    for (const group of ['machine:Body', 'machine:Body/Combat/Sword']) {
      await aya(page, 'node.group_edit', { group }).catch((e) => console.log('enter:', e.message));
      await page.waitForTimeout(800);
      await home();
      await combo(group.split('/').at(-1).replace('machine:', '').toLowerCase());
      await page.waitForTimeout(2500);
    }
  }
} finally {
  await browser.close();
  for (const name of NAMES) rmSync(tryOf(name), { recursive: true, force: true });
}
