// Styles: a direction in the latent space, from clips that show it against clips without it (or one action against
// another), with an amount and a bone mask. A Character plays one through a style layer, as the pose and tempo the
// clips differ by, or by moving its latent point along the direction.
import { z } from 'zod';
import { defineType } from '../core/doc.js';
import { Mask, NO_MASK } from './bones.js';

export const Style = defineType({
  name: 'Style', collection: 'styles',
  describe: 'A direction in the latent space: clips that show a style against clips without it, or one action against another; a style layer plays it',
  doc: 'from clips: the mean latent point of the clips minus that of the neutral clips. from actions: the action\'s clips against the base action\'s. amount scales it; mask limits the bones it moves.',
  schema: z.object({
    from: z.enum(['clips', 'actions']).default('clips').meta({ description: 'What the direction is measured from',
      descriptions: { clips: 'Clips that show the style against neutral clips', actions: 'An action against a base action' } }),
    clips: z.array(z.string()).default([]).meta({ description: 'Clips that show the style' }),
    neutral: z.array(z.string()).default([]).meta({ description: 'Clips of the same motion without it' }),
    action: z.string().default('').meta({ ref: 'actions', description: 'The action that shows the style' }),
    base: z.string().default('').meta({ ref: 'actions', description: 'The action it is measured against' }),
    amount: z.number().min(-2).max(2).default(1).meta({ description: 'How far along its direction it goes at full weight' }),
    mask: Mask.default(NO_MASK),
  }),
});

// a clip's name in a model's sources from its key (set/file.bvh), as the corpus names them
const LABELS = { hold: 'HOLD', cmu: 'CMU', accad: 'ACCAD', parkour: 'Parkour', parc: 'PARC', abm: 'ABM', abmlegs: 'ABM', generated: 'Generated', dijon: 'Dijon', bath: 'Bath', dorn: 'Dorn' };
export function clipNameOf(key) {
  const [set, file] = key.includes('/') ? key.split('/') : [null, key], base = file.replace(/\.bvh$/, '').replace(/^D0429_/, '');
  return set && LABELS[set] ? `${LABELS[set]} ${base}` : base;
}
// (a name may run on past the key's: CMU's carry their description)
const named = (key) => { const name = clipNameOf(key); return (clip) => clip === key || clip === name || clip?.startsWith(`${name} `); };

// the mean of a model's cycles from some clips: their latent point, and their tempo and pose (log period, then each
// channel's mean); null when the model has none of them
const centres = new WeakMap();
function centreOf(model, keys) {
  const byModel = centres.get(model) ?? centres.set(model, new Map()).get(model), id = JSON.stringify(keys);
  if (!byModel.has(id)) byModel.set(id, measuredCentre(model, keys));
  return byModel.get(id);
}
function measuredCentre(model, keys) {
  const matches = keys.map(named), { dims, channels: C, cycles } = model, at = new Float64Array(dims), pose = new Float64Array(1 + C); let n = 0;
  cycles.clips.forEach((clip, j) => {
    if (!matches.some((m) => m(clip))) return;
    for (let k = 0; k < dims; k++) at[k] += cycles.points[j * dims + k];
    for (let s = 0; s <= C; s++) pose[s] += cycles.coeffs[j * cycles.stride + s];
    n++;
  });
  return n ? { at: at.map((v) => v / n), pose: pose.map((v) => v / n) } : null;
}

// a style measured in a model, its amount applied: its direction in the latent space, and the tempo and mean pose its
// clips differ by (each as the cycles' coefficients hold them); null when either side has no clips in the model
export function measureStyle(model, style, actions = {}) {
  const [shown, without] = style.from === 'actions' ? [actions[style.action]?.clips ?? [], actions[style.base]?.clips ?? []] : [style.clips, style.neutral];
  const a = centreOf(model, shown), b = centreOf(model, without);
  return a && b ? { direction: a.at.map((v, k) => (v - b.at[k]) * style.amount), pose: a.pose.map((v, s) => (v - b.pose[s]) * style.amount) } : null;
}
