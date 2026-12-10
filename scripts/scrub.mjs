// Scrubbing the Timeline while a Character plays, checked in a real browser on the working project, with the mouse and
// at phone size by touch: the Character walks, the playhead is dragged back along the ruler, and at each step one
// playhead shows, under the pointer, holding its time from frame to frame; the Character's model shows, posed where
// its frame was kept, and moves as the playhead does. Walking again plays on from the frame scrubbed to, on a branch
// of its own. --shots <file prefix> saves the frames at each step. Usage: Aya's dev server running,
// then AYA=<aya url> node scripts/scrub.mjs [--headless] [--shots <file prefix>]
import { realBrowser, playground } from './browser.mjs';
const args = process.argv.slice(2), headless = args.includes('--headless'), shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
// (READY: s the page may take; WALK: ms walked before scrubbing; STEPS of STEP px dragged back; HELD: frames a step is
// watched for; NEAR: px the playhead may sit off the pointer; ROOT: m the model may stand off its kept root)
const READY = 180, WALK = 3000, STEPS = 8, STEP = 12, HELD = 6, NEAR = 3, ROOT = 1;
const DEVICES = { mouse: { viewport: { width: 1100, height: 750 } }, touch: { viewport: { width: 420, height: 860 }, hasTouch: true, isMobile: true } };

// what the page shows now: the playhead's time over a few frames, where its label sits, the frame kept at that time
// (its root), and the visible skinned meshes' bones (their mean, and whether all are numbers)
const look = (page) => page.evaluate((held) => new Promise((done) => {
  const { timeline, shown } = window.ayaTimeline, times = [];
  const tick = () => {
    times.push(timeline.time);
    if (times.length < held) return requestAnimationFrame(tick);
    const label = document.querySelector('[data-keymap="Playhead"]')?.getBoundingClientRect(), h = shown();
    const at = Array.from(h.pose(h.frameAt(timeline.time)).subarray(...window.ayaTimeline.layout().offsets.at));
    const bones = window.ayaViewport.camera.getScene().meshes.filter((m) => m.skeleton && m.isVisible && m.isEnabled()).flatMap((m) => m.skeleton.bones.map((b) => (b.getTransformNode() ?? b).getAbsolutePosition().asArray()));
    const mean = [0, 1, 2].map((k) => bones.reduce((s, b) => s + b[k], 0) / bones.length);
    done({ times, label: label && label.left + label.width / 2, at, bones: bones.length, mean, numbers: bones.every((b) => b.every(Number.isFinite)) });
  };
  requestAnimationFrame(tick);
}), HELD);

// a drag on the page, by mouse or by touch (through CDP, as Playwright has no touch drag)
async function dragger(page, device) {
  if (device === 'mouse') return { down: (x, y) => page.mouse.move(x, y).then(() => page.mouse.down()), move: (x, y) => page.mouse.move(x, y), up: () => page.mouse.up() };
  const cdp = await page.context().newCDPSession(page), touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  return { down: (x, y) => touch('touchStart', [{ x, y }]), move: (x, y) => touch('touchMove', [{ x, y }]), up: () => touch('touchEnd', []) };
}

async function check(browser, device) {
  const context = await browser.newContext(DEVICES[device]), page = await context.newPage(), problems = [], errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(playground(''));
  await page.waitForFunction(() => window.ayaTimeline?.timeline.frames > 30, null, { timeout: READY * 1000 });
  // (the keyboard drives Play only while the pointer is over the view)
  await page.locator('#view').hover();
  await page.keyboard.down('KeyW'); await page.waitForTimeout(WALK); await page.keyboard.up('KeyW');
  const label = page.locator('[data-keymap="Playhead"]').filter({ visible: true }).first(), box = await label.boundingBox();
  if (!box) { await context.close(); return [`${device}: no playhead shows`]; }
  const drag = await dragger(page, device), y = box.y + box.height / 2;
  let x = box.x + box.width / 2;
  await drag.down(x, y);
  const seen = [];
  for (let i = 0; i < STEPS; i++) {
    x -= STEP; await drag.move(x, y);
    const now = await look(page); seen.push(now);
    if (shots) await page.screenshot({ path: `${shots}-${device}-${i}.png` });
    const where = `${device} step ${i} (${now.times[0].toFixed(2)} s)`;
    if (new Set(now.times).size > 1) problems.push(`${where}: the playhead moves while the pointer holds still: ${now.times.map((t) => t.toFixed(2)).join(' ')}`);
    if (Math.abs(now.label - x) > NEAR) problems.push(`${where}: the playhead is ${(now.label - x).toFixed(0)} px off the pointer`);
    if (!now.bones || !now.numbers) problems.push(`${where}: the Character's model does not show (${now.bones} bones${now.numbers ? '' : ', not numbers'})`);
    else if (Math.hypot(now.mean[0] - now.at[0], now.mean[2] - now.at[2]) > ROOT) problems.push(`${where}: the model stands ${Math.hypot(now.mean[0] - now.at[0], now.mean[2] - now.at[2]).toFixed(2)} m off its kept root`);
  }
  await drag.up();
  const [first, last] = [seen[0], seen.at(-1)];
  if (!(last.times[0] < first.times[0])) problems.push(`${device}: the playhead did not go back as dragged (${first.times[0].toFixed(2)} s to ${last.times[0].toFixed(2)} s)`);
  if (Math.hypot(last.mean[0] - first.mean[0], last.mean[2] - first.mean[2]) < 0.05 && Math.hypot(last.at[0] - first.at[0], last.at[2] - first.at[2]) > 0.1) problems.push(`${device}: the model stays put while its kept root moves`);
  // walking again plays on from the frame scrubbed to, on a branch of its own
  const before = await page.evaluate(() => ({ head: window.ayaTimeline.live().head(), time: window.ayaTimeline.timeline.time }));
  await page.waitForTimeout(400);
  await page.keyboard.down('KeyW'); await page.waitForTimeout(500); await page.keyboard.up('KeyW');
  const after = await page.evaluate(() => ({ head: window.ayaTimeline.live().head(), scrubbing: window.ayaTimeline.timeline.scrubbing }));
  if (after.scrubbing || !(after.head > before.time && after.head < before.head)) problems.push(`${device}: walking again did not play on from ${before.time.toFixed(2)} s (the history ends at ${after.head.toFixed(2)} s, ${before.head.toFixed(2)} s before)`);
  console.log(`${device}: dragged ${first.times[0].toFixed(2)} s to ${last.times[0].toFixed(2)} s, played on to ${after.head.toFixed(2)} s`);
  await context.close();
  return [...problems, ...errors.map((e) => `${device}: page error: ${e}`)];
}

const { browser } = await realBrowser({ headless, ...DEVICES.mouse });
const problems = [];
for (const device of Object.keys(DEVICES)) problems.push(...await check(browser, device));
await browser.close();
console.log(problems.length ? problems.map((p) => `FAIL ${p}`).join('\n') : 'pass: one playhead under the pointer, the model shown and posed as kept, play goes on from the frame scrubbed to');
process.exitCode = problems.length ? 1 : 0;
