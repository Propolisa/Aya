// Play's follow camera on the stage's camera: each frame the project's Camera (motion/camera.js) places it from where the
// character stands and where the player turned the view, on the World the scene answers, and what stands between is
// drawn in its look (engines/babylon.js). What the camera's own inputs changed since the last frame is the player's: a
// wheel or a pinch moves the nominal distance, kept on this device; a drag turns and tilts the view. With two or more
// players it frames them all, or splits the screen (views.js) as the Camera's Players setting says. In the Free view
// (free-view.js) it stops following, and eases back once it follows again.
import { watch } from 'vue';
import { prefs } from '@/ui/preferences/preferences.js';
import { state, PROJECT } from '@/aya.js';
import { ui } from '@/ui/registry.js';
import { askedView, followCamera, playCamera } from '@/motion/camera.js';
import { occluderLooks } from '@/engines/babylon/index.js';
import { CAMERAS, stageState, scene, sceneWorld, setCamera } from '../viewport/view.js';
import { middleOf, framing, splitViewports } from './views.js';
import { free, enterFree, glided, glideFrom, gliding, keepFree, leaveFree, listenTouch } from './free-view.js';
import { pref, setPref } from '../store/device.js';
import { viewport } from '../viewport/stage.js';

// (rad from straight up: the follow view's first tilt, and the tilts it takes back from the Free view)
const FRAMED = { beta: 1.35, lowest: 0.3, highest: 2 }, key = () => `aya:camera:${PROJECT ?? ''}`;
const keptDistance = () => +pref(key()) || null;
let saving = 0;
const keepDistance = (d) => { clearTimeout(saving); saving = setTimeout(() => setPref(key(), d.toFixed(2)), 500); };

let policy = null, looks = null, set = null, ran = false;
const settings = () => playCamera(state.value);
export const cameraState = () => policy?.state ?? null;
export const seesThrough = (mesh) => !!looks?.seesThrough(mesh);
// the nominal distance set, as a zoom does
export function zoomTo(distance) {
  const c = settings();
  policy.zoom(distance - policy.state.nominal, c); keepDistance(policy.state.nominal);
}

// The view each workspace shows the scene from, kept on this device: one of CAMERAS.
export const viewMode = () => (free.on ? 'free' : stageState.camera);
const viewKey = () => `aya:view:${ui.workspace}`;
export function setView(mode) {
  const cam = viewport.camera;
  if (mode === 'free') { setCamera('follow'); if (!free.on) { enterFree(cam); was = null; } }
  else {
    if (free.on) { leaveFree(cam); set = { radius: cam.radius, beta: cam.beta, player: turnedBy(cam.beta, 0) }; policy.state.goal = null; }
    setCamera(mode);
  }
  setPref(viewKey(), mode);
}
export const nextView = () => setView(CAMERAS[(CAMERAS.findIndex((c) => c.mode === viewMode()) + 1) % CAMERAS.length].mode);
const keptView = () => pref(viewKey());

// The follow view behind the character at the Camera's distance and first tilt, on it at once; in the Free view, the
// camera glides to look at the character from where it is.
let recentring = false;
export function frameCharacter() {
  if (free.on) { recentring = true; glideFrom(viewport.camera); return; }
  setCamera('follow');
  const cam = viewport.camera;
  Object.assign(cam, { alpha: -Math.PI / 2 - viewport.body.heading, beta: FRAMED.beta });
  zoomTo(settings().distance); set = null; policy.state.goal = null;
}

// (the share of the distance a wheel step zooms the follow view, at Zoom Sensitivity 1)
const WHEEL = 0.1;
const wheelOf = (cam) => { cam.wheelDeltaPercentage = WHEEL * prefs.zoom; };
function follow(dt, cam, body) {
  unshake(cam); wheelOf(cam);
  if (free.on) return freeFrame(dt, cam, body);
  const c = settings(), world = sceneWorld();
  if (set) { if (Math.abs(cam.radius - set.radius) > 1e-4) { policy.zoom(cam.radius - set.radius, c); keepDistance(policy.state.nominal); } set.player = turnedBy(set.player, cam.beta - set.beta); }
  const player = set?.player ?? cam.beta, at = standing(body, world), shared = !splitting() && cast.length > 1;
  const out = policy.update(dt, { at, aims: cast[0]?.aims ?? null, alpha: cam.alpha, beta: player, world, c, frame: shared ? framing(cast.map((p) => p.at), at, cam.fov, scene().getEngine().getAspectRatio(cam)) : 0 });
  cam.target.set(...out.pivot); Object.assign(cam, { radius: out.distance, beta: out.beta, lowerRadiusLimit: null });
  glided(dt, cam);
  set = { radius: cam.radius, beta: cam.beta, player };
  looks.update(dt, out.camera, out.targets, out.between, c);
  asked(cam, cast[0]?.asks);
  ran = true;
}
// What the lead's nodes ask of the view this frame (contracts.js Frame camera), laid over the framing afresh each frame:
// the field of view scaled from what it was before they asked, the eye moved by `pull` of the way to their `from` and
// the view turned about it by `pull` of the way toward their point (the node eases `pull` in motion time, so the
// framing's own smoothing never meets it), and by a few degrees of trembling noise, so the aim wobbles in a cone (turned
// about their `about` point if given, which stays put in the frame while the scene shakes about it); all is
// taken off again before the next framing reads the view, so asking the same twice is the same and not asking leaves
// the view as it was
let unasked = null, turned = null;
// (the pitch the player turned the view to, kept within the framing's: looking up past level, the camera low behind)
const turnedBy = (player, by) => Math.min(FRAMED.highest, Math.max(FRAMED.lowest, player + by));
// the way the player aims the stage's camera, before what the nodes ask of it: the way it looks, or through the pointer
// while it is free over the view
export function ownWay(cam, pointer = false) {
  const look = wayOf(cam.alpha - (turned?.[0] ?? 0), cam.beta - (turned?.[1] ?? 0)).negate();
  if (!pointer) return look.asArray();
  const scene = cam.getScene(), canvas = scene.getEngine().getRenderingCanvas(), vp = cam.viewport, h = Math.tan((unasked ?? cam.fov) / 2);
  const x = 2 * ((scene.pointerX / canvas.clientWidth - vp.x) / vp.width) - 1, y = 1 - 2 * ((scene.pointerY / canvas.clientHeight - (1 - vp.y - vp.height)) / vp.height);
  const right = BABYLON.Vector3.Cross(BABYLON.Vector3.Up(), look).normalize(), up = BABYLON.Vector3.Cross(look, right), aspect = canvas.clientWidth * vp.width / (canvas.clientHeight * vp.height);
  return look.add(right.scale(x * h * aspect)).add(up.scale(y * h)).normalize().asArray();
}
function unshake(cam) { if (turned) { cam.alpha -= turned[0]; cam.beta -= turned[1]; turned = null; } }
// (the eye's way from the pivot at alpha and beta, a unit vector; and those angles of a way)
const wayOf = (a, b) => new BABYLON.Vector3(Math.cos(a) * Math.sin(b), Math.cos(b), Math.sin(a) * Math.sin(b));
function asked(cam, ask) {
  if (!ask) { if (unasked !== null) cam.fov = unasked; unasked = null; return; }
  unasked ??= cam.fov;
  const v = askedView({ target: cam.target.asArray(), alpha: cam.alpha, beta: cam.beta, radius: cam.radius, fov: unasked }, ask, performance.now() / 1000);
  turned = [v.alpha - cam.alpha, v.beta - cam.beta];
  Object.assign(cam, { alpha: v.alpha, beta: v.beta, fov: v.fov });
  cam.target.copyFromFloats(...v.target);
}
// where the character stands, or the middle of every player's in one shared view
function standing(body, world) {
  if (!splitting() && cast.length > 1) return middleOf(cast.map((p) => p.at));
  return [body.position[0], body.base ?? world.ground(body.position[0], body.position[2]) ?? 0, body.position[2]];
}
// (m the character moves in a frame that is a teleport: a scenario's start, a reset; the Free view frames it again)
const TELEPORT = 3;
let was = null;
function freeFrame(dt, cam, body) {
  keepFree(cam);
  const at = standing(body, sceneWorld()), moved = was ? Math.hypot(at[0] - was[0], at[2] - was[2]) : 0;
  was = at;
  if (moved > TELEPORT && !recentring) frameCharacter();
  if (!recentring) return;
  cam.target.set(at[0], at[1] + settings().height, at[2]); cam.radius = settings().distance;
  glided(dt, cam); recentring = gliding();
}

// Play's Characters this frame ([{ slot, at: [x, ground, z] }], the lead first): one shared view frames them all, or in
// split screen each other player has a follow camera of their own, laid out as the Camera's Players setting says
let cast = [];
const views = new Map();
const splitting = () => cast.length > 1 && settings().players !== 'shared';
export const cameraOf = (slot) => views.get(slot)?.camera ?? viewport.camera;
export function frameCast(next, dt) {
  cast = next;
  const split = splitting(), others = split ? cast.slice(1) : [];
  for (const [slot, v] of views) if (!others.some((p) => p.slot === slot)) { v.camera.dispose(); views.delete(slot); }
  for (const p of others) followOwn(views.get(p.slot) ?? addView(p), p, dt);
  const cams = [viewport.camera, ...others.map((p) => views.get(p.slot).camera)];
  const layout = `${cams.length} ${settings().players}`;
  if (layout === laid) return;
  laid = layout;
  splitViewports(cams.length, settings().players).forEach(([x, y, w, h], i) => (cams[i].viewport = new BABYLON.Viewport(x, y, w, h)));
  scene().activeCameras = cams.length > 1 ? cams : [];
}
let laid = '1 shared';
// another player's camera, behind their Character at the Camera's distance and first tilt
function addView({ slot, heading = 0 }) {
  const main = viewport.camera, camera = new BABYLON.ArcRotateCamera(`player ${slot + 1} camera`, -Math.PI / 2 - heading, FRAMED.beta, settings().distance, main.target.clone(), scene());
  Object.assign(camera, { layerMask: main.layerMask, minZ: main.minZ, fov: main.fov });
  return views.set(slot, { camera, policy: followCamera(settings().distance), player: FRAMED.beta, set: null }).get(slot);
}
function followOwn(v, { at, aims }, dt) {
  wheelOf(v.camera);
  const cam = v.camera;
  if (v.set !== null) v.player = turnedBy(v.player, cam.beta - v.set);
  const out = v.policy.update(dt, { at, aims, alpha: cam.alpha, beta: v.player, world: sceneWorld(), c: settings() });
  cam.target.set(...out.pivot); Object.assign(cam, { radius: out.distance, beta: out.beta });
  v.set = cam.beta;
}

// Takes over the stage's follow view (its other views stay its own): what stood between eases back while they show.
export function startCamera() {
  if (policy) return;
  policy = followCamera(keptDistance() ?? settings().distance);
  looks = occluderLooks(scene());
  viewport.follow = follow;
  scene().onAfterRenderObservable.add(() => {
    if (!ran) { set = null; looks.update(scene().getEngine().getDeltaTime() / 1000, null, [], false, settings()); }
    ran = false;
  });
  watch(() => settings().distance, zoomTo);
  listenTouch(document.getElementById('view'), () => viewport.camera, () => free.on);
  watch(() => stageState.camera, (mode) => { if (mode !== 'follow' && free.on) leaveFree(viewport.camera); });
  watch(() => ui.workspace, () => { const mode = keptView(); if (CAMERAS.some((c) => c.mode === mode) && mode !== viewMode()) { setView(mode); if (mode === 'free') frameCharacter(); } }, { immediate: true });
}
