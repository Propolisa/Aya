// The face cage seen on Akai: a face Clip made from a performance the Face Landmarker would see (the jaw opening, a
// smile, the brows raised, the head turning a little) played as a Clip layer; the Face Cage editor fitting the cage by
// the Landmarker on its copy in rest pose; a mouth corner dragged with Mirror on, its partner following. Pictures to <out>/face-*.png.
// Usage: node scripts/face-cage-check.mjs <out folder>
import { rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from './browser.mjs';

const OUT = process.argv[2] ?? '.', KEY = 'claude-check/face';
for (const at of ['../data/global/clips/claude-check', '../data/projects/try-face']) rmSync(fileURLToPath(new URL(at, import.meta.url)), { recursive: true, force: true });
const { browser, page } = await realBrowser({ headless: true, viewport: { width: 1400, height: 900 } });
page.on('pageerror', (e) => console.log('page error:', e.stack.split(/\n/).slice(0, 5).join(' / ')));
page.on('console', (m) => { if (m.type() === 'error' || /Vue warn]: Unhandled/.test(m.text())) console.log('console:', m.text().slice(0, 300)); });
await page.goto(`${ayaUrl()}/?project=try-face`);
await page.waitForFunction(() => globalThis.aya?.clips?.global(), null, { timeout: 120000 });
const run = (name, input) => page.evaluate(([n, i]) => globalThis.aya.clips.run(n, i).then((r) => r ?? null, (e) => `error: ${e.message}`), [name, input]);
await page.waitForFunction(() => globalThis.aya.cast().length > 0, null, { timeout: 120000, polling: 500 });
const id = await page.evaluate(() => globalThis.aya.defaultCharacter());
console.log('local:', await run('data.make_local', { path: `characters["${id}"]` }));
console.log('model:', await run('data.set', { path: `characters["${id}"].model`, value: 'akai' }));

// the performance, as the Landmarker's points over 3 s, made into a face Clip
console.log('clip:', await page.evaluate(async (key) => {
  const { canonical: CANONICAL, stage } = globalThis.aya.face;
  const near = (p, c, r) => Math.max(0, 1 - Math.hypot(p[0] - c[0], p[1] - c[1]) / r), ease = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v));
  // (the jaw turns about its hinge below the ears: the lower lip whole, the chin and jaw below it, easing in over the cheeks)
  const HINGE = [0, -0.35, -0.9], LOWER = new Set([95, 88, 178, 87, 14, 317, 402, 318, 324]), UPPER = new Set([78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308]);
  const jawOf = (i, [x, y]) => (LOWER.has(i) ? 1 : UPPER.has(i) ? 0 : ease((-0.78 - y) / 0.12) * (1 - ease((Math.abs(x) - 0.55) / 0.3)));
  const samples = Array.from({ length: 91 }, (_, f) => {
    const t = f / 30, jaw = 0.22 * Math.sin(Math.PI * t / 1.5) ** 2, smile = Math.max(0, Math.sin(Math.PI * (t - 1) / 2)), brows = Math.max(0, Math.sin(Math.PI * (t - 1.5) / 1.5)), yaw = 0.15 * Math.sin(Math.PI * t / 3);
    const image = CANONICAL.map((q, i) => {
      const [x, y, z] = q, corner = Math.max(near(q, CANONICAL[61], 0.3), near(q, CANONICAL[291], 0.3)), brow = y > 0.15 && y < 0.5 && Math.abs(x) > 0.1 ? 1 : 0;
      const a = jaw * jawOf(i, q), dy = y - HINGE[1], dz = z - HINGE[2];
      const p = [x + Math.sign(x) * 0.06 * smile * corner, HINGE[1] + dy * Math.cos(a) - dz * Math.sin(a) + 0.05 * smile * corner + 0.06 * brows * brow, HINGE[2] + dy * Math.sin(a) + dz * Math.cos(a)];
      const rx = p[0] * Math.cos(yaw) + p[2] * Math.sin(yaw), rz = -p[0] * Math.sin(yaw) + p[2] * Math.cos(yaw);
      return [0.5 + rx * 0.25 * 9 / 16, 0.5 - p[1] * 0.25, -rz * 0.25 * 9 / 16];
    });
    return { time: t, size: [1600, 900], face: { image, shapes: { jawOpen: jaw / 0.22, mouthSmileLeft: smile, mouthSmileRight: smile, browInnerUp: brows } } };
  });
  stage('face-check', samples);
  return globalThis.aya.clips.run('clip.new', { key, staged: 'face-check' });
}, KEY));
console.log('layer:', await run('layer.add', { path: `characters["${id}"].layers`, kind: 'clip', settings: { clip: KEY } }));
await page.waitForTimeout(6000);

// the Face Cage editor: fitted in rest pose, its camera on the face
const status = () => page.evaluate(() => globalThis.aya.face.state.status);
const started = Date.now();
console.log('edit:', await run('face.edit', {}), `${Date.now() - started} ms;`, await status());
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/face-cage.png` });
console.log('bound:', await page.evaluate(() => globalThis.aya.face.rig()?.bound()));
const picture = await page.evaluate(() => globalThis.aya.face.picture.url);
if (picture) writeFileSync(`${OUT}/face-fit-picture.png`, Buffer.from(picture.split(',')[1], 'base64'));

// the left mouth corner dragged out and up with Mirror on: the right one follows
const corner = await page.evaluate(() => globalThis.aya.face.screenPoints()[291]);
console.log('corner:', corner);
const before = await page.evaluate(() => globalThis.aya.face.rig().cage.flat());
await page.mouse.move(corner.x, corner.y); await page.mouse.down();
for (let k = 1; k <= 10; k++) await page.mouse.move(corner.x + 3 * k, corner.y - 2 * k);
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/face-tweak.png` });
await page.mouse.up(); await page.waitForTimeout(1500);
const after = await run('data.get', { path: `characters["${id}"].face.cage` });
const moved = (i) => [0, 1, 2].map((k) => +(after[3 * i + k] - before[3 * i + k]).toFixed(4));
console.log('kept:', after?.length, 'moved 291:', moved(291), '61:', moved(61), '1:', moved(1));

// the outline pulled in: its points selected, S, the pointer moved a third of the way toward their middle, a click
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const middle = await page.evaluate((oval) => { globalThis.aya.face.state.selected = oval; const s = globalThis.aya.face.screenPoints(), o = oval.map((i) => s[i]); return { x: o.reduce((a, q) => a + q.x, 0) / o.length, y: o.reduce((a, q) => a + q.y, 0) / o.length, top: s[10] }; }, OVAL);
await page.waitForTimeout(300);
await page.mouse.move(middle.top.x, middle.top.y); await page.keyboard.press('s');
for (let k = 1; k <= 8; k++) await page.mouse.move(middle.top.x + (middle.x - middle.top.x) * k / 24, middle.top.y + (middle.y - middle.top.y) * k / 24);
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/face-scale.png` });
await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(1500);
console.log('scaled, bound:', await page.evaluate(() => globalThis.aya.face.rig()?.bound()));

// the editor closed: the face plays on Akai as it moves
console.log('done:', await run('face.done', {}));
await page.evaluate(() => globalThis.aya.face.frameHead());
for (const [k, wait] of [[1, 900], [2, 700], [3, 800]]) { await page.waitForTimeout(wait); await page.screenshot({ path: `${OUT}/face-playing-${k}.png` }); }
await browser.close();
