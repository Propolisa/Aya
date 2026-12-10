// Time Warp seen, as a user meets it, on a captured walk (a corpus take, baked, its footfalls labelled): a Ctrl drag on
// the ruler selects 1 to 1.5 s, an Alt drag of its end to 2 s writes a Time Warp playing that span at half speed; the
// Graph Editor's lane shows it, a lane key dragged up slows it more; Shift W shows Warped Time; Apply bakes it in. Prints
// lengths, a marker's time and how far the applied Clip strays from the warped one. Works in a copy of the Boxing
// project (try-warp), removed after. Pictures to <out>/warp-*.png, at 1400 x 900, where no header may wrap or overflow.
// Usage: node scripts/warp-check.mjs <out folder>
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from './browser.mjs';

const OUT = process.argv[2] ?? '.', TRY = fileURLToPath(new URL('../data/projects/try-warp', import.meta.url));
rmSync(TRY, { recursive: true, force: true });
cpSync(fileURLToPath(new URL('../data/projects/boxing', import.meta.url)), TRY, { recursive: true, filter: (p) => !p.includes('.recovery') });
const { browser, page } = await realBrowser({ size: [1420, 1000], viewport: { width: 1400, height: 900 } });
page.on('pageerror', (e) => console.log('page error:', e.message)); page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
try {
  await page.goto(`${ayaUrl()}/?project=try-warp&workspace=clips`);
  for (const wait of [0, 6000]) { await page.waitForTimeout(wait); await page.waitForFunction(() => globalThis.aya?.clips?.global(), null, { timeout: 40000 }); }
  const run = (name, input) => page.evaluate(([n, i]) => globalThis.aya.clips.run(n, i).then((r) => r ?? null, (e) => `error: ${e.message}`), [name, input]);
  const facts = () => page.evaluate(() => {
    const c = globalThis.aya.clips, p = c.program(), step = c.shown().markers.find((m) => m.name === 'Right Foot' && m.at > 1.5);
    return { length: +p.length.toFixed(3), warp: c.shown().warp?.keys.map((k) => `${+k.t.toFixed(3)}:${+k.v.toFixed(2)}`).join(' ') ?? 'none', step: step && +step.at.toFixed(3), stepPlays: step && +(p.warp?.played(step.at) ?? step.at).toFixed(3) };
  });
  console.log(await run('data.new', { collection: 'clips', id: 'walk', values: { tracks: [{ strips: [{ clip: '100style/Proud_FW.bvh', to: 4 }] }] } }));
  await run('clip.open', { clip: 'walk' }); await run('graph.mode_set', { mode: 'clip' }); await run('graph.toggle', { option: 'onlySelected' });
  for (let k = 0; k < 60 && !(await page.evaluate(() => globalThis.aya.clips.rows()[0]?.items[0]?.end > 0)); k++) await page.waitForTimeout(1000);
  console.log('bake', await run('clip.bake', { path: 'clips["walk"]' }), 'label', await run('clip.markers_label', { path: 'clips["walk"]' }));
  await page.waitForTimeout(800);
  // (one curve shown, the right hip's turn, so the warp's effect on it reads)
  await page.getByText('RightHip X', { exact: true }).click(); const curves0 = await page.locator('[data-clip-curves]').boundingBox();
  await page.mouse.move(curves0.x + 200, curves0.y + curves0.height - 60); await page.keyboard.press('Shift+H'); await run('graph.view_frame', {});
  console.log('before:', JSON.stringify(await facts()));
  const xOf = (t) => page.evaluate((tt) => document.querySelector('[data-clip-strips]').getBoundingClientRect().left + globalThis.aya.markers.pxAt(tt), t);
  const ruler = await page.locator('[data-clip-strips] + [data-keymap="Clip Scrub"]').first().boundingBox(), y = ruler.y + ruler.height / 2;
  // the span 1 to 1.5 s, its end Alt dragged to 2 s: a captured Clip's span slowed by its Time Warp
  await page.mouse.move(await xOf(1), y); await page.keyboard.down('Control'); await page.mouse.down();
  await page.mouse.move(await xOf(1.5), y, { steps: 6 }); await page.mouse.up(); await page.keyboard.up('Control');
  await page.mouse.move(await xOf(1.5), y + 60); await page.mouse.down(); await page.keyboard.down('Alt');
  await page.mouse.move(await xOf(2), y + 60, { steps: 6 }); await page.mouse.up(); await page.keyboard.up('Alt'); await page.waitForTimeout(600);
  const warped = await facts();
  console.log('span slowed:', JSON.stringify(warped));
  // the worst change the warp makes in a joint's turning speed from one frame to the next near the span's ends (deg/s a
  // frame, the joint's own speed there times the change in playing speed): held at its slowing (a constant warp) and eased
  console.log('speed change a frame at the span ends:', await page.evaluate(() => {
    const c = globalThis.aya.clips, clip = c.shown(), keys = clip.warp.keys, ends = [keys[0].t, keys.at(-1).t], fps = 60;
    const m = c.program(clip).warp, k = (m.played(ends[1]) - m.played(ends[0])) / (ends[1] - ends[0]);
    const plain = c.program({ ...clip, warp: undefined }), kk = plain.layout.kinds.get('body'), quats = kk.parts.map((_, i) => kk.at[i]).filter((_, i) => kk.types[i].size === 4);
    const at = (t) => plain.evaluate(t).get('body').V.slice(), ang = (a, b, o) => 2 * Math.acos(Math.min(1, Math.abs(a[o] * b[o] + a[o + 1] * b[o + 1] + a[o + 2] * b[o + 2] + a[o + 3] * b[o + 3]))) * 180 / Math.PI;
    const turning = (t) => { const a = at(t - 1 / 240), b = at(t + 1 / 240); return Math.max(...quats.map((o) => ang(a, b, o) * 120)); };
    const jump = (cl) => {
      const w = c.program(cl).warp; let worst = 0;
      for (const e of ends) { const T = w.played(e), C = Array.from({ length: 50 }, (_, i) => w.content(T + (i - 25) / fps)), s = C.slice(1).map((x, i) => (x - C[i]) * fps);
        for (let i = 1; i < s.length; i++) worst = Math.max(worst, turning(C[i]) * Math.abs(s[i] - s[i - 1])); }
      return worst;
    };
    const held = { ...clip, warp: { keys: [{ t: 0, v: 1, interp: 'constant' }, { t: ends[0], v: k, interp: 'constant' }, { t: ends[1], v: 1, interp: 'constant' }] } };
    return `held ${jump(held).toFixed(0)} deg/s, eased ${jump(clip).toFixed(0)} deg/s`;
  }));
  await run('clip.span_clear', {});
  // the lane: the key at 1 s dragged up, slowing that span more
  const lane = await page.locator('[data-warp-lane]').boundingBox();
  const keyAt = (i) => page.evaluate(([k, top]) => { const ks = globalThis.aya.clips.shown().warp.keys, c = document.querySelector('[data-clip-curves]').getBoundingClientRect(); const v = globalThis.aya.markers; return [c.left + v.pxAt(ks[k].t), top]; }, [i, 0]);
  const keys = await page.evaluate(() => globalThis.aya.clips.shown().warp.keys.length);
  const k1 = await page.evaluate(() => globalThis.aya.clips.shown().warp.keys.findIndex((k) => k.v > 1.5));
  const [kx] = await keyAt(k1), ky = lane.y + lane.height / 2 - (1 / 1.25) * (lane.height / 2 - 6);
  await page.mouse.move(kx, ky); await page.mouse.down(); await page.mouse.move(kx, ky - 8, { steps: 4 });
  await page.screenshot({ path: `${OUT}/warp-lane-drag.png` });
  await page.mouse.up(); await page.waitForTimeout(500);
  console.log('lane keys', keys, 'after a drag up:', JSON.stringify(await facts()));
  await page.mouse.move(lane.x + 300, lane.y + lane.height + 80);
  await page.screenshot({ path: `${OUT}/warp-content.png` });
  // Warped Time: the same Clip where it plays
  await page.keyboard.press('Shift+W'); await page.waitForTimeout(500);
  // every header holding the Warped Time toggle on one line, nothing past its edge
  console.log('headers:', await page.evaluate(() => [...document.querySelectorAll('[data-warped-toggle]')].map((b) => {
    const bar = b.parentElement, row = b.getBoundingClientRect().height, tall = [...bar.querySelectorAll('button, span, div')].filter((e) => e.getBoundingClientRect().height > row * 1.5);
    return `${b.textContent.trim() || 'clock'}: ${bar.scrollWidth > bar.clientWidth + 1 ? 'overflows' : 'fits'}, ${tall.length ? `wraps (${tall.map((e) => e.textContent.trim().slice(0, 20)).join(', ')})` : 'one line'}`;
  }).join('; ')));
  console.log('warped time on:', await page.evaluate(() => globalThis.aya.clips.editor.warped));
  await page.screenshot({ path: `${OUT}/warp-warped.png` });
  // applied: how far it strays from the warped Clip, by the body's root place and hip turn
  const before = await page.evaluate(() => JSON.parse(JSON.stringify(globalThis.aya.clips.shown())));
  console.log('apply', await run('clip.warp_apply_shown', {}));
  await page.waitForTimeout(600);
  console.log('applied:', JSON.stringify(await facts()));
  console.log('strays:', await page.evaluate((was) => {
    const c = globalThis.aya.clips, a = c.program(was), b = c.program(), k = a.layout.kinds.get('body'), at = k.at[k.index.get('root')];
    let place = 0, turn = 0;
    for (let t = 0; t < Math.min(a.length, b.length) - 0.05; t += 1 / 97) {
      const va = a.evaluate(t).get('body').V.slice(), vb = b.evaluate(t).get('body').V;
      place = Math.max(place, Math.hypot(va[at] - vb[at], va[at + 1] - vb[at + 1], va[at + 2] - vb[at + 2]));
      for (const [name, o] of k.parts.map((p, i) => [p, k.at[i]])) if (k.types[k.index.get(name)].size === 4) { const d = Math.abs(va[o] * vb[o] + va[o + 1] * vb[o + 1] + va[o + 2] * vb[o + 2] + va[o + 3] * vb[o + 3]); turn = Math.max(turn, 2 * Math.acos(Math.min(1, d)) * 180 / Math.PI); }
    }
    return `root ${(place * 100).toFixed(3)} cm, worst joint ${turn.toFixed(3)} deg, lengths ${a.length.toFixed(3)} / ${b.length.toFixed(3)}`;
  }, before));
  await page.keyboard.press('Shift+W'); await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/warp-applied.png` });
} finally {
  await browser.close();
  rmSync(TRY, { recursive: true, force: true });
}
