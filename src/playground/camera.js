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
import { askedView, cameraOver, followCamera, FRAMED, playCamera, leadView, tilted } from '@/motion/camera.js';
import { occluderLooks } from '@/engines/babylon/index.js';
import { CAMERAS, stageState, scene, sceneWorld, setCamera } from '../viewport/view.js';
import { middleOf, framing, splitViewports } from './views.js';
import { free, enterFree, glided, glideFrom, gliding, keepFree, leaveFree, listenTouch } from './free-view.js';
import { pref, setPref } from '../store/device.js';
import { viewport } from '../viewport/stage.js';
import { playClock } from './time.js';

const key = () => `aya:camera:${PROJECT ?? ''}`;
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
    if (free.on) { leaveFree(cam); set = { radius: cam.radius, beta: cam.beta, alpha: cam.alpha, player: tilted(cam.beta, settings()) }; policy.state.goal = null; }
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
// (what leads the view, motion/camera.js; the field of view before Speed Zoom; the bank laid over the framing, taken off
// again before the next)
const going = { lead: leadView(), over: cameraOver(), fov: null, banked: null };
function unbank(cam) {
  const b = going.banked; if (!b) return; going.banked = null;
  const by = [cam.alpha - b.alpha, cam.beta - b.beta];
  cam.upVector = BABYLON.Vector3.Up(); Object.assign(cam, { alpha: b.from[0] + by[0], beta: b.from[1] + by[1] });
}
function bank(cam, angle) {
  if (Math.abs(angle) < 1e-3) return;
  const from = [cam.alpha, cam.beta], look = wayOf(...from), eye = cam.target.add(look.scale(cam.radius));
  cam.upVector = BABYLON.Vector3.Up().applyRotationQuaternion(BABYLON.Quaternion.RotationAxis(look, angle)).normalize(); cam.setPosition(eye);
  going.banked = { from, alpha: cam.alpha, beta: cam.beta };
}
function zoomed(cam, c, zoom) {
  if (c.speedZoom > 0) { going.fov ??= cam.fov; cam.fov = going.fov * zoom; } else if (going.fov !== null) { cam.fov = going.fov; going.fov = null; }
}
function follow(dt, cam, body) {
  unshake(cam); unbank(cam); wheelOf(cam);
  if (free.on) return freeFrame(dt, cam, body);
  const c = going.over(state.value, cast[0]?.character, cast[0]?.mode, dt), world = sceneWorld();
  if (set && (Math.abs(cam.alpha - set.alpha) > 1e-4 || Math.abs(cam.beta - set.beta) > 1e-4)) going.lead.turned();
  if (set) { if (Math.abs(cam.radius - set.radius) > 1e-4) { policy.zoom(cam.radius - set.radius, c); keepDistance(policy.state.nominal); } set.player = tilted(set.player + cam.beta - set.beta, c); }
  const at = standing(body, world), player = set?.player ?? cam.beta, led = going.lead.update(dt, { position: body.position, alpha: cam.alpha, player, pivot: policy.state.pivot ?? at, distance: policy.state.nominal, world, c }), shared = !splitting() && cast.length > 1; cam.alpha = led.alpha;
  const out = policy.update(dt, { at, aims: cast[0]?.aims ?? null, alpha: cam.alpha, beta: led.beta, reach: led.reach, world, c, frame: shared ? framing(cast.map((p) => p.at), at, cam.fov, scene().getEngine().getAspectRatio(cam)) : 0 });
  cam.target.set(...out.pivot); Object.assign(cam, { radius: out.distance, beta: out.beta, lowerRadiusLimit: null });
  glided(dt, cam);
  set = { radius: cam.radius, beta: cam.beta, alpha: cam.alpha, player };
  looks.update(dt, out.camera, out.targets, out.between, c);
  zoomed(cam, c, led.zoom); asked(cam, cast[0]?.asks); if (!turned) bank(cam, led.bank);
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
// the way the player aims the stage's camera, before what the nodes ask of it: the way it looks, or through the pointer
// while it is free over the view
// (the way the player has turned the view to, though what holds the eye, as a water surface over it, may keep it from there)
export const lookWay = (cam) => wayOf(going.banked?.from[0] ?? cam.alpha - (turned?.[0] ?? 0), !free.on && set ? set.player : cam.beta).negate().asArray();
export function ownWay(cam, pointer = false) {
  const look = wayOf(...(going.banked?.from ?? [cam.alpha - (turned?.[0] ?? 0), cam.beta - (turned?.[1] ?? 0)])).negate();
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
// (m the character moves in a frame that is a teleport: a scenario's start, a reset; the Free view frames it again,
// unless it is locked to the character, which keeps it in view itself)
const TELEPORT = 3;
let was = null;
function freeFrame(dt, cam, body) {
  keepFree(cam);
  const at = standing(body, sceneWorld()), moved = was ? Math.hypot(at[0] - was[0], at[2] - was[2]) : 0;
  was = at;
  if (moved > TELEPORT && !recentring && !free.lock) frameCharacter();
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
  cast = next; lockToCharacter();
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
  return views.set(slot, { camera, policy: followCamera(settings().distance), over: cameraOver(), player: FRAMED.beta, set: null }).get(slot);
}
function followOwn(v, { at, aims, character, mode }, dt) {
  wheelOf(v.camera);
  const cam = v.camera, c = v.over(state.value, character, mode, dt);
  if (v.set !== null) v.player = tilted(v.player + cam.beta - v.set, c);
  const out = v.policy.update(dt, { at, aims, alpha: cam.alpha, beta: v.player, world: sceneWorld(), c });
  cam.target.set(...out.pivot); Object.assign(cam, { radius: out.distance, beta: out.beta });
  v.set = cam.beta;
}

// The Free view locked to the character moves with it each frame its body is placed: live, scrubbed or a Recording played
let locked = null;
const standingAt = (b = viewport.body) => [b.position[0], b.base ?? b.position[1], b.position[2]];
function lockToCharacter() {
  const p = standingAt();
  if (free.on && free.lock && locked && !recentring) viewport.camera.target.addInPlace(new BABYLON.Vector3(p[0] - locked[0], p[1] - locked[1], p[2] - locked[2]));
  locked = free.on && free.lock ? p : null;
}
// The locked view placed from the character as it stands now: `around` rad from behind it, `tilt` rad from straight
// down, `distance` m from a point `height` m over its ground
export function placeLocked({ around, tilt, distance, height }) {
  const b = viewport.body, p = standingAt(b), cam = viewport.camera;
  // (nothing of a drag before carried on: its inertia eases out by frames drawn, not by time)
  Object.assign(cam, { alpha: -Math.PI / 2 - b.heading + around, beta: tilt, radius: distance, inertialAlphaOffset: 0, inertialBetaOffset: 0, inertialRadiusOffset: 0, inertialPanningX: 0, inertialPanningY: 0 });
  cam.target.set(p[0], p[1] + height, p[2]);
  locked = p;
}

// Takes over the stage's follow view (its other views stay its own): what stood between eases back while they show.
export function startCamera() {
  if (policy) return;
  policy = followCamera(keptDistance() ?? settings().distance);
  looks = occluderLooks(scene());
  viewport.follow = follow;
  scene().onAfterRenderObservable.add(() => {
    if (!ran) { set = null; looks.update(playClock().elapsed(), null, [], false, settings()); }
    ran = false;
  });
  watch(() => settings().distance, zoomTo);
  listenTouch(document.getElementById('view'), () => viewport.camera, () => free.on);
  watch(() => stageState.camera, (mode) => { if (mode !== 'follow' && free.on) leaveFree(viewport.camera); });
  watch(() => ui.workspace, () => { const mode = keptView(); if (CAMERAS.some((c) => c.mode === mode) && mode !== viewMode()) { setView(mode); if (mode === 'free') frameCharacter(); } }, { immediate: true });
}
