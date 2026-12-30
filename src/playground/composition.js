// The Pose Composition overlay, on each 3D Viewport instance: hover the Character it follows and the bone weighing most where the
// pointer meets its mesh (skin.js; its skeleton's segments when it has no mesh shown) is the joint a panel beside the
// pointer lists, its area painted on every mesh as the chain's reach and falloff count it. The panel lists what each step of its pipeline changed of it this frame, largest first (motion/trace.js).
// Click pins it, Esc lets it go. The runtime traces only while the overlay shows; a paused frame is run again from the
// Timeline to trace it. Each row names what it links to: a node of the Character's graph, a rule, a source clip's span.
import { reactive, watch } from 'vue';
import { state, run } from '@/aya.js';
import { buildGraph } from '@/nodes/graph.js';
import { formatPath } from '@/core/paths.js';
import { composition, STEP_NODES } from '@/motion/trace.js';
import { timeline } from '@/timeline/live.js';
import { strips } from '@/timeline/strips.js';
import { overlays, shown } from './overlays.js';
import { playing } from './character.js';
import { skinOf } from './skin.js';
import { showRegion } from '@/ui/screen/screen.js';
import { falloff } from '@/motion/synth.js';

// (NEAR: px from a bone the pointer picks it; EVERY: s between readings while it plays)
const NEAR = 40, EVERY = 0.1;
// bone: the joint shown; at: the pointer in the view and view: its size (px); result: its composition (trace.js);
// paused: a frame held still, its trace run again from the Timeline
// via: the mesh bone hovered when it has no joint of its own in the motion skeleton (a finger: its hand's)
// docked: kept in the sidebar's Joint tab, the panel at the pointer hidden; area: the area of the instance it is of
export const joint = reactive({ bone: -1, via: '', pinned: false, docked: false, at: [0, 0], view: [0, 0], result: null, paused: false, note: '', area: null });
// the Bone Weights overlay's bone, by the mesh's name for it: the one under the pointer, or kept (clicked, or picked
// from `names`, the bones of the Character's meshes)
export const weights = reactive({ bone: '', pinned: false, names: [] });

// (owner: the instance the joint and the weights' bone are of: the one the pointer is over, or the one that pinned it;
// named: the meshes weights.names lists the bones of)
let owner = null, named = null;
const settings = () => ({ chain: overlays.compositionChain, reach: overlays.compositionReach, falloff: overlays.compositionFalloff });

// the followed Character's meshes (skin.js), made again when it changes model
function skinFor(own, p) {
  const bound = shown('mesh') ? p?.bound : null;
  if (bound !== own.skinned) { own.skin?.dispose(); own.skinned = bound; own.skin = bound ? skinOf(bound.model.meshes) : null; }
  return own.skin;
}
// a mesh bone's joint in the motion skeleton: its own, else its nearest parent's that has one
export function jointOf(binding, name) {
  let i = binding.names.indexOf(name);
  while (i >= 0 && binding.pair[i] < 0) i = binding.parents[i];
  return i >= 0 ? binding.pair[i] : -1;
}
// the mesh bone under the pointer (px in the view)
const meshBoneAt = (view, own, at) => own.skin?.pick(view.rayAt(at)) ?? null;
// each motion joint's share of the composition shown: the joint all of it, its parents as the chain's falloff counts
function shareOf(skeleton, bone) {
  const share = new Map([[bone, 1]]), reach = overlays.compositionChain ? overlays.compositionReach : 0;
  for (let b = skeleton.parents[bone], depth = 1; b >= 0 && depth <= reach; b = skeleton.parents[b], depth++) share.set(b, falloff(overlays.compositionFalloff, depth / (reach + 1)));
  return share;
}
// what the meshes show: the Bone Weights overlay's bone, else the composition's joint and its chain, else nothing
function paint({ skin }, p) {
  if (!skin) return;
  if (shown('weights') && weights.bone) return skin.paint((name) => +(name === weights.bone), `weights ${weights.bone}`);
  if (shown('composition') && joint.bone >= 0) {
    const share = shareOf(p.model.skeleton, joint.bone), binding = p.bound.binding;
    return skin.paint((name) => share.get(jointOf(binding, name)) ?? 0, `joint ${joint.bone} ${overlays.compositionChain} ${overlays.compositionReach} ${overlays.compositionFalloff}`);
  }
  skin.paint(null);
}

// the bone whose segment (its joint to its first child's) passes nearest the pointer on screen, within NEAR px
function boneAt(view, own, p, [px, py]) {
  if (own.skin) {
    const name = meshBoneAt(view, own, [px, py]), b = name ? jointOf(p.bound.binding, name) : -1, mapped = p.bound.binding.pair[p.bound.binding.names.indexOf(name)] >= 0;
    joint.via = b >= 0 && !mapped ? name.replace(/^.*:/, '') : '';
    return b;
  }
  const screen = p.drawn.map(view.projector());
  let best = -1, least = NEAR;
  p.model.skeleton.parents.forEach((q, b) => {
    if (q < 0 || !screen[q] || !screen[b]) return;
    const far = toSegment([px, py], screen[q], screen[b]);
    if (far < least) { least = far; best = q; }
  });
  return best;
}
// a point's distance on screen from a segment's nearest point
export function toSegment([x, y], a, b) {
  const d = [b[0] - a[0], b[1] - a[1]], l = d[0] ** 2 + d[1] ** 2, t = l ? Math.max(0, Math.min(1, ((x - a[0]) * d[0] + (y - a[1]) * d[1]) / l)) : 0;
  return Math.hypot(a[0] + d[0] * t - x, a[1] + d[1] * t - y);
}

// the runtime traces while the overlay shows, a new runtime (a tape played afresh) as well
function traceWhileShown(own, p, on) {
  if (own.traced && own.traced !== p?.character) { own.traced.trace(false); own.traced = null; }
  if (on && p && !own.traced) { p.character.trace(true); own.traced = p.character; }
  if (!on && own.traced) { own.traced.trace(false); own.traced = null; }
}

// the bone shown drawn over the scene, and with the chain on its parents as far as they count
let colour = null;
function highlight(view, own, p) {
  if (own.skin) p = null;
  if (!p && !own.lines?.isVisible) return;
  const B = window.BABYLON;
  colour ??= B.Color4.FromHexString(`${getComputedStyle(document.documentElement).getPropertyValue('--select').trim().slice(0, 7)}ff`);
  const parents = p?.model.skeleton.parents ?? [], reach = overlays.compositionChain ? overlays.compositionReach : 0, bones = [];
  for (let b = p ? joint.bone : -1; b >= 0 && bones.length <= reach; b = parents[b]) bones.push(b);
  const segments = bones.map((b) => [b, parents.indexOf(b)]).filter(([, end]) => end >= 0).map((ends) => ends.map((j) => B.Vector3.FromArray(p.drawn[j])));
  const drawn = segments.length ? segments : [[B.Vector3.Zero(), B.Vector3.Zero()]];
  if (own.lines && own.lines.count !== drawn.length) { own.lines.dispose(); own.lines = null; }
  own.lines = B.MeshBuilder.CreateLineSystem('joint composition', { lines: drawn, colors: drawn.map(() => [colour, colour]), updatable: true, instance: own.lines }, view.scene);
  Object.assign(own.lines, { isPickable: false, layerMask: 1, renderingGroupId: 1, count: drawn.length, isVisible: segments.length > 0 });
}

// One frame of an instance: its Character traced and painted while the overlays show; the joint and the weights' bone
// read from the pointer over it, unless another instance holds them
function update(view, own, dt) {
  const p = view.followed(), on = !!shown('composition'), pointer = !document.pointerLockElement && own.pointer;
  if (pointer && !joint.pinned && !weights.pinned) owner = view;
  const mine = owner === view;
  traceWhileShown(own, p, on && mine);
  skinFor(own, on || shown('weights') ? p : null);
  if (mine && shown('weights') && !weights.pinned && pointer) weights.bone = meshBoneAt(view, own, pointer) ?? weights.bone;
  if (mine && named !== own.skin) { named = own.skin; weights.names = own.skin?.meshes[0]?.skeleton.bones.map((b) => b.name) ?? []; }
  highlight(view, own, on && mine && p?.drawn ? p : null);
  if (mine) paint(own, p); else own.skin?.paint(null);
  if (!mine) return;
  joint.area = view.area();
  if (!on || !p?.drawn) return Object.assign(joint, { bone: -1, pinned: false, docked: false, result: null });
  if (!joint.pinned) {
    joint.bone = pointer ? boneAt(view, own, p, pointer) : -1;
    if (pointer) Object.assign(joint, { at: pointer, view: [view.canvas.clientWidth, view.canvas.clientHeight] });
  }
  if (joint.bone < 0) return void (joint.result = null);
  joint.paused = !view.playing() || view.scrubbing();
  if (joint.paused) {
    const frame = `${timeline.recording}@${view.time()}`;
    if (own.retraced !== frame) { own.retraced = frame; own.since = Infinity; joint.note = view.retrace() ? '' : 'Play a frame to trace it'; }
  } else own.retraced = null;
  own.since += dt;
  if (own.since < EVERY && !joint.paused) return;
  own.since = 0;
  const trace = p.character.traced();
  joint.result = trace && composition(trace, p.model.skeleton, joint.bone, settings());
}

// a row's node in the playing Character's graph: a stage's or an own layer's ({ graph, node }), null for a rule's
export function nodeOf({ key, step }) {
  if (step.rule) return null;
  const graph = buildGraph(playing.character, state.value);
  const node = step.layer ? [...(graph?.nodes.values() ?? [])].find((n) => n.kind === 'layer' && (key === n.runtimeKey || key.startsWith(`${n.runtimeKey}/`))) : graph?.nodes.get(`stage:${STEP_NODES[key]}`);
  return node ? { graph, node } : null;
}
// what a row links to selected: its node, or a rule's layer's rule
export function reveal(row) {
  if (row.step.rule) return run('outliner.item_activate', { path: formatPath(['rules', row.step.rule]) });
  const found = nodeOf(row);
  return found && run('node.select', { character: playing.character, nodes: [found.node.key] });
}
// a row's node shown in the Motion workspace's graph
export const showInGraph = async (row) => { await reveal(row); return run('screen.workspace_set', { workspace: 'motion' }); };
// the joint shown kept, in the 3D Viewport's sidebar on its Joint tab
export function openInSidebar() {
  Object.assign(joint, { pinned: true, docked: true });
  if (joint.area) showRegion(joint.area, 'sidebar', 'Joint');
}

// a value as the panels show it, and a source's words: its clip and time or span, its share, how much it measured
export const fixed = (v) => (v >= 10 ? v.toFixed(0) : v.toFixed(1));
const measured = (s) => s.weight?.[joint.bone] ?? 1;
export const sourceLabel = (s) => `${s.clip ?? 'clip'}${s.t !== undefined ? ` at ${((s.span?.[0] ?? 0) + s.t).toFixed(2)} s` : s.span ? ` ${s.span[0].toFixed(1)}-${s.span[1].toFixed(1)} s` : ''}, ${Math.round(s.share * 100)}%${measured(s) < 1 ? `, joint ${measured(s) ? `${Math.round(measured(s) * 100)}% measured` : 'inferred'}` : ''}`;
// a source clip's span on the Timeline: the strip playing at the playhead
export function revealSource() {
  const list = strips.value, i = list.findLastIndex((s) => s.start <= timeline.time);
  if (i < 0) return;
  return run('timeline.range_set', { from: list[i].start, to: list[i + 1]?.start ?? timeline.time });
}
export const unpin = () => { joint.pinned = joint.docked = false; };

// On an instance: the pointer over its canvas read, a click on a bone pins it (and is not the view's)
export function startComposition(view) {
  const { canvas, scene: s } = view, own = { pointer: null, skin: null, skinned: null, lines: null, traced: null, since: Infinity, retraced: null };
  canvas.addEventListener('pointermove', (e) => { own.pointer = view.toCanvas(e.clientX, e.clientY); });
  canvas.addEventListener('pointerleave', () => { own.pointer = null; });
  view.host.addEventListener('click', (e) => {
    if (e.target !== canvas || owner !== view) return;
    const composing = shown('composition') && (joint.bone >= 0 || joint.pinned), weighing = shown('weights') && (weights.bone || weights.pinned);
    if (!composing && !weighing) return;
    e.stopPropagation();
    if (composing) joint.pinned = !joint.pinned;
    if (weighing) weights.pinned = !weights.pinned;
  }, true);
  s.onBeforeRenderObservable.add(() => update(view, own, s.getEngine().getDeltaTime() / 1000));
  watch(settings, () => { own.since = Infinity; own.retraced = null; });
}
// (Esc lets go of what is pinned)
addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (joint.pinned) unpin(); weights.pinned = false; } });
