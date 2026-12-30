// A Recording rendered frame by frame in one or more projects (each project's settings, its cloth on its own Collider),
// from a Free view locked to the character at each angle, then the projects side by side per angle, the angles one
// after another, as a video. Render Frame draws each step once and reads the canvas, so every run renders the same
// pictures; it runs in the owner's Chrome, headed on Desktop 2 (headless stalls here).
// Usage: node scripts/render-recording.mjs <recording> <out.mp4> --projects a,b [--labels "A,B"]
//   [--angles "back:0,78,2.4;side:90,78,2.4"] (name: degrees round from behind, degrees of tilt, m away) [--every 2] [--size 760x700]
//   [--angles none] [--follow] each angle then a chase view as the Swim Camera follows, stepped with the render: its pivot eased after
//   the hips, swinging behind the way the character goes, up and down too, and opening with speed
import { mkdirSync, rmSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { realBrowser, ayaUrl } from './browser.mjs';
import { readRecording } from './review.mjs';
import { levelQuery } from '../src/motions/review.commands.js';

const args = process.argv.slice(2), flag = (name, or) => { const i = args.indexOf(name); return i < 0 ? or : args[i + 1]; };
const [REC, OUT] = args, projects = flag('--projects', 'project').split(','), labels = flag('--labels', projects.join(',')).split(',');
const angles = flag('--angles', 'back:0,78,2.4;side:90,78,2.4;front:180,78,2.4;three-quarter:40,55,2.8').split(';').filter((a) => a !== 'none').map((a) => { const [name, v] = a.split(':'); return { name, view: v.split(',').map(Number) }; }).concat(args.includes('--follow') ? [{ name: 'follow', view: [0, 75, 3.5] }] : []);
const every = +flag('--every', 2), WORK = join(dirname(OUT), 'render-frames'), FF = new URL('../.tools/ffmpeg/ffmpeg.exe', import.meta.url).pathname.slice(1);
const SIZE = flag('--size', '760x700').split('x').map(Number);
// the chase view placed for the next frame by the Swim Camera preset, its pivot eased after the hips; the Free view's lock
// carries it on with the character through the step
const follows = async ({ dt }) => {
  const [{ viewport }, { cameraPreset, glide, leadView }, { sceneWorld }] = await Promise.all([import('/src/viewport/stage.js'), import('/src/motion/camera.js'), import('/src/viewport/view.js')]);
  const c = cameraPreset('swim'), cam = viewport.camera, V = BABYLON.Vector3, hips = globalThis.aya.cast()[0].joints().Hips;
  const s = (globalThis.chase ??= { lead: leadView(), follow: hips.map((v) => [v, 0]), alpha: cam.alpha, fov: cam.fov });
  glide(s, hips, dt, c.patience, c.distance); s.pivot = s.follow.map(([v]) => v);
  const { alpha, beta, reach, zoom, bank } = s.lead.update(dt, { position: hips, alpha: s.alpha, player: Math.PI / 2, pivot: s.pivot, distance: c.distance, world: sceneWorld(), c }), distance = Math.min(reach, c.distance); s.alpha = alpha;
  const look = new V(Math.cos(alpha) * Math.sin(beta), Math.cos(beta), Math.sin(alpha) * Math.sin(beta)), target = V.FromArray(s.pivot);
  cam.fov = s.fov * zoom; cam.upVector = V.Up().applyRotationQuaternion(BABYLON.Quaternion.RotationAxis(look, bank)).normalize();
  cam.target.copyFrom(target); cam.radius = distance; cam.setPosition(target.add(look.scale(distance)));
};

async function renderProject(project, p) {
  const { browser, page } = await realBrowser({ size: SIZE, shaders: true, viewport: { width: SIZE[0], height: SIZE[1] } });
  page.on('pageerror', (e) => console.log(project, 'page error:', e.stack));
  const run = (name, input) => page.evaluate(([n, i]) => globalThis.aya.clips.run(n, i), [name, input]);
  try {
    // (in the Recording's level and on its Character, so its frames play in the 3D Viewport)
    const rec = readRecording(`${project}/${REC}`), query = new URLSearchParams({ project, workspace: 'play', ...(rec?.level ? levelQuery(rec.level) : {}), ...(rec?.runtime ? { runtime: rec.runtime } : {}) });
    await page.goto(`${ayaUrl()}/?${query}`, { timeout: 180000 });
    await page.waitForFunction(() => globalThis.aya?.cast?.().length > 0, null, { timeout: 180000, polling: 500 });
    await run('recording.open', { recording: REC });
    for (const [k, { name, view }] of angles.entries()) {
      const dir = join(WORK, `${p}`, `${k}`);
      rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
      await page.evaluate(async () => (await import('/src/timeline/live.js')).scrubTo(0));
      // (a frame drawn at the start, so the view is placed from where the character stands there)
      await run('timeline.render_frame', { frames: 0 });
      await run('view3d.view_lock', { view: { around: view[0], tilt: view[1], distance: view[2] } });
      console.log(name, await page.evaluate(async () => (await import('/src/geometry/cloth/solver.js')).simulationRun()?.text));
      let n = 0, started = Date.now();
      const times = [];
      for (let frame = await run('timeline.render_frame', { frames: 0 }); !frame.end; frame = await run('timeline.render_frame', { frames: every })) {
        writeFileSync(join(dir, `${String(n++).padStart(4, '0')}.jpg`), Buffer.from(frame.image.split(',')[1], 'base64'));
        times.push(frame.time);
        if (name === 'follow') await page.evaluate(follows, { dt: every / 30 });
      }
      writeFileSync(join(dir, 'times.json'), JSON.stringify(times));
      console.log(project, name, n, 'frames in', ((Date.now() - started) / 1000).toFixed(0), 's');
    }
  } catch (e) {
    console.log(project, 'failed:', e.message.split('\n')[0], await page.evaluate(async () => { const S = await import('/src/geometry/cloth/solver.js'); return `switching ${S.switchingStores()} at ${(await import('/src/timeline/live.js')).timeline.time}`; }));
    throw e;
  } finally { await browser.close(); }
}
for (const [p, project] of projects.entries()) await renderProject(project, p);

// (the projects side by side, labelled, at the Recording's own pace)
const F = 'C\\:/Windows/Fonts/arial.ttf';
// (the frames at the pace they were drawn at: the Recording's own times)
const paceOf = (dir) => { const t = JSON.parse(readFileSync(join(dir, 'times.json'), 'utf8')); return String((t.length - 1) / (t.at(-1) - t[0])); };
const label = (t) => `drawtext=fontfile='${F}':text='${t.replace(/[':]/g, ' ')}':x=10:y=10:fontsize=18:fontcolor=white:box=1:boxcolor=black@0.55`;
const parts = angles.map(({ name }, k) => {
  const file = join(WORK, `angle${k}.mp4`), n = Math.min(...projects.map((_, p) => JSON.parse(readFileSync(join(WORK, `${p}`, `${k}`, 'times.json'), 'utf8')).length));
  const inputs = projects.flatMap((_, p) => ['-framerate', paceOf(join(WORK, `${p}`, `${k}`)), '-i', join(WORK, `${p}`, `${k}`, '%04d.jpg')]);
  const each = projects.map((_, p) => `[${p}]trim=end_frame=${n},${label(`${labels[p]}, ${name}`)}[v${p}]`).join(';');
  const stack = projects.length > 1 ? `;${projects.map((_, p) => `[v${p}]`).join('')}hstack=${projects.length},fps=30,crop=trunc(iw/2)*2:trunc(ih/2)*2` : ';[v0]fps=30,crop=trunc(iw/2)*2:trunc(ih/2)*2';
  execFileSync(FF, ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', each + stack, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
  return file;
});
writeFileSync(join(WORK, 'list.txt'), parts.map((f) => `file '${f.replace(/\\/g, '/')}'`).join('\n'));
execFileSync(FF, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(WORK, 'list.txt'), '-c', 'copy', OUT]);
console.log('rendered', OUT);
