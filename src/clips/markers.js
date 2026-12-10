// Markers on a Clip, as Blender's timeline markers: a named time, or a range (two ends with a span between), each in
// a colour, with a note, made by hand or computed by a labeler, and firing an event of the runtime's Event contract as
// the Clip plays past it. They are kept in the Clip's own (content) time, and play where its Time Warp puts them; a strip shows and fires the markers of the
// Clip it plays, mapped into its time by the strip's one time map (graph.js outOfStrip), at any depth.
import { z } from 'zod';
import { Event } from '../motion/contracts.js';
import { clipLength, outOfStrip, sourceOf, spanOf } from './graph.js';
import { playedTime } from './time-warp.js';

export const MarkerEvent = z.object({
  on: z.boolean().default(false).meta({ title: 'Emits Event', description: 'Whether it fires an event as the Clip plays past it: a range fires its value as it starts and 0 as it ends' }),
  kind: Event.shape.kind.default('output').meta({ description: "The event's kind, as the runtime's: output (by name, read by the nodes after it), footfall, contact" }),
  name: z.string().default('').meta({ description: "The output's name; the marker's when left empty" }),
  value: z.number().default(1),
  part: z.string().default('').meta({ description: 'The bone it is of, such as the foot of a footfall' }),
});
export const Marker = z.object({
  id: z.string().meta({ description: 'Its id, kept however it is renamed or moved' }),
  name: z.string().default(''),
  at: z.number().min(0).meta({ title: 'Time', description: 's into the Clip' }),
  end: z.number().min(0).optional().meta({ description: "A range's end, s into the Clip; a single time when left out" }),
  colour: z.string().regex(/^#[0-9a-f]{6}$/i).optional().meta({ description: 'Its colour, over the one made from its name' }),
  source: z.enum(['manual', 'computed']).default('manual').meta({ description: 'Made by hand, or by a labeler (editing it makes it manual)' }),
  by: z.string().default('').meta({ description: 'The labeler that computed it' }),
  note: z.string().default(''),
  event: MarkerEvent.prefault({}),
});

export const isRange = (m) => m.end !== undefined && m.end > m.at;
export const eventName = (m) => m.event.name || m.name;

// A Clip's markers and those of the Clips its strips play, in its content time: each { marker, at, end, depth, muted }, a
// strip's marker once per pass, a range cut to the span the strip plays
export function markersIn(clip, resolve, seen = [], depth = 0) {
  const own = (clip.markers ?? []).map((marker) => ({ marker, at: marker.at, end: isRange(marker) ? marker.end : undefined, depth, muted: false }));
  const solo = clip.tracks.some((t) => t.solo);
  const nested = clip.tracks.flatMap((track) => track.strips.flatMap((strip) => {
    const src = sourceOf(strip, resolve, seen); if (src.missing) return [];
    const length = clipLength(src.clip, resolve, src.seen), muted = strip.mute || track.mute || (solo && !track.solo);
    return markersIn(src.clip, resolve, src.seen, depth + 1).map(playedBy(src.clip)).flatMap((m) => throughStrip(strip, length, m, muted));
  }));
  return [...own, ...nested];
}
// a placed marker of a strip's Clip in the strip's track time, once per pass
export function throughStrip(strip, length, m, muted = false) {
  const span = spanOf(strip, length), lo = strip.from, hi = strip.from + span, flag = { ...m, muted: m.muted || muted };
  if (m.end === undefined) return outOfStrip(strip, length, m.at).map((at) => ({ ...flag, at }));
  const a = Math.max(lo, m.at), b = Math.min(hi, m.end); if (b <= a) return [];
  return outOfStrip(strip, length, a).map((at) => ({ ...flag, at, end: at + (b - a) / strip.speed }));
}

// The events a Clip fires as its time goes from `was` to `now` (s; now < was when it looped round its `length`), in
// order, a range's end before a start at the same time: [{ marker, value }]
export function crossed(firing, was, now, length) {
  if (now < was) return [...crossed(firing, was, length + 1e-9, length), ...crossed(firing, -1e-9, now, length)];
  const out = [];
  for (const f of firing) {
    if (f.at > was && f.at <= now) out.push({ t: f.at, marker: f.marker, value: f.marker.event.value, start: 1 });
    if (f.end !== undefined && f.end > was && f.end <= now) out.push({ t: f.end, marker: f.marker, value: 0, start: 0 });
  }
  return out.sort((a, b) => a.t - b.t || a.start - b.start);
}
// the markers of a Clip's that fire
export const firingIn = (clip, resolve) => markersIn(clip, resolve).filter((m) => m.marker.event.on && !m.muted).map(playedBy(clip));
// a placed marker of a Clip's at the time it plays, through the Clip's Time Warp
export const playedBy = (clip) => (m) => ({ ...m, at: playedTime(clip, m.at), ...(m.end !== undefined && { end: playedTime(clip, m.end) }) });

// ---- snapping: a time to the nearest marker end within `px` of it on screen, else to whole frames
export const SNAP_PX = 8;
// the nearest of `times` within SNAP_PX of t at `zoom` px a second, or null
export function nearTime(t, { zoom, times = [] }) {
  let best = null, d = SNAP_PX / zoom;
  for (const x of times) { const e = Math.abs(x - t); if (e <= d) { d = e; best = x; } }
  return best;
}
export const snapTime = (t, { zoom, times, fps = 30 }) => nearTime(t, { zoom, times }) ?? Math.round(t * fps) / fps;
// a span starting at t snapped by whichever of its ends is nearer a marker, else its start to frames
export function snapSpan(t, span, options) {
  const a = nearTime(t, options), b = nearTime(t + span, options);
  if (a === null && b === null) return snapTime(t, options);
  return b === null || (a !== null && Math.abs(a - t) <= Math.abs(b - t - span)) ? a : b - span;
}
// every end of a set of placed markers, to snap to
export const endsOf = (placed) => placed.flatMap((m) => (m.end === undefined ? [m.at] : [m.at, m.end]));
