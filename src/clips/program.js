// A Clip's graph (graph.js) compiled into the flat program that evaluates it, as motion/compile.js compiles a layer
// stack: once per edit, then one loop over its ops a frame, sampling with no allocation. Each strip is a `begin` that maps time
// into its Clip and weighs it, and jumps past its whole subtree while it does not play, so a film costs what plays now;
// its Clip's ops follow, then an `end`. A Clip's Time Warp maps the time it is played at into its content (time-warp.js).
// Data is a `sample`, masked by every strip above it. An additive strip evaluates its Clip on its own and adds the change
// from the Clip's first frame it plays.
//
// Each node gives a partial pose, placed and added by the one blend (blend.js). A strip's weight is per part: its own,
// its mask's and its Clip's influence (influence.js), which also says whether it adds. A bake keeps V / c, c and D.
import { CURVES } from '../motion/stack.js';
import { kindOf } from './channels.js';
import { clipGraph, clipLength, into, framesOf, intoStrip, spanOf } from './graph.js';
import { played } from './formats.js';
import { blendOf, weightOf } from './influence.js';
import { dot4, fold, over, place, resolvedOf } from './blend.js';
import { firingIn, isRange, markersIn, playedBy } from './markers.js';
import { timeWarpOf } from './time-warp.js';

// ---- layout: each kind's parts in the order the program meets them, with their offsets in V and in D
function makeLayout() {
  const kinds = new Map();
  const part = (kind, name) => {
    const k = kinds.get(kind) ?? kinds.set(kind, { parts: [], types: [], at: [], dat: [], size: 0, dsize: 0, index: new Map() }).get(kind);
    if (!k.index.has(name)) { const type = kindOf(kind).typeOf(name); k.index.set(name, k.parts.length); k.parts.push(name); k.types.push(type); k.at.push(k.size); k.dat.push(k.dsize); k.size += type.size; k.dsize += type.delta; }
    return k.index.get(name);
  };
  return { kinds, part };
}
const accumulator = (layout) => new Map([...layout.kinds].map(([kind, k]) => [kind, { V: new Float64Array(k.size), c: new Float64Array(k.parts.length), D: new Float64Array(k.dsize) }]));
const clear = (acc) => { for (const a of acc.values()) { a.V.fill(0); a.c.fill(0); a.D.fill(0); } };

// ---- compiling: each node kind emits its ops (ctx.levels: the strips above, for their masks)
const NODES = {
  'clip-data': (node, graph, ctx, out) => { for (const [kind, data] of Object.entries(node.data)) emitSample(kind, played(kind, data), ctx, out); },
  track: (node, graph, ctx, out) => { if (!node.muted) for (const s of into(graph, node.key, 'strips')) emitStrip(s, graph, ctx, out); },
};
function emitClip(clip, ctx, out) {
  const graph = clipGraph(clip, { resolve: ctx.resolve, seen: ctx.seen }), chain = [];
  for (let n = into(graph, 'output', 'clip')[0]; n; n = into(graph, n.key, 'under')[0]) chain.unshift(n);
  for (const node of chain) NODES[node.kind](node, graph, ctx, out);
}
function emitStrip(node, graph, ctx, out) {
  const s = node.strip, source = into(graph, node.key, 'clip')[0], length = spanOf(s, source.length);
  if (s.mute || !s.weight || length <= 0) return;
  const begin = { op: 'begin', start: s.start, span: length * s.repeat / s.speed, from: s.from, length, speed: s.speed, map: { from: s.from, speed: s.speed, span: length, warp: timeWarpOf(source.clip) }, weight: s.weight, mode: s.mode,
    easeIn: s.ease.in, easeOut: s.ease.out, ease: CURVES[s.ease.curve].ease, skip: 0, ref: null, scale: null }, at = out.ops.length;
  // (a level: what the strip picks and weighs, the body parts its Clip has, and the levels it sits in)
  const level = { kinds: s.kinds, mask: s.mask, influence: source.clip.influence, parts: new Set(), begin, levels: [...ctx.levels] };
  level.levels.push(level);
  out.ops.push(begin);
  emitClip(source.clip, { ...ctx, seen: source.seen, levels: level.levels }, out);
  out.ops.push({ op: 'end', begin }); begin.skip = out.ops.length - 1 - at;
  out.levels.push(level);
}
// a Data's frames as typed arrays, made once however many strips play it
const decodes = new WeakMap();
const decoded = (kind, data) => decodes.get(data) ?? decodes.set(data, { values: Float32Array.from(data.values), cover: data.coverage && Float32Array.from(data.coverage), delta: data.delta && Float32Array.from(data.delta) }).get(data);
// the parts a mask picks of a Data's, found once per mask and parts
const picks = new WeakMap();
function picksOf(k, mask, parts) {
  const byParts = picks.get(mask) ?? picks.set(mask, new WeakMap()).get(mask);
  return byParts.get(parts) ?? byParts.set(parts, k.picks(k.mask.parse(mask), parts)).get(parts);
}
function emitSample(kind, data, ctx, out) {
  if (data.rest) emitSample(kind, { fps: data.fps, ...data.rest }, ctx, out);
  const { levels } = ctx;
  if (levels.some((l) => l.kinds.length && !l.kinds.includes(kind))) return;
  const k = kindOf(kind), picked = levels.reduce((parts, l) => (l.mask[kind] ? parts.filter((p) => picksOf(k, l.mask[kind], data.parts).has(p)) : parts), data.parts);
  if (!picked.length || !data.parts.length) return;
  const n = framesOf(kind, data), types = data.parts.map((p) => k.typeOf(p)), from = [], dfrom = [];
  types.reduce((a, t, i) => ((from[i] = a), a + t.size), 0); types.reduce((a, t, i) => ((dfrom[i] = a), a + t.delta), 0);
  if (kind === 'body') for (const l of levels) for (const p of data.parts) l.parts.add(p);
  const parts = picked.map((p) => data.parts.indexOf(p));
  out.ops.push({ op: 'sample', kind, levels, n, fps: data.fps, stride: from.at(-1) + types.at(-1).size, dstride: dfrom.at(-1) + types.at(-1).delta, P: data.parts.length,
    ...decoded(kind, data), names: data.parts,
    parts: Int32Array.from(parts), into: Int32Array.from(parts.map((i) => out.layout.part(kind, data.parts[i]))), from: Int32Array.from(parts.map((i) => from[i])),
    dfrom: Int32Array.from(parts.map((i) => dfrom[i])), quat: parts.map((i) => types[i].size === 4), size: Int8Array.from(parts.map((i) => types[i].size)), dsize: Int8Array.from(parts.map((i) => types[i].delta)) });
}

// A Clip's program: { length, layout, accumulator(), evaluate(t, acc), poseOver(acc, kind, base, out) }; `resolve(key)`
// gives a Clip by key
export function compileClip(clip, resolve) {
  const out = { ops: [], layout: makeLayout(), levels: [] };
  emitClip(clip, { resolve, seen: [], levels: [] }, out);
  weigh(out);
  const { ops, layout } = out, depth = 1 + ops.filter((o) => o.op === 'begin').length;
  const times = new Float64Array(depth), weights = new Float64Array(depth), adds = new Float64Array(depth), pool = Array.from({ length: depth }, () => null);
  const run = (first, last, t, acc) => {
    let d = 0, a = 0; times[0] = t; weights[0] = 1; pool[0] = acc;
    for (let i = first; i < last; i++) {
      const op = ops[i];
      if (op.op === 'sample') sample(op, times[d], weights[d], pool[a].get(op.kind), layout.kinds.get(op.kind));
      else if (op.op === 'begin') {
        const u = times[d] - op.start; if (u < 0 || u >= op.span) { i += op.skip; continue; }
        const w = weights[d] * op.weight * (op.easeIn ? op.ease(Math.min(1, u / op.easeIn)) : 1) * (op.easeOut ? op.ease(Math.min(1, (op.span - u) / op.easeOut)) : 1);
        if (w <= 0) { i += op.skip; continue; }
        times[++d] = intoStrip(op.map, u);
        if (op.mode === 'add') { adds[d] = w; weights[d] = 1; pool[++a] ??= accumulator(layout); clear(pool[a]); } else weights[d] = w;
      } else {
        if (op.begin.mode === 'add') { fold(pool[a], pool[a - 1], adds[d], op.begin.ref, layout.kinds, op.begin.scale); a--; }
        d--;
      }
    }
  };
  // (an additive strip's reference: its Clip alone at the first frame it plays)
  // (innermost first, so an additive strip inside another has its reference when the outer one's is found)
  for (let i = ops.length - 1; i >= 0; i--) { const op = ops[i]; if (op.op === 'begin' && op.mode === 'add') { const acc = accumulator(layout); run(i + 1, i + op.skip, intoStrip(op.map, 0), acc); op.ref = resolvedOf(acc, layout.kinds); } }
  const warp = timeWarpOf(clip), evaluate = (t, acc = accumulator(layout)) => { clear(acc); run(0, ops.length, warp ? warp.content(t) : t, acc); return acc; };
  const body = layout.kinds.get('body');
  let reference = null;
  return {
    length: clipLength(clip, resolve), layout, evaluate, warp,
    // (its interface, its own nodes and its time map, which whatever plays it runs)
    graph: { inputs: clip.inputs ?? [], layers: clip.layers ?? [], time: clip.time ?? null },
    // (the markers that fire events as it plays, its strips' among them, in its played time)
    firing: firingIn(clip, resolve),
    // (its own range markers in its played time, by id, which its nodes may apply during)
    ranges: Object.fromEntries((clip.markers ?? []).filter(isRange).map(playedBy(clip)).map((m) => [m.id, [m.at, m.end]])),
    // (its own influence, for what plays it: add or replace, and each body part's weight)
    influence: { blend: blendOf(clip.influence, body?.parts ?? []), weights: Float64Array.from(body?.parts ?? [], (p) => weightOf(clip.influence, p)) },
    // (its values alone at its first frame, which adding takes its change from)
    reference: () => (reference ??= resolvedOf(evaluate(0), layout.kinds)),
    accumulator: () => accumulator(layout),
    poseOver: (acc, kind, base, into = new Float64Array(base.length)) => over(acc.get(kind), layout.kinds.get(kind), base, into),
  };
}

// Each strip's mode, and each part's weight where the blend meets it: a sample's, from the strips above it back to the
// nearest additive one; an additive strip's, from itself back to the one before, as it folds its change in
function weigh({ ops, layout, levels }) {
  for (const l of levels) l.begin.mode = l.begin.mode === 'add' || blendOf(l.influence, [...l.parts]) === 'add' ? 'add' : 'replace';
  const since = (chain) => chain.slice(chain.findLastIndex((l, i) => i < chain.length - 1 && l.begin.mode === 'add') + 1);
  const scaleOf = (chain, kind, part) => chain.reduce((w, l) => w * weightOf(l.influence, part, kind), 1);
  for (const op of ops) if (op.op === 'sample') {
    const chain = op.levels.at(-1)?.begin.mode === 'add' ? [] : since(op.levels);
    op.scale = Float32Array.from(op.parts, (i) => scaleOf(chain, op.kind, op.names[i]));
  }
  for (const l of levels) if (l.begin.mode === 'add') {
    const chain = since(l.levels);
    l.begin.scale = new Map([...layout.kinds].map(([kind, k]) => [kind, Float64Array.from(k.parts, (part) => scaleOf(chain, kind, part))]));
  }
}

// ---- evaluating
// (a sample's value between two frames)
const between = new Float64Array(4);
function sample(op, time, w, acc, k) {
  const p = Math.max(0, Math.min(op.n - 1, time * op.fps)), i0 = Math.floor(p), i1 = Math.min(op.n - 1, i0 + 1), s = p - i0, vs = op.values;
  for (let j = 0; j < op.parts.length; j++) {
    const part = op.parts[j], o = op.into[j], cover = op.cover ? op.cover[i0 * op.P + part] * (1 - s) + op.cover[i1 * op.P + part] * s : 1, a = w * op.scale[j] * cover;
    const x0 = i0 * op.stride + op.from[j], x1 = i1 * op.stride + op.from[j], dat = k.dat[o];
    const f = op.quat[j] && dot4(vs, x0, vs, x1) < 0 ? -s : s;
    for (let e = 0; e < op.size[j]; e++) between[e] = vs[x0 + e] * (1 - s) + vs[x1 + e] * f;
    place(acc, k, o, between, 0, a);
    if (op.delta) { const d0 = i0 * op.dstride + op.dfrom[j], d1 = i1 * op.dstride + op.dfrom[j]; for (let e = 0; e < op.dsize[j]; e++) acc.D[dat + e] += w * op.scale[j] * (op.delta[d0 + e] * (1 - s) + op.delta[d1 + e] * s); }
  }
}
const IDENTITY = [1, 0, 0, 0];

// ---- baking: a Clip's output as data, each kind's V / c, c and D at `fps`, so it plays as the Clip did
// (`was`: what it is kept as unbaked, the key a strip followed it by)
export function bakeClip(clip, resolve, fps = 30, was = clip) {
  const program = compileClip(clip, resolve), n = Math.max(1, Math.round(program.length * fps)), acc = program.accumulator(), data = {};
  const frames = Array.from({ length: n }, (_, i) => new Map([...program.evaluate(i / fps, acc)].map(([kind, a]) => [kind, { V: a.V.slice(), c: a.c.slice(), D: a.D.slice() }])));
  for (const [kind, k] of program.layout.kinds) {
    const values = [], coverage = [], delta = [];
    for (const f of frames) {
      const { V, c, D } = f.get(kind);
      k.parts.forEach((_, o) => {
        const at = k.at[o], v = Array.from(V.subarray(at, at + k.types[o].size)), l = k.types[o].size === 4 ? Math.hypot(...v) : c[o];
        values.push(...(c[o] > 1e-6 ? v.map((x) => x / l) : k.types[o].size === 4 ? IDENTITY : v.map(() => 0)));
        coverage.push(c[o]); delta.push(...D.subarray(k.dat[o], k.dat[o] + k.types[o].delta));
      });
    }
    data[kind] = { fps, parts: [...k.parts], values, ...(coverage.some((x) => x < 1 - 1e-6) && { coverage }), ...(delta.some((x) => Math.abs(x) > 1e-9) && { delta }) };
  }
  const markers = markersIn(clip, resolve).filter((m) => !m.muted).map(playedBy(clip)).map(({ marker, at, end }, k) => ({ ...marker, id: k < (clip.markers?.length ?? 0) ? marker.id : `${marker.id}@${k}`, at, ...(end !== undefined && { end }) })).sort((a, b) => a.at - b.at);
  return { data, tracks: [], baked: was, markers, ...(clip.influence && { influence: clip.influence }) };
}
export const unbakeClip = (clip) => clip.baked ?? clip;
