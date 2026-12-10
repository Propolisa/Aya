// Pose mode, as Blender's, on the Clip editor's Clip in a 3D Viewport (any instance: viewport/instances.js, acting on
// the one under the pointer): a click picks a bone (Shift adds), R turns the
// bones selected, G moves the root. The live pose shows at once over the Clip as the preview's pose (preview.js) and is
// never kept: the playhead moving drops it, and I keys it into the Clip (pose-mode.commands.js).
import { computed, nextTick, reactive, watch } from 'vue';
import { run, state } from '@/aya.js';
import { GAME_SKELETON } from '@/motion/bones.js';
import { qconj, qmul, qrot } from '@/corpus/analysis.js';
import { fromEngine } from '@/motion/handedness.js';
import { viewHere } from '@/viewport/instances.js';
import { toSegment } from '@/playground/composition.js';
import { addModal, pointer } from '@/ui/input/events.js';
import { token } from '@/timeline/canvas.js';
import { retraceClip } from './clip-view.js';
import { clipEditor, shownClip, shownLength } from './editor.js';
import { REST, preview } from './preview.js';
import { programOf, resolver, sourceVersion, valueAt } from './library.js';
import { parsePath } from '@/core/paths.js';
import { formatOf, keyTimes } from './formats.js';
import { mixed } from './poses.js';
import { bonesOf } from './clip-ik.js';
import { keyTolerance, toolSettings } from './tool-settings.js';
import { keyAhead, keyedFirst } from './keying.js';

const { names: BONES, parents: PARENTS } = GAME_SKELETON;
export const PARTS = ['root', ...BONES];
const REST_TURN = [1, 0, 0, 0], AXES = ['X', 'Y', 'Z'], UNIT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
// (px from a joint, or from a bone, within which a click picks it)
const JOINT_NEAR = 12, BONE_NEAR = 24;

// on: pose mode is on; selected: bones by name; active: the one picked last; live: parts posed and not keyed, by name;
// blend: a pose being blended in ({ pose: values by part, amount }), shown over the played pose every frame until it is
// keyed or cancelled
export const poseMode = reactive({ on: false, selected: [], active: '', live: {}, blend: null });

// the body's keys in the Clip editor's Clip, when they are kept as keys
export const keyedBody = computed(() => { const body = shownClip.value?.data?.body; return body && formatOf(body)?.id === 'keys' ? body : null; });
// the body of the Clip editor's Clip, as any format: posing or keying it keeps it as keys (curves.commands.js keysToEdit)
export const bodyShown = computed(() => { const body = shownClip.value?.data?.body; return body && formatOf(body) ? body : null; });
// (its body as kept, keyed ahead as it opens or Pose mode starts; an edit waits for that, never the frame)
export const keptBody = () => { const body = clipEditor.path && valueAt(state.value, parsePath(clipEditor.path))?.data?.body; return body && formatOf(body) ? body : null; };
export const keyedReady = () => keyedFirst(keptBody(), 'body', keyTolerance());
watch(() => [keptBody(), poseMode.on, toolSettings.toleranceCm, toolSettings.toleranceDeg], ([body]) => { if (body && formatOf(body).id !== 'keys') keyAhead(body, 'body', keyTolerance()); });
// keys being dragged in time on the Clip editor's ruler, { from, to }
// the times with keys, each { t, lit: a selected bone has one, here: under the playhead }, a drag's shown where it goes
export const keyMarks = computed(() => {
  const body = keyedBody.value; if (!body) return [];
  const lit = new Set(poseMode.selected.length ? keyTimes(body, poseMode.selected) : []);
  return keyTimes(body).map((t) => ({ t, at: t, lit: lit.has(t), here: Math.abs(t - clipEditor.time) < 1e-3 }));
});

// the root at rest: the hips at the height the Character stands them, as last shown with the Clip leaving them be
let standing = 0.95;
const stand = () => { const p = viewHere()?.followed(); if (p?.at) standing = p.at[1] - (p.base ?? 0); };
export const restOf = (part) => (part === 'root' ? [0, standing, 0] : REST_TURN);
// each part's value in the Clip at a time, the rest pose's where it has none
export function clipPose(t = clipEditor.time) {
  const program = clipEditor.path && programOf(clipEditor.path, resolver(state.value), state.value), body = program?.layout?.kinds.get('body');
  if (!body?.parts.includes('root')) stand();
  const pose = Object.fromEntries(PARTS.map((p) => [p, restOf(p)]));
  if (!body) return pose;
  const base = new Float64Array(body.size);
  body.parts.forEach((p, o) => base.set(pose[p] ?? (body.types[o].size === 4 ? REST_TURN : [0, 0, 0]), body.at[o]));
  const out = program.poseOver(program.evaluate(t), 'body', base);
  body.parts.forEach((p, o) => { if (p in pose) pose[p] = [...out.subarray(body.at[o], body.at[o] + body.types[o].size)]; });
  return pose;
}
// the pose shown: the Clip's at the playhead with the live pose over it
export const posed = () => ({ ...clipPose(), ...poseMode.live });

// the pose being blended in, mixed over the pose played at the playhead
function blendShown() {
  const b = poseMode.blend; if (!b) return {};
  const shown = { ...clipPose(), ...poseMode.live };
  return Object.fromEntries(Object.entries(b.pose).map(([p, v]) => [p, mixed('body', p, shown[p] ?? restOf(p), v, b.amount)]));
}
export const setLive = (values) => { poseMode.live = { ...poseMode.live, ...values }; };
// (Auto Keying, as Blender's: a pose change keys the changed parts at the playhead, one undoable step; a Clip kept
// otherwise is kept as keys, so it keys each part it has)
export async function autoKeyed(parts) {
  const body = bodyShown.value; if (!toolSettings.autoKey || !body) return;
  const has = (p) => (body.fcurves ? body.fcurves.some((c) => c.part === p) : body.parts?.includes(p) ?? true);
  const keyed = parts.filter((p) => toolSettings.autoKeyScope === 'changed' || has(p)), shown = posed(), time = clipEditor.time;
  await keyedReady();
  if (keyed.length) run('clip.key_insert', { time, values: Object.fromEntries(keyed.map((p) => [p, shown[p]])) }).catch(() => {});
}
export function forget(parts = PARTS) {
  if (parts.some((p) => p in poseMode.live)) poseMode.live = Object.fromEntries(Object.entries(poseMode.live).filter(([p]) => !parts.includes(p)));
}
// (the live pose goes to the preview once a frame, what reads Clip sources reads them again, and the paused frame runs
// again with it, kept out of the Timeline's history)
let asked = false;
function showLive() {
  asked = false;
  const live = { ...blendShown(), ...poseMode.live }, parts = Object.keys(live);
  preview.pose = parts.length ? { parts, values: parts.flatMap((p) => live[p]), length: shownLength.value || 1 } : null;
  sourceVersion.value++;
  if (!clipEditor.playing) nextTick(retraceClip);
}
const askLive = () => { if (!asked) { asked = true; requestAnimationFrame(showLive); } };
watch(() => [poseMode.live, poseMode.blend], askLive, { deep: true });
watch(() => [clipEditor.time, clipEditor.path], () => { forget(); if (poseMode.blend) askLive(); });
// (a Clip kept as keys is posed over the Rest Pose)
watch(() => clipEditor.path, () => { if (!clipEditor.path) poseMode.on = false; if (keyedBody.value) clipEditor.base = REST; });
watch(() => poseMode.on, (on) => { if (!on) { forget(); poseMode.blend = null; } });

// each bone's turn in the Clip's frame, parents first
function worldTurns(pose) {
  const out = [];
  BONES.forEach((n, b) => { out[b] = PARENTS[b] < 0 ? pose[n] : qmul(out[PARENTS[b]], pose[n]); });
  return out;
}
// a direction in the 3D Viewport (the engine's axes) in the Clip's: mirrored (handedness.js), the heading taken off
const toClip = (v) => { const h = viewHere()?.followed()?.heading ?? 0; return qrot([Math.cos(h / 2), 0, Math.sin(h / 2), 0], fromEngine(v)); };
const turnAbout = (axis, angle) => { const n = Math.hypot(...axis) || 1, s = Math.sin(angle / 2) / n; return [Math.cos(angle / 2), axis[0] * s, axis[1] * s, axis[2] * s]; };
// the bones a turn moves: those selected under no other selected bone, which carry their children
const ancestors = (b) => { const out = []; for (let q = PARENTS[b]; q >= 0; q = PARENTS[q]) out.push(BONES[q]); return out; };
const movable = () => poseMode.selected.filter((n) => !ancestors(BONES.indexOf(n)).some((a) => poseMode.selected.includes(a)));

// each selected bone turned by `angle` (rad) about an axis, anticlockwise as seen: the view's, or X, Y or Z globally or in
// each bone's own frame
export function turned({ angle, axis = 'view', space = 'global', from = posed() }) {
  const turns = worldTurns(from), view = toClip(viewHere().scene.activeCamera.getForwardRay().direction.asArray().map((v) => -v));
  return Object.fromEntries(movable().map((n) => {
    const b = BONES.indexOf(n), k = AXES.indexOf(axis);
    const about = k < 0 ? view : space === 'local' ? qrot(turns[b], UNIT[k]) : toClip(UNIT[k]), sign = Math.sign(about[0] * view[0] + about[1] * view[1] + about[2] * view[2]) || 1;
    const parent = PARENTS[b] < 0 ? REST_TURN : turns[PARENTS[b]];
    return [n, qmul(qconj(parent), qmul(turnAbout(about, angle * sign), turns[b]))];
  }));
}
// the root moved by a step in the 3D Viewport's axes
export const moved = (step, from = posed()) => { const by = toClip(step); return { root: from.root.map((v, e) => v + by[e]) }; };

// ---- the screen: an instance's Character's joints where they show in its view
const joints = (view) => { const p = view?.followed(); return p?.drawn && BONES.map((n) => p.drawn[p.model.skeleton.names.indexOf(n)]); };
// the bones at a client point, nearest first: the joints near it, then the bones whose segments pass near
export function bonesAt(cx, cy, view = viewHere(), { joints: onlyJoints = false, within = JOINT_NEAR } = {}) {
  const js = poseMode.on && joints(view); if (!js) return [];
  const here = view.toCanvas(cx, cy), screen = js.map(view.projector());
  const near = (list, reach) => list.filter(([, d]) => d < reach).sort((a, b) => a[1] - b[1]).map(([b]) => BONES[b]);
  const at = near(screen.map((s, b) => [b, s ? Math.hypot(s[0] - here[0], s[1] - here[1]) : Infinity]), Math.min(within, JOINT_NEAR));
  const along = onlyJoints ? [] : near(PARENTS.flatMap((q, b) => (q >= 0 && screen[q] && screen[b] ? [[q, toSegment(here, screen[q], screen[b])]] : [])), BONE_NEAR);
  return [...new Set([...at, ...along])];
}
export const boneAt = (cx, cy, view) => bonesAt(cx, cy, view)[0] ?? '';
// (as Blender's: a click picks the nearest bone, and clicked again on the same spot the one after it, so clicks there
// cycle through the bones that overlap)
const SAME_SPOT = 4;
let lastClick = null;
export function boneClicked(cx, cy, view) {
  const all = bonesAt(cx, cy, view), again = lastClick && Math.hypot(cx - lastClick[0], cy - lastClick[1]) < SAME_SPOT, i = again ? all.indexOf(poseMode.active) : -1;
  lastClick = [cx, cy];
  return all[i < 0 ? 0 : (i + 1) % all.length] ?? '';
}
// a bone's joint on screen (client px), when it shows
export function pointOf(bone, view = viewHere()) {
  const p = view && view.projector()(joints(view)?.[BONES.indexOf(bone)]), r = view?.canvas.getBoundingClientRect();
  return p && [r.left + p[0], r.top + p[1]];
}
// the selected bones' joints' middle on screen (client px), the pivot of a turn
function pivotOf(names) {
  const points = names.map((bone) => pointOf(bone)).filter(Boolean);
  return points.length ? [0, 1].map((e) => points.reduce((a, p) => a + p[e], 0) / points.length) : null;
}

// a click picks a bone, as Blender's: alone it selects only it; with Shift, it is added, made active, or let go when active
export function pick(bone, extend) {
  if (!extend) return Object.assign(poseMode, { selected: bone ? [bone] : [], active: bone });
  if (!bone) return;
  const on = poseMode.selected.includes(bone), active = poseMode.active === bone;
  poseMode.selected = on && active ? poseMode.selected.filter((n) => n !== bone) : on ? poseMode.selected : [...poseMode.selected, bone];
  poseMode.active = on && active ? poseMode.selected.at(-1) ?? '' : bone;
}

// ---- modals: R and G follow the pointer; X Y Z constrain (again for the bone's own axes, once more frees it); a
// typed number gives the amount; a click or Enter keeps it, Esc or a right click puts the pose back
const DIGITS = { ZERO: 0, ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5, SIX: 6, SEVEN: 7, EIGHT: 8, NINE: 9 };
const typedChar = (type) => (type in DIGITS ? String(DIGITS[type]) : /^NUMPAD_\d$/.test(type) ? type.at(-1) : ['PERIOD', 'NUMPAD_PERIOD'].includes(type) ? '.' : null);
function poseModal({ label, apply, spaces }) {
  const was = poseMode.live, from = posed();
  let axis = 'view', space = 'global', typed = null, done = false, changed = [];
  const typedValue = () => (typed === null || typed === '-' || typed === '' ? null : +typed);
  const update = () => { const values = apply({ from, axis, space, typed: typedValue() }); changed = Object.keys(values); setLive(values); };
  const constrain = (a) => { [axis, space] = axis === a && space !== spaces.at(-1) ? [a, spaces[1]] : axis === a ? ['view', spaces[0]] : [a, spaces[0]]; };
  const stop = addModal({
    hints: () => [{ keys: '', label: `${label()}${typed !== null ? ` [${typed}|]` : ''}${axis !== 'view' ? ` along ${space === 'local' ? 'local ' : ''}${axis}` : ''}` },
      { keys: 'LMB', label: 'Confirm' }, { keys: 'RMB', label: 'Cancel' }, ...AXES.map((a) => ({ keys: a, label: `${a} Axis` }))],
    handle(e) {
      if (done) { if (e.value === 'RELEASE') stop(); return true; }
      const press = e.value === 'PRESS', c = press && typedChar(e.type);
      if ((press && e.type === 'LEFTMOUSE') || (press && ['RET', 'NUMPAD_ENTER'].includes(e.type))) { done = true; if (e.type !== 'LEFTMOUSE') stop(); autoKeyed(changed); return true; }
      if (press && (e.type === 'ESC' || e.type === 'RIGHTMOUSE')) { done = e.type === 'RIGHTMOUSE'; if (!done) stop(); poseMode.live = was; return true; }
      if (press && AXES.includes(e.type)) constrain(e.type);
      else if (c) typed = (typed ?? '') + c;
      else if (press && ['MINUS', 'NUMPAD_MINUS'].includes(e.type)) typed = typed?.startsWith('-') ? typed.slice(1) : `-${typed ?? ''}`;
      else if (press && e.type === 'BACK_SPACE' && typed !== null) typed = typed.length > 1 ? typed.slice(0, -1) : null;
      else if (e.type !== 'MOUSEMOVE') return true;
      update();
      return true;
    },
  });
  return true;
}
// R: the selected bones turn as the pointer turns about their middle on screen
export function rotateModal() {
  const centre = pivotOf(movable()); if (!centre) return false;
  const angleNow = () => Math.atan2(pointer.y - centre[1], pointer.x - centre[0]);
  let total = 0, last = angleNow();
  const swept = () => { const a = angleNow(); total += Math.atan2(Math.sin(a - last), Math.cos(a - last)); last = a; return total; };
  // (anticlockwise on screen, whose y points down)
  const angle = (typed) => (typed !== null ? (typed * Math.PI) / 180 : -swept());
  let shown = 0;
  return poseModal({ spaces: ['global', 'local'],
    label: () => `Rotation: ${((shown * 180) / Math.PI).toFixed(1)}°`,
    apply: ({ from, axis, space, typed }) => { shown = angle(typed); return turned({ angle: shown, axis, space, from }); } });
}
// G: the root follows the pointer on the plane through the hips facing the view
export function moveModal() {
  const B = window.BABYLON, view = viewHere(), hips = joints(view)?.[0]; if (!hips) return false;
  const plane = B.Plane.FromPositionAndNormal(B.Vector3.FromArray(hips), view.scene.activeCamera.getForwardRay().direction);
  const worldAt = () => { const ray = view.rayAt(view.toCanvas(pointer.x, pointer.y)), along = ray.intersectsPlane(plane); return along == null ? null : ray.origin.add(ray.direction.scale(along)).asArray(); };
  const start = worldAt() ?? hips;
  let shown = [0, 0, 0];
  return poseModal({ spaces: ['global'],
    label: () => `Move: ${shown.map((v) => v.toFixed(3)).join(', ')} m`,
    apply: ({ from, axis, typed }) => {
      const k = AXES.indexOf(axis), to = worldAt() ?? start, step = to.map((v, e) => v - start[e]);
      shown = k < 0 ? step : UNIT[k].map((u) => u * (typed ?? step[k]));
      return moved(shown, from);
    } });
}

// ---- drawing: every bone over an instance's Character while pose mode is on, the selected ones lit and the active one
// brightest, on a canvas of its own over the view
const OUTLINE = 'rgba(0, 0, 0, 0.6)', boneWidth = (n) => (poseMode.selected.includes(n) ? 4 : 2);
function draw(view, own) {
  if (!poseMode.on && !own.drawn) return;
  own.drawn = poseMode.on;
  own.canvas ??= Object.assign(view.host.appendChild(document.createElement('canvas')), { style: 'position:absolute;inset:0;pointer-events:none;width:100%;height:100%' });
  own.canvas.dataset.poseMode = '';
  const { canvas } = own, ctx = canvas.getContext('2d'), dpr = devicePixelRatio, { width, height } = view.canvas.getBoundingClientRect();
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) Object.assign(canvas, { width: Math.round(width * dpr), height: Math.round(height * dpr) });
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, width, height);
  const js = poseMode.on && joints(view); if (!js) return;
  const screen = js.map(view.projector()), colour = (n) => (n === poseMode.active ? token('--text-hi') : poseMode.selected.includes(n) ? token('--select') : token('--muted-foreground'));
  ctx.lineCap = 'round';
  // (each bone over a dark outline, so it reads on any mesh)
  for (const outline of [true, false]) {
    PARENTS.forEach((q, b) => {
      if (q < 0 || !screen[q] || !screen[b]) return;
      ctx.strokeStyle = outline ? OUTLINE : colour(BONES[q]); ctx.lineWidth = boneWidth(BONES[q]) + (outline ? 2 : 0);
      ctx.beginPath(); ctx.moveTo(...screen[q]); ctx.lineTo(...screen[b]); ctx.stroke();
    });
  }
  screen.forEach((s, b) => {
    if (!s) return;
    ctx.fillStyle = colour(BONES[b]); ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(s[0], s[1], poseMode.selected.includes(BONES[b]) ? 4.5 : 3, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
  });
  drawTargets(ctx, view, screen);
}
// (each IK target as Blender draws one: a ring, dashed to the hand or foot it holds)
function drawTargets(ctx, view, screen) {
  const project = view.projector(), ik = token('--icon-object');
  for (const { limb, at } of view.curves?.ikTargets?.() ?? []) {
    const s = project(at), end = screen[BONES.indexOf(bonesOf(limb).at(-1))]; if (!s) continue;
    ctx.strokeStyle = ik; ctx.lineWidth = 1.5;
    if (end) { ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(...end); ctx.lineTo(...s); ctx.stroke(); ctx.setLineDash([]); }
    ctx.beginPath(); ctx.arc(s[0], s[1], 6, 0, 2 * Math.PI); ctx.stroke();
  }
}

// On an instance: the bones drawn each frame, and while pose mode is on a click on the view picks a bone, never taking
// the mouse
export function startPoseMode(view) {
  const own = { canvas: null, drawn: false };
  view.scene.onAfterRenderObservable.add(() => draw(view, own));
  view.host.addEventListener('click', (e) => { if (poseMode.on && e.target === view.canvas) e.stopPropagation(); }, { capture: true });
}
