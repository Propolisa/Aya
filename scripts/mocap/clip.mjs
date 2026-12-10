// Records a Mocap test clip (clip.html) frame by frame: data/cache/mocap/clips/<clip>-<model>.{y4m,webm} at 30 fps, the
// y4m for Chromium's fake camera (--use-file-for-fake-video-capture), the webm for Open Video. With CAMERAS (each
// "azimuth,height,distance", ";" between them) one clip a camera, <clip>-<model>-cam<k>, and <clip>-<model>-rig.json:
// the cameras as aya's rig has them, from the first, and her joints in each frame (m, the rig's axes).
// Usage: [MODEL=Sophie|Adam] [CAMERAS="0,1.3,3;90,1.3,3;-90,1.3,3"] node scripts/mocap/clip.mjs <port> [seconds] [clip: wave-ok | clap | fist-ok | march | contacts | gestures]
// (FFMPEG: an ffmpeg executable, else the bylonder checkout's)
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { realBrowser } from '../browser.mjs';
import { targetsOn, measured as measureGestures } from './gestures.mjs';

const [port = 5515, seconds = 6] = process.argv.slice(2, 4).map(Number), CLIP = process.argv[4] ?? 'wave-ok', FPS = 30;
const MODEL = process.env.MODEL ?? 'Sophie', NAME = `${CLIP}-${MODEL.toLowerCase()}`, CAMERAS = process.env.CAMERAS?.split(';');
const OUT = fileURLToPath(new URL('../../data/cache/mocap/clips/', import.meta.url));
import { FFMPEG } from '../ffmpeg.mjs';

// the clip seen from a camera (none: the default one) as <name>.{y4m,webm}; the page, still open
async function recorded(name, camera) {
  const frames = join(OUT, camera ? `frames-${name}` : 'frames');
  rmSync(frames, { recursive: true, force: true }); mkdirSync(frames, { recursive: true });
  const { browser, page } = await realBrowser({ headless: true, viewport: { width: 1280, height: 720 } });
  await page.goto(`http://localhost:${port}/scripts/mocap/clip.html?clip=${CLIP}&model=${MODEL}${camera ? `&camera=${camera}` : ''}`);
  await page.waitForFunction(() => window.ready, null, { timeout: 60000 });
  if (CLIP === 'gestures') await page.evaluate((t) => { window.targets = t; }, targetsOn(await page.evaluate(() => window.joints())));
  // (her shaders compiled before the first frame, so it shows her)
  if (camera) await page.evaluate(() => BABYLON.Engine.LastCreatedScene.whenReadyAsync());
  const joints = [];
  for (let i = 0; i < seconds * FPS; i++) {
    await page.evaluate((t) => window.poseAt(t), i / FPS);
    await page.locator('#view').screenshot({ path: join(frames, `${String(i).padStart(4, '0')}.png`) });
    if (camera) joints.push(await page.evaluate(() => Object.fromEntries(Object.entries(window.joints()).map(([k, [x, y, z]]) => [k, [x, y, -z]]))));
    if (i % 30 === 0) console.log(`${name} ${i / FPS} s`);
  }
  const input = ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(frames, '%04d.png')];
  execFileSync(FFMPEG, [...input, '-pix_fmt', 'yuv420p', join(OUT, `${name}.y4m`)]);
  execFileSync(FFMPEG, [...input, '-c:v', 'libvpx-vp9', '-b:v', '3M', '-pix_fmt', 'yuv420p', join(OUT, `${name}.webm`)]);
  if (camera) rmSync(frames, { recursive: true, force: true });
  console.log(`written ${join(OUT, `${name}.y4m`)} and .webm`);
  return { browser, page, joints };
}

if (CAMERAS) {
  const cameras = [];
  let joints;
  for (const [k, camera] of CAMERAS.entries()) {
    const seen = await recorded(`${NAME}-cam${k + 1}`, camera);
    cameras.push({ id: `cam${k + 1}`, ...(await seen.page.evaluate(() => window.view())), offset: 0 }); joints ??= seen.joints;
    await seen.browser.close();
  }
  writeFileSync(join(OUT, `${NAME}-rig.json`), JSON.stringify({ fps: FPS, rig: { cameras, floor: { up: [0, 1, 0], height: 0 } }, joints }));
  console.log(`written ${join(OUT, `${NAME}-rig.json`)}`);
} else {
  const { browser, page } = await recorded(NAME);
  // (the contacts clip's poses and the person's measures in each, mid hold: <clip>.json)
  if (CLIP === 'contacts') {
    const { hold, ease, poses } = await page.evaluate(() => window.contacts), measured = [];
    for (const [i, name] of poses.entries()) { await page.evaluate((t) => window.poseAt(t), i * (hold + ease) + hold / 2); measured.push({ name, ...(await page.evaluate(() => window.measure())) }); }
    writeFileSync(join(OUT, `${NAME}.json`), JSON.stringify(measured, null, 1));
  }
  // (the gestures clip's poses and how far each hand lies from its target in each, mid hold: <clip>.json)
  if (CLIP === 'gestures') {
    const { hold, ease, poses } = await page.evaluate(() => window.gestures), kept = [];
    for (const [i, name] of poses.entries()) { await page.evaluate((t) => window.poseAt(t), i * (hold + ease) + hold / 2); kept.push({ name, contacts: measureGestures(name, await page.evaluate(() => window.joints())) }); }
    writeFileSync(join(OUT, `${NAME}.json`), JSON.stringify(kept, null, 1));
  }
  await browser.close();
}
