// The 3D Viewport's Free view, as Blender's viewport navigates: the camera stops following and orbits, pans and zooms
// about its target (view3d.rotate, view3d.move, view3d.zoom on Blender's keys), one finger orbiting on touch and two
// panning and pinching. A glide eases the camera from where it was to where it is asked to be, so nothing jumps.
import { reactive } from 'vue';
import { prefs } from '@/ui/preferences/preferences.js';
import { viewport } from '../viewport/stage.js';

// lock: the view moves with the character, as Blender's View Lock to Object, so its angle and distance hold
export const free = reactive({ on: false, lock: false });
const view = () => document.getElementById('view');
// (the height of the canvas a camera shows on, which a stage drawn through views names as its input's)
export const heightOf = (cam) => cam.getScene().getEngine().getInputElement()?.clientHeight || 1;

// (rad a pixel turns, as Blender's turntable; the zoom a wheel step makes; s a glide takes; how near and far a view zooms, m, unless its camera's metadata says nearer)
const TURN = 0.007, STEP = 1.1, GLIDE = 0.6, NEAREST = 0.3, FARTHEST = 200;

export function orbit(cam, alpha, beta) {
  cam.alpha -= alpha;
  cam.beta = Math.min(Math.PI - 0.01, Math.max(0.01, cam.beta - beta));
}
// (rad a drag of px turns)
export const turnOf = (dx, dy) => [dx * TURN, dy * TURN];
export const orbitBy = (cam, dx, dy) => orbit(cam, ...turnOf(dx, dy));
// moves the target so the scene follows the pointer by (dx, dy) px
export function panBy(cam, dx, dy) {
  const metres = 2 * cam.radius * Math.tan(cam.fov / 2) / heightOf(cam);
  const right = cam.getDirection(BABYLON.Axis.X), up = cam.getDirection(BABYLON.Axis.Y);
  cam.target.addInPlace(right.scale(-dx * metres)).addInPlace(up.scale(dy * metres));
}
// zooms in by `steps` (out when negative)
export const zoom = (cam, steps) => (cam.radius = Math.min(FARTHEST, Math.max(cam.metadata?.nearest ?? NEAREST, cam.radius / STEP ** (steps * prefs.zoom))));

// The camera's place as the glide starts; glided() eases from it to the place set this frame until GLIDE s have passed.
let glide = null;
export const glideFrom = (cam) => (glide = { target: cam.target.asArray(), radius: cam.radius, beta: cam.beta, t: 0 });
export const gliding = () => !!glide;
export function glided(dt, cam) {
  if (!glide) return;
  glide.t += dt;
  const x = Math.min(1, glide.t / GLIDE), w = x * x * (3 - 2 * x), from = (a, b) => a + (b - a) * w;
  const to = cam.target.asArray();
  cam.target.set(...glide.target.map((v, k) => from(v, to[k])));
  Object.assign(cam, { radius: from(glide.radius, cam.radius), beta: from(glide.beta, cam.beta) });
  if (x >= 1) glide = null;
}

// The camera's own inputs give way to these while Free is on, its drift stopped.
export function enterFree(cam) {
  free.on = viewport.free = true; glide = null;
  if (document.pointerLockElement) document.exitPointerLock();
  Object.assign(cam, { inertialAlphaOffset: 0, inertialBetaOffset: 0, inertialRadiusOffset: 0, inertialPanningX: 0, inertialPanningY: 0, lowerRadiusLimit: null, upperRadiusLimit: null });
  cam.detachControl();
}
// (the follow camera upright and in perspective again, whatever the Free view left it)
export function leaveFree(cam) {
  free.on = viewport.free = false;
  Object.assign(cam, { mode: BABYLON.Camera.PERSPECTIVE_CAMERA, upVector: BABYLON.Vector3.Up() });
  cam.attachControl(view(), true); glideFrom(cam);
}
// (a bone dragged hands the camera its inputs back as it ends)
export const keepFree = (cam) => free.on && cam.inputs.attachedToElement && cam.detachControl();

// touch on an element: one finger orbits camera(), two pan by their middle and pinch to zoom, while on()
export function listenTouch(el, camera, on = () => true) {
  const touches = new Map();
  const middle = () => { const p = [...touches.values()]; return [(p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2, Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y)]; };
  function touch(e) {
    if (!on() || e.pointerType !== 'touch') return;
    const cam = camera(), at = { x: e.clientX, y: e.clientY };
    if (e.type === 'pointerdown') { touches.set(e.pointerId, at); return; }
    const was = touches.get(e.pointerId);
    if (!was) return;
    if (e.type !== 'pointermove') { touches.delete(e.pointerId); return; }
    const pair = touches.size === 2 && middle();
    touches.set(e.pointerId, at);
    if (touches.size === 1) return orbitBy(cam, at.x - was.x, at.y - was.y);
    if (!pair) return;
    const [x, y, apart] = middle();
    panBy(cam, x - pair[0], y - pair[1]);
    if (pair[2] > 0) zoom(cam, Math.log(apart / pair[2]) / Math.log(STEP));
  }
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) el.addEventListener(type, touch);
}
