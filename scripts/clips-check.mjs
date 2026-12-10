// The Clip editor seen: a Clip composed of corpus clips (a walk, an upper body masked over it, an additive strip and a
// nested composite), unfolded, with the Character playing it at the playhead; then baked; then a face capture (MediaPipe's
// canonical face turning its head, opening its jaw and blinking, as the Face Landmarker would see it) recorded into it,
// drawn in the Blueprint panel with the view framed on the face. Pictures to <out>/clips-*.png.
// Usage: node scripts/clips-check.mjs <out folder>
import { readFileSync, rmSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from './browser.mjs';

const OUT = process.argv[2] ?? '.', KEY = 'claude-check/story', INNER = 'claude-check/greet';
// (the Clips and project of the last check, its recovery snapshots too, gone before they are read)
for (const at of ['../data/global/clips/claude-check', '../data/projects/try-clips']) rmSync(fileURLToPath(new URL(at, import.meta.url)), { recursive: true, force: true });
const { browser, page } = await realBrowser({ headless: true, viewport: { width: 1400, height: 900 } });
page.on('pageerror', (e) => console.log('page error:', e.message));
page.on('console', (m) => { if (m.type() === 'error' || /Vue warn]: Unhandled/.test(m.text())) console.log('console:', m.text().slice(0, 400)); });
await page.goto(`${ayaUrl()}/?project=try-clips&workspace=clips`);
await page.waitForFunction(() => globalThis.aya?.clips?.global(), null, { timeout: 120000 });
const run = (name, input) => page.evaluate(([n, i]) => globalThis.aya.clips.run(n, i).then((r) => r ?? null, (e) => `error: ${e.message}`), [name, input]);
for (const k of [KEY, INNER]) await run('clip.new', { key: k });
console.log(await run('clip.strip_add', { path: `clips["${INNER}"]`, clip: '100style/Angry_ID.bvh' }));
console.log(await run('clip.strip_add', { path: `clips["${INNER}"]`, clip: '100style/Elated_ID.bvh', start: 0.5 }));
await run('data.set', { path: `clips["${INNER}"].tracks[1].strips[0].mask`, value: { body: { groups: ['right_arm', 'left_arm'], bones: [] } } });
await run('data.set', { path: `clips["${INNER}"].tracks[1].strips[0].ease`, value: { in: 0.5, out: 0.5, curve: 'smooth' } });
console.log(await run('clip.strip_add', { path: `clips["${KEY}"]`, clip: '100style/Proud_FW.bvh' }));
console.log(await run('clip.strip_add', { path: `clips["${KEY}"]`, clip: INNER, start: 1 }));
console.log(await run('clip.strip_add', { path: `clips["${KEY}"]`, clip: '100style/Old_FW.bvh', start: 2 }));
await run('data.set', { path: `clips["${KEY}"].tracks[2].strips[0].mode`, value: 'add' });
console.log('open:', await run('clip.open', { clip: KEY }));
console.log(await page.evaluate(() => { const c = globalThis.aya.clips; let rows; try { rows = c.rows().length; } catch (e) { rows = e.message; } return JSON.stringify({ path: c.editor.path, shown: !!c.shown(), rows }); }));
await page.waitForTimeout(4000);
await run('clip.fold', { path: `clips["${KEY}"].tracks[1].strips[0]`, open: true });
await run('clip.select', { path: `clips["${KEY}"].tracks[0].strips[0]` });
await run('clip.change_frame', { time: 8.4 });
await page.waitForTimeout(3000);
await page.screenshot({ path: `${OUT}/clips-editor.png` });
console.log('layers:', await page.evaluate(() => JSON.stringify(globalThis.aya.cast().map((c) => c.layers))));
console.log('preview:', await page.evaluate(() => JSON.stringify({ clip: globalThis.aya.clips.preview.clip, time: globalThis.aya.clips.preview.time() })));
await run('clip.bake', { path: `clips["${KEY}"].tracks[1].strips[0]` });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/clips-baked.png` });

// ---- the face: MediaPipe's canonical face (its .task bundle's geometry metadata), as image points over 3 s
function canonicalFace() {
  const zip = readFileSync(fileURLToPath(new URL('../data/cache/mocap/face_landmarker.task', import.meta.url))), name = 'geometry_pipeline_metadata_landmarks.binarypb';
  const at = zip.indexOf(Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4])])) >= 0 && zip.indexOf(name) - 30, method = zip.readUInt16LE(at + 8), size = zip.readUInt32LE(at + 18);
  const start = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28), raw = zip.subarray(start, start + size), b = method === 8 ? inflateRawSync(raw) : raw;
  const varint = (o) => { let v = 0, s = 0; for (;;) { const x = b[o++]; v += (x & 127) * 2 ** s; s += 7; if (!(x & 128)) return [v, o]; } };
  let [len, o] = varint(1); const end = o + len, floats = [];
  while (o < end) { let tag; [tag, o] = varint(o); const w = tag & 7; if (w === 5) { if (tag >> 3 === 3) floats.push(b.readFloatLE(o)); o += 4; } else if (w === 0) [, o] = varint(o); else { let l; [l, o] = varint(o); o += l; } }
  const pts = Array.from({ length: floats.length / 5 }, (_, k) => floats.slice(5 * k, 5 * k + 3));
  const centre = (a, c) => pts[a].map((v, e) => (v + pts[c][e]) / 2);
  return [...pts, ...Array.from({ length: 5 }, () => centre(33, 133)), ...Array.from({ length: 5 }, () => centre(263, 362))];
}
const face = canonicalFace(), samples = Array.from({ length: 91 }, (_, f) => {
  const t = f / 30, yaw = 0.35 * Math.sin(t * 2), open = Math.max(0, Math.sin(t * 3)), blink = t % 1.2 < 0.12 ? 1 : 0, S = 0.02;
  const image = face.map(([x, y, z]) => {
    const yy = y < -3 ? y - 1.4 * open * Math.min(1, (-3 - y) / 4) : y, rx = x * Math.cos(yaw) + z * Math.sin(yaw), rz = -x * Math.sin(yaw) + z * Math.cos(yaw);
    return [0.5 + rx * S * 9 / 16, 0.5 - yy * S, -rz * S * 9 / 16];
  });
  return { time: t, size: [1280, 720], face: { image, shapes: { jawOpen: open, eyeBlinkLeft: blink, eyeBlinkRight: blink, mouthSmileLeft: 0.3, mouthSmileRight: 0.3 } } };
});
console.log('face:', await page.evaluate(async (samples) => {
  const { faceData } = await import('/src/clips/face.js'), { staged } = await import('/src/clips/clips.commands.js'), c = globalThis.aya.clips;
  const data = faceData(samples); staged.set('face', data);
  await c.run('clip.new', { key: 'claude-check/face', staged: 'face' });
  await c.run('clip.strip_add', { path: 'clips["claude-check/story"]', clip: 'claude-check/face', start: 3 });
  await c.run('clip.open', { clip: 'claude-check/face' }); c.editor.time = 0.5;
  return JSON.stringify({ moving: data.face.parts.length, still: data.face.rest.parts.length, shapes: data.shapes.parts });
}, samples));
await page.evaluate(() => globalThis.aya.face.frameHead());
await page.evaluate(() => document.querySelector('[data-blueprint]')?.scrollIntoView());
await page.getByText('View', { exact: true }).last().click().catch(() => {});
await page.waitForTimeout(2500);
await page.screenshot({ path: `${OUT}/clips-face.png` });
await page.evaluate(() => globalThis.aya.cast() && document.querySelector('[data-view-pivot="body"]')?.click());
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/clips-body.png`, clip: { x: 40, y: 50, width: 1010, height: 470 } });
await browser.close();
