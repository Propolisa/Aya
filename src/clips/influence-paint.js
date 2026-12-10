// Weight Paint for a Clip's influence, as Blender's Weight Paint mode: a 3D Viewport mode on the Clip editor's Clip, drawn
// on every instance and painted on the one under the pointer (viewport/instances.js). A
// brush paints the bones under its reach on screen, each bone one weight (its segment, from its joint to the next); the
// body shows the weights in Blender's blue to red, blended along the skin by its bone weights, its bones drawn in them.
// A stroke plays as it paints (clipEditor.painting) and is written once, on release, as one clip.influence_set.
import { changesTo } from '../core/doc.js';
import { reactive, watch } from 'vue';
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { run, state } from '@/aya.js';
import { addModal, pointer } from '@/ui/input/index.js';
import { definePanel } from '@/ui/registry.js';
import { viewHere } from '@/viewport/instances.js';
import { heat, skinOf } from '@/playground/skin.js';
import { jointOf, toSegment } from '@/playground/composition.js';
import { FALLOFF_CURVES, weight as falloffAt } from '@/playground/ghost-shade.js';
import { clipEditor, shownClip } from './editor.js';
import { programOf, resolver } from './library.js';
import { weightOf } from './influence.js';
import InfluencePanel from './InfluencePanel.vue';

export const TOOLS = { draw: 'Draw', add: 'Add', subtract: 'Subtract', blur: 'Blur' };
export const Brush = z.object({
  tool: z.enum(Object.keys(TOOLS)).meta({ title: 'Brush', description: 'What a dab does to each bone it reaches', names: TOOLS,
    descriptions: { draw: 'Moves the weight toward Weight', add: 'Adds Weight', subtract: 'Takes Weight away', blur: 'Moves the weight toward the mean of the bones it reaches' } }),
  weight: z.number().min(0).max(1).meta({ description: 'The weight Draw paints toward, and what Add and Subtract change by', step: 0.05 }),
  strength: z.number().min(0).max(1).meta({ description: 'How far toward its aim a dab goes (Shift F)', step: 0.05 }),
  radius: z.number().int().min(2).max(400).meta({ description: 'How far the brush reaches on screen, px (F)' }),
  falloff: z.enum(Object.keys(FALLOFF_CURVES)).meta({ description: 'How a dab weakens from the centre to the edge, as Blender\'s brush falloff' }),
});
// on: the mode; the brush (its settings for as long as the page runs)
export const paint = reactive({ on: false, tool: 'draw', weight: 1, strength: 1, radius: 60, falloff: 'smooth' });

// the bones the Clip shown has channels for; a bone it has none for shows as 0, as it moves nothing
const bodyParts = () => new Set(programOf(clipEditor.path, resolver(state.value), state.value)?.layout.kinds.get('body')?.parts ?? []);
// each bone's weight as it plays now: the stroke's, else the Clip's
export const weightNow = (bone) => clipEditor.painting?.[bone] ?? weightOf(shownClip.value?.influence, bone);

// ---- the brush on screen: each bone's segment, joint to joint (a last bone, its joint and a little past it), in view px
function bonesOnScreen(view) {
  const p = view?.followed(); if (!p?.drawn) return null;
  const at = p.drawn.map(view.projector(true)), behind = p.drawn.map(view.projector()).map((q) => !q);
  const { names, parents } = p.model.skeleton;
  return names.map((name, b) => {
    const kids = parents.flatMap((q, c) => (q === b ? [c] : [])), past = (k) => at[b].map((v, e) => v + (v - at[k][e]) * 0.4);
    const ends = kids.length ? kids.map((c) => at[c]) : parents[b] >= 0 ? [past(parents[b])] : [at[b]];
    return { name, segments: ends.map((e) => [at[b], e]), behind: behind[b] };
  });
}
// the bones the brush reaches at the pointer, each with the falloff's share there
function reached() {
  const view = viewHere(), bones = bonesOnScreen(view); if (!bones) return [];
  const here = view.toCanvas(pointer.x, pointer.y);
  return bones.filter((b) => !b.behind).map((b) => ({ name: b.name, d: Math.min(...b.segments.map(([a, e]) => toSegment(here, a, e))) / paint.radius }))
    .filter((b) => b.d < 1).map((b) => ({ name: b.name, share: falloffAt(paint.falloff, b.d) }));
}
// one dab of a tool on the stroke's weights
function dab(weights, tool) {
  const reach = reached(), was = (n) => weights[n] ?? weightOf(shownClip.value?.influence, n), clamp = (v) => Math.min(1, Math.max(0, v));
  const mean = reach.reduce((a, b) => a + b.share * was(b.name), 0) / (reach.reduce((a, b) => a + b.share, 0) || 1);
  const aim = { draw: (w) => w + (paint.weight - w) * paint.strength, add: (w) => w + paint.weight * paint.strength, subtract: (w) => w - paint.weight * paint.strength, blur: (w) => w + (mean - w) * paint.strength };
  for (const { name, share } of reach) weights[name] = clamp(was(name) + (aim[tool](was(name)) - was(name)) * share);
  clipEditor.painting = { ...weights };
}

const shown = () => !!clipEditor.path;
defineCommand({
  name: 'clip.influence_paint', label: 'Weight Paint', effect: 'view',
  describe: "Paint the influence of the Clip editor's Clip on the Character in the 3D Viewport, as Blender's Weight Paint: each bone's weight, blue none, red all",
  input: z.object({ on: z.boolean().optional() }),
  poll: () => paint.on || shown(),
  run: (_, { on = !paint.on }) => {
    if (on && !shown()) throw new CommandError('no Clip shown in the Clip editor');
    paint.on = on;
    if (on) run('pose.mode_toggle', { on: false }).catch(() => {});
  },
});
defineCommand({
  name: 'clip.influence_brush', label: 'Weight Brush', effect: 'view', describe: "Set the Weight Paint brush: its tool, Weight, Strength, Radius and falloff",
  input: changesTo(Brush),
  run: (_, input) => Object.assign(paint, input),
});
defineCommand({
  name: 'clip.influence_stroke', label: 'Paint', effect: 'view',
  describe: 'Paint a stroke of weights with the brush: Ctrl subtracts, Shift blurs; it is kept as one change on release',
  input: z.object({ tool: Brush.shape.tool.optional() }),
  poll: () => paint.on && shown(),
  invoke: (_, { tool = paint.tool }) => {
    const weights = {};
    dab(weights, tool);
    const end = (keep) => { stop(); clipEditor.painting = null; if (keep && Object.keys(weights).length) run('clip.influence_set', { weights }).catch((e) => { clipEditor.status = e.message; }); };
    const stop = addModal({
      hints: [{ keys: 'Release', label: 'Confirm' }, { keys: 'Esc', label: 'Cancel' }],
      handle: (e) => {
        if (e.type === 'MOUSEMOVE') dab(weights, tool);
        else if (e.type === 'LEFTMOUSE' && e.value === 'RELEASE') end(true);
        else if (e.type === 'ESC' || e.type === 'RIGHTMOUSE') end(false);
        return true;
      },
    });
  },
});
// F sizes the brush, Shift F sets its strength, as Blender's: the pointer's distance from the circle's centre, click to keep
defineCommand({
  name: 'clip.influence_brush_size', label: 'Brush Size', effect: 'view', describe: "Change the brush's radius (F) or strength (Shift F) by moving the pointer; click to keep it, Esc puts it back",
  input: z.object({ of: z.enum(['radius', 'strength']).default('radius') }),
  poll: () => paint.on,
  invoke: (_, { of = 'radius' }) => {
    const was = paint[of], scale = of === 'radius' ? 1 : paint.radius, centre = { x: pointer.x - was * scale, y: pointer.y };
    const value = () => { const d = Math.hypot(pointer.x - centre.x, pointer.y - centre.y) / scale; return of === 'radius' ? Math.round(Math.min(400, Math.max(2, d))) : Math.min(1, d); };
    resizing = centre;
    const end = (keep) => { stop(); resizing = null; paint[of] = was; if (keep) run('clip.influence_brush', { [of]: value() }).catch(() => {}); };
    const stop = addModal({
      hints: [{ keys: 'Move', label: of === 'radius' ? 'Radius' : 'Strength' }, { keys: 'LMB', label: 'Confirm' }, { keys: 'Esc', label: 'Cancel' }],
      handle: (e) => {
        if (e.type === 'MOUSEMOVE') paint[of] = value();
        else if ((e.type === 'LEFTMOUSE' && e.value === 'PRESS') || e.type === 'RET') end(true);
        else if ((e.type === 'ESC' || e.type === 'RIGHTMOUSE') && e.value === 'PRESS') end(false);
        return true;
      },
    });
  },
});

// ---- drawn on each instance while it is on: the body and bones in their weights; the brush's circle over the one under the pointer
let circle = null, resizing = null;
const colourOf = (w) => { const c = [0, 0, 0, 1]; heat(w, c, 0); return new window.BABYLON.Color4(...c); };
function drawBody(own, p, shownWeight) {
  if (p.bound !== own.skinned) { own.skin?.dispose(); own.skinned = p.bound; own.skin = p.bound ? skinOf(p.bound.model.meshes) : null; }
  if (!own.skin) return;
  const binding = p.bound.binding, names = p.model.skeleton.names;
  own.skin.paint((mesh) => { const j = jointOf(binding, mesh); return j >= 0 ? shownWeight(names[j]) : 0; }, `influence ${names.map(shownWeight).join(' ')}`);
}
function drawBones(view, own, p, shownWeight) {
  const B = window.BABYLON, { names, parents } = p.model.skeleton;
  const segments = parents.flatMap((q, c) => (q < 0 ? [] : [[q, c]]));
  const at = segments.map((ends) => ends.map((j) => B.Vector3.FromArray(p.drawn[j]))), colors = segments.map(([q]) => { const c = colourOf(shownWeight(names[q])); return [c, c]; });
  if (own.lines && own.lines.count !== segments.length) { own.lines.dispose(); own.lines = null; }
  own.lines = B.MeshBuilder.CreateLineSystem('influence bones', { lines: at, colors, updatable: true, instance: own.lines }, view.scene);
  Object.assign(own.lines, { isPickable: false, layerMask: 1, renderingGroupId: 1, count: segments.length });
}
function drawBrush() {
  const r = viewHere()?.canvas.getBoundingClientRect(), centre = resizing ?? pointer;
  circle ??= Object.assign(document.body.appendChild(document.createElement('div')), { className: 'pointer-events-none fixed z-50 rounded-full border border-white/90 shadow-[0_0_0_1px_rgba(0,0,0,0.5)]' });
  const inside = r && centre.x >= r.left && centre.x <= r.right && centre.y >= r.top && centre.y <= r.bottom;
  Object.assign(circle.style, { display: inside ? 'block' : 'none', left: `${centre.x - paint.radius}px`, top: `${centre.y - paint.radius}px`, width: `${2 * paint.radius}px`, height: `${2 * paint.radius}px`, opacity: 0.4 + 0.6 * paint.strength });
}
function draw(view, own) {
  const p = view.followed(); if (!p?.drawn) return;
  const has = bodyParts(), shownWeight = (bone) => (has.has(bone) ? weightNow(bone) : 0);
  drawBody(own, p, shownWeight); drawBones(view, own, p, shownWeight);
  if (view === viewHere()) drawBrush();
}
function stopDrawing(own) {
  own.skin?.dispose(); own.lines?.dispose(); Object.assign(own, { skin: null, skinned: null, lines: null });
}
// On an instance: drawn each frame while the mode is on, let go once it is off
export function startInfluencePaint(view) {
  const own = { skin: null, skinned: null, lines: null };
  view.scene.onBeforeRenderObservable.add(() => (paint.on ? draw(view, own) : own.lines && stopDrawing(own)));
}
// (it leaves the mode once no Clip is shown)
watch(() => paint.on && shown(), (on) => { if (!on) { paint.on = false; circle?.remove(); circle = null; } });

definePanel({ id: 'VIEW3D_PT_influence', editor: 'view3d', region: 'sidebar', category: 'Tool', label: 'Weight Paint', poll: () => paint.on, component: InfluencePanel });
definePanel({ id: 'CLIP_PT_influence', editor: 'clip', region: 'sidebar', category: 'Clip', label: 'Influence', poll: shown, component: InfluencePanel });
