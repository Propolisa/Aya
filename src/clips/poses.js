// Poses, as Blender's pose library: a pose is a Clip at one point in time. Being a pose is a property, its span a single
// frame (or none, a Clip of nodes alone), never a type: a pose has a Clip's graph, formats and tools, its data one frame,
// its nodes (an IK, a grip target) live through its inputs. Pasted, it is evaluated and keyed into a Clip at the playhead
// on the parts it keys; dropped, it is a strip held for a while; a new Clip from it is the pose with a longer span.
import { compileClip } from './program.js';
import { clipLength } from './graph.js';
import { resolvedOf } from './blend.js';
import { kindOf } from './channels.js';

// (s a pose's span is at most: one frame at 30 fps)
const INSTANT = 1 / 30 + 1e-6;
export const isPose = (clip, resolve) => !!clip && (Object.keys(clip.data ?? {}).length > 0 || clip.layers?.length > 0) && clipLength(clip, resolve) <= INSTANT;

// a Clip's values at a time, by kind and part: only the parts it keys
export function valuesOf(clip, resolve, t = 0) {
  const program = compileClip(clip, resolve), resolved = resolvedOf(program.evaluate(t), program.layout.kinds);
  return Object.fromEntries([...program.layout.kinds].map(([kind, k]) => [kind, Object.fromEntries(k.parts.map((p, o) => [p, [...resolved.get(kind).subarray(k.at[o], k.at[o] + k.types[o].size)]]))]));
}

// a value of a part's kind `amount` of the way from `from` to `to`: a turn along the shortest way, a way (hands) kept a
// direction, anything else straight
export function mixed(kind, part, from, to, amount) {
  if (!from || amount >= 1) return [...to];
  const size = kindOf(kind).typeOf(part).size;
  if (size === 4) {
    const cos = from.reduce((a, v, e) => a + v * to[e], 0), side = cos < 0 ? -1 : 1, q = from.map((v, e) => v + (side * to[e] - v) * amount), n = Math.hypot(...q);
    return q.map((v) => v / n);
  }
  const v = from.map((x, e) => x + (to[e] - x) * amount);
  if (kind !== 'hands') return v;
  const n = Math.hypot(...v) || 1; return v.map((x) => x / n);
}

