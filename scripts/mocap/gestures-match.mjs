// The Mocap layer's contacts on the gestures clip (clip.mjs ... gestures): both hands over the eyes, a hand over the
// mouth, a finger on the lips, a hand to the ear, a salute, palms together, hands on the hips. Both hands follow the
// camera (arms by angles, hands by positions), first Pose first, then Gesture first. For each pose, how far each judged
// hand's end lies from its target on the Character (hand lengths, gestures.mjs) beside the person's (<clip>.json), the
// contacts the header shows, and a sheet: the camera's frame, then the Character's face from the front at each end.
// Usage: node scripts/mocap/clip.mjs <port> 21.6 gestures, then
// AYA=http://localhost:<port> node scripts/mocap/gestures-match.mjs <project> <sheet.png> [--headless]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { realBrowser } from '../browser.mjs';
import { measured } from './gestures.mjs';

const args = process.argv.slice(2), [project, sheet] = args.filter((a) => !a.startsWith('--')), headless = args.includes('--headless');
const clip = (ext) => fileURLToPath(new URL(`../.cache/mocap/clips/gestures.${ext}`, import.meta.url));
// (s: a loop of the clip, 8 poses of 2.7 s, and a little more)
const person = JSON.parse(readFileSync(clip('json'), 'utf8')), LOOP = 22.5;
const { browser, page } = await realBrowser({ headless, size: [1500, 860], viewport: { width: 1480, height: 760 }, permissions: ['camera'],
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${clip('y4m')}`] });
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.goto(`${process.env.AYA ?? 'https://localhost:5515'}/?workspace=mocap&project=${project}`);
await page.waitForFunction(() => { try { return globalThis.aya.mocap.session.character; } catch { return false; } }, null, { timeout: 300000, polling: 500 });
await page.evaluate(() => { globalThis.aya.mocap.capture.face = true; });
await page.getByRole('button', { name: 'Camera', exact: true }).click();
await page.waitForFunction(() => globalThis.aya.mocap.stats.fps > 0, null, { timeout: 120000, polling: 250 });
await page.waitForTimeout(1500);
// (the check's camera: in front of the Character, framing its head and chest)
await page.evaluate(() => {
  const scene = window.ayaViewport.camera.getScene(), B = window.BABYLON, front = new B.UniversalCamera('mocap check', B.Vector3.Zero(), scene);
  Object.assign(front, { fov: 0.5, minZ: 0.05, layerMask: window.ayaViewport.camera.layerMask });
  scene.onBeforeRenderObservable.add(() => {
    const [{ at, heading }] = globalThis.aya.cast(), ahead = new B.Vector3(Math.sin(heading), 0, Math.cos(heading));
    front.position.set(at[0] + ahead.x * 1.4, at[1] + 0.55, at[2] + ahead.z * 1.4); front.setTarget(new B.Vector3(at[0], at[1] + 0.45, at[2]));
    scene.activeCameras = [front];
  });
});
// the clip's pose now (the block at the frame's bottom left), the Character's joints by name and the contacts listed
const read = () => page.evaluate(() => {
  const video = document.querySelector('[data-mocap-video]'), c = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(video, 4, video.videoHeight - 24, 16, 16, 0, 0, 1, 1);
  const nodes = window.ayaViewport.camera.getScene().transformNodes.filter((n) => /mixamorig\d*:/.test(n.name)), head = nodes.find((n) => /:Head$/.test(n.name)), B = window.BABYLON;
  const joints = { ...Object.fromEntries(nodes.map((n) => [n.name.replace(/^.*:/, ''), n.getAbsolutePosition().asArray()])), HeadLeft: head.getAbsolutePosition().add(B.Vector3.TransformNormal(new B.Vector3(1, 0, 0), head.getWorldMatrix()).normalize()).asArray() };
  return { pose: Math.round(g.getImageData(0, 0, 1, 1).data[0] / 30) - 1, joints, said: [...document.querySelectorAll('[data-mocap-contact]')].map((e) => e.textContent.trim()) };
});
const pictures = async () => {
  const frame = await page.evaluate(() => { const v = document.querySelector('[data-mocap-video]'), c = Object.assign(document.createElement('canvas'), { width: 480, height: 270 }); c.getContext('2d').drawImage(v, 0, 0, 480, 270); return c.toDataURL('image/jpeg', 0.85); });
  const box = await page.evaluate(() => { const r = window.ayaViewport.camera.getScene().getEngine().getRenderingCanvas().getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
  return { frame, view: `data:image/jpeg;base64,${(await page.screenshot({ clip: box, type: 'jpeg', quality: 85 })).toString('base64')}` };
};
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const ENDS = { pose: 0, gesture: 1 }, found = {};
for (const [end, share] of Object.entries(ENDS)) {
  const hands = { right_hand: share, left_hand: share };
  await page.evaluate((g) => globalThis.aya.mocap.setMatch({ head: 'off', torso: 'off', right_arm: 'angles', left_arm: 'angles', right_hand: 'positions', left_hand: 'positions', legs: 'off', gesture: { head: 0.5, torso: 0.5, right_arm: 1, left_arm: 1, legs: 0, ...g } }), hands);
  const seen = {}, shots = {}, said = {}, started = Date.now();
  let pose = -1, since = 0;
  while (Date.now() - started < LOOP * 1000) {
    const r = await read(), now = (Date.now() - started) / 1000;
    if (r.pose !== pose) { pose = r.pose; since = now; continue; }
    const name = person[pose]?.name, held = now - since;
    if (!name || held < 1) continue;
    (seen[name] ??= []).push(measured(name, r.joints)); (said[name] ??= new Set()); r.said.forEach((s) => said[name].add(s));
    if (!shots[name] && held > 1.4) shots[name] = await pictures();
  }
  found[end] = Object.fromEntries(Object.entries(seen).map(([name, list]) => [name, { shot: shots[name], said: [...said[name]], far: list[0].map((_, k) => median(list.map((m) => m[k].far))) }]));
}
const fixed = (v) => (v === undefined ? '-' : v.toFixed(2));
const line = (p) => p.contacts.map((c, k) => `${c.id} (${c.end}) ${fixed(c.far)} / ${fixed(found.pose[p.name]?.far[k])} / ${fixed(found.gesture[p.name]?.far[k])}`).join(', ');
const judged = person.filter((p) => p.contacts.length);
console.log('pose: target (end) person / pose first / gesture first (hand lengths); contacts shown at gesture first');
for (const p of judged) console.log(`${p.name}: ${line(p)}; ${found.gesture[p.name]?.said.join(', ') || 'none'}`);
const rows = judged.map((p) => `<div class="row"><b>${p.name}<br><small>${line(p).replaceAll(', ', '<br>')}<br><i>${found.gesture[p.name]?.said.join('<br>') ?? ''}</i></small></b>
  <img src="${found.gesture[p.name]?.shot?.frame ?? ''}"><img src="${found.pose[p.name]?.shot?.view ?? ''}"><img src="${found.gesture[p.name]?.shot?.view ?? ''}"></div>`).join('');
const out = await browser.newPage({ viewport: { width: 1400, height: 400 } });
await out.setContent(`<style>body{margin:0;background:#222;color:#ddd;font:13px sans-serif}.row{display:flex;gap:6px;align-items:center;padding:3px}b{width:200px}img{height:200px}</style>
  <div class="row"><b>pose: person / pose first / gesture first</b>camera, then the Character at Pose first and at Gesture first</div>${rows}`);
await out.screenshot({ path: sheet, fullPage: true });
await browser.close();
