// The Mocap layer's arms matched by angles and by positions on the contacts clip (clip.mjs ... contacts): a hand on the
// chest, a clap, a hand on the cheek, fists, OK signs, a hand on the chest with the other on the cheek. For each pose,
// the Character's measures (hand lengths: palm to chest, face or other palm, fingertips to palm, thumb to index) beside
// the person's (the clip's own, <clip>.json), and a sheet of the camera's frame beside the Character from the front,
// by angles and by positions, a close view of its right hand inset.
// Usage: node scripts/mocap/clip.mjs <port> 18.9 contacts, then
// AYA=http://localhost:<port> node scripts/mocap/match.mjs <project> <sheet.png> [--headless]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from '../browser.mjs';

const args = process.argv.slice(2), [project, sheet] = args.filter((a) => !a.startsWith('--')), headless = args.includes('--headless');
const clip = (ext) => fileURLToPath(new URL(`../.cache/mocap/clips/contacts.${ext}`, import.meta.url));
// (s: a loop of the clip, 7 poses of 2.7 s, and a pose more)
const person = JSON.parse(readFileSync(clip('json'), 'utf8')), LOOP = 22;
// (each pose's measures: what its contact or hand shape is judged by)
const JUDGED = { chest: ['chest'], clap: ['clap'], face: ['face'], fist: ['closure'], ok: ['ok', 'closure'], both: ['leftChest', 'face'] };
const { browser, page } = await realBrowser({ headless, size: [1500, 860], viewport: { width: 1480, height: 760 }, permissions: ['camera'],
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${clip('y4m')}`] });
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.goto(`${ayaUrl('https')}/?workspace=mocap&project=${project}`);
await page.waitForFunction(() => { try { return globalThis.aya.mocap.session.character; } catch { return false; } }, null, { timeout: 300000, polling: 500 });
await page.getByRole('button', { name: 'Camera', exact: true }).click();
await page.waitForFunction(() => globalThis.aya.mocap.stats.fps > 0, null, { timeout: 120000, polling: 250 });
await page.waitForTimeout(1500);
// (the check's own cameras: in front of the Character at its face, and close on its right hand, inset)
await page.evaluate(() => {
  const scene = window.ayaViewport.camera.getScene(), B = window.BABYLON, mask = window.ayaViewport.camera.layerMask;
  const front = new B.UniversalCamera('mocap check', B.Vector3.Zero(), scene), close = new B.UniversalCamera('mocap check hand', B.Vector3.Zero(), scene);
  Object.assign(front, { fov: 0.55, minZ: 0.05, layerMask: mask }); Object.assign(close, { fov: 0.5, minZ: 0.02, layerMask: mask, viewport: new B.Viewport(0.7, 0.6, 0.3, 0.4) });
  const hand = scene.transformNodes.find((n) => /RightHand$/.test(n.name));
  scene.onBeforeRenderObservable.add(() => {
    const [{ at, heading }] = globalThis.aya.cast(), ahead = new B.Vector3(Math.sin(heading), 0, Math.cos(heading)), h = hand.getAbsolutePosition();
    front.position.set(at[0] + ahead.x * 2.2, at[1] + 0.5, at[2] + ahead.z * 2.2); front.setTarget(new B.Vector3(at[0], at[1] + 0.45, at[2]));
    close.position.copyFrom(h.add(ahead.scale(0.45)).add(new B.Vector3(0, 0.05, 0))); close.setTarget(h);
    scene.activeCameras = [front, close];
  });
});
// the clip's pose now (the block at the frame's bottom left), and the Character's measures, as the clip's measure() takes them
const read = () => page.evaluate(() => {
  const video = document.querySelector('[data-mocap-video]'), c = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(video, 4, video.videoHeight - 24, 16, 16, 0, 0, 1, 1);
  const scene = window.ayaViewport.camera.getScene(), at = (name) => scene.transformNodes.find((n) => new RegExp(`(^|:)${name}$`).test(n.name)).getAbsolutePosition();
  const d = (a, b) => a.subtract(b).length(), length = (s) => d(at(`${s}Hand`), at(`${s}HandMiddle1`)), palm = (s) => at(`${s}Hand`).add(at(`${s}HandMiddle1`)).scale(0.5);
  const closure = (s) => ['Index', 'Middle', 'Ring', 'Pinky'].reduce((sum, f) => sum + d(at(`${s}Hand${f}4`), palm(s)), 0) / 4 / length(s), hl = length('Right');
  return { pose: Math.round(g.getImageData(0, 0, 1, 1).data[0] / 30) - 1, chest: d(palm('Right'), at('Spine2')) / hl, face: d(palm('Right'), at('Head')) / hl, clap: d(palm('Right'), palm('Left')) / hl,
    leftChest: d(palm('Left'), at('Spine2')) / length('Left'), closure: (closure('Right') + closure('Left')) / 2, ok: d(at('RightHandThumb4'), at('RightHandIndex4')) / hl };
});
// the camera's frame as it came, and the Character's view, as data URLs
const pictures = async () => {
  const frame = await page.evaluate(() => { const v = document.querySelector('[data-mocap-video]'), c = Object.assign(document.createElement('canvas'), { width: 480, height: 270 }); c.getContext('2d').drawImage(v, 0, 0, 480, 270); return c.toDataURL('image/jpeg', 0.85); });
  const box = await page.evaluate(() => { const r = window.ayaViewport.camera.getScene().getEngine().getRenderingCanvas().getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
  return { frame, view: `data:image/jpeg;base64,${(await page.screenshot({ clip: box, type: 'jpeg', quality: 85 })).toString('base64')}` };
};
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const PARTS = (arms) => ({ head: 'off', torso: 'off', right_arm: arms, left_arm: arms, right_hand: 'positions', left_hand: 'positions', legs: 'off' });
const found = {};
for (const arms of ['angles', 'positions']) {
  await page.evaluate((m) => globalThis.aya.mocap.setMatch(m), PARTS(arms));
  const seen = {}, shots = {}, started = Date.now();
  let pose = -1, since = 0;
  while (Date.now() - started < LOOP * 1000) {
    const r = await read(), now = (Date.now() - started) / 1000;
    if (r.pose !== pose) { pose = r.pose; since = now; continue; }
    const name = person[pose]?.name, held = now - since;
    if (!name || held < 0.9) continue;
    (seen[name] ??= []).push(r);
    if (!shots[name] && held > 1.3) shots[name] = await pictures();
  }
  found[arms] = Object.fromEntries(Object.entries(seen).map(([name, list]) => [name, { shot: shots[name], ...Object.fromEntries(Object.keys(list[0]).map((k) => [k, median(list.map((r) => r[k]))])) }]));
}
const fixed = (v) => (v === undefined ? '-' : v.toFixed(2));
const line = (p) => (JUDGED[p.name] ?? []).map((k) => `${k} ${fixed(p[k])} / ${fixed(found.angles[p.name]?.[k])} / ${fixed(found.positions[p.name]?.[k])}`).join(', ');
console.log('pose: measure person / angles / positions (hand lengths)');
for (const p of person.filter((p) => JUDGED[p.name])) console.log(`${p.name}: ${line(p)}`);
// (the sheet: a row a pose, the camera's frame, then the Character by angles and by positions)
const rows = person.filter((p) => JUDGED[p.name]).map((p) => `<div class="row"><b>${p.name}<br><small>${line(p).replaceAll(', ', '<br>')}</small></b>
  <img src="${found.positions[p.name]?.shot?.frame ?? ''}"><img src="${found.angles[p.name]?.shot?.view ?? ''}"><img src="${found.positions[p.name]?.shot?.view ?? ''}"></div>`).join('');
const out = await browser.newPage({ viewport: { width: 1400, height: 400 } });
await out.setContent(`<style>body{margin:0;background:#222;color:#ddd;font:13px sans-serif}.row{display:flex;gap:6px;align-items:center;padding:3px}b{width:170px}img{height:200px}</style>
  <div class="row"><b>pose: person / angles / positions</b>camera, then the Character by angles and by positions</div>${rows}`);
await out.screenshot({ path: sheet, fullPage: true });
await browser.close();
