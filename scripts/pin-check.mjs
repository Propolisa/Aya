// Pins seen as a user meets them, on a captured walk (a corpus take, baked): in pose mode the right foot is pinned over
// its stance, the hand from the middle of the walk and switched to the hips half way; each step undone and redone; then
// baked with its pins muted. Prints how far the pinned foot strays in the Clip's space and, played on the Character, in
// the world; how sharply the foot's speed changes as its pin eases in and out; the switch's pop. Works in a copy of the
// Boxing project (try-pin), removed after. Pictures at 1400 x 900 to <out>/pin-*.png. Usage: node scripts/pin-check.mjs <out>
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from './browser.mjs';

const OUT = process.argv[2] ?? '.', TRY = fileURLToPath(new URL('../data/projects/try-pin', import.meta.url));
rmSync(TRY, { recursive: true, force: true });
cpSync(fileURLToPath(new URL('../data/projects/boxing', import.meta.url)), TRY, { recursive: true, filter: (p) => !p.includes('.recovery') });
const { browser, page } = await realBrowser({ size: [1420, 1000], viewport: { width: 1400, height: 900 } });
page.on('pageerror', (e) => console.log('page error:', e.message)); page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
try {
  await page.goto(`${ayaUrl()}/?project=try-pin&workspace=clips`);
  for (const wait of [0, 6000]) { await page.waitForTimeout(wait); await page.waitForFunction(() => globalThis.aya?.clips?.global(), null, { timeout: 40000 }); }
  const run = (name, input) => page.evaluate(([n, i]) => globalThis.aya.clips.run(n, i).then((r) => r ?? null, (e) => `error: ${e.message}`), [name, input]);
  const layers = () => page.evaluate(() => (globalThis.aya.clips.shown().layers ?? []).map((l) => `${l.name}${l.enabled === false ? ' (muted)' : ''}`).join(', ') || 'none');
  await run('data.new', { collection: 'clips', id: 'walk', values: { tracks: [{ strips: [{ clip: '100style/Proud_FW.bvh', to: 4 }] }] } });
  await run('clip.open', { clip: 'walk' });
  for (let k = 0; k < 60 && !(await page.evaluate(() => globalThis.aya.clips.rows()[0]?.items[0]?.end > 0)); k++) await page.waitForTimeout(1000);
  console.log('bake', await run('clip.bake', { path: 'clips["walk"]' }));
  await run('pose.mode_toggle', { on: true }); await page.evaluate(() => { globalThis.aya.clips.editor.base = '#rest'; }); await page.waitForTimeout(1500);

  // the right foot's stance in the middle: the longest stretch it moves under 0.25 m/s
  const stance = await page.evaluate(() => {
    const p = globalThis.aya.pins, dt = 1 / 60, at = Array.from({ length: 240 }, (_, i) => p.free(i * dt, 'RightAnkle')), slow = at.map((x, i) => i > 0 && Math.hypot(...x.map((v, e) => v - at[i - 1][e])) / dt < 0.25);
    let best = [0, 0];
    for (let i = 0, s = -1; i <= slow.length; i++) { if (slow[i] && s < 0) s = i; if (!slow[i] && s >= 0) { if (i - s > best[1] - best[0] && s > 30) best = [s, i]; s = -1; } }
    return best.map((i) => +(i * dt).toFixed(3));
  });
  console.log('stance', stance);
  console.log('pin', await run('pose.pin', { limbs: ['right_leg'], range: stance }), 'layers:', await layers());
  await run('ed.undo', {}); const undone = await layers(); await run('ed.redo', {}); console.log('undo:', undone, '| redo:', await layers());

  // held in the Clip's space, and the hips moving meanwhile
  console.log('foot in the Clip:', await page.evaluate(([a, b]) => {
    const p = globalThis.aya.pins, d = (x, y) => Math.hypot(...x.map((v, e) => v - y[e])) * 100, held = p.at(a, 'RightAnkle');
    let stray = 0; for (let t = a; t <= b; t += 1 / 120) stray = Math.max(stray, d(p.at(t, 'RightAnkle'), held));
    const unpinned = d(p.free(a, 'RightAnkle'), p.free(b, 'RightAnkle'));
    return `strays ${stray.toFixed(4)} cm over ${(b - a).toFixed(2)} s (unpinned it slides ${unpinned.toFixed(1)} cm), the hips move ${d(p.at(a, 'Hips'), p.at(b, 'Hips')).toFixed(1)} cm`;
  }, stance));
  // eased: the worst change in its speed from one frame to the next (60 fps) about each end, pinned and free
  console.log('speed change a frame at the ends:', await page.evaluate(([a, b]) => {
    const p = globalThis.aya.pins, dt = 1 / 60, worst = (of) => {
      let w = 0;
      for (const e of [a, b]) { const x = Array.from({ length: 31 }, (_, i) => of(e + (i - 15) * dt, 'RightAnkle')), v = x.slice(1).map((q, i) => q.map((c, k) => (c - x[i][k]) / dt));
        for (let i = 1; i < v.length; i++) w = Math.max(w, Math.hypot(...v[i].map((c, k) => c - v[i - 1][k])) * 100); }
      return w;
    };
    return `pinned ${worst(p.at).toFixed(1)} cm/s, free ${worst(p.free).toFixed(1)} cm/s`;
  }, stance));
  // played on the Character: its foot in the world at each frame through the range
  const world = [];
  for (let t = stance[0]; t <= stance[1] + 1e-9; t += 1 / 15) {
    await run('clip.change_frame', { time: t }); await page.waitForTimeout(120);
    world.push(await page.evaluate(() => { const v = globalThis.aya.views().map((x) => x.followed?.()).find((p) => p?.joints); const b = v.model.skeleton.names.indexOf('RightAnkle'); return Array.from(v.joints[b] ?? v.joints.slice(3 * b, 3 * b + 3)); }));
  }
  console.log('foot in the world:', `strays ${Math.max(...world.map((p) => Math.hypot(...p.map((v, e) => v - world[0][e])) * 100)).toFixed(3)} cm over ${world.length} frames`);

  // the right hand pinned over the middle, switched to the hips half way
  const mid = [stance[0] - 0.3, stance[1] + 0.3], half = +((mid[0] + mid[1]) / 2).toFixed(3);
  console.log('hand pin', await run('pose.pin', { limbs: ['right_arm'], range: mid }));
  await run('clip.change_frame', { time: half });
  console.log('switch to the hips', JSON.stringify(await run('pose.space_switch', { limbs: ['right_arm'], space: 'socket', socket: 'Hips' })), 'layers:', await layers());
  await run('ed.undo', {}); const before = await layers(); await run('ed.redo', {}); console.log('undo:', before, '| redo:', await layers());
  // the band and the Clip's Layers panel: its sidebar's Clip tab, the Clip framed
  await run('clip.change_frame', { time: stance[0] + 0.1 });
  const tabs = page.locator('button[class*="writing-mode"]', { hasText: /^Clip$/ });
  for (let i = 0; i < await tabs.count(); i++) if ((await tabs.nth(i).boundingBox()).x < 800) await tabs.nth(i).click();
  // (at its default width, nothing in the Clip editor's sidebar cut short without a tooltip naming it in full)
  console.log('cut short without a tooltip:', await page.evaluate(() => {
    const strips = document.querySelector('[data-clip-strips]').getBoundingClientRect(), tipped = (e) => { for (let x = e; x; x = x.parentElement) if (x.tipValue) return true; return false; };
    return [...document.querySelectorAll('span, button, div, p')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.top >= strips.top - 40 && r.left > strips.right && r.left < strips.right + 400 && !e.children.length && e.scrollWidth > e.clientWidth + 1 && !tipped(e); })
      .map((e) => e.textContent.trim()).join(' | ') || 'none';
  }));
  await page.evaluate(() => document.querySelector('[data-layer="Right Arm in Hips"]')?.scrollIntoView({ block: 'start' })); await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/pin-sidebar.png` });
  // (the Clip editor maximized, framed, its Layers panel in view)
  let rows = await page.locator('[data-clip-strips]').boundingBox(); await page.mouse.move(rows.x + rows.width / 2, rows.y + 60); await page.keyboard.press('Control+Space'); await page.waitForTimeout(600);
  rows = await page.locator('[data-clip-strips]').boundingBox(); await page.mouse.move(rows.x + rows.width / 2, rows.y + 60); await page.keyboard.press('Home');
  await page.getByText('Layers', { exact: true }).first().scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/pin-band.png` });
  // (the hand's switch range viewed from its layer's During row)
  const during = page.locator('[data-layer="Right Arm in Hips"] [data-during]');
  await during.scrollIntoViewIfNeeded().catch(() => {}); await during.locator('button').click(); await page.waitForTimeout(600);
  console.log('view range: playhead', await page.evaluate(() => globalThis.aya.clips.editor.time.toFixed(3)), 'selected', await page.evaluate(() => globalThis.aya.markers.edit.selected.length));
  await page.screenshot({ path: `${OUT}/pin-layers.png` });
  // (the band's context menu over the hand's switched range)
  const band = await page.locator('[data-clip-strips]').boundingBox(), xOf = (t) => page.evaluate((tt) => document.querySelector('[data-clip-strips]').getBoundingClientRect().left + globalThis.aya.markers.pxAt(tt), t);
  await page.mouse.move(await xOf(half + 0.15), band.y + band.height - 9); await page.waitForTimeout(300); await page.mouse.click(await xOf(half + 0.15), band.y + band.height - 9, { button: 'right' }); await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/pin-menu.png` }); await page.keyboard.press('Escape');
  await page.mouse.move(band.x + band.width / 2, band.y + 60); await page.keyboard.press('Control+Space'); await page.waitForTimeout(1500);

  // baked: the frames hold the foot, the pins muted (their ranges dimmed)
  console.log('bake', await run('clip.bake', { path: 'clips["walk"]' }), 'layers:', await layers());
  console.log('baked foot:', await page.evaluate(([a, b]) => {
    const p = globalThis.aya.pins, held = p.free(Math.ceil(a * 30) / 30, 'RightAnkle'), stray = (step, from) => { let w = 0; for (let t = from; t <= b; t += step) w = Math.max(w, Math.hypot(...p.free(t, 'RightAnkle').map((v, e) => v - held[e])) * 100); return w.toFixed(3); };
    return `strays ${stray(1 / 30, Math.ceil(a * 30) / 30)} cm at its frames, ${stray(1 / 240, Math.ceil(a * 30) / 30)} cm between them, its pins muted`;
  }, stance));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/pin-baked.png` });
  console.log('Clear Constraints:', await run('ed.undo', {}), await run('clip.bake', { path: 'clips["walk"]', clear: true }), await layers());
  await run('ed.undo', {}); console.log('bake undone:', await layers());
  await run('pose.unpin', { limbs: ['right_arm'] }); const unpinned = await layers(); await run('ed.undo', {}); console.log('unpin hand:', unpinned, '| undone:', await layers());
} finally {
  await browser.close();
  rmSync(TRY, { recursive: true, force: true });
}
