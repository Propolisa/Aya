// A layer stack, as Blender's modifier stack: each layer a registered kind (stages.js defineLayer) with an enable
// toggle, a weight, a blend curve that eases it in and out, a bone mask and its kind's own settings. Coefficient layers
// apply before synthesis and pose layers after it, so a stack keeps its coefficient layers first; within each part the
// order is the order they apply in.
import { z } from 'zod';
import { layerKinds } from './stages.js';
import { Mask, NO_MASK } from './bones.js';
import { freeName } from '../core/paths.js';

export const STAGES = { coefficients: 'Coefficient Layers', pose: 'Pose Layers' };
export const CURVES = {
  smooth: { label: 'Smooth', ease: (t) => t * t * (3 - 2 * t) },
  linear: { label: 'Linear', ease: (t) => t },
  sharp: { label: 'Sharp', ease: (t) => t * t },
  root: { label: 'Root', ease: (t) => Math.sqrt(t) },
};
export const Blend = z.object({
  time: z.number().min(0).max(5).default(0.3).meta({ unit: 's', description: 'Seconds it takes to blend in or out' }),
  curve: z.enum(Object.keys(CURVES)).default('smooth').meta({ description: 'How the weight eases in and out' }),
});

export const During = z.object({
  marker: z.string().meta({ description: "The range marker's id: retimed, warped or applied, the layer goes along" }),
  ease: z.number().min(0.001).max(2).default(0.1).meta({ unit: 's', description: 'How long it eases in before the range and out after' }),
});

export const Layer = z.object({
  kind: z.string().meta({ description: 'The layer kind' }),
  name: z.string().default('').meta({ description: 'Its name in the stack' }),
  enabled: z.boolean().default(true).meta({ description: 'Whether it applies; off, it blends out' }),
  weight: z.number().min(0).max(1).default(1).meta({ description: 'How much of it applies' }),
  blend: Blend.default({ time: 0.3, curve: 'smooth' }).meta({ description: 'How it blends in and out' }),
  mask: Mask.default(NO_MASK),
  input: z.string().optional().meta({ description: "A number input its weight follows, 0 to 1: its Group's or Clip's, or one its player asks" }),
  settings: z.record(z.string(), z.unknown()).default({}).meta({ description: 'Its kind\'s own settings' }),
  during: During.optional().meta({ description: 'A range marker of its Clip it applies during: in full within it, eased in before and out after; never outside a Clip' }),
});

// a layer's weight during a range [a, b] at time t: 1 within it, eased (smoothstep, so never a jolt) over `ease` s either side
export function duringWeight([a, b], ease, t) {
  const out = t < a ? (a - t) / ease : t > b ? (t - b) / ease : 0;
  return out >= 1 ? 0 : 1 - out * out * (3 - 2 * out);
}

// (a kind may take its part from its settings, as a group does from its layers')
export const stageOf = (layer) => { const k = layerKinds.get(layer.kind); return k?.stageOf?.(layer.settings ?? {}) ?? k?.stage ?? 'pose'; };
export const uniqueName = (layers, base) => freeName(layers.map((l) => l.name), base);
export const kindLabel = (kind) => kind.replace(/(^|-)(\w)/g, (_, dash, c) => `${dash ? ' ' : ''}${c.toUpperCase()}`);
// a layer's name by default: its kind's from its settings (a Clip layer's its Clip's), else its kind's label
export const layerName = (kind, settings = {}) => layerKinds.get(kind)?.nameOf?.(settings) || kindLabel(kind);
// whether `name` is the name a stack gives a layer of these settings by default (`base`, or `base.001` beside another)
export const namedByDefault = (name, kind, settings) => { const base = layerName(kind, settings); return name === base || (name.startsWith(`${base}.`) && /^\d+$/.test(name.slice(base.length + 1))); };

// the indices of a stage's layers, in stack order
export const partOf = (layers, stage) => layers.flatMap((l, i) => (stageOf(l) === stage ? [i] : []));
// a stack in the order it applies: its coefficient layers, then its pose layers
export const applied = (layers) => [...partOf(layers, 'coefficients'), ...partOf(layers, 'pose')].map((i) => layers[i]);

// a layer of a kind, its settings the kind's defaults (`settings` over them)
export function layerOf(kind, settings = {}, name = layerName(kind, settings)) {
  const k = layerKinds.get(kind); if (!k) throw new Error(`no layer kind ${kind}; there are ${[...layerKinds.keys()].join(', ')}`);
  return Layer.parse({ kind, name, settings: k.settings.parse(settings) });
}
// such a layer at `at` in the stack kept within its part, else at the end of its part
export function withLayer(layers, kind, settings = {}, at = Infinity, name = layerName(kind, settings)) {
  const layer = layerOf(kind, settings, uniqueName(layers, name));
  const ordered = applied(layers), part = stageOf(layer), first = part === 'coefficients' ? 0 : partOf(ordered, 'coefficients').length;
  const last = part === 'coefficients' ? first + partOf(ordered, 'coefficients').length : ordered.length, place = Math.max(first, Math.min(last, at));
  return [...ordered.slice(0, place), layer, ...ordered.slice(place)];
}
// a layer moved to another place within its own part of the stack (a coefficient layer never after a pose layer)
export function movedLayer(layers, from, to) {
  const ordered = applied(layers), part = partOf(ordered, stageOf(ordered[from])), at = Math.max(part[0], Math.min(part.at(-1), to));
  const out = [...ordered]; out.splice(at, 0, ...out.splice(from, 1));
  return out;
}

// the Clips a layer plays, as its kind names them (a Clip node its Clip, a State Machine its states')
export const clipsOfLayer = (l) => (layerKinds.get(l.kind)?.clips?.(layerKinds.get(l.kind).settings.parse(l.settings ?? {})) ?? []).filter(Boolean);
