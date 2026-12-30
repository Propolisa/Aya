// Weight Paint in the 3D Viewport, as Blender's mode: one brush for whatever has weights to paint. A target (a Clip's
// bones, clips/influence-paint.js; a map's vertices, geometry/map-paint.js) says what the brush reaches under the
// pointer, what each weight is, how a stroke plays as it paints and how it is kept on release, and draws itself on
// each instance while it is painted. Only one target is painted at a time.
import { markRaw, reactive } from 'vue';
import { z } from 'zod';
import { changesTo } from '../core/doc.js';
import { defineCommand } from '@/core/commands.js';
import { run } from '@/aya.js';
import { addModal, pointer } from '@/ui/input/index.js';
import { viewHere } from './instances.js';
import { ownership } from '@/input/devices.js';
import { FALLOFF_CURVES, weight as falloffAt } from '@/playground/ghost-shade.js';

export const TOOLS = { draw: 'Draw', add: 'Add', subtract: 'Subtract', blur: 'Blur' };
export const Brush = z.object({
  tool: z.enum(Object.keys(TOOLS)).meta({ title: 'Brush', description: 'What a dab does to each weight it reaches', names: TOOLS,
    descriptions: { draw: 'Moves the weight toward Weight', add: 'Adds Weight', subtract: 'Takes Weight away', blur: 'Moves the weight toward the mean of those it reaches' } }),
  weight: z.number().min(0).max(1).meta({ description: 'The weight Draw paints toward, and what Add and Subtract change by', step: 0.05 }),
  strength: z.number().min(0).max(1).meta({ description: 'How far toward its aim a dab goes (Shift F)', step: 0.05 }),
  radius: z.number().int().min(2).max(400).meta({ description: 'How far the brush reaches on screen, px (F)' }),
  falloff: z.enum(Object.keys(FALLOFF_CURVES)).meta({ description: 'How a dab weakens from the centre to the edge, as Blender\'s brush falloff' }),
});
// the brush, its settings for as long as the page runs; the target painted (null: the mode is off)
export const brush = reactive({ tool: 'draw', weight: 1, strength: 1, radius: 60, falloff: 'smooth' });
export const weightPaint = reactive({ target: null });

// A target painted from now on, or none. It gives:
//   id: what it paints; reach(view, [x, y]): [{ key, d }] the weights under a canvas point, d its distance in px
//   weightOf(key, stroke): a weight now (the stroke's, else as kept); preview(stroke): the stroke as it plays
//   keep(stroke): kept, one change; draw(view, own): drawn on an instance; stop(own): taken off it
export function paintTarget(target) {
  weightPaint.target = target && markRaw(target);
  ownership.modes[target ? 'add' : 'delete']('weight paint');
  if (!target) { circle?.remove(); circle = null; }
}
export const painting = (id) => weightPaint.target?.id === id;

// one dab of a tool on a stroke's weights, at the pointer
function dab(target, stroke, tool) {
  const view = viewHere(); if (!view) return;
  const reach = target.reach(view, view.toCanvas(pointer.x, pointer.y)).filter((r) => r.d < brush.radius).map((r) => ({ key: r.key, share: falloffAt(brush.falloff, r.d / brush.radius) }));
  if (!reach.length) return;
  const was = (k) => target.weightOf(k, stroke), clamp = (v) => Math.min(1, Math.max(0, v));
  const mean = reach.reduce((a, r) => a + r.share * was(r.key), 0) / (reach.reduce((a, r) => a + r.share, 0) || 1);
  const aim = { draw: (w) => w + (brush.weight - w) * brush.strength, add: (w) => w + brush.weight * brush.strength, subtract: (w) => w - brush.weight * brush.strength, blur: (w) => w + (mean - w) * brush.strength };
  for (const { key, share } of reach) { const w = was(key); stroke.set(key, clamp(w + (aim[tool](w) - w) * share)); }
  target.preview(stroke);
}

defineCommand({
  name: 'paint.brush_set', label: 'Weight Brush', effect: 'view', describe: 'Set the Weight Paint brush: its tool, Weight, Strength, Radius and falloff',
  input: changesTo(Brush),
  run: (_, input) => Object.assign(brush, input),
});
defineCommand({
  name: 'paint.weight_paint', label: 'Paint', effect: 'view',
  describe: 'Paint a stroke of weights with the brush: Ctrl subtracts, Shift blurs; it is kept as one change on release',
  input: z.object({ tool: Brush.shape.tool.optional() }),
  poll: () => !!weightPaint.target,
  invoke: (_, { tool = brush.tool }) => {
    const target = weightPaint.target, stroke = new Map();
    dab(target, stroke, tool);
    const end = (keep) => { stop(); if (keep && stroke.size) target.keep(stroke); else target.preview(null); };
    const stop = addModal({
      hints: [{ keys: 'Release', label: 'Confirm' }, { keys: 'Esc', label: 'Cancel' }],
      handle: (e) => {
        if (e.type === 'MOUSEMOVE') dab(target, stroke, tool);
        else if (e.type === 'LEFTMOUSE' && e.value === 'RELEASE') end(true);
        else if (e.type === 'ESC' || e.type === 'RIGHTMOUSE') end(false);
        return true;
      },
    });
  },
});
// F sizes the brush, Shift F sets its strength, as Blender's: the pointer's distance from the circle's centre, click to keep
defineCommand({
  name: 'wm.radial_control', label: 'Brush Size', effect: 'view', describe: "Change the brush's radius (F) or strength (Shift F) by moving the pointer; click to keep it, Esc puts it back",
  input: z.object({ of: z.enum(['radius', 'strength']).default('radius') }),
  poll: () => !!weightPaint.target,
  invoke: (_, { of = 'radius' }) => {
    const was = brush[of], scale = of === 'radius' ? 1 : brush.radius, centre = { x: pointer.x - was * scale, y: pointer.y };
    const value = () => { const d = Math.hypot(pointer.x - centre.x, pointer.y - centre.y) / scale; return of === 'radius' ? Math.round(Math.min(400, Math.max(2, d))) : Math.min(1, d); };
    resizing = centre;
    const end = (keep) => { stop(); resizing = null; brush[of] = was; if (keep) run('paint.brush_set', { [of]: value() }).catch(() => {}); };
    const stop = addModal({
      hints: [{ keys: 'Move', label: of === 'radius' ? 'Radius' : 'Strength' }, { keys: 'LMB', label: 'Confirm' }, { keys: 'Esc', label: 'Cancel' }],
      handle: (e) => {
        if (e.type === 'MOUSEMOVE') brush[of] = value();
        else if ((e.type === 'LEFTMOUSE' && e.value === 'PRESS') || e.type === 'RET') end(true);
        else if ((e.type === 'ESC' || e.type === 'RIGHTMOUSE') && e.value === 'PRESS') end(false);
        return true;
      },
    });
  },
});

// ---- drawn on each instance while a target is painted: the target, and the brush's circle over the one under the pointer
let circle = null, resizing = null;
function drawBrush(view) {
  const r = view.canvas.getBoundingClientRect(), centre = resizing ?? pointer;
  circle ??= Object.assign(document.body.appendChild(document.createElement('div')), { className: 'pointer-events-none fixed z-50 rounded-full border border-white/90 shadow-[0_0_0_1px_rgba(0,0,0,0.5)]' });
  const inside = centre.x >= r.left && centre.x <= r.right && centre.y >= r.top && centre.y <= r.bottom;
  Object.assign(circle.style, { display: inside ? 'block' : 'none', left: `${centre.x - brush.radius}px`, top: `${centre.y - brush.radius}px`, width: `${2 * brush.radius}px`, height: `${2 * brush.radius}px`, opacity: 0.4 + 0.6 * brush.strength });
}
// On an instance: the target painted drawn each frame, the one drawn before let go once it is no longer painted
export function startWeightPaint(view) {
  const own = {};
  let drawn = null;
  let held = null;
  view.scene.onBeforeRenderObservable.add(() => {
    const target = weightPaint.target, cam = view.scene.activeCamera;
    if (drawn && drawn !== target) { drawn.stop(own); for (const k of Object.keys(own)) delete own[k]; }
    drawn = target;
    // (the camera's own pointer inputs give way while it paints, and come back after, as Blender's view keeps still)
    if (!target && held) { held.attachControl(view.canvas, true); held = null; }
    if (!target) return;
    if (cam?.inputs?.attachedToElement) { cam.detachControl(); held = cam; }
    target.draw(view, own);
    if (view === viewHere()) drawBrush(view);
  });
}
