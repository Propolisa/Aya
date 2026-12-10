// The Sprite Sheet: the onion skins laid out as a sheet of frames on white, the frame shown in the centre cell. Toggled
// on, one blend from 0 to 1 eases everything: the ghosts glide into their cells and turn to face, a camera of its own
// (copied from the one in view) does a dolly zoom into an orthographic one, a white plane fades in over the world and
// the Character fades out as its ghost takes the centre cell. Panning moves the playhead a cell at a time, orbiting
// turns each ghost about its cell as if the camera orbited it, zooming sets the cell size. The world, its camera and
// its materials are never changed: the sheet draws in rendering groups above them and goes when the blend is back at 0.
// Each 3D Viewport instance has a sheet of its own, on its clock (viewport/instances.js).
import { reactive, watch } from 'vue';
import { overlays } from './overlays.js';
import { sheetGrid, ease, viewTurn, rotate } from './sheet.js';

const B = () => window.BABYLON;
// (s the blend takes; m a cell holds and the body's middle above the ground; the narrowest field of view the dolly
// zoom reaches before the camera turns orthographic; the rendering groups of the white and of the ghosts over it)
const BLEND = 1.1, CELL = 2.4, MIDDLE = 0.95, NARROWEST = 0.02, GROUP = { white: 2, ghosts: 3 };
// (the share of the blend the Character takes to hand over to its ghost)
const HANDOVER = 0.35;
export const handedOver = (e) => Math.min(1, e / HANDOVER);

// An instance's sheet: on, e (the blend, eased) and the labels under its cells, for its interface (view.sheet); and
// what it keeps as it blends: s (the blend), from (the main camera's view as it began), the sheet's camera and white,
// the Character faded, whether the main camera's control was let go, the pan and the orbit each ghost is seen from
// (turned as the Free view's orbit turns a camera)
const OFF = { on: false, e: 0, labels: [] };
const kept = new WeakMap();
const keptOf = (view) => kept.get(view) ?? kept.set(view, { s: 0, from: null, camera: null, white: null, faded: null, detached: false, pan: { x: 0, y: 0 }, orbit: { alpha: 0, beta: 0 } }).get(view);
export const sheetOf = (view) => view?.sheet ?? OFF;
export const sheetOrbit = (view) => keptOf(view).orbit;

const css = (token) => getComputedStyle(document.documentElement).getPropertyValue(token).trim().slice(0, 7);
const wrap = () => overlays.onionSheet === 'grid';
const every = () => overlays.onionEvery;

// the sheet on or off: on, its instance's clock pauses on the step nearest the frame shown
export function toggleSheet(view, on = !view.sheet.on) {
  view.sheet.on = on;
  if (!on) return;
  view.pause();
  const t = view.time();
  view.scrubTo(overlays.onionSnap ? Math.round(t / every()) * every() : t);
}

// where a camera looks from: its target, forward, distance and field of view (an orbiting camera by its own orbit, as
// it keeps it while it is not the one drawn)
function poseOf(cam) {
  if (cam.alpha !== undefined) return { target: cam.target.asArray(), f: rotate(viewTurn(cam.alpha, cam.beta), [0, 0, 1]), r: cam.radius, fov: cam.fov };
  const eye = cam.globalPosition.asArray(), f = cam.getDirection(B().Axis.Z).normalize().asArray();
  const target = cam.getTarget?.().asArray() ?? eye.map((v, k) => v + 5 * f[k]);
  return { target, f, r: Math.hypot(...target.map((v, k) => v - eye[k])), fov: cam.fov };
}
// the view the main camera shows at the start of the blend: the grid's plane faces it through its target
function capture(k, cam) {
  const pose = poseOf(cam), { f } = pose, alpha = Math.atan2(-f[2], -f[0]), beta = Math.acos(Math.max(-1, Math.min(1, -f[1])));
  Object.assign(k.orbit, { alpha, beta }); Object.assign(k.pan, { x: 0, y: 0 });
  const turn = viewTurn(alpha, beta);
  return { cam, ...pose, turn, right: rotate(turn, [1, 0, 0]), up: rotate(turn, [0, 1, 0]) };
}

function make(k, sc) {
  const { from } = k, camera = (k.camera = new (B().TargetCamera)('sprite sheet camera', B().Vector3.FromArray(from.cam.globalPosition.asArray()), sc));
  camera.layerMask = from.cam.layerMask;
  const white = (k.white = B().MeshBuilder.CreatePlane('sprite sheet white', { size: 1e4 }, sc));
  const m = Object.assign(new (B().StandardMaterial)('sprite sheet white', sc), { disableLighting: true, emissiveColor: B().Color3.FromHexString(css('--sheet-background')), diffuseColor: B().Color3.Black(), specularColor: B().Color3.Black(), backFaceCulling: false, disableDepthWrite: true });
  Object.assign(white, { material: m, renderingGroupId: GROUP.white, isPickable: false, applyFog: false, layerMask: camera.layerMask, position: B().Vector3.FromArray(from.target), rotationQuaternion: B().Quaternion.FromArray(from.turn) });
  sc.activeCamera = camera;
  k.detached = !!from.cam.inputs?.attachedToElement;
  if (k.detached) from.cam.detachControl();
}
function drop(k, sc, canvas) {
  sc.activeCamera = k.from.cam;
  if (k.detached) k.from.cam.attachControl(canvas, true);
  k.camera.dispose(); k.white.material.dispose(); k.white.dispose();
  Object.assign(k, { camera: null, white: null, from: null, detached: false });
}

// the view's size in px and the metres a px of the sheet holds
const size = ({ canvas }) => ({ width: canvas.clientWidth || 1, height: canvas.clientHeight || 1 });
const metresPerPx = () => CELL / overlays.onionSheetCell;

// the sheet camera at the blend: the field of view narrowing as it backs away, the grid's plane growing to the sheet's
// size on screen, orthographic at the end; it starts from the main camera as it is now, so it hands back without a jump
const mix = (a, b, e) => a.map((v, k) => v + (b[k] - v) * e);
function place(view, k, e) {
  const { from, camera, white } = k, live = poseOf(from.cam), target = mix(live.target, from.target, e), f = mix(live.f, from.f, e), l = Math.hypot(...f);
  const { height, width } = size(view), end = (height / 2) * metresPerPx(), start = live.r * Math.tan(live.fov / 2);
  const half = start + (end - start) * e, fov = live.fov * (NARROWEST / live.fov) ** e, r = half / Math.tan(fov / 2);
  camera.position.copyFromFloats(...target.map((v, k) => v - (f[k] / l) * r));
  camera.setTarget(B().Vector3.FromArray(target));
  Object.assign(camera, { fov, minZ: Math.max(from.cam.minZ, r - 4 * CELL), maxZ: r + from.cam.maxZ });
  const ortho = e >= 1, aspect = width / height;
  camera.mode = ortho ? B().Camera.ORTHOGRAPHIC_CAMERA : B().Camera.PERSPECTIVE_CAMERA;
  if (ortho) Object.assign(camera, { orthoTop: end, orthoBottom: -end, orthoLeft: -end * aspect, orthoRight: end * aspect });
  white.material.alpha = e;
}

// the Character fades out as its ghost takes the centre cell, and back (the one place it is set and cleared)
function handOver(view, k, e) {
  const p = view.followed(), v = 1 - handedOver(e);
  if (k.faded && k.faded !== p) k.faded.bound?.model.fade(1);
  p?.bound?.model.fade(v);
  k.faded = v < 1 ? p : null;
}

// the blend a frame on toward the sheet or back (the onion skins step it first, so the ghosts and the camera agree)
export function stepSheet(view) {
  const k = keptOf(view), sc = view.scene, sheet = view.sheet, target = sheet.on && !view.playing() ? 1 : 0;
  if (!k.s && !target) return;
  k.s = Math.max(0, Math.min(1, k.s + Math.sign(target - k.s) * sc.getEngine().getDeltaTime() / 1000 / BLEND));
  if (!k.from) { k.from = capture(k, sc.activeCamera); make(k, sc); }
  const e = ease(k.s);
  sheet.e = e;
  handOver(view, k, e);
  if (k.s) place(view, k, e);
  else { drop(k, sc, view.canvas); sheet.labels = []; }
}

// What the onion skins lay out by, while the sheet shows: null when it does not. The grid for this many tracks; a
// frame's cell centre in the world, its offset shifted by the pan; the sheet's turn and the orbit's.
export function sheetView(view, bands = 1) {
  const { from, pan, orbit } = keptOf(view); if (!from) return null;
  const { width, height } = size(view), cell = overlays.onionSheetCell, grid = sheetGrid({ width, height, cell, wrap: wrap(), bands });
  const shift = pan.x / cell + (grid.wrap ? (pan.y / cell) * grid.cols : 0);
  const at = ([x, y]) => from.target.map((v, k) => v + (from.right[k] * x - from.up[k] * y) * CELL);
  const px = ([x, y]) => [width / 2 + x * cell, height / 2 + y * cell];
  const e = view.sheet.e;
  return { e, grid, shift, at, px, cell, middle: MIDDLE, align: overlays.onionAlignRoot, sheet: from.turn, orbit: viewTurn(orbit.alpha, orbit.beta),
    group: GROUP.ghosts, key: [e, shift, cell, width, height, orbit.alpha, orbit.beta, overlays.onionAlignRoot, grid.cols, grid.rows].join() };
}
export const sheetShows = (view) => !!keptOf(view).from;

// pan: the sheet follows the pointer; a cell's worth moves the playhead a step (a row's worth in the grid)
export function panSheet(view, dx, dy) {
  const { pan } = keptOf(view), cell = overlays.onionSheetCell, cols = sheetView(view)?.grid.cols ?? 1;
  pan.x += dx; if (wrap()) pan.y += dy;
  for (const [axis, steps] of [['x', 1], ['y', cols]]) {
    while (Math.abs(pan[axis]) > cell / 2) {
      const way = Math.sign(pan[axis]), t = view.time(), k = overlays.onionSnap ? Math.round(t / every()) : t / every();
      view.scrubTo((k - way * steps) * every());
      if (view.time() === t) { pan[axis] = way * cell / 2; break; }
      pan[axis] -= way * cell;
    }
  }
}
// zoom: larger cells, fewer of them
export const zoomSheet = (steps) => { overlays.onionSheetCell = Math.round(Math.min(480, Math.max(60, overlays.onionSheetCell * 1.1 ** steps))); };

// An instance's sheet, off again whenever its clock plays
export function startSpriteSheet(view) {
  const sheet = (view.sheet = reactive({ ...OFF })), k = keptOf(view);
  watch(() => view.playing(), (playing) => { if (playing) sheet.on = false; });
  if (view.play) globalThis.aya = { ...globalThis.aya, spriteSheet: () => ({ on: sheet.on, e: sheet.e, shows: !!k.from, orbit: { ...k.orbit }, pan: { ...k.pan } }) };
}
