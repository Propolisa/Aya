// A Clip's influence set and cleared, each one undoable change on the Clip editor's Clip unless a path names another
import { z } from 'zod';
import { defineCommand, CommandError } from '../core/commands.js';
import { parsePath } from '../core/paths.js';
import { chosen, setIn } from './clips.commands.js';
import { valueAt } from './library.js';
import { BLENDS, Influence } from './influence.js';

const ClipPath = z.string().optional().meta({ description: "The Clip's data path (a Clip, or a strip's own copy); the Clip editor's Clip when left out" });
const Weights = z.record(z.string(), z.number().min(0).max(1)).meta({ description: 'Weights by bone name, and by region of the face (Face.mouth), 0 to 1' });

// the Clip's keys and its influence as it is
function influenceAt(ctx, path) {
  const keys = parsePath(path ?? chosen.clip()), clip = keys[0] === 'clips' ? valueAt(ctx.doc.data, keys) : null;
  if (!clip || typeof clip !== 'object') throw new CommandError('no Clip given or shown');
  return { at: [...keys, 'influence'], was: Influence.parse(clip.influence ?? {}) };
}
// weights kept as set: to a thousandth, none where it is 1
const kept = (weights) => Object.fromEntries(Object.entries(weights).map(([b, w]) => [b, Math.round(w * 1000) / 1000]).filter(([, w]) => w < 1));

defineCommand({
  name: 'clip.influence_set', label: 'Set Influence', effect: 'edit',
  describe: "Set how much a Clip moves some bones (0 to 1; others keep theirs) and whether it adds or replaces",
  input: z.object({ path: ClipPath, weights: Weights.default({}), blend: z.enum(Object.keys(BLENDS)).optional().meta({ description: 'Add, Replace, or Auto: add when it moves only part of the body' }) }),
  run: (ctx, { path, weights, blend }) => {
    const { at, was } = influenceAt(ctx, path), next = { weights: kept({ ...was.weights, ...weights }), blend: blend ?? was.blend };
    setIn(ctx, at, next);
    return next;
  },
});
defineCommand({
  name: 'clip.influence_clear', label: 'Clear Influence', effect: 'edit',
  describe: 'Set bones back to weight 1, every bone when none are named',
  input: z.object({ path: ClipPath, bones: z.array(z.string()).optional() }),
  run: (ctx, { path, bones }) => {
    const { at, was } = influenceAt(ctx, path), next = { ...was, weights: bones ? Object.fromEntries(Object.entries(was.weights).filter(([b]) => !bones.includes(b))) : {} };
    setIn(ctx, at, next);
    return next;
  },
});
