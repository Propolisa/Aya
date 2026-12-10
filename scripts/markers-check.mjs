// Markers seen, as a user meets them: a walk Clip (a corpus walk as a strip) labelled by the motion labeler (footfalls
// and gait ranges, computed), a marker added with M at the playhead, renamed, given an event, moved with G and Ctrl
// snapped, a range added with Shift M; then a film playing the walk twice from 1 s, its strip showing the walk's
// markers mapped into its time, in the Clip editor and the Graph Editor. Works in a copy of the Boxing project
// (try-markers), removed after. Pictures to <out>/markers-*.png.
// Usage: node scripts/markers-check.mjs <out folder>
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from './browser.mjs';

const OUT = process.argv[2] ?? '.', TRY = fileURLToPath(new URL('../data/projects/try-markers', import.meta.url));
rmSync(TRY, { recursive: true, force: true });
cpSync(fileURLToPath(new URL('../data/projects/boxing', import.meta.url)), TRY, { recursive: true, filter: (p) => !p.includes('.recovery') });
const { browser, page } = await realBrowser({ size: [1500, 950], viewport: { width: 1480, height: 860 } });
page.on('pageerror', (e) => console.log('page error:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 300)); });
try {
  await page.goto(`${ayaUrl()}/?project=try-markers&workspace=clips`);
  // (a reload as Vite optimises a dependency comes in the first seconds)
  for (const wait of [0, 6000]) { await page.waitForTimeout(wait); await page.waitForFunction(() => globalThis.aya?.clips?.global(), null, { timeout: 120000 }); }
  const run = (name, input) => page.evaluate(([n, i]) => globalThis.aya.clips.run(n, i).then((r) => r ?? null, (e) => `error: ${e.message}`), [name, input]);
  const own = () => page.evaluate(() => (globalThis.aya.clips.shown()?.markers ?? []).map((m) => ({ name: m.name, at: m.at, end: m.end, source: m.source, event: m.event.on ? `${m.event.kind}:${m.event.name || m.name}` : '' })));
  console.log(await run('data.new', { collection: 'clips', id: 'walk', values: { tracks: [{ name: 'Walk', strips: [{ clip: '100style/Proud_FW.bvh', name: 'Proud walk', to: 4 }] }] } }));
  console.log(await run('data.new', { collection: 'clips', id: 'film', values: { tracks: [{ name: 'Film', strips: [{ clip: 'walk', start: 1, repeat: 2 }] }] } }));
  console.log('open:', await run('clip.open', { clip: 'walk' }));
  await run('graph.mode_set', { mode: 'clip' });
  // (the labeler plays it on the Character, once the Clip viewport has loaded one and the corpus clip has come)
  for (let k = 0; k < 60 && !(await page.evaluate(() => globalThis.aya.clips.rows()[0]?.items[0]?.length > 0)); k++) await page.waitForTimeout(1000);
  let labelled = 'error';
  for (let k = 0; k < 60 && String(labelled).startsWith('error'); k++) { await page.waitForTimeout(1000); labelled = await run('clip.markers_label', { path: 'clips["walk"]' }); }
  console.log('labelled:', labelled);
  const computed = await own();
  console.log('footfalls:', computed.filter((m) => m.event).map((m) => `${m.name}@${m.at}`).join(' '));
  console.log('ranges:', computed.filter((m) => m.end !== undefined).map((m) => `${m.name} ${m.at}-${m.end}`).join(', '));

  // ---- by hand, as a user: the playhead to 1.5 s, M over the Clip editor, F2 over the band to rename
  const box = await page.locator('[data-clip-strips]').boundingBox(), band = await page.locator('[data-clip-strips] ~ [data-marker-band]').first().boundingBox();
  await run('clip.change_frame', { time: 1.5 });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('m'); await page.waitForTimeout(300);
  const added = (await own()).find((m) => m.source === 'manual');
  console.log('M added:', JSON.stringify(added));
  const xOf = (t) => page.evaluate((tt) => { const c = document.querySelector('[data-clip-strips]').getBoundingClientRect(); return c.left + globalThis.aya.markers.pxAt(tt); }, t);
  await page.mouse.move(await xOf(1.5), band.y + band.height / 2);
  await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(200);
  await page.keyboard.press('F2'); await page.waitForTimeout(300);
  await page.keyboard.press('Control+a'); await page.keyboard.type('punch'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  console.log('renamed:', (await own()).filter((m) => m.source === 'manual').map((m) => m.name).join(', '));
  // G, then Ctrl near a footfall: it lands on that footfall
  const target = computed.find((m) => m.event && m.at > 1.6 && m.at < 3);
  await page.mouse.move(await xOf(1.5), band.y + band.height / 2);
  await page.keyboard.press('g');
  await page.mouse.move(await xOf(target.at + 0.03), band.y + band.height / 2, { steps: 5 });
  await page.keyboard.down('Control'); await page.mouse.move(await xOf(target.at + 0.035), band.y + band.height / 2); await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/markers-moving.png` });
  await page.mouse.down(); await page.mouse.up(); await page.keyboard.up('Control'); await page.waitForTimeout(300);
  console.log('moved to', (await own()).find((m) => m.name === 'punch')?.at, 'footfall at', target.at);
  // Shift M: a range from the playhead
  await run('clip.change_frame', { time: 0.4 });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('Shift+M'); await page.waitForTimeout(300);
  console.log('ranges by hand:', (await own()).filter((m) => m.source === 'manual' && m.end !== undefined).map((m) => `${m.name} ${m.at}-${m.end}`).join(', '));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/markers-walk.png` });

  // ---- the film: the walk's markers on its strip, twice
  console.log('open film:', await run('clip.open', { clip: 'film' }));
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${OUT}/markers-film.png` });
  console.log('film markers placed:', await page.evaluate(() => globalThis.aya.markers.placed().length));

  // ---- the film's strip resized by its ends: the end dragged in (trimmed), then Alt dragging its start (stretched)
  const strip = () => page.evaluate(() => { const s = globalThis.aya.clips.shown().tracks[0].strips[0]; return { start: s.start, from: s.from, speed: +s.speed.toFixed(3), repeat: +s.repeat.toFixed(3) }; });
  const rowY = await page.evaluate(() => { const c = document.querySelector('[data-clip-strips]').getBoundingClientRect(), r = document.querySelector('[data-row]').getBoundingClientRect(); return r.top + r.height / 2; });
  await page.mouse.move(box.x + box.width / 2, rowY); await page.keyboard.press('Home'); await page.waitForTimeout(300);
  const film = await page.evaluate(() => globalThis.aya.clips.rows()[0].items[0]);
  console.log('strip before:', JSON.stringify(await strip()), 'ends', film.start, film.end);
  await page.mouse.move(await xOf(film.end) - 2, rowY); await page.waitForTimeout(100);
  await page.mouse.down(); await page.mouse.move(await xOf(7), rowY, { steps: 8 });
  await page.screenshot({ path: `${OUT}/markers-trim.png` });
  await page.mouse.up(); await page.waitForTimeout(300);
  console.log('trimmed to 7:', JSON.stringify(await strip()));
  await page.mouse.move(await xOf(1) + 2, rowY); await page.waitForTimeout(100);
  await page.mouse.down(); await page.keyboard.down('Alt'); await page.mouse.move(await xOf(3), rowY, { steps: 8 });
  await page.screenshot({ path: `${OUT}/markers-stretch.png` });
  await page.mouse.up(); await page.keyboard.up('Alt'); await page.waitForTimeout(300);
  console.log('start stretched to 3:', JSON.stringify(await strip()));
} finally {
  await browser.close();
  rmSync(TRY, { recursive: true, force: true });
}
