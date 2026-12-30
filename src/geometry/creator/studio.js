// The Body workspace's room: the world faded to a plain backdrop, and the camera brought round to face the part worked on.
import { watch } from 'vue';
import { ui } from '@/ui/registry.js';
import { viewport } from '@/viewport/stage.js';
import { setView } from '@/playground/camera.js';
import { shapesOf } from '../aya/index.js';
import { restSkin } from '../collider-rest.js';
import { creating, creator, entryOf } from './creator.js';
import { dropFigure } from './figure.js';
import { lit } from './light-room.js';
import { comesFrom } from './photo-light.js';
import { REGIONS } from './regions.js';
import { shownScene } from './pointing.js';

const B = () => globalThis.BABYLON, NEAR = 0.9, FAR = 3.4, GLIDE = 450, WHOLE = 2.75;
let kept = null, usual = null, gliding = 0, faced = null, away = null, laid = '';
// (the room's light, turned to the face seen; laid again as another is chosen)
// (a photo's light is told in the body's own space; brought up by as much as the room's film takes off)
function fromPhoto(light) { const b = B(), skin = restSkin(); if (!skin) return null; const back = b.Matrix.Invert(b.Matrix.FromArray(skin, 0)); return (d) => { const v = b.Vector3.TransformNormal(b.Vector3.FromArray(d), back).normalize(); return comesFrom(light, [v.x, v.y, v.z]).map((c) => c / 0.68); }; }
function lights(on) { const f = on && faceOf(shownScene() ?? { children: [] }), photo = on && creator.light === 'Its Photo' ? entryOf()?.settings.aya?.gnm?.light : null, want = f ? `${creator.light} ${f.way.map((v) => v.toFixed(2))} ${photo ?? ''}` : ''; if (want === laid || (on && !f)) return; away?.(); away = on ? lit(viewport.scene, creator.light, f.way, photo && fromPhoto(photo)) : null; laid = want; }
function backdrop(on) {
  const s = viewport.scene; if (!s || !!kept === on) return;
  if (!on) { Object.assign(s, kept); kept = null; return; }
  kept = Object.fromEntries(['clearColor', 'fogMode', 'fogStart', 'fogEnd', 'fogColor'].map((k) => [k, s[k]?.clone?.() ?? s[k]])); const [r, g, b] = [0.27, 0.28, 0.31]; Object.assign(s, { clearColor: new (B().Color4)(r, g, b, 1), fogMode: B().Scene.FOGMODE_LINEAR, fogStart: NEAR, fogEnd: FAR, fogColor: new (B().Color3)(r, g, b) });
}
// where a body's face is and which way it looks, from the shapes the view shows
function faceOf(scene) {
  const by = new Map(shapesOf(scene).map((n) => [n.name, n.args])), eyes = ['Right Eye', 'Left Eye'].map((n) => by.get(n)?.a), clear = ['Right Cornea', 'Left Cornea'].map((n) => by.get(n)?.a), mid = (p) => p[0].map((v, e) => (v + p[1][e]) / 2), hips = by.get('Pelvis')?.a ?? by.get('Right Pelvis')?.a; if (!eyes.every(Boolean) || !clear.every(Boolean)) return null;
  const at = mid(eyes), to = mid(clear).map((v, e) => v - at[e]), l = Math.hypot(to[0], to[2]) || 1; return { at, way: [to[0] / l, 0, to[2] / l], hips };
}
/** the camera brought to a part of the body, seen from ahead or a little aside */
export function faceRegion(region = creator.region, at = shownScene()) {
  const cam = viewport.camera, f = at && faceOf(at); if (!cam || !f) return false; if (usual !== null) { Object.assign(cam, { fov: usual, upVector: B().Vector3.Up() }); usual = null; } const { look, turn = 0.35, close = 0.6, lower = 0.025 } = REGIONS[region], whole = look === 'body', target = whole ? [f.hips?.[0] ?? f.at[0], (f.hips?.[1] ?? f.at[1] - 0.7) - 0.02, f.hips?.[2] ?? f.at[2]] : [f.at[0], f.at[1] - lower, f.at[2]];
  const to = { alpha: Math.atan2(f.way[2], f.way[0]) + turn, beta: Math.PI / 2 - (whole ? 0.06 : 0.02), radius: whole ? WHOLE : close }, from = { alpha: cam.alpha, beta: cam.beta, radius: cam.radius }, was = cam.target.clone(), end = B().Vector3.FromArray(target), round = ((to.alpha - from.alpha + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI, t0 = performance.now(), mine = ++gliding, long = faced ? GLIDE : 1; faced = region;
  const step = () => { if (mine !== gliding || !creating()) return; const t = Math.min(1, (performance.now() - t0) / long), k = t * t * (3 - 2 * t); cam.setTarget(B().Vector3.Lerp(was, end, k)); Object.assign(cam, { alpha: from.alpha + round * k, beta: from.beta + (to.beta - from.beta) * k, radius: from.radius + (to.radius - from.radius) * k, minZ: 0.02 }); if (t < 1) requestAnimationFrame(step); }; step(); return true;
}
/** the camera put where a photo's was, `view` as from-photo.js tells it: in the body's own space */
export function seeFrom({ at, ahead, up, fov }) {
  const cam = viewport.camera, b = B(), V = b.Vector3, skin = restSkin(); if (!cam || !skin) return; gliding++; usual ??= cam.fov; const W = b.Matrix.FromArray(skin, 0), from = V.TransformCoordinates(V.FromArray(at), W), to = from.add(V.TransformNormal(V.FromArray(ahead), W).normalize().scale(0.6)); cam.upVector = V.TransformNormal(V.FromArray(up), W).normalize(); Object.assign(cam, { fov, minZ: 0.02 }); cam.setTarget(to); cam.setPosition(from); cam.setTarget(to);
}
let entered = false;
/** each frame the view is drawn: the room made as the workspace opens, and the first sight of a body faced */
export function room() { if (!creating()) return; backdrop(true); lights(true); if (!entered) { entered = true; setView('free'); } if (!faced && shownScene()) faceRegion(); }
watch(() => ui.workspace, () => { if (!creating() && entered) { backdrop(false); lights(false); dropFigure(); entered = false; faced = null; gliding++; } });
watch(() => creator.region, (r) => faceRegion(r));
