// What an edit of a Clip reaches beyond what is selected, as Blender's Proportional Editing tool settings: in space,
// the joints near the selected ones, and in time, the frames near the one shown. Each is on or off on its own, with its
// own falloff and size; off, space moves the selection alone and time keys the frame shown alone, the frames between it
// and its neighbouring keys following as the curve passes through it. Kept per device.
import { reactive, watch } from 'vue';
import { z } from 'zod';
import { prefJson, setPref } from '@/store/device.js';
import { FALLOFF_CURVES } from '@/playground/ghost-shade.js';
import { TOLERANCE, Tolerance } from './reduce.js';

const STORE = 'aya:tool-settings';
// Blender's falloffs, in its order: d is 0 at the selection, 1 at the edge (random's seed tells elements apart)
export const FALLOFFS = {
  smooth: { label: 'Smooth', of: FALLOFF_CURVES.smooth },
  sphere: { label: 'Sphere', of: FALLOFF_CURVES.sphere },
  root: { label: 'Root', of: FALLOFF_CURVES.root },
  inverse_square: { label: 'Inverse Square', of: (d) => 1 - d * d },
  sharp: { label: 'Sharp', of: FALLOFF_CURVES.sharp },
  linear: { label: 'Linear', of: FALLOFF_CURVES.linear },
  constant: { label: 'Constant', of: FALLOFF_CURVES.constant },
  random: { label: 'Random', of: (d, seed = 0.5) => (1 - d) * seed },
};
export const fall = (falloff, d, seed) => (d >= 1 ? 0 : FALLOFFS[falloff].of(Math.max(0, d), seed));
// a steady number from 0 to 1 for an element, as Random's
export const seedOf = (...keys) => { let h = 2166136261; for (const c of keys.join('|')) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 1000) / 1000; };

const Falloff = z.enum(Object.keys(FALLOFFS));
// Auto Keying's sets, as Blender's: every bone changed, or only those already keyed
export const AUTO_KEY_SETS = { changed: 'All Changed', available: 'Only Available' };
export const ToolSettings = z.object({
  proportional: z.boolean().meta({ title: 'Proportional Editing', description: 'Move the joints near the selected ones too, less the farther they are' }),
  proportionalFalloff: Falloff.meta({ title: 'Falloff', description: 'How the joints near the selection follow it, from fully at it to not at the edge' }),
  proportionalSize: z.number().min(0.001).max(100).meta({ title: 'Proportional Size', step: 0.01, precision: 3, unit: 'm', description: 'How far from the selection an edit reaches' }),
  proportionalConnected: z.boolean().meta({ title: 'Connected Only', description: 'Measure the distance along the bones, so a hand never pulls the head it passes' }),
  proportionalProjected: z.boolean().meta({ title: 'Projected from View', description: 'Measure the distance on screen, as the view sees it, not in depth' }),
  temporal: z.boolean().meta({ title: 'Temporal Editing', description: 'Change the frames near the one shown too, less the farther they are; off, the frame shown is keyed alone' }),
  temporalFalloff: Falloff.meta({ title: 'Time Falloff', description: 'How the frames near the one shown follow it' }),
  temporalSize: z.number().min(0.01).max(60).meta({ title: 'Time Size', step: 0.05, precision: 2, unit: 's', description: 'How far in time an edit reaches either side of the frame shown, or in metres along the path' }),
  toleranceCm: z.number().min(0.01).max(10).meta({ title: 'Tolerance', step: 0.05, precision: 2, unit: 'cm', description: 'How far a joint may stray from the motion when it is keyed: by the keys an edit leaves once let go, and Reduce Keys' }),
  toleranceDeg: z.number().min(0.01).max(10).meta({ title: 'Tolerance', step: 0.05, precision: 2, unit: '°', description: 'How far a joint may turn from the motion when it is keyed: by the keys an edit leaves once let go, and Reduce Keys' }),
  temporalAlongPath: z.boolean().meta({ title: 'Along Path', description: "Measure Time Size along each joint's path, as a rope pulled, instead of in seconds" }),
  autoKey: z.boolean().meta({ title: 'Auto Keying', description: 'A pose change keys the changed bones at the playhead, in the same undoable step; a Clip kept otherwise is kept as keys first' }),
  autoKeyScope: z.enum(Object.keys(AUTO_KEY_SETS)).meta({ title: 'Auto Keying Set', description: 'Which bones Auto Keying keys', descriptions: { changed: 'Every bone changed', available: 'Only bones the Clip already keys' } }),
  autoIk: z.boolean().meta({ title: 'Auto IK', description: 'A bone moved in pose mode carries its limb with it, the wheel lengthening the chain as it moves; off, it swings its parent bone alone' }),
});
const DEFAULTS = { proportional: false, proportionalFalloff: 'smooth', proportionalSize: 0.3, proportionalConnected: false, proportionalProjected: false,
  temporal: false, temporalFalloff: 'smooth', temporalSize: 0.5, toleranceCm: TOLERANCE.cm, toleranceDeg: TOLERANCE.deg, temporalAlongPath: false, autoKey: false, autoKeyScope: 'changed', autoIk: true };

// (the Onion Skins' curve options kept these before: Space Size, Time Size, Connected, Along Path, Falloff)
function stored() {
  const kept = prefJson(STORE);
  // (Key Fidelity was a share of the change, 0.95 the reducer's tolerance and 1 every frame)
  if (kept.temporalFidelity != null) { const { temporalFidelity: f, ...rest } = kept, share = Math.max(0.02, (1 - f) / 0.05); return { toleranceCm: TOLERANCE.cm * share, toleranceDeg: TOLERANCE.deg * share, ...rest }; }
  if (Object.keys(kept).length) return kept;
  const old = prefJson('aya:view3d:overlays'), was = {};
  if (old.onionCurveSpace > 0) Object.assign(was, { proportional: true, proportionalSize: old.onionCurveSpace });
  if (old.onionCurveTime > 0) Object.assign(was, { temporal: true, temporalSize: old.onionCurveTime });
  if (old.onionCurveFalloff in FALLOFFS) Object.assign(was, { proportionalFalloff: old.onionCurveFalloff, temporalFalloff: old.onionCurveFalloff });
  if (old.onionCurveConnected != null) was.proportionalConnected = old.onionCurveConnected;
  if (old.onionCurveAlongPath != null) was.temporalAlongPath = old.onionCurveAlongPath;
  return was;
}
const read = ToolSettings.partial().safeParse(stored());
export const toolSettings = reactive({ ...DEFAULTS, ...(read.success ? read.data : {}) });
watch(toolSettings, () => setPref(STORE, Object.fromEntries(Object.entries(toolSettings).filter(([k, v]) => v !== DEFAULTS[k]))), { deep: true });

// (the wheel's step of a size during an edit, and each size's range)
const STEP = 1.1;
export const RANGES = { proportionalSize: [0.001, 100], temporalSize: [0.01, 60] };
export const resized = (size, grow) => { const [least, most] = RANGES[size]; return Math.min(most, Math.max(least, toolSettings[size] * grow)); };
export const grown = (up) => (up ? STEP : 1 / STEP);
// the tolerance keying reads: the tool settings' cm and degrees, the rest the reducer's
export const keyTolerance = () => Tolerance.parse({ cm: toolSettings.toleranceCm, deg: toolSettings.toleranceDeg });
