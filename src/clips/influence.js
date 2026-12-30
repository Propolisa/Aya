// A Clip's influence: how much it moves each bone, 0 to 1, and whether it adds its change to the motion under it or
// replaces it. Left `auto`, it adds when it moves only part of the body: a weight below 1, or a bone it has no channels for.
import { z } from 'zod';
import { GAME_SKELETON } from '../motion/bones.js';
import { pointWeight, shapeWeight } from './face-regions.js';

export const BLENDS = { auto: 'Auto', add: 'Add', replace: 'Replace' };
export const Influence = z.object({
  weights: z.record(z.string(), z.number().min(0).max(1)).default({}).meta({ description: "Each bone's weight, by name, and each region of the face's (Face.mouth); 1 where none is set" }),
  blend: z.enum(Object.keys(BLENDS)).default('auto').meta({ description: 'Whether it adds its change from its first frame to the motion under it, or replaces it', names: BLENDS,
    descriptions: { auto: 'Adds when it moves only part of the body, else replaces', add: 'Adds its change from its first frame', replace: 'Replaces the motion under it, by each weight' } }),
}).meta({ description: 'Which bones it moves, how much, and whether it adds or replaces' });

// a part's weight: the root moves as the hips, a face point and a shape as their regions of the face; other kinds play whole
export function weightOf(influence, part, kind = 'body') {
  const w = influence?.weights;
  if (kind === 'body') return w?.[part === 'root' ? 'Hips' : part] ?? 1;
  if (kind === 'face') return w ? pointWeight(w, Number(part.slice(1))) : 1;
  return kind === 'shapes' && w ? shapeWeight(w, part) : 1;
}

// add or replace, for a Clip whose body has `parts`
export function blendOf(influence, parts) {
  const blend = influence?.blend ?? 'auto';
  if (blend !== 'auto') return blend;
  const has = new Set(parts);
  if (!GAME_SKELETON.names.some((b) => has.has(b))) return 'replace';
  return GAME_SKELETON.names.some((b) => !has.has(b) || weightOf(influence, b) < 1) ? 'add' : 'replace';
}
