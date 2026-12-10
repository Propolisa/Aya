// Takes read again (mocap.take_reread): a recording of the fake camera playing Sophie's test clip, read again at Live
// and at Best, each judged by the clip checks; then Sophie seen by three cameras 90 degrees apart (clip.mjs with
// CAMERAS="0,1.3,3;90,1.3,3;-90,1.3,3", played as the camera and two phones on their true rig), recorded and read again
// at Live and at Best from all three videos. Prints each read's grade, foot slide, jitter and floating, how far a Live
// read lies from the frames solved live (root cm, bones degrees), and with three cameras each read's joints' distance
// from the rendered ones (mm).
// Usage: node scripts/mocap/reread.mjs [project] [--headless]
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from '../browser.mjs';
import { mulv } from '../../src/mocap/triangulate.js';

const args = process.argv.slice(2), project = args.find((a) => !a.startsWith('--')) ?? 'try-reread', headless = args.includes('--headless');
const clip = fileURLToPath(new URL('../../data/cache/mocap/clips/wave-ok-sophie.y4m', import.meta.url));
const { browser, page } = await realBrowser({ headless, size: [1500, 860], viewport: { width: 1480, height: 760 }, permissions: ['camera'],
  args: ['--force_high_performance_gpu', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${clip}`] });
page.on('pageerror', (e) => console.log('page error:', e.message));
// (the three views played together, looping, standing for the camera once asked; every sample the capture shows kept)
const VIEWS = '/data/cache/mocap/clips/wave-ok-sophie';
await page.addInitScript((VIEWS) => {
  let started = null;
  window.views = () => (started ??= (async () => {
    const videos = [1, 2, 3].map((k) => Object.assign(document.createElement('video'), { src: `${VIEWS}-cam${k}.webm`, muted: true, loop: true, playsInline: true }));
    for (const v of videos) { v.style.cssText = 'position:fixed;width:4px;height:4px;opacity:0.01'; document.body.appendChild(v); }
    await Promise.all(videos.map((v) => new Promise((r) => v.addEventListener('canplay', r, { once: true }))));
    await Promise.all(videos.map((v) => v.play()));
    return { videos, streams: videos.map((v) => v.captureStream()) };
  })());
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => (window.fromViews && c?.video ? (await window.views()).streams[0].clone() : real(c));
  const poll = new MessageChannel(); let last = null;
  poll.port1.onmessage = () => { const s = globalThis.aya?.mocap?.latest; if (s && s !== last && window.shown) { last = s; window.shown.push({ time: s.time, fused: !!s.room, world: s.body?.world?.map((p) => p.slice(0, 3)) }); } poll.port2.postMessage(0); };
  poll.port2.postMessage(0);
}, VIEWS);
await page.goto(`${ayaUrl()}/?workspace=mocap&project=${project}`, { timeout: 300000 });
await page.waitForFunction(() => { try { return globalThis.aya.mocap.session.character; } catch { return false; } }, null, { timeout: 300000, polling: 500 });

const takes = () => page.evaluate(() => Object.keys(globalThis.aya.mocap.takes()));
const quality = (id) => page.evaluate((i) => { const { grade, skate, jitter, floating } = globalThis.aya.mocap.takes()[i].quality; return { grade, skate, jitter, floating }; }, id);
const framesOf = (id) => page.evaluate((i) => globalThis.aya.mocap.takes()[i].frames, id);
const reread = (take, preset) => page.evaluate(({ take, preset }) => globalThis.aya.mocap.run('mocap.take_reread', { take, preset }), { take, preset });
// (a take recorded for `seconds` with the Clip editor's Record, the camera then stopped)
async function record(seconds) {
  const was = (await takes()).length;
  await page.click('[data-record]'); await page.waitForTimeout(seconds * 1000); await page.click('[data-record]');
  await page.waitForFunction((w) => !globalThis.aya.clips.editor.recording && Object.keys(globalThis.aya.mocap.takes()).length > w, was, { timeout: 300000, polling: 500 });
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  return (await takes()).at(-1);
}
const startCamera = async () => {
  await page.getByRole('button', { name: 'Camera', exact: true }).click();
  await page.waitForFunction(() => globalThis.aya.mocap.stats.fps > 0, null, { timeout: 60000, polling: 250 }).catch(async (e) => { console.log(await page.evaluate(() => { const { capture, stats } = globalThis.aya.mocap; const v = document.querySelector('video'); return JSON.stringify({ source: capture.source, status: capture.status, fps: stats.fps, delegate: capture.delegate, took: capture.took, video: v && { stream: !!v.srcObject, src: v.src, paused: v.paused, w: v.videoWidth } }); })); throw e; });
};
// how far one take's frames lie from another's over the frames both have: the root (cm) and each bone's turn (degrees)
function apart(a, b) {
  const n = Math.min(a.length, b.length); let root = 0, turn = 0, bones = 0;
  for (let f = 0; f < n; f++) {
    root += Math.hypot(...a[f].root.map((v, c) => v - b[f].root[c]));
    a[f].q.forEach((q, j) => { const d = Math.abs(q.reduce((s, v, c) => s + v * b[f].q[j][c], 0)); turn += (2 * Math.acos(Math.min(1, d)) * 180) / Math.PI; bones++; });
  }
  return { root: +((100 * root) / n).toFixed(1), bones: +(turn / bones).toFixed(1), frames: [a.length, b.length] };
}
const line = (q) => `${q.grade}, foot slide ${q.skate} m/s, jitter ${q.jitter} m/s², floating ${Math.round(100 * q.floating)}%`;

// ---- one camera
await startCamera();
const one = await record(6.5), live = await framesOf(one), recorded = await quality(one);
await reread(one, 'live'); const atLive = await quality(one), liveApart = apart(live, await framesOf(one));
await reread(one, 'best'); const atBest = await quality(one);
console.log(`one camera, recorded: ${line(recorded)}`);
console.log(`one camera, read again at Live: ${line(atLive)}; from the live frames ${JSON.stringify(liveApart)}`);
console.log(`one camera, read again at Best: ${line(atBest)}`);

// ---- three cameras: the rendered views as the camera and two phones on their true rig
const truth = await page.evaluate(async (VIEWS) => (await fetch(`${VIEWS}-rig.json`)).json(), VIEWS);
const shown = async (act) => { await page.evaluate(() => { window.shown = []; }); await act(); return page.evaluate(() => { const s = window.shown; window.shown = null; return s.filter((x) => x.world); }); };
await page.evaluate(() => { window.fromViews = true; });
await startCamera();
const main = await page.evaluate(() => globalThis.aya.mocap.capture.camera);
await page.evaluate(async ({ main, rig }) => {
  const { phones } = await import('/src/mocap/phones.js'), { streams } = await window.views(), ids = [main, 'phone:cam2', 'phone:cam3'];
  for (const k of [1, 2]) phones.list.push({ id: ids[k], name: `Camera ${k + 1}`, state: 'connected', stream: streams[k] });
  globalThis.aya.mocap.several.rig = { ...rig, cameras: rig.cameras.map((c, k) => ({ ...c, id: ids[k] })), error: 1, quality: 'good' };
}, { main, rig: truth.rig });
await page.waitForFunction(() => globalThis.aya.mocap.several.views.length === 2 && globalThis.aya.mocap.several.views.every((v) => globalThis.aya.mocap.several.seen[v.id]?.fps > 0), null, { timeout: 120000, polling: 500 });
await page.waitForTimeout(3000);
// (recorded from just after the views loop, so the take lies within one loop)
await page.waitForFunction(async () => Math.abs((await window.views()).videos[0].currentTime - 0.4) < 0.15, null, { timeout: 30000, polling: 20 });
let three; const liveShown = await shown(async () => { three = await record(6.5); });
const sides = await page.evaluate((i) => globalThis.aya.mocap.takes()[i].sides.length, three), fused = await framesOf(three);
const atLive3 = await shown(() => reread(three, 'live'));
const threeApart = apart(fused, await framesOf(three)), liveQ3 = await quality(three);
const atBest3 = await shown(() => reread(three, 'best')), bestQ3 = await quality(three);
await browser.close();

// each sample set's joints against the rendered ones: 12 body joints about the hips' middle, in the main camera's axes,
// mm, the set placed on the clip's clock by the offset that fits it best; and the wrists'
const PAIRS = { 11: 'LeftArm', 12: 'RightArm', 13: 'LeftForeArm', 14: 'RightForeArm', 15: 'LeftHand', 16: 'RightHand', 23: 'LeftUpLeg', 24: 'RightUpLeg', 25: 'LeftLeg', 26: 'RightLeg', 27: 'LeftFoot', 28: 'RightFoot' };
const sub = (a, b) => a.map((v, c) => v - b[c]), mid = (a, b) => a.map((v, c) => (v + b[c]) / 2), dist = (a, b) => Math.hypot(...sub(a, b));
const n = truth.joints.length, LOOP = n / truth.fps, R = truth.rig.cameras[0].R;
const about = (at) => { const hips = mid(at(23), at(24)); return Object.fromEntries(Object.keys(PAIRS).map((m) => [m, sub(at(m), hips)])); };
function trueAt(t) {
  const u = (((t % LOOP) + LOOP) % LOOP) * truth.fps, i = Math.floor(u) % n, j = (i + 1) % n, k = u - Math.floor(u);
  return about((m) => mulv(R, truth.joints[i][PAIRS[m]].map((v, c) => v * (1 - k) + truth.joints[j][PAIRS[m]][c] * k)));
}
const mean = (list, f) => list.reduce((a, x) => a + f(x), 0) / list.length;
const off = (s, o, joints = Object.keys(PAIRS)) => { const t = trueAt(s.time + o), w = about((m) => s.world[m]); return mean(joints, (m) => dist(t[m], w[m])); };
function fromTruth(set) {
  let best = 0, low = Infinity;
  for (let o = 0; o < LOOP; o += 1 / 60) { const e = mean(set.filter((_, i) => i % 3 === 0), (s) => off(s, o)); if (e < low) [low, best] = [e, o]; }
  for (let o = best - 0.02; o <= best + 0.02; o += 0.002) { const e = mean(set, (s) => off(s, o)); if (e < low) [low, best] = [e, o]; }
  return { mm: Math.round(1000 * low), wrists: Math.round(1000 * mean(set, (s) => off(s, best, [15, 16]))) };
}
// (those fused from several cameras: a re-read shows the main camera's alone as it reads, before placing them)
const [liveMm, rereadMm, bestMm] = [liveShown, atLive3, atBest3].map((set) => fromTruth(set.filter((x) => x.fused)));
console.log(`three cameras: ${sides} videos beside the main one; live ${JSON.stringify(liveMm)} mm from the truth`);
console.log(`three cameras, read again at Live: ${line(liveQ3)}; ${JSON.stringify(rereadMm)} mm from the truth; from the live frames ${JSON.stringify(threeApart)}`);
console.log(`three cameras, read again at Best: ${line(bestQ3)}; ${JSON.stringify(bestMm)} mm from the truth`);

assert.equal(sides, 2, 'the cameras beside the main one are recorded with the take');
// (live skips frames the re-read reads)
assert.ok(liveApart.bones < 8, 'a Live read gives the frames solved live, within a few degrees');
assert.ok(atBest.skate <= atLive.skate * 1.1 && atBest.jitter <= atLive.jitter * 1.1 && atBest.floating <= atLive.floating + 0.01, 'Best reads at least as well as Live');
assert.ok(liveMm.mm < 50 && rereadMm.mm < 50, 'three cameras place the joints within 5 cm, live and read again');
assert.ok(Math.abs(rereadMm.mm - liveMm.mm) < 15 && threeApart.bones < 10, 'three cameras read again at Live give the frames placed live');
assert.ok(bestMm.mm <= rereadMm.mm + 2 && bestQ3.jitter <= liveQ3.jitter * 1.25 && bestQ3.floating <= liveQ3.floating + 0.01, 'Best reads three cameras at least as well as Live');
console.log('reread ok');
