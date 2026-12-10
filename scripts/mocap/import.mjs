// Import Videos (mocap.import_videos): five videos dropped on the Mocap view, the drop box outlined as they are held;
// the dialog groups them into two takes of two cameras (the owner's take by Aya's naming, two more by their times and
// lengths) and one alone. Then two reads on the CPU through the one pipeline: the owner's two videos without a rig,
// the main one read alone and both kept; and Sophie's three rendered views named by the rig's cameras, read together,
// their starts found from what they see. The takes' Clips are kept in the project, never Global. Pictures in
// data/cache/mocap/import-*.png.
// Usage: node scripts/mocap/import.mjs [project] [--headless] [--dialog: the dialog alone, no reads]
import assert from 'node:assert/strict';
import { realBrowser, ayaUrl } from '../browser.mjs';

const args = process.argv.slice(2), project = args.find((a) => !a.startsWith('--')) ?? 'try-import', headless = args.includes('--headless');
const PICTURES = 'data/cache/mocap/import', SECONDS = 10;
const { browser, page } = await realBrowser({ headless, size: [1500, 900], viewport: { width: 1480, height: 820 } });
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.goto(`${ayaUrl()}/?workspace=mocap&project=${project}`, { timeout: 300000 });
await page.waitForFunction(() => { try { return globalThis.aya.mocap.session.character; } catch { return false; } }, null, { timeout: 300000, polling: 500 });
await page.evaluate(() => { globalThis.aya.mocap.capture.prefer = 'CPU'; globalThis.aya.mocap.several.rig = null; });

// (the videos as files a system drag carries: the owner's take, two of Adam's views made a minute apart, one alone)
const dropped = await page.evaluateHandle(async () => {
  const file = async (url, name, lastModified) => new File([await (await fetch(url)).blob()], name, { type: name.endsWith('mp4') ? 'video/mp4' : 'video/webm', lastModified });
  const owner = (name) => `/api/mocap/media/${name}?project=example:hello`, clips = '/data/cache/mocap/clips', at = Date.now();
  const dt = new DataTransfer();
  for (const f of await Promise.all([file(owner('20261209-155511.mp4'), '20261209-155511.mp4', at), file(owner('20261209-155511-1.mp4'), '20261209-155511-1.mp4', at),
    file(`${clips}/wave-ok-adam-cam1.webm`, 'IMG_0412.webm', at - 6e5), file(`${clips}/wave-ok-adam-cam2.webm`, 'IMG_0413.webm', at - 5.9e5), file(`${clips}/fist-ok.webm`, 'notes.webm', at - 3e6)])) dt.items.add(f);
  return dt;
});
// (held over the Mocap view, then dropped there)
const over = '[data-mocap-share-view]', box = await page.locator(over).boundingBox(), at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
await page.dispatchEvent(over, 'dragover', { dataTransfer: dropped, ...at });
await page.waitForSelector('[data-drop-area]');
await page.screenshot({ path: `${PICTURES}-drop.png` });
await page.dispatchEvent(over, 'drop', { dataTransfer: dropped, ...at });
await page.waitForSelector('[data-import-videos]', { timeout: 60000 });
await page.waitForTimeout(500);
await page.locator('[data-import-videos]').screenshot({ path: `${PICTURES}-dialog.png` });
const groups = await page.evaluate(async () => (await import('/src/mocap/import.commands.js')).importing.groups.map((g) => [g.take, g.items.length, g.how]));
console.log('groups:', JSON.stringify(groups));
assert.deepEqual(groups, [['20261209-155511', 2, 'named'], ['IMG_0412', 2, 'guessed'], ['notes', 1, 'guessed']]);
// (a video dragged below them all, into a take of its own, then back onto its take)
const groupsNow = () => page.evaluate(async () => (await import('/src/mocap/import.commands.js')).importing.groups.map((g) => g.items.length));
const drag = async (from, to) => {
  await page.locator(to).scrollIntoViewIfNeeded();
  const [a, b] = [await page.locator(from).boundingBox(), await page.locator(to).boundingBox()];
  await page.mouse.move(a.x + 40, a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
};
await drag('[data-regroup-group="1"] [data-regroup-at="1"]', '[data-regroup-group="3"]');
console.log('dragged into a take of its own:', JSON.stringify(await groupsNow()));
assert.deepEqual(await groupsNow(), [2, 1, 1, 1]);
await page.locator('[data-import-videos]').screenshot({ path: `${PICTURES}-regrouped.png` });
await drag('[data-regroup-group="3"] [data-regroup-at="0"]', '[data-regroup-group="1"] header');
assert.deepEqual(await groupsNow(), [2, 2, 1], 'dragged back onto its take, it joins it');
if (args.includes('--dialog')) { await browser.close(); process.exit(0); }

// ---- the owner's take, without a rig: read from its main camera for its first SECONDS s, both videos kept
const readTakes = (groups, until) => page.evaluate(async ({ groups, until }) => {
  const imports = await import('/src/mocap/import.commands.js');
  imports.importing.groups = imports.importing.groups.filter((g) => groups.includes(g.take));
  await globalThis.aya.mocap.run('mocap.import_read', { preset: 'live', until, here: true });
  return Object.values(imports.importing.reads);
}, { groups, until });
const [owner] = await readTakes(['20261209-155511'], SECONDS);
console.log('owner take:', JSON.stringify(owner));
assert.equal(owner.state, 'kept', owner.error);
const ownerTake = await page.evaluate((id) => { const t = globalThis.aya.mocap.takes()[id]; return { frames: t.frames.length, video: t.video, sides: t.sides, rig: t.rig }; }, owner.take);
console.log('owner take kept:', JSON.stringify(ownerTake));
assert.equal(ownerTake.sides.length, 1, 'the camera beside the main one is kept with the take');
const kept = await page.evaluate(async (id) => { const { globalBlock } = await import('/src/core/global.js'), { state } = await import('/src/aya.js'); return { global: !!globalBlock('clips', `mocap/${id}`), here: !!state.value.clips?.[`mocap/${id}`] }; }, owner.take);
assert.deepEqual(kept, { global: false, here: true }, "the check's take is kept in its project, never Global");
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
await page.locator('[data-take-remove]').first().locator('..').screenshot({ path: `${PICTURES}-take.png` });

// ---- Sophie's three views, named by the rig's cameras, read together, their starts found
await page.evaluate(async () => {
  const rig = (await (await fetch('/data/cache/mocap/clips/wave-ok-sophie-rig.json')).json()).rig;
  globalThis.aya.mocap.several.rig = { ...rig, cameras: rig.cameras.map((c, k) => ({ ...c, id: `cam${k + 1}`, label: ['Desk', 'Left', 'Right'][k] })), error: 1, quality: 'good' };
  const file = async (k, name) => new File([await (await fetch(`/data/cache/mocap/clips/wave-ok-sophie-cam${k}.webm`)).blob()], name, { type: 'video/webm' });
  await globalThis.aya.mocap.importVideos(await Promise.all([file(1, 'sophie_desk.webm'), file(2, 'sophie_left.webm'), file(3, 'sophie_right.webm')]), { here: true });
});
await page.waitForFunction(() => import('/src/mocap/import.commands.js').then((m) => Object.values(m.importing.reads).some((r) => r.state !== 'reading')), null, { timeout: 600000, polling: 1000 });
const sophie = await page.evaluate(async () => Object.values((await import('/src/mocap/import.commands.js')).importing.reads)[0]);
console.log('sophie take:', JSON.stringify(sophie));
await browser.close();
assert.equal(sophie.state, 'kept', sophie.error);
assert.ok(sophie.starts.length === 2 && sophie.starts.every((s) => Math.abs(s) < 0.05), "the views' starts are found within 50 ms of their true 0");
console.log('import ok');
