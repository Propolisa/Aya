// The playing Characters' face cages (clips/face-cage.js): each bound to its Character's cage, else to one the Face
// Landmarker fits to its model's face (once a model), when a face first plays on it. The Face Cage editor shows a copy
// of the followed Character's model in rest pose on a stage of its own (face-cage-stage.js), the cage over its face as
// Blender's Edit Mode shows a mesh, the face as modelled whatever the Character plays; its points are selected and moved
// (face-cage.commands.js), each move kept on the Character.
import { reactive } from 'vue';
import { state, run } from '@/aya.js';
import { FACE_POINTS, TRIANGLES } from '@/clips/face-cage.js';
import { faceRig, fitCage, placedOnHead, restHead, toWorld } from '@/motion/engines/babylon-face.js';
import { cageStage, stageModel, resultModel, EDITOR, RESULT } from './face-cage-stage.js';
import { stepGeometry } from '@/geometry/geometry.js';
import { followed } from './character.js';

const B = () => globalThis.BABYLON;
const cssColour = (token) => getComputedStyle(document.documentElement).getPropertyValue(token).trim().slice(0, 7);
// shown: the editor is on screen
// result: the deformed face shown beside the editor (playing: whether a face plays on it); proportional: Blender's proportional editing (its falloff, and its size in eye widths); circle: its reach on screen
// while a move or scale runs ({ x, y, r } in the view's pixels); wire: the model's own mesh drawn as a wireframe; cage: whether
// the cage is drawn in the editor and in the result
export const faceCage = reactive({ selected: [], mirror: true, status: '', moving: null, shown: false, proportional: false, falloff: 'smooth', size: 0.5, circle: null, wire: false, cage: { editor: true, result: false }, result: false, playing: false });
// the stage's copy of the followed Character's model and its face rig
const edited = { bound: null, rig: null, source: null, reach: null, model: '' };

const pointsOf = (flat) => Array.from({ length: flat.length / 3 }, (_, i) => [flat[3 * i], flat[3 * i + 1], flat[3 * i + 2]]);
export const flatOf = (cage) => cage.flatMap((p) => p.map((v) => Math.round(v * 1e5) / 1e5));
const faceOf = (p) => state.value.characters?.[p.block.id]?.face ?? {};
// its geometry stack (geometry/), and the cage that stack is fitted by: none asked for while it has none
const NONE = [];
const geometryOf = (p) => state.value.characters?.[p.block.id]?.geometry ?? NONE;
// a bound model's geometry stack kept on it a frame on, and the face it leaves to play (`look`'s, as its kinds change it)
function withGeometry(bound, p, cage, look) {
  const edits = geometryOf(p); if (!bound.geometry && !edits.length) return look.face;
  const c = edits.length ? cage ?? cageOf(p) : null;
  return c || !edits.length ? stepGeometry(bound, edits, c, look) : look.face;
}
const asPoints = (source) => (source.length === FACE_POINTS * 3 && typeof source[0] === 'number' ? pointsOf(source) : source);

// ---- the result beside the editor: a copy of the model bound to the cage as it is edited (a move as it runs), playing
// the face the followed Character plays
const result = { look: null, copy: null, rig: null, source: null, reach: null, bound: null, face: null };

// ---- each model's fitted cage, found once on the stage's copy: { cage } when done (found: the Landmarker saw the face)
const fits = new Map();
export function fitted(p, again = false) {
  const key = p.block.model;
  if (fits.has(key) && !again) return fits.get(key);
  const entry = reactive({ cage: null, found: false });
  fits.set(key, entry);
  faceCage.status = 'Fitting the cage: the Face Landmarker looks at the face';
  // (in a task of its own: a picture taken while the scene renders a frame comes out empty)
  const fit = async () => { const bound = await stageModel(p); await new Promise((next) => setTimeout(next)); return fitCage(bound, cageStage().scene); };
  return Object.assign(entry, { done: fit().then(
    ({ cage, found }) => { Object.assign(entry, { cage, found }); faceCage.status = found ? 'Fitted to the face' : 'No face found: placed from the head'; },
    (e) => { entry.cage = p.bound && placedOnHead(restHead(p.bound)); faceCage.status = `Placed from the head (${e.message})`; },
  ) });
}
// the cage a Character plays: its own, else its model's fitted one (null while fitting)
export function cageOf(p) {
  const own = faceOf(p).cage;
  return own?.length === FACE_POINTS * 3 ? own : fitted(p).cage;
}

// a rig bound again whenever its cage or reach changes
function rebind(holder, rig, source, reach) {
  if (holder.source !== source || holder.reach !== reach) { rig.bind(asPoints(source), reach); Object.assign(holder, { source, reach }); }
  return rig;
}
function rigOf(p) {
  const source = cageOf(p); if (!source) return null;
  p.faceRig ??= faceRig(p.bound);
  return rebind(p, p.faceRig, source, faceOf(p).reach ?? 0.3);
}

// One frame of a Character's face: the face's offsets (its motion's, else the live one's) played on its skin, and its
// geometry stack kept on its model, looking by that face and shapes, or at its gaze target (p.look: a world point that
// a tracked object or a query gives)
export function faceStep(p, live = null) {
  if (!p.bound) return;
  const face = p.face ?? live?.face ?? null, look = { face, shapes: { ...live?.shapes, ...p.shapes }, target: p.look ?? null };
  const played = withGeometry(p.bound, p, null, look);
  if (played || p.faceRig?.playing) rigOf(p)?.play(played);
  if (p === followed()) Object.assign(result, { face, look });
}

// ---- the editor's frame: the followed Character's model on the stage in rest pose, its cage bound and drawn on the face
// as modelled, so each point lies on the skin it binds
let loading = '';
export function stepEditor() {
  const p = followed(), { scene, camera } = cageStage(); if (!faceCage.shown || !p?.bound || scene.activeCamera !== camera) return;
  if (edited.model !== p.block.model) {
    if (loading === p.block.model) return;
    loading = p.block.model;
    stageModel(p).then((bound) => { Object.assign(edited, { model: loading, bound, rig: faceRig(bound), source: null, framed: null }); loading = ''; });
    return;
  }
  const source = cageOf(p); if (!edited.rig || !source) return drawCage(null);
  rebind(edited, edited.rig, source, faceOf(p).reach ?? 0.3);
  edited.bound.wire.forEach((w) => w.setEnabled(faceCage.wire));
  // (framed once each Character's cage is first there, and again as the view is resized while its camera is as framed)
  if (edited.framed?.who !== p.block.id || (edited.framed.size !== viewSize() && asFramed())) frameFace();
  drawCage(shownCage());
  if (faceCage.result) stepResult(source, faceOf(p).reach ?? 0.3);
}
function stepResult(source, reach) {
  if (result.bound !== edited.bound) {
    const bound = edited.bound; result.bound = bound;
    resultModel(bound).then((copy) => { if (result.bound === bound) Object.assign(result, { copy, rig: faceRig(copy), source: null }); });
    return;
  }
  faceCage.playing = !!result.face;
  if (!result.rig) return;
  const played = withGeometry(result.copy, followed(), source, result.look ?? { face: null });
  rebind(result, result.rig, faceCage.moving ?? source, reach).play(played);
}
// the cage shown: being moved, else the edited rig's
export const shownCage = () => faceCage.moving ?? edited.rig?.cage ?? null;
export const editedBound = () => edited.bound;

// ---- the cage drawn over the face as Blender's Edit Mode draws a mesh: faint edges, and its points a few pixels across
// however near the view is; selected points larger in the vertex select colour, and each edge from one shading from
// the edge select colour to the faint wire
const PX = 2, PX_SELECTED = 3;
const edges = (() => { const seen = new Set(), out = []; for (const t of TRIANGLES) for (let k = 0; k < 3; k++) { const a = Math.min(t[k], t[(k + 1) % 3]), b = Math.max(t[k], t[(k + 1) % 3]); if (!seen.has(a * 1000 + b)) { seen.add(a * 1000 + b); out.push([a, b]); } } return out; })();
// each cage point's place in the stage's world, as last drawn (for picking on screen)
export let drawnPoints = null;
const drawn = { lines: null, dots: null };
function drawCage(cage) {
  const { scene, camera } = cageStage();
  // (drawn for the cameras of the sides it is shown on)
  const layerMask = (faceCage.cage.editor ? EDITOR : 0) | (faceCage.result && faceCage.cage.result ? RESULT : 0);
  drawnPoints = cage && cage.map((q) => toWorld(edited.bound, q));
  drawn.lines?.setEnabled(!!cage && !!layerMask); drawn.dots?.setEnabled(!!cage && !!layerMask);
  if (!cage || !layerMask) return;
  const chosen = new Set(faceCage.selected), v = drawnPoints.map((q) => B().Vector3.FromArray(q));
  const line = B().Color4.FromHexString(`${cssColour('--text-hi')}38`), edge = B().Color4.FromHexString(`${cssColour('--edge-select')}ff`);
  const ends = v.map((_, i) => (chosen.has(i) ? edge : line));
  drawn.lines = B().MeshBuilder.CreateLineSystem('face cage', { lines: edges.map(([a, b]) => [v[a], v[b]]), colors: edges.map(([a, b]) => [ends[a], ends[b]]), useVertexAlpha: true, updatable: true, instance: drawn.lines }, scene);
  if (!drawn.dots) {
    drawn.dots = B().MeshBuilder.CreateSphere('face cage points', { diameter: 1, segments: 3 }, scene);
    const m = new (B().StandardMaterial)('face cage points', scene); m.disableLighting = true; m.emissiveColor = B().Color3.White();
    drawn.dots.material = m; drawn.dots.thinInstanceEnablePicking = false;
    // (on a layer of their own, which the fitting camera leaves out)
    for (const mesh of [drawn.lines, drawn.dots]) Object.assign(mesh, { isPickable: false, renderingGroupId: 2, alwaysSelectAsActiveMesh: true, layerMask: 0x10000000 });
  }
  const on = B().Color4.FromHexString(`${cssColour('--vertex-select')}ff`), off = B().Color4.FromHexString(`${cssColour('--text-hi')}ff`);
  const matrices = new Float32Array(16 * FACE_POINTS), colours = new Float32Array(4 * FACE_POINTS);
  // (a metre's height on screen at one metre away, in pixels)
  const perMetre = scene.getEngine().getRenderHeight() / (2 * Math.tan(camera.fov / 2));
  v.forEach((at, i) => {
    const size = (chosen.has(i) ? PX_SELECTED : PX) * B().Vector3.Distance(camera.globalPosition, at) / perMetre;
    B().Matrix.Compose(new (B().Vector3)(size, size, size), B().Quaternion.Identity(), at).copyToArray(matrices, 16 * i);
    (chosen.has(i) ? on : off).toArray(colours, 4 * i);
  });
  for (const mesh of [drawn.lines, drawn.dots]) mesh.layerMask = layerMask;
  drawn.dots.thinInstanceSetBuffer('matrix', matrices, 16, false);
  drawn.dots.thinInstanceSetBuffer('color', colours, 4, false);
}

// ---- on screen: a point of the stage's world in the editor canvas's client space, and each drawn point's
export function toScreen(q) {
  const { camera, view } = cageStage(), rect = view.getBoundingClientRect(), w = view.width, h = view.height, M = camera.getViewMatrix().multiply(camera.getProjectionMatrix());
  const o = B().Vector3.Project(B().Vector3.FromArray(q), B().Matrix.IdentityReadOnly, M, new (B().Viewport)(0, 0, w, h));
  return { x: rect.left + o.x * rect.width / w, y: rect.top + o.y * rect.height / h };
}
export const screenPoints = () => (drawnPoints && cageStage().view ? drawnPoints.map(toScreen) : []);
// the stage's camera's right, in its world
export const viewRight = () => cageStage().camera.getDirection(B().Vector3.Right()).asArray();
// the point nearest the pointer within `px`, or -1
export function pointAt(x, y, px = 20) {
  let best = -1, d = px;
  screenPoints().forEach((q, i) => { const e = Math.hypot(q.x - x, q.y - y); if (e < d) { d = e; best = i; } });
  return best;
}
// a client point as a ray from the stage's camera: { origin, direction }
export function rayAt(x, y) {
  const { scene, camera, view } = cageStage(), rect = view.getBoundingClientRect();
  const r = scene.createPickingRay((x - rect.left) * view.width / rect.width, (y - rect.top) * view.height / rect.height, B().Matrix.Identity(), camera);
  return { origin: r.origin.asArray(), direction: r.direction.asArray() };
}
// the stage's camera's forward direction
export const viewForward = () => cageStage().camera.getForwardRay().direction.asArray();

// the stage's camera square on to the cage: aimed at its middle, near enough that it fills the view's narrower way
const viewSize = () => { const v = cageStage().view; return v ? `${v.clientWidth}x${v.clientHeight}` : ''; };
const poseOf = ({ target, alpha, beta, radius }) => [...target.asArray(), alpha, beta, radius];
const asFramed = () => poseOf(cageStage().camera).every((v, i) => Math.abs(v - edited.framed.pose[i]) < 1e-6);
const FILL = 0.8;
export function frameFace() {
  const p = followed(), cage = shownCage() ?? (p && cageOf(p)); if (!cage || !edited.bound) return;
  const points = asPoints(cage).map((q) => toWorld(edited.bound, q)), { camera, view } = cageStage();
  const centre = [0, 1, 2].map((k) => (Math.min(...points.map((q) => q[k])) + Math.max(...points.map((q) => q[k]))) / 2);
  const reach = Math.max(...points.map((q) => Math.hypot(q[0] - centre[0], q[1] - centre[1], q[2] - centre[2])));
  const aspect = view?.clientHeight ? view.clientWidth / view.clientHeight : 1, half = Math.atan(Math.tan(camera.fov / 2) * Math.min(1, aspect));
  const nose = points[1];
  camera.target.set(...centre);
  Object.assign(camera, { radius: reach / FILL / Math.sin(half), alpha: Math.atan2(nose[2] - centre[2], nose[0] - centre[0]), beta: Math.PI / 2 - 0.05 });
  edited.framed = { who: p.block.id, size: viewSize(), pose: poseOf(camera) };
}

// a cage kept on the Character (as one undoable change)
export const keepCage = (p, cage) => run('data.set', { path: `characters["${p.block.id}"].face.cage`, value: flatOf(cage) });
