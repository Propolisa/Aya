// The Mocap workspace live, on Chromium's fake camera playing the test clip (clip.mjs): the camera on, a Mocap layer on
// the playing Character, the character walked ahead, seen from in front, while the clip waves and makes an OK sign. Prints frames a
// second, inference and camera-to-character latency; writes a picture of the workspace and a GIF of it.
// Usage: AYA=https://localhost:<port> node scripts/mocap/live.mjs <project> <out prefix> [--headless]
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from '../browser.mjs';

const args = process.argv.slice(2), [project, out] = args.filter((a) => !a.startsWith('--')), headless = args.includes('--headless');
const CLIP = fileURLToPath(new URL('../../data/cache/mocap/clips/wave-ok.y4m', import.meta.url)), SHOTS = `${out}-frames`;
import { FFMPEG } from '../ffmpeg.mjs';
rmSync(SHOTS, { recursive: true, force: true }); mkdirSync(SHOTS, { recursive: true });

const { browser, page } = await realBrowser({ headless, size: [1500, 860], viewport: { width: 1480, height: 760 }, permissions: ['camera'],
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${CLIP}`] });
page.on('pageerror', (e) => console.log('page error:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()); });
await page.goto(`${ayaUrl('https')}/?workspace=mocap&project=${project}`);
await page.waitForFunction(() => { try { return globalThis.aya.mocap.session.character; } catch { return false; } }, null, { timeout: 180000, polling: 500 });
console.log('gpu:', await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'), d = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(d.UNMASKED_RENDERER_WEBGL); }));
await page.getByRole('button', { name: 'Camera' }).click();
await page.waitForFunction(() => globalThis.aya.mocap.stats.fps > 0, null, { timeout: 120000, polling: 250 });
await page.waitForTimeout(1500);
// (a camera of the check's own in front of her at chest height, moving with her as she walks ahead, and one close on her
// right hand from in front and outside, where an OK sign's ring shows;
// the pointer over the Mocap editor, which binds no keys, so W walks)
await page.evaluate(() => {
  const scene = window.ayaViewport.camera.getScene(), B = window.BABYLON, mask = window.ayaViewport.camera.layerMask;
  const front = new B.UniversalCamera('mocap check', new B.Vector3(0, 1.4, 2), scene), close = new B.UniversalCamera('mocap check hand', new B.Vector3(0, 1.4, 2), scene);
  Object.assign(front, { fov: 0.75, minZ: 0.05, layerMask: mask }); Object.assign(close, { fov: 0.5, minZ: 0.02, layerMask: mask, viewport: new B.Viewport(0.58, 0.5, 0.4, 0.5) });
  const hand = scene.transformNodes.find((n) => /RightHand$/.test(n.name)), chest = scene.transformNodes.find((n) => /Spine2$/.test(n.name));
  scene.onBeforeRenderObservable.add(() => {
    const [{ at, heading }] = globalThis.aya.cast(), ahead = new B.Vector3(Math.sin(heading), 0, Math.cos(heading)), h = hand.getAbsolutePosition();
    front.position.set(at[0] + ahead.x * 2.4, at[1] + 0.55, at[2] + ahead.z * 2.4); front.setTarget(new B.Vector3(at[0], at[1] + 0.45, at[2]));
    const inward = chest.getAbsolutePosition().subtract(h); inward.y = 0; inward.normalize();
    close.position.copyFrom(h.add(ahead.scale(0.4)).add(inward.scale(-0.4)).add(new B.Vector3(0, 0.1, 0))); close.setTarget(h.add(new B.Vector3(0, 0.1, 0)));
    scene.activeCameras = [front, close];
  });
});
await page.locator('[data-mocap-video]').hover();
await page.keyboard.down('KeyW');
// (speed and latency over 8 s with nothing else asked of the page, then pictures through a loop of the clip)
await page.waitForTimeout(8000);
const stats = await page.evaluate(() => ({ ...globalThis.aya.mocap.stats, delegate: globalThis.aya.mocap.capture.delegate, status: globalThis.aya.mocap.capture.status }));
console.log(`live: ${stats.fps.toFixed(1)} fps, inference ${stats.inference.toFixed(1)} ms, camera to hand ${stats.latency.toFixed(1)} ms (medians), ${stats.delegate} ${stats.status}`);
const started = Date.now(); let k = 0;
while (Date.now() - started < 7000) await page.screenshot({ path: join(SHOTS, `${String(k++).padStart(4, '0')}.png`), clip: { x: 0, y: 52, width: 1480, height: 420 } });
await page.keyboard.up('KeyW');
await page.screenshot({ path: `${out}.png` });
await browser.close();
execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-framerate', String(k / 7), '-i', join(SHOTS, '%04d.png'), '-vf', 'scale=1000:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer', `${out}.gif`]);
console.log(`written ${out}.png and ${out}.gif`);
