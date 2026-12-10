// The players check: two virtual pads (navigator.getGamepads stubbed) drive two Characters in Play on their own, the
// second joining (A, New Player, A), pausing as its pad goes and leaving on Leave; the two never pass through each other; a
// Recording keeps both tracks; pictures of the shared camera and split screen on a desktop and a phone held landscape;
// and the frame time with one and two Characters. Usage: Aya on 5709 (npx vite --port 5709, running), then
// AYA=http://localhost:5709 node scripts/players.mjs [--headless] [--shots <dir>]; exit code 1 when a check fails.
import { realBrowser, playground } from './browser.mjs';

const headless = process.argv.includes('--headless'), at = process.argv.indexOf('--shots'), shots = at > 0 ? process.argv[at + 1] : null;
const failures = [], check = (ok, what) => { console.log(`${ok ? 'pass' : 'FAIL'} ${what}`); if (!ok) failures.push(what); };

// (two standard pads, each there while its `on` is set)
const pads = () => {
  const make = (index) => ({ id: `Xbox Wireless Controller ${index + 1} (STANDARD GAMEPAD)`, index, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) });
  window.__pads = [make(0), make(1)].map((pad) => ({ pad, on: false }));
  Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, value: () => [...window.__pads.map((p) => (p.on ? p.pad : null)), null, null] });
};

async function open(options) {
  const { browser, page } = await realBrowser({ headless, ...options });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.addInitScript(pads);
  await page.goto(playground('project=demo'));
  await page.waitForFunction(() => document.querySelector('#play[data-character]') && window.ayaTimeline?.timeline.frames > 30, null, { timeout: 180000, polling: 500 });
  await page.evaluate(() => globalThis.aya.run('camera.players_view', { view: 'shared' }));
  await page.waitForTimeout(1500);
  return { browser, page };
}
const pad = (page, i, on) => page.evaluate(([i, on]) => { window.__pads[i].on = on; }, [i, on]);
const press = async (page, i, button, ms = 700) => { await page.evaluate(([i, b]) => { window.__pads[i].pad.buttons[b].pressed = true; window.__pads[i].pad.buttons[b].value = 1; }, [i, button]); await page.waitForTimeout(ms);
  await page.evaluate(([i, b]) => { window.__pads[i].pad.buttons[b].pressed = false; window.__pads[i].pad.buttons[b].value = 0; }, [i, button]); };
// a pad not yet playing asks which player it is for (input/join.js): A, then A again for player 1, or right for New Player
// first (tapped: the prompt's choices repeat while held)
const tap = async (page, i, buttons) => { for (const b of buttons) { await press(page, i, b, 150); await page.waitForTimeout(300); } };
const join = (page, i) => tap(page, i, [0, 15, 0]);
const stick = (page, i, [x, y]) => page.evaluate(([i, x, y]) => { window.__pads[i].pad.axes[0] = x; window.__pads[i].pad.axes[1] = y; }, [i, x, y]);
const cast = (page) => page.evaluate(() => globalThis.aya.cast());
const players = (page, n) => page.waitForFunction((n) => globalThis.aya.cast().length === n, n, { timeout: 60000, polling: 200 }).then(() => true, () => false);
const run = (page, name, input = {}) => page.evaluate(([n, i]) => globalThis.aya.run(n, i), [name, input]);
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

// how far each Character goes while one pad pushes its stick
async function drive(page, i, push, ms) {
  const was = await cast(page); await stick(page, i, push); await page.waitForTimeout(ms); await stick(page, i, [0, 0]); await page.waitForTimeout(1500);
  const now = await cast(page); return now.map((c, k) => flat(c.at, was[k].at));
}

// the work of a frame (ms, the scene's steps and drawing) and the time between frames, as medians over `ms`
const frameTime = (page, ms) => page.evaluate((ms) => new Promise((done) => {
  const s = window.ayaViewport.camera.getScene(), work = [], gaps = []; let t0 = 0, last = 0;
  const before = s.onBeforeRenderObservable.add(() => { t0 = performance.now(); if (last) gaps.push(t0 - last); last = t0; }, undefined, true);
  const after = s.onAfterRenderObservable.add(() => work.push(performance.now() - t0));
  const median = (a) => a.sort((x, y) => x - y)[a.length >> 1] ?? NaN;
  setTimeout(() => { s.onBeforeRenderObservable.remove(before); s.onAfterRenderObservable.remove(after); done({ work: median(work), frame: median(gaps) }); }, ms);
}), ms);

const shot = (page, n) => shots && page.locator('#play').screenshot({ path: `${shots}/w55-${n}.png` });
const times = {};

// desktop: joining, driving apart, keeping apart, recording, leaving, pictures and frame times
{
  const { browser, page } = await open({ viewport: { width: 1280, height: 720 } });
  times['desktop, 1 Character'] = await frameTime(page, 3000);
  await pad(page, 0, true); await tap(page, 0, [0, 0]); await pad(page, 1, true); await join(page, 1);
  check(await players(page, 2), 'A on a second pad adds player 2\'s Character');
  await page.waitForTimeout(1500);
  const [p1, p2] = await cast(page);
  check(flat(p1.at, p2.at) > 0.5, `player 2 joins beside player 1 (${flat(p1.at, p2.at).toFixed(2)} m)`);
  const hands = await page.evaluate(async (at) => {
    const view = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => new URL(n).pathname === '/src/viewport/view.js') ?? '/src/viewport/view.js');
    const world = view.sceneWorld(), ground = world.ground(at[0], at[2]);
    return world.markup(at, 2).filter((m) => m.tags.includes('high-five')).map((m) => +(m.centre[1] - ground).toFixed(2));
  }, p1.at);
  check(hands.length === 2 && hands.every((h) => h > 1.2 && h < 2), `each still Character holds up a hand to high five (${hands.join(', ')} m up)`);
  const first = await drive(page, 0, [0, -1], 1500), second = await drive(page, 1, [1, 0], 1500);
  check(first[0] > 1 && first[1] < 0.3, `pad 1 moves player 1 alone (${first.map((d) => d.toFixed(2)).join(' m, ')} m)`);
  check(second[1] > 1 && second[0] < 0.3, `pad 2 moves player 2 alone (${second.map((d) => d.toFixed(2)).join(' m, ')} m)`);
  times['desktop, 2 Characters'] = await frameTime(page, 3000);
  await shot(page, 1);
  for (const [n, view] of [[2, 'vertical'], [3, 'horizontal']]) {
    await run(page, 'camera.players_view', { view }); await page.waitForTimeout(1200); await shot(page, n);
    if (view === 'vertical') times['desktop, 2 Characters, split'] = await frameTime(page, 3000);
  }
  const split = await page.evaluate(() => window.ayaViewport.camera.getScene().activeCameras.length);
  check(split === 2, `split screen draws two viewports (${split})`);
  await run(page, 'camera.players_view', { view: 'shared' });

  // player 2 walked into player 1, its stick turned toward them each tenth of a second through the camera's axes
  const closest = await page.evaluate(() => new Promise((done) => {
    let least = Infinity, k = 0;
    const timer = setInterval(() => {
      const [a, b] = globalThis.aya.cast(), d = Math.hypot(a.at[0] - b.at[0], a.at[2] - b.at[2]); least = Math.min(least, d);
      const f = window.ayaViewport.camera.getForwardRay().direction, l = Math.hypot(f.x, f.z), ahead = [f.x / l, f.z / l], right = [ahead[1], -ahead[0]], to = [(a.at[0] - b.at[0]) / d, (a.at[2] - b.at[2]) / d];
      window.__pads[1].pad.axes[0] = 0.8 * (to[0] * right[0] + to[1] * right[1]); window.__pads[1].pad.axes[1] = -0.8 * (to[0] * ahead[0] + to[1] * ahead[1]);
      if (++k > 100) { clearInterval(timer); window.__pads[1].pad.axes[0] = window.__pads[1].pad.axes[1] = 0; done(least); }
    }, 100);
  }));
  check(closest > 0.45 && closest < 0.8, `walked into each other, they meet and keep apart (closest ${closest.toFixed(2)} m)`);
  await page.waitForTimeout(800);
  await shot(page, 6);

  const tracks = await page.evaluate(async () => {
    const live = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => new URL(n).pathname === '/src/timeline/live.js') ?? '/src/timeline/live.js');
    const head = live.shownHistory().head(), made = live.recordingOf({ from: head - 2, to: head });
    return made?.fields.players.map((p) => ({ player: p.player, frames: p.frames.count })) ?? null;
  });
  check(tracks?.length === 1 && tracks[0].player === 2 && tracks[0].frames > 30, `a Recording keeps player 2's track beside player 1's (${JSON.stringify(tracks)})`);
  await run(page, 'character.follow', { player: 2 }); await page.waitForTimeout(500);
  const follows = await page.evaluate(() => document.querySelector('[data-follows]')?.textContent.trim());
  check(follows === 'Player 2', `the Timeline follows player 2 when asked (${follows})`);
  await run(page, 'character.follow', { player: 1 });

  const hud = () => page.evaluate(async () => (await import('/src/playground/character.js')).playing.cast.map((c) => `Player ${c.player}: ${c.name}${c.paused ? ', paused' : ''}`).join('; '));
  await pad(page, 1, false); await page.waitForTimeout(1000);
  check((await cast(page)).length === 2 && /Player 2: .*paused/.test(await hud()), `the second pad disconnecting pauses player 2 (${await hud()})`);
  await pad(page, 1, true); await page.waitForTimeout(1000);
  check(!/paused/.test(await hud()), `reconnected, player 2 plays on (${await hud()})`);
  await run(page, 'input.player_remove', { player: 2 });
  check(await players(page, 1), 'player 2 leaving removes their Character');
  check(await page.evaluate(() => window.ayaViewport.camera.getScene().activeCameras.length) === 0, 'one player: the one camera again');
  await browser.close();
}

// a phone held landscape (its CPU slowed four times, as a phone's is to this desktop's): pictures and frame times
{
  const { browser, page } = await open({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  times['phone, 1 Character'] = await frameTime(page, 3000);
  await pad(page, 0, true); await tap(page, 0, [0, 0]); await pad(page, 1, true); await join(page, 1);
  check(await players(page, 2), 'on the phone too, A on a second pad adds player 2');
  await page.waitForTimeout(2000);
  await drive(page, 0, [0.7, -1], 1500);
  times['phone, 2 Characters'] = await frameTime(page, 3000);
  await shot(page, 4);
  await run(page, 'camera.players_view', { view: 'vertical' }); await page.waitForTimeout(1500); await shot(page, 5);
  await run(page, 'camera.players_view', { view: 'shared' });
  await browser.close();
}

console.log('\nframe time (median ms): work a frame, time between frames');
for (const [k, v] of Object.entries(times)) console.log(`${k.padEnd(30)} ${v.work.toFixed(1).padStart(6)} ${v.frame.toFixed(1).padStart(6)}`);
console.log(failures.length ? `${failures.length} checks failed` : 'every check passed');
process.exitCode = failures.length ? 1 : 0;
