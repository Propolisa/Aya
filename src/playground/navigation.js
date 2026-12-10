// The 3D views' navigation as Blender's, on the instance under the pointer (viewport/instances.js): Play's camera in its
// Free view (a view asked for there leaves the follow camera), a Clip viewport's always. The axis views, perspective
// and orthographic, orbit, pan and roll steps glide there as Blender's Smooth View does. The keys that run them are a
// keymap preset's (navigation-keys.js).
import { prefs } from '@/ui/preferences/preferences.js';
import { viewHere } from '../viewport/instances.js';
import { free, orbit, panBy } from './free-view.js';
import { setView } from './camera.js';

// (the tilt kept off the poles; s a smooth view takes; the share of the view's height a pan step moves)
const POLE = 1e-3, SMOOTH = 0.2, PAN = 0.1;
const B = () => globalThis.BABYLON;

// the camera the view under the pointer navigates, Play's leaving its follow camera; null when none can
export function navCamera(view = viewHere()) {
  if (!view) return null;
  if (view.play && !free.on) setView('free');
  return view.scene.activeCamera;
}
// whether the view under the pointer navigates now, without leaving Play's follow camera
export const navigating = (view = viewHere()) => !!view && (!view.play || free.on);

// (alpha round the vertical, beta of tilt; front faces +z, as a Character at heading 0)
export const AXES = {
  front: [Math.PI / 2, Math.PI / 2], back: [-Math.PI / 2, Math.PI / 2], right: [0, Math.PI / 2], left: [Math.PI, Math.PI / 2],
  top: [Math.PI / 2, POLE], bottom: [Math.PI / 2, Math.PI - POLE],
};

// The camera eased to an alpha, beta and up over SMOOTH s, alpha the short way round
function glideTo(cam, { alpha = cam.alpha, beta = cam.beta, up = cam.upVector }) {
  const scene = cam.getScene(), from = { alpha: cam.alpha, beta: cam.beta, up: cam.upVector.clone() };
  const turn = Math.atan2(Math.sin(alpha - from.alpha), Math.cos(alpha - from.alpha));
  if (cam.metadata?.glide) scene.onBeforeRenderObservable.remove(cam.metadata.glide);
  let t = 0;
  const glide = scene.onBeforeRenderObservable.add(() => {
    t = Math.min(1, t + scene.getEngine().getDeltaTime() / 1000 / SMOOTH);
    const w = t * t * (3 - 2 * t);
    cam.upVector = B().Vector3.Lerp(from.up, up, w).normalize();
    Object.assign(cam, { alpha: from.alpha + turn * w, beta: from.beta + (beta - from.beta) * w });
    if (t >= 1) { scene.onBeforeRenderObservable.remove(glide); cam.metadata.glide = null; }
  });
  cam.metadata = { ...cam.metadata, glide };
}

// Orthographic or perspective; orthographic keeps the view's height at the target as perspective shows it
const ORTHOGRAPHIC = () => B().Camera.ORTHOGRAPHIC_CAMERA;
export const isOrtho = (cam) => cam.mode === ORTHOGRAPHIC();
export function setOrtho(cam, on, auto = false) {
  cam.mode = on ? ORTHOGRAPHIC() : B().Camera.PERSPECTIVE_CAMERA;
  cam.metadata = { ...cam.metadata, auto: on && auto };
  if (!on || cam.metadata.fit) return;
  cam.metadata.fit = cam.getScene().onBeforeRenderObservable.add(() => {
    if (!isOrtho(cam)) return;
    const h = cam.radius * Math.tan(cam.fov / 2), a = cam.getScene().getEngine().getAspectRatio(cam);
    Object.assign(cam, { orthoTop: h, orthoBottom: -h, orthoLeft: -h * a, orthoRight: h * a });
  });
}
// (Auto Perspective: an orbit away from an axis view turns perspective again)
const leaveAuto = (cam) => cam.metadata?.auto && setOrtho(cam, false);

// One of AXES, upright; orthographic with Auto Perspective
export function viewAxis(cam, axis) {
  const [alpha, beta] = AXES[axis];
  glideTo(cam, { alpha, beta, up: B().Vector3.Up() });
  if (prefs.autoPerspective && !isOrtho(cam)) setOrtho(cam, true, true);
}
export const OPPOSITE = { front: 'back', back: 'front', right: 'left', left: 'right', top: 'bottom', bottom: 'top' };

// A step round the target: left or right round the vertical, up or down in tilt; opposite turns it half round
export function orbitStep(cam, type, angle) {
  leaveAuto(cam);
  if (type === 'opposite') return glideTo(cam, cam.beta < 0.1 || cam.beta > Math.PI - 0.1 ? { beta: Math.PI - cam.beta } : { alpha: cam.alpha + Math.PI });
  const [alpha, beta] = { left: [angle, 0], right: [-angle, 0], up: [0, angle], down: [0, -angle] }[type];
  glideTo(cam, { alpha: cam.alpha + alpha, beta: Math.min(Math.PI - POLE, Math.max(POLE, cam.beta + beta)) });
}
// the view orbited by a drag, as view3d.rotate does, leaving an automatic orthographic view
export const orbitDrag = (cam, alpha, beta) => { leaveAuto(cam); orbit(cam, alpha, beta); };

// A step across the screen, PAN of its height
export function panStep(cam, type) {
  const px = PAN * (cam.getScene().getEngine().getRenderingCanvas()?.clientHeight || 1);
  const [dx, dy] = { left: [px, 0], right: [-px, 0], up: [0, px], down: [0, -px] }[type];
  panBy(cam, dx, dy);
}
// The view turned about its own direction by angle (rad, clockwise above 0): the camera's up tilted, its place kept
export function rollStep(cam, angle) {
  const forward = cam.target.subtract(cam.position).normalize(), turn = B().Quaternion.RotationAxis(forward, angle);
  const up = cam.upVector.applyRotationQuaternion(turn).normalize(), at = cam.position.clone();
  cam.upVector = up; cam.setPosition(at);
}
