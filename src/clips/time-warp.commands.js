// The Time Warp commands: set a Clip's warp keys, or apply its warp (as Blender applies a modifier), each one undoable
// step.
import { z } from 'zod';
import { defineCommand, CommandError } from '../core/commands.js';
import { parsePath } from '../core/paths.js';
import { FKey } from './fcurve.js';
import { ClipBody } from './clip.js';
import { chosen, setIn } from './clips.commands.js';
import { resolver, valueAt } from './library.js';
import { warpApplied } from './retime.js';
import { SCALE } from './time-warp.js';
import { Tolerance } from './reduce.js';

const Path = z.string().optional().meta({ description: "The Clip's data path, e.g. clips[\"mine/walk\"]; the Clip editor's Clip when left out" });
function clipAt(ctx, path = chosen.clip()) {
  const keys = parsePath(path ?? ''), value = keys[0] === 'clips' && valueAt(ctx.doc.data, keys);
  if (!value || typeof value !== 'object') throw new CommandError(`no Clip at ${path}`);
  return { keys, clip: ClipBody.parse(value) };
}

defineCommand({
  name: 'clip.warp_set', label: 'Set Time Warp', effect: 'edit',
  describe: "Set a Clip's Time Warp keys: at each content time (s), how slowly it plays (1 normal, 2 half speed); none clears it",
  input: z.object({ path: Path, keys: z.array(FKey) }),
  run: (ctx, { path, keys }) => {
    const { keys: at } = clipAt(ctx, path), clamped = keys.map((k) => ({ ...k, t: Math.max(0, k.t), v: Math.min(SCALE[1], Math.max(SCALE[0], k.v)) })).sort((a, b) => a.t - b.t);
    setIn(ctx, [...at, 'warp'], clamped.length ? { keys: clamped } : undefined);
  },
});
defineCommand({
  name: 'clip.warp_apply', label: 'Apply Time Warp', effect: 'edit',
  describe: 'Bake the Time Warp into the Clip: keys and markers move to where they play, frames are resampled there, strips laid where they play; the warp is cleared',
  input: z.object({ path: Path, tolerance: Tolerance.optional().meta({ description: 'How far a joint may stray from the warped Clip; resampled finer until it is within' }) }),
  run: (ctx, { path, tolerance }) => {
    const { keys, clip } = clipAt(ctx, path); if (!clip.warp?.keys.length) throw new CommandError('the Clip has no Time Warp');
    const out = warpApplied(clip, resolver(ctx.doc.data), { tolerance });
    for (const part of ['data', 'markers', 'tracks', 'warp']) setIn(ctx, [...keys, part], out[part]);
  },
});
