// One contract for every kind of Clip data (docs/clip-authoring.md): a format is a source in the motion graph
// (docs/motion-graph.md) that shows its data as scalar channels over its frames, samples it, and keeps an edit in its
// own form. Evaluation is pure; what is derived (channel curves, fitted keys, the frames played) is cached by the data
// object and never stored. A method's `kind` is the data's channel kind (channels.js), the body when left out.
//
//   keysBody(parts, fps)                          an empty keys body for those parts, the game skeleton's by default
//   keyPose(data, t, valuesByPart, { interp })    keys at t for those parts' values, inserted or replaced
//   removeKeys(data, t, parts)                    the keys at t of those parts (every part when none) taken out
//   keyTimes(data, parts)                         the times that hold a key, of those parts (every part when none)
//   setInterpolation(data, parts, times, interp)  the interpolation of those parts' keys at those times (all when none)
//   played(kind, data)                            its frames as samples of the parts it plays, made once per data
//   bake(data, to, { fps, tolerance, smooth })    the data as another format: samples at a rate, components or keys
//   folded(data)                                  its edits folded into what they reshape
import { GAME_SKELETON } from '../motion/bones.js';
import { baseCurves, encodeData, foldedSpectral, layoutOf, meanOf, tangentOf, valueOf, valuesAt as spectralAt, valuesOf } from './spectral.js';
import { compared, reduce, smoothed } from './reduce.js';
import { curveAtFrame, curveSamples, fitKeys, handled, keyMoved, keyRemoved, keyedAt, keysAt, nearKey, offsetCurve, warpAdded, warpOf } from './fcurve.js';

/**
 * @typedef {{ id: string, is: (data: object) => boolean, editsAt: string[], frames: Function, channels: Function, valuesAt: Function,
 *   keysOf: Function, edited: Function, keyed: Function, unkeyed: Function, withKeys: Function, played: Function, folded: Function, cleared?: Function }} Format
 * @param {Format} f
 */
const formats = [];
export const defineFormat = (f) => (formats.push(f), f);
export const formatOf = (data) => formats.find((f) => f.is(data)) ?? null;

const cached = (make) => { const made = new WeakMap(); return (data, kind = 'body') => made.get(data) ?? made.set(data, make(data, kind)).get(data); };
const getAt = (o, path) => path.reduce((x, k) => x?.[k], o);
const setAt = (o, [k, ...rest], v) => ({ ...o, [k]: rest.length ? setAt(o[k], rest, v) : v });
// the setting a format's edits change (components' and samples' Bezier differences, a keys body's F-curves), and data with it set
export const editsOf = (data) => getAt(data, formatOf(data).editsAt) ?? [];
export const withEdits = (data, edits) => formatOf(data).withEdits?.(data, edits) ?? setAt(data, formatOf(data).editsAt, edits);
// how many frames data spans
export const frameCount = (kind, data) => formatOf(data)?.frames(data, kind) ?? 0;

const layout = cached((data, kind) => layoutOf(kind, data.parts));
const AXES = { 4: 'WXYZ', 3: 'XYZ', 1: [''] };
const channelId = (part, e) => `${part}[${e}]`;
const labelOf = (part, size, e) => `${part} ${AXES[size][e]}`.trim();
const indexed = cached((data, kind) => new Map(formatOf(data).channels(data, kind).map((c) => [c.id, c])));
export const channelOf = (data, id, kind = 'body') => indexed(data, kind).get(id);
// a channel's value at frame f (a keys body reads its curve there, sampling no more of it)
export const channelAt = (data, id, f, kind = 'body') => formatOf(data).channelAt?.(data, id, f) ?? channelOf(data, id, kind).curve[f];
// data as plain samples: no format's own fields
const plain = ({ spectral, fcurves, edits, frames, ...rest }) => rest;
// each frame's values of the parts given (indices into data.parts), in turn
function framesOf(data, kind, parts = data.parts.map((_, i) => i)) {
  const L = layout(data, kind), format = formatOf(data), n = format.frames(data, kind), out = [];
  for (let f = 0; f < n; f++) { const v = format.valuesAt(data, f, null, kind); for (const i of parts) for (let e = 0; e < L.types[i].size; e++) out.push(v[L.at[i] + e]); }
  return out;
}
const playedOf = new WeakMap();
export const played = (kind, data) => (formatOf(data) ? playedOf.get(data) ?? playedOf.set(data, formatOf(data).played(data, kind)).get(data) : data);

// ---- a format whose captured curves are reshaped by Bezier differences: each edit by `by`, its channel's id
function differences({ by, editsAt, bases, ...format }) {
  const editOf = (data, id) => (getAt(data, editsAt) ?? []).find((e) => e[by] === id);
  const shown = (data, id, kind) => editOf(data, id) ?? { from: fitKeys(channelOf(data, id, kind).base, data.fps), keys: fitKeys(channelOf(data, id, kind).base, data.fps) };
  const replaced = (data, id, edit) => setAt(data, editsAt, [...(getAt(data, editsAt) ?? []).filter((e) => e[by] !== id), ...(edit ? [{ [by]: id, ...edit }] : [])]);
  return defineFormat({
    ...format, editsAt,
    channels: cached((data, kind) => {
      const n = format.frames(data, kind);
      return bases(data, kind).map(({ id, label, curve }) => {
        const e = editOf(data, id), off = e && offsetCurve(e, n, data.fps);
        return { id, label, base: curve, curve: off ? curve.map((v, f) => v + off[f]) : curve };
      });
    }),
    keysOf(data, id, kind) {
      const { from, keys } = shown(data, id, kind);
      return keys.map((k) => { const was = from.find((x) => Math.abs(x.t - k.t) < 1e-6); return { ...k, edited: !was || was.v !== k.v || String(was.l) !== String(k.l) || String(was.r) !== String(k.r) }; });
    },
    edited: (data, shift, edit, ids, kind) => ids.reduce((d, id) => {
      const e = shown(data, id, kind), w = warpOf((t) => shift(t)[id], edit, data.fps, (format.frames(data, kind) - 1) / data.fps);
      return w ? replaced(d, id, { ...e, warp: warpAdded(e.warp, w.f0, w.v, w.at) }) : d;
    }, data),
    keyed(data, id, t, change, kind) { const { from, keys } = shown(data, id, kind); return replaced(data, id, { from: keyedAt(from, [t], data.fps), keys: keyMoved(keys, t, change, data.fps) }); },
    unkeyed(data, id, t, kind) { const { from, keys } = shown(data, id, kind); return replaced(data, id, { from: keyRemoved(from, t, data.fps, true), keys: keyRemoved(keys, t, data.fps, true) }); },
    withKeys(data, id, keys, kind) { const { from } = shown(data, id, kind); return replaced(data, id, { from: keyedAt(from, keys.map((k) => k.t), data.fps), keys }); },
    cleared: (data, id) => replaced(data, id, null),
  });
}

// ---- components: principal components, each a cosine series (spectral.js); a channel is a component's weight
export const components = differences({
  id: 'components', by: 'component', editsAt: ['spectral', 'edits'],
  is: (data) => !!data.spectral,
  frames: (data) => data.spectral.frames,
  bases: (data) => baseCurves(data).map((curve, i) => ({ id: i, label: `Component ${i + 1}`, curve })),
  valuesAt: (data, f, set, kind = 'body') => spectralAt(kind, data, f, set && components.channels(data, kind).map((c) => set[c.id] ?? c.curve[f])),
  played: (data, kind) => ({ ...plain(data), values: valuesOf(kind, data) }),
  folded: foldedSpectral,
});

// ---- samples: a value per part per frame; a channel is a turn from its mean as a rotation vector, or a value from its mean
const sampleBase = new WeakMap();
function samplesBase(data, kind) {
  if (sampleBase.has(data.values)) return sampleBase.get(data.values);
  const L = layout(data, kind), n = data.values.length / L.stride, part = (f, i) => data.values.slice(f * L.stride + L.at[i], f * L.stride + L.at[i] + L.types[i].size);
  const mean = L.types.map((t, i) => meanOf(t, Array.from({ length: n }, (_, f) => part(f, i))));
  const curves = L.types.flatMap((t, i) => Array.from({ length: t.delta }, () => new Float64Array(n)));
  for (let f = 0; f < n; f++) L.types.forEach((t, i) => tangentOf(t, part(f, i), mean[i]).forEach((v, e) => (curves[L.tat[i] + e][f] = v)));
  const out = { mean, channels: L.types.flatMap((t, i) => Array.from({ length: t.delta }, (_, e) => ({ id: channelId(data.parts[i], e), label: labelOf(data.parts[i], t.delta, e), curve: curves[L.tat[i] + e] }))) };
  sampleBase.set(data.values, out);
  return out;
}
// each part's mean that a samples body's channels are taken from (spectral.js tangentOf)
export const samplesMean = (data, kind = 'body') => samplesBase(data, kind).mean;
const foldedSamples = (data, kind = 'body') => (data.edits?.length ? { ...plain(data), values: framesOf(data, kind) } : data);
export const samples = differences({
  id: 'samples', by: 'channel', editsAt: ['edits'],
  is: (data) => !data.spectral && !data.fcurves && data.values?.length > 0,
  frames: (data, kind) => data.values.length / layout(data, kind).stride,
  bases: (data, kind) => samplesBase(data, kind).channels,
  valuesAt(data, f, set, kind = 'body') {
    const L = layout(data, kind);
    if (!set && !data.edits?.length) return data.values.slice(f * L.stride, (f + 1) * L.stride);
    const { mean } = samplesBase(data, kind), chans = samples.channels(data, kind), out = new Float64Array(L.stride);
    L.types.forEach((t, i) => {
      const x = Array.from({ length: t.delta }, (_, e) => { const c = chans[L.tat[i] + e]; return set?.[c.id] ?? c.curve[f]; });
      valueOf(t, x, mean[i]).forEach((v, e) => (out[L.at[i] + e] = v));
    });
    return out;
  },
  played: foldedSamples,
  folded: foldedSamples,
});

// ---- keys: Blender-style F-curves, per part and index; a part with none plays nothing, a turn's value is normalised
const restOf = (t) => (t.size === 4 ? [1, 0, 0, 0] : new Array(t.size).fill(0));
const fcurveId = (c) => channelId(c.part, c.index);
const withCurves = (data, ids, change) => ({ ...data, fcurves: data.fcurves.map((c) => (ids.includes(fcurveId(c)) ? { ...c, keys: change(c, fcurveId(c)) } : c)).filter((c) => c.keys.length) });
// a keys body's slot for each channel, and its curves' values at a frame before turns are made unit, read once a frame
const slotsOf = cached((data, kind) => { const L = layout(data, kind); return new Map(data.fcurves.flatMap((c) => { const i = data.parts.indexOf(c.part); return i < 0 ? [] : [[fcurveId(c), L.at[i] + c.index]]; })); });
const raws = new WeakMap();
function rawAt(data, f, kind) {
  const byFrame = raws.get(data) ?? raws.set(data, new Map()).get(data);
  if (byFrame.has(f)) return byFrame.get(f);
  const L = layout(data, kind), slots = slotsOf(data, kind), out = new Float64Array(L.stride);
  L.types.forEach((t, i) => out.set(restOf(t), L.at[i]));
  for (const c of data.fcurves) { const at = slots.get(fcurveId(c)); if (at !== undefined) out[at] = curveAtFrame(c, f, data.fps); }
  byFrame.set(f, out);
  return out;
}
export const keys = defineFormat({
  id: 'keys', editsAt: ['fcurves'],
  is: (data) => Array.isArray(data.fcurves),
  frames: (data) => Math.max(data.frames ?? 1, ...data.fcurves.flatMap((c) => c.keys.map((k) => Math.round(k.t * data.fps) + 1))),
  channels: cached((data, kind) => {
    const n = keys.frames(data), L = layout(data, kind);
    return data.fcurves.map((c) => { const curve = curveSamples(c, n, data.fps); return { id: fcurveId(c), label: labelOf(c.part, L.types[data.parts.indexOf(c.part)]?.size ?? 1, c.index), base: curve, curve }; });
  }),
  valuesAt(data, f, set, kind = 'body') {
    const L = layout(data, kind), slots = slotsOf(data, kind), out = Float64Array.from(rawAt(data, f, kind));
    if (set) for (const id in set) if (slots.has(id)) out[slots.get(id)] = set[id];
    L.types.forEach((t, i) => { if (t.size !== 4) return; const at = L.at[i], n = Math.hypot(out[at], out[at + 1], out[at + 2], out[at + 3]) || 1; for (let e = 0; e < 4; e++) out[at + e] /= n; });
    return out;
  },
  channelAt: (data, id, f) => { const c = data.fcurves.find((x) => fcurveId(x) === id); return c ? curveAtFrame(c, f, data.fps) : 0; },
  keysOf: (data, id) => handled(data.fcurves.find((c) => fcurveId(c) === id)?.keys ?? []).map((k) => ({ ...k, edited: true })),
  // (held, an edit's change rides beside the keys as a warp, folded into them once let go: fcurve.js settled)
  edited(data, shift, edit, ids) {
    const end = (keys.frames(data) - 1) / data.fps;
    return { ...data, fcurves: data.fcurves.map((c) => { const id = fcurveId(c), w = ids.includes(id) && warpOf((t) => shift(t)[id], edit, data.fps, end); return w ? { ...c, warp: warpAdded(c.warp, w.f0, w.v, w.at) } : c; }) };
  },
  // (a body plays the parts its curves name)
  withEdits: (data, fcurves) => ({ ...data, fcurves, parts: [...new Set([...data.parts, ...fcurves.map((c) => c.part)])] }),
  keyed: (data, id, t, change) => withCurves(data, [id], (c) => keyMoved(c.keys, t, change, data.fps)),
  unkeyed: (data, id, t) => withCurves(data, [id], (c) => keyRemoved(c.keys, t, data.fps)),
  withKeys: (data, id, keys) => withCurves(data, [id], () => keys),
  played(data, kind) {
    const n = keys.frames(data); for (const c of data.fcurves) curveSamples(c, n, data.fps);
    const parts = data.parts.map((p, i) => i).filter((i) => data.fcurves.some((c) => c.part === data.parts[i]));
    return { fps: data.fps, parts: parts.map((i) => data.parts[i]), values: framesOf(data, kind, parts) };
  },
  folded: (data) => data,
});

// ---- keying a keys body
export const keysBody = (parts = ['root', ...GAME_SKELETON.names], fps = 30) => ({ fps, parts: [...parts], values: [], fcurves: [], frames: fps });
const inParts = (parts) => (c) => !parts?.length || parts.includes(c.part);
function withKey(fcurves, part, index, key, fps) {
  const c = fcurves.find((x) => x.part === part && x.index === index);
  if (!c) return [...fcurves, { part, index, keys: [{ interp: 'bezier', ...key }] }];
  const i = nearKey(c.keys, key.t, fps), keys = i >= 0 ? c.keys.map((k, j) => (j === i ? { ...k, v: key.v, ...(key.interp && { interp: key.interp }) } : k))
    : [...c.keys, { interp: 'bezier', ...key }].sort((a, b) => a.t - b.t);
  return fcurves.map((x) => (x === c ? { ...c, keys } : x));
}
export function keyPose(data, t, valuesByPart, { interp } = {}) {
  let fcurves = data.fcurves;
  for (const [part, given] of Object.entries(valuesByPart)) {
    // (a turn keyed on the side of the one it has there, so it never goes the long way round)
    const now = given.map((_, index) => fcurves.find((c) => c.part === part && c.index === index)), was = now.every(Boolean) && now.map((c) => keysAt(c.keys, t));
    const side = given.length === 4 && was && given.reduce((s, v, e) => s + v * was[e], 0) < 0 ? -1 : 1;
    given.forEach((v, index) => { fcurves = withKey(fcurves, part, index, { t, v: side * v, ...(interp && { interp }) }, data.fps); });
  }
  return { ...data, parts: [...data.parts, ...Object.keys(valuesByPart).filter((p) => !data.parts.includes(p))], fcurves };
}
export const removeKeys = (data, t, parts) => ({ ...data, fcurves: data.fcurves.map((c) => (inParts(parts)(c) ? { ...c, keys: keyRemoved(c.keys, t, data.fps) } : c)).filter((c) => c.keys.length) });
export function keyTimes(data, parts) {
  const times = data.fcurves.filter(inParts(parts)).flatMap((c) => c.keys.map((k) => k.t)).sort((a, b) => a - b);
  return times.filter((t, i) => !i || t - times[i - 1] >= 0.5 / data.fps);
}
export function setInterpolation(data, parts, times, interp) {
  const chosen = (t) => !times?.length || times.some((x) => Math.abs(x - t) < 0.5 / data.fps);
  return { ...data, fcurves: data.fcurves.map((c) => (inParts(parts)(c) ? { ...c, keys: c.keys.map((k) => (chosen(k.t) ? { ...k, interp } : k)) } : c)) };
}

// ---- baking between formats
// samples at another rate: each value between its two nearest frames (a turn's by nlerp on its near side)
function resampled(kind, data, fps) {
  const L = layout(data, kind), n = data.values.length / L.stride, m = Math.max(1, Math.round(((n - 1) * fps) / data.fps) + 1), out = [];
  const rows = (array, width) => (f) => array.slice(f * width, (f + 1) * width), P = data.parts.length;
  const lerped = (row, width) => Array.from({ length: m }, (_, g) => { const x = Math.min(n - 1, (g * data.fps) / fps), f = Math.floor(x), s = x - f, a = row(f), b = row(Math.min(n - 1, f + 1)); return Array.from({ length: width }, (_, e) => a[e] * (1 - s) + b[e] * s); }).flat();
  for (let g = 0; g < m; g++) {
    const x = Math.min(n - 1, (g * data.fps) / fps), f = Math.floor(x), s = x - f, a = rows(data.values, L.stride)(f), b = rows(data.values, L.stride)(Math.min(n - 1, f + 1));
    L.types.forEach((t, i) => {
      const at = L.at[i], side = t.size === 4 && [0, 1, 2, 3].reduce((d, e) => d + a[at + e] * b[at + e], 0) < 0 ? -1 : 1;
      const v = Array.from({ length: t.size }, (_, e) => a[at + e] * (1 - s) + side * b[at + e] * s), len = t.size === 4 ? Math.hypot(...v) || 1 : 1;
      out.push(...v.map((x) => x / len));
    });
  }
  return { ...data, fps, values: out, ...(data.coverage && { coverage: lerped(rows(data.coverage, P), P) }), ...(data.delta && { delta: lerped(rows(data.delta, L.D), L.D) }) };
}
export const BAKES = ['samples', 'components', 'keys'];
// data as another format: keys as few as keep it within a tolerance (reduce.js), a body kept as keys never gaining any;
// smoothed first at `smooth` Hz when given
export function bake(data, to, { fps = data.fps, tolerance, smooth } = {}, kind = 'body') {
  const source = played(kind, data), at = { ...source, values: Array.from(source.values) }, rated = fps === source.fps ? at : resampled(kind, at, fps);
  const frames = smooth ? smoothed(kind, rated, smooth) : rated;
  if (to === 'components') return encodeData(kind, frames);
  if (to === 'keys') return reduce(kind, frames, tolerance, { fcurves: formatOf(data)?.id === 'keys' && fps === data.fps && !smooth ? data.fcurves : undefined });
  return frames;
}
// data kept as keys within a tolerance, and how far it then strays at worst (reduce.js compared)
export function keyedWithin(data, kind, tolerance) {
  const keyed = bake(data, 'keys', { fps: data.fps, tolerance }, kind);
  return { keyed, worst: compared(kind, played(kind, data), played(kind, keyed)) };
}
export const folded = (data, kind = 'body') => formatOf(data)?.folded(data, kind) ?? data;
