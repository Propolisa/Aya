// Proportional editing in space and time (docs/clip-authoring.md), as Blender's: an edit moves what is selected (the
// selected bones' joints, or the joint gripped) fully, and with Proportional Editing on the joints within Proportional
// Size of the selection less the farther they are: along the skeleton (Connected Only), on the view's plane (Projected
// from View) or straight through space. In time it keys the frame shown alone, the curve passing through it between its
// neighbouring keys, or with Temporal Editing on it reaches the frames within Time Size either side, by its own
// falloff, or along each joint's path. A joint's weight at a frame is its weight in space times its weight in time.
// The joints just outside the reach on each chain hold.
import { shallowReactive } from 'vue';
import { heat } from '../playground/skin.js';
import { formatOf } from './formats.js';
import { jointsOf } from './curve-edit.js';
import { fall, seedOf, toolSettings } from './tool-settings.js';

export { fall };
// the tool settings an edit reaches by, as they are now
export const settingsOf = () => ({ ...toolSettings });

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
// (a distance on the view's plane: the part along the view's direction taken off)
const flat = (view) => (a, b) => { const d = [0, 1, 2].map((e) => a[e] - b[e]), k = d[0] * view[0] + d[1] * view[1] + d[2] * view[2]; return Math.hypot(...d.map((v, e) => v - k * view[e])); };

// every joint's place at each frame of a Clip, taken through `apply` (into the view's world): [frame][joint]
export function placesOf(data, skeleton, apply = (v) => v) {
  const format = formatOf(data);
  return Array.from({ length: format.frames(data) }, (_, f) => jointsOf(data, format.valuesAt(data, f, null), skeleton).at.map(apply));
}

// each joint's distance from seeds ([joint, metres]) in a pose: along the bones, or the nearest seed's straight (or on
// the view's plane, `view` its direction)
export function distancesFrom({ parents }, pose, seeds, connected, view = null) {
  if (!connected) { const d = view ? flat(view) : dist; return pose.map((p) => Math.min(...seeds.map(([j, m]) => m + d(p, pose[j])))); }
  const far = pose.map(() => Infinity);
  for (const [j, d] of seeds) far[j] = Math.min(far[j], d);
  const edges = parents.flatMap((p, c) => (p < 0 ? [] : [[p, c, dist(pose[p], pose[c])]]));
  for (let changed = true; changed;) {
    changed = false;
    for (const [a, b, d] of edges) for (const [x, y] of [[a, b], [b, a]]) if (far[x] + d < far[y]) { far[y] = far[x] + d; changed = true; }
  }
  return far;
}
// The joints an edit reaches in space from its seeds ([joint, metres from the grip]: the selection), the seeds first,
// each with its weight; and those just outside it on each chain, which hold
export function reachOf(skeleton, pose, seeds, settings, view = null) {
  const own = new Set(seeds.map(([j]) => j));
  if (!settings.proportional) return { joints: seeds.map(([joint]) => ({ joint, w: 1 })), holds: [] };
  const size = settings.proportionalSize, far = distancesFrom(skeleton, pose, seeds, settings.proportionalConnected, settings.proportionalProjected ? view : null);
  const inside = (j) => own.has(j) || far[j] < size;
  const joints = far.flatMap((d, j) => (inside(j) ? [{ joint: j, w: own.has(j) ? 1 : fall(settings.proportionalFalloff, d / size, seedOf(skeleton.names[j])) }] : []))
    .sort((a, b) => own.has(b.joint) - own.has(a.joint));
  const holds = skeleton.parents.flatMap((p, c) => (p < 0 ? [] : inside(p) !== inside(c) ? [inside(p) ? c : p] : []));
  return { joints, holds: [...new Set(holds)] };
}

// (a path's length from its first frame at a fractional frame, linear between frames)
function lengthAlong(points) {
  const s = [0]; for (let i = 1; i < points.length; i++) s.push(s[i - 1] + dist(points[i], points[i - 1]));
  return (x) => { const i = Math.max(0, Math.min(s.length - 1, x)), k = Math.max(0, Math.min(s.length - 2, Math.floor(i))); return s[k] + ((s[k + 1] ?? s[k]) - s[k]) * (i - k); };
}
// a joint's weight in time at a fractional frame: with Temporal Editing by its falloff over Time Size (seconds, or
// metres of its path); off, 1 at frame f falling straight to the neighbouring keys (`points`), as the curve passes
function timeWeight({ f, fps, points, last, places }, settings, joint) {
  if (!settings.temporal) {
    const before = Math.max(0, ...points.filter((g) => g < f)), after = Math.min(last, ...points.filter((g) => g > f));
    return (x) => Math.max(0, x < f ? 1 - (f - x) / Math.max(1, f - before) : 1 - (x - f) / Math.max(1, after - f));
  }
  const { temporalSize: size, temporalFalloff: falloff } = settings;
  if (!settings.temporalAlongPath) return (x) => fall(falloff, Math.abs(x - f) / fps / size);
  const s = lengthAlong(places.map((p) => p[joint])), at = s(f);
  return (x) => fall(falloff, Math.abs(s(x) - at) / size);
}

// An edit's reach over a Clip's places ([frame][joint]) from its grip { f, seeds: [[joint, metres]], view? } and its
// keys' frames: { joints: [{ joint, w(x) }] (x a fractional frame), holds, span: [first, last] frames it moves, keyed:
// whether it keys the frame shown alone (Temporal Editing off), weightOf(joint) }
export function brushOf(skeleton, places, fps, grip, points, settings) {
  const last = places.length - 1, f = Math.max(0, Math.min(last, grip.f)), { joints, holds } = reachOf(skeleton, places[f], grip.seeds, settings, grip.view);
  const reached = joints.map(({ joint, w: ws }) => { const wt = timeWeight({ f, fps, points, last, places }, settings, joint); return { joint, w: (x) => ws * wt(x) }; });
  const by = new Map(reached.map((j) => [j.joint, j.w]));
  return { joints: reached, holds, span: spanOf((x) => reached.some(({ w }) => w(x) > 0), last), f, keyed: !settings.temporal, weightOf: (j) => by.get(j) ?? null };
}
// the first and last frames up to `last` where `on`, or null
function spanOf(on, last) {
  let first = null, end = null;
  for (let x = 0; x <= last; x++) if (on(x)) { first ??= x; end = x; }
  return first == null ? null : [first, end];
}

// The channels a Graph Editor key drag at time t reaches: its own, and with Proportional Editing the same channel of
// the bones it reaches (a turn's, not the root's place); in time the key alone, or with Temporal Editing the keys
// within Time Size (seconds) by its falloff: [{ id, w(t) }]
export function channelReach(data, skeleton, id, t, settings) {
  const [, part, index] = /^(.+)\[(\d+)\]$/.exec(id) ?? [], ids = new Set(formatOf(data).channels(data).map((c) => c.id)), near = 0.5 / data.fps;
  const wt = settings.temporal ? (x) => fall(settings.temporalFalloff, Math.abs(x - t) / settings.temporalSize) : (x) => +(Math.abs(x - t) < near);
  const joint = skeleton?.names.indexOf(part) ?? -1;
  if (!settings.proportional || part === 'root' || joint < 0) return [{ id, w: wt }];
  const pose = jointsOf(data, formatOf(data).valuesAt(data, Math.round(t * data.fps), null), skeleton).at;
  return reachOf(skeleton, pose, [[joint, 0]], settings).joints.map(({ joint: j, w }) => ({ id: `${skeleton.names[j]}[${index}]`, w: (x) => w * wt(x) })).filter((c) => ids.has(c.id));
}

// the brush shown while it edits: the Clip's path, and the gripped joint's weight over the Clip's time (s), for the
// Clip editor's ruler and the Graph Editor
export const reaching = shallowReactive({ path: null, span: null, weight: null });
export const showReach = (path = null, span = null, weight = null) => Object.assign(reaching, { path: span && path, span, weight });
// (a brush's: its span and its gripped joint's weight, in seconds; a Graph Editor drag's: its own channel's)
export const brushShown = (brush, fps) => [brush.span?.map((x) => x / fps), (t) => brush.joints[0].w(t * fps)];
export const channelShown = ([own], data) => [spanOf((x) => own.w(x / data.fps) > 0, formatOf(data).frames(data) - 1)?.map((x) => x / data.fps), own.w];
// (drawn as weight paint colours, a column a pixel: a strip along the ruler's foot, above `top`, and faintly over the
// `below` px under it)
const STRIP = 4, FAINT = 0.12;
export function drawReach(ctx, { pxAt, timeAtPx }, path, top, below = 0) {
  if (!reaching.span || reaching.path !== path) return;
  const [a, b] = reaching.span.map(pxAt);
  for (let x = Math.floor(a); x <= Math.ceil(b); x++) {
    const w = reaching.weight(timeAtPx(x)); if (!(w > 0)) continue;
    ctx.fillStyle = `rgb(${heatOf(w).map((v) => Math.round(255 * v)).join(',')})`;
    ctx.fillRect(x, top - STRIP, 1, STRIP);
    if (below) { ctx.globalAlpha = FAINT; ctx.fillRect(x, top, 1, below); ctx.globalAlpha = 1; }
  }
}
// the weight paint colour of a weight, [r, g, b]
export const heatOf = (w) => { const c = [0, 0, 0, 1]; heat(w, c, 0); return c.slice(0, 3); };
