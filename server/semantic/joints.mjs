// Dev-server tool only: every library clip as motionpatches.py reads it, SMPL's 22 joints at 20 fps (Float32, metres,
// y up), retargeted as the Motions player shows it, with the moves the default pipeline's model cut from it.
// Usage: node server/semantic/joints.mjs [pages]   (Aya's dev server at AYA, default http://localhost:5767; LIMIT=n: the first n clips)
// Writes data/cache/semantic/joints/<clip>.f32 and joints.json.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { realBrowser } from '../../scripts/browser.mjs';

const OUT = fileURLToPath(new URL('../../data/cache/semantic/joints/', import.meta.url)), AYA = process.env.AYA ?? 'http://localhost:5767';
const PAGES = +(process.argv[2] ?? 6), LIMIT = +(process.env.LIMIT ?? Infinity), BLANK = `${AYA}/src/motions/clips.js`;
mkdirSync(OUT, { recursive: true });
const fileOf = (key) => key.replace(/[^\w.-]/g, '_');

// (in the page) the clips, the moves the model offers by clip key, and each clip's joints
async function list() {
  const { upstream, generated, keyOf } = await import('@/motions/clips.js');
  const { modelActions, clipOf } = await import('@/motion/action-picker.js');
  const { load } = await import('@/motions/library.js'); await load();
  const items = [...await upstream(), ...(await generated()).motions];
  const moves = {};
  for (const detail of ['high', 'medium', 'low']) {
    const actions = await modelActions('default', detail).catch(() => []);
    for (const a of actions) for (const m of a.moves) { const c = clipOf(m); if (c) (moves[keyOf(c)] ??= {})[m.id] = { id: m.id, action: a.id, span: m.span }; }
  }
  return items.map((item) => ({ item, key: keyOf(item), moves: Object.values(moves[keyOf(item)] ?? {}) }));
}
async function joints(item) {
  const { convert } = await import('@/motions/clips.js');
  const SMPL = ['Hips', 'LeftHip', 'RightHip', 'Chest', 'LeftKnee', 'RightKnee', 'Chest2', 'LeftAnkle', 'RightAnkle', 'Chest3', 'LeftToe', 'RightToe',
    'Neck', 'LeftCollar', 'RightCollar', 'Head', 'LeftShoulder', 'RightShoulder', 'LeftElbow', 'RightElbow', 'LeftWrist', 'RightWrist'];
  const m = await convert(item), of = SMPL.map((nm) => m.joints.findIndex((j) => j.name === nm)), n = Math.floor((m.n - 1) * 20 / m.fps) + 1;
  const out = new Float32Array(n * 66);
  for (let t = 0; t < n; t++) {
    const x = t * m.fps / 20, a = Math.floor(x), b = Math.min(m.n - 1, a + 1), w = x - a;
    of.forEach((j, k) => { for (let c = 0; c < 3; c++) out[t * 66 + k * 3 + c] = m.pos[(a * m.J + j) * 3 + c] * (1 - w) + m.pos[(b * m.J + j) * 3 + c] * w; });
  }
  const bytes = new Uint8Array(out.buffer); let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

const { browser, context, page } = await realBrowser({ headless: true });
await page.goto(BLANK);
const clips = (await page.evaluate(list)).slice(0, LIMIT), done = [];
console.log(`${clips.length} clips, ${clips.reduce((s, c) => s + c.moves.length, 0)} moves`);
const pages = [page, ...await Promise.all(Array.from({ length: PAGES - 1 }, async () => { const p = await context.newPage(); await p.goto(BLANK); return p; }))];
let next = 0, failed = 0;
await Promise.all(pages.map(async (p) => {
  while (next < clips.length) {
    const c = clips[next++], file = `${fileOf(c.key)}.f32`;
    try {
      if (!existsSync(join(OUT, file))) writeFileSync(join(OUT, file), Buffer.from(await p.evaluate(joints, c.item), 'base64'));
      done.push({ key: c.key, set: c.item.set, name: c.item.name, file, moves: c.moves });
    } catch (e) { failed++; console.log(`${c.key}: ${e.message.split('\n')[0]}`); }
    if (done.length % 200 === 0) console.log(`${done.length} of ${clips.length}`);
  }
}));
writeFileSync(join(OUT, '../joints.json'), JSON.stringify(done));
console.log(`${done.length} written, ${failed} failed`);
await browser.close();
