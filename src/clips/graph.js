// A Clip as a compute graph, in the Node Editor's shape (nodes/graph.js). Every node gives a partial pose over time:
//   Data    its own frames, each part replacing what is under it by its coverage
//   Clip    another Clip's output (entered as a group is: a key it follows, or its own copy)
//   Strip   a Clip placed in time (start, span, speed, repeat), weighted, eased and masked, replacing or adding
//   Track   its strips over what is under it, each in turn
//   Output  the last track's
// A partial pose is per part a premultiplied value, a coverage and an additive difference, so placing one over another
// is associative: a nested Clip plays exactly as its strips would inlined, and a bake of any node plays as the node.
import { playedTime } from './time-warp.js';
import { frameCount } from './formats.js';
import { formatPath } from '../core/paths.js';
import { kindOf } from './channels.js';
import { playedData } from './captured.js';

export const SOCKET = { id: 'clip', type: 'clip', label: 'Motion' };

// what a Clip is made of, for the interface: basic (data only), composite (strips), the Clip keys it plays at any depth
// of its own copies, and whether it is a bake
export function shapeOf(clip) {
  const references = new Set();
  const walk = (c) => c.tracks.forEach((t) => t.strips.forEach((s) => (typeof s.clip === 'string' ? references.add(s.clip) : walk(s.clip))));
  walk(clip);
  const composite = clip.tracks.some((t) => t.strips.length);
  return { kind: composite ? 'composite' : 'basic', references: [...references], baked: !!clip.baked, kinds: Object.keys(clip.data) };
}

// a kind's Data: its frames' count and length (s)
export const strideOf = (kind, d) => d.parts.reduce((n, p) => n + kindOf(kind).typeOf(p).size, 0);
export const framesOf = frameCount;
export const dataLength = (kind, d) => framesOf(kind, d) / d.fps;
// a strip's span in its Clip (s) and in its track
export const spanOf = (strip, length) => Math.max(0, Math.min(strip.to ?? length, length) - strip.from);
export const stripEnd = (strip, length) => strip.start + spanOf(strip, length) * strip.repeat / strip.speed;
// The one map of a strip's time into its Clip: u s into the strip, its Clip's content time ({ from, speed, span } in
// its played time, and warp: its Time Warp's map), as program.js plays it; and back, each time in its track a played
// time c of its Clip plays at, pass by pass (markers, the Timeline)
export const intoStrip = ({ from, speed, span, warp }, u) => { const t = from + (u * speed) % span; return warp ? warp.content(t) : t; };
export function outOfStrip(strip, length, c) {
  const span = spanOf(strip, length), passes = span * strip.repeat, out = [];
  if (span <= 0 || c < strip.from || c > strip.from + span) return out;
  for (let k = c - strip.from; k <= passes + 1e-9; k += span) out.push(strip.start + k / strip.speed);
  return out;
}

// A strip with one end (`side`, start or end) moved to `to` in its track: trimmed or extended (past its Clip's end it
// plays again, as its repeat grows), or with `stretch` retimed about its other end, its speed changed
const LEAST = 1 / 30;
export function stripResized(strip, length, side, to, stretch = false) {
  const span = spanOf(strip, length), end = stripEnd(strip, length), total = end - strip.start;
  if (stretch) {
    const by = side === 'start' ? Math.max(LEAST, end - to) : Math.max(LEAST, to - strip.start);
    return { ...strip, start: side === 'start' ? end - by : strip.start, speed: strip.speed * total / by };
  }
  if (side === 'start') {
    const from = Math.max(0, Math.min(strip.from + span - LEAST * strip.speed, strip.from + (to - strip.start) * strip.speed)), d = (from - strip.from) / strip.speed;
    const trimmed = { ...strip, start: strip.start + d, from };
    return { ...trimmed, repeat: (total - d) * strip.speed / spanOf(trimmed, length) };
  }
  const content = Math.max(LEAST, to - strip.start) * strip.speed;
  if (strip.repeat > 1 + 1e-6) return { ...strip, repeat: content / span };
  if (strip.from + content <= length) return { ...strip, to: strip.from + content, repeat: 1 };
  const { to: _, ...whole } = strip;
  return { ...whole, repeat: content / (length - strip.from) };
}

// A Clip with its strip j on track i resized ({ side, to, stretch, ripple }): its tracks and markers, each strip and
// marker after the strip's end moved along with it when it ripples (a start rippled keeps the strip's start)
export function withStripResized(clip, i, j, resolve, { side, to, stretch = false, ripple = false }) {
  const s = clip.tracks[i].strips[j], length = clipLength(sourceOf(s, resolve).clip, resolve);
  let next = stripResized(s, length, side, to, stretch);
  if (ripple && side === 'start') next = { ...next, start: s.start };
  const was = stripEnd(s, length), by = ripple ? stripEnd(next, length) - was : 0, after = (t) => (t >= was - 1e-6 ? +(t + by).toFixed(4) : t);
  return {
    tracks: clip.tracks.map((t, k) => ({ ...t, strips: t.strips.map((x, l) => (k === i && l === j ? next : { ...x, start: after(x.start) })) })),
    markers: (clip.markers ?? []).map((m) => ({ ...m, at: after(m.at), ...(m.end !== undefined && { end: after(m.end) }) })),
  };
}

// The Clip a strip plays, resolved; `seen` the keys being played above it. One that cannot play (no Clip of its key, or
// one that would play itself) plays as an empty Clip, `missing` saying why.
const EMPTY = Object.freeze({ data: {}, tracks: [] });
export function sourceOf(strip, resolve, seen = []) {
  if (typeof strip.clip !== 'string') return { clip: strip.clip, seen };
  if (seen.includes(strip.clip)) return { clip: EMPTY, seen, missing: `${strip.clip} would play itself: ${[...seen, strip.clip].join(' > ')}` };
  const clip = resolve(strip.clip);
  return clip ? { clip, seen: [...seen, strip.clip] } : { clip: EMPTY, seen, missing: `no clip ${strip.clip}` };
}
// what keeps a Clip's strips from playing, at any depth
export function problemsOf(clip, resolve, seen = []) {
  return clip.tracks.flatMap((t) => t.strips.flatMap((s) => { const src = sourceOf(s, resolve, seen); return src.missing ? [src.missing] : problemsOf(src.clip, resolve, src.seen); }));
}
// a Clip's length (s) as it plays: its data's and its strips' ends, through its Time Warp
export const clipLength = (clip, resolve, seen = []) => playedTime(clip, contentLength(clip, resolve, seen));
// how long a Clip's content is, in its own time (its Time Warp not applied)
export function contentLength(clip, resolve, seen = []) {
  const own = Object.entries(clip.data).map(([kind, d]) => dataLength(kind, d));
  const ends = clip.tracks.flatMap((t) => t.strips.map((s) => { const src = sourceOf(s, resolve, seen); return stripEnd(s, clipLength(src.clip, resolve, src.seen)); }));
  return Math.max(0, ...own, ...ends);
}

// The graph of a Clip at data path `path` (its strips' Clips at theirs): { nodes (by key), links, length }
export function clipGraph(clip, { path = '', resolve, seen = [] }) {
  const nodes = new Map(), links = [], solo = clip.tracks.some((t) => t.solo);
  const add = (node) => nodes.set(node.key, { inputs: [], outputs: [SOCKET], ...node });
  const link = (from, to, into) => links.push({ from: { node: from, socket: 'clip' }, to: { node: to, socket: into } });
  let under = null;
  if (Object.keys(clip.data).length) { add({ key: 'data', kind: 'clip-data', label: 'Data', data: playedData(clip), path: `${path}.data` }); under = 'data'; }
  clip.tracks.forEach((track, i) => {
    const key = `track:${i}`, at = `${path}.tracks[${i}]`;
    add({ key, kind: 'track', label: track.name || `Track ${i + 1}`, track, muted: track.mute || (solo && !track.solo), path: at,
      inputs: [{ ...SOCKET, id: 'under', label: 'Under' }, { ...SOCKET, id: 'strips', label: 'Strips', multi: true }] });
    if (under) link(under, key, 'under');
    track.strips.forEach((strip, j) => {
      const { clip: source, seen: deeper } = sourceOf(strip, resolve, seen), own = `${at}.strips[${j}]`, length = clipLength(source, resolve, deeper);
      const { missing } = sourceOf(strip, resolve, seen);
      add({ key: `clip:${i}.${j}`, kind: 'clip', label: typeof strip.clip === 'string' ? strip.clip : strip.name || 'Clip', clip: source, seen: deeper, length, missing,
        linked: typeof strip.clip === 'string' ? strip.clip : null, enter: typeof strip.clip === 'string' ? formatPath(['clips', strip.clip]) : `${own}.clip`, shape: shapeOf(source) });
      add({ key: `strip:${i}.${j}`, kind: 'strip', label: strip.name || `Strip ${j + 1}`, strip, length, muted: strip.mute, path: own, inputs: [SOCKET] });
      link(`clip:${i}.${j}`, `strip:${i}.${j}`, 'clip'); link(`strip:${i}.${j}`, key, 'strips');
    });
    under = key;
  });
  add({ key: 'output', kind: 'output', label: 'Output', inputs: [SOCKET], outputs: [] });
  if (under) link(under, 'output', 'clip');
  return { nodes, links, length: clipLength(clip, resolve, seen) };
}

// the nodes linked into a node's socket, in order
const inputs = new WeakMap();
export function into(graph, key, socket) {
  if (!inputs.has(graph)) { const m = new Map(); for (const l of graph.links) { const k = `${l.to.node} ${l.to.socket}`; (m.get(k) ?? m.set(k, []).get(k)).push(graph.nodes.get(l.from.node)); } inputs.set(graph, m); }
  return inputs.get(graph).get(`${key} ${socket}`) ?? [];
}
