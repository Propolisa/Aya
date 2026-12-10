// Retiming a Clip. A span: what lies in [a, b] of its time is laid over [a2, b2], everything after moved along with its
// end when it ripples. Keys move (their handles scaled with the span), as do markers and strips' starts; a Clip with
// data kept as frames (a capture, components) has no keys to move, so its span's Time Warp is scaled instead. Applying
// a Time Warp: everything moves to the time it plays at, frames resampled there, and the warp is cleared.
import { bake, formatOf } from './formats.js';
import { bakeClip } from './program.js';
import { clipLength, sourceOf, stripEnd } from './graph.js';
import { timeWarpOf, warpScaled } from './time-warp.js';
import { TOLERANCE, compared } from './reduce.js';

// two samples of the same parts cut to the frames both have
const sameLength = (a, b) => { const n = Math.min(a.values.length, b.values.length); return [{ ...a, values: a.values.slice(0, n) }, { ...b, values: b.values.slice(0, n) }]; };

export const retimable = (clip) => Object.values(clip.data).every((d) => formatOf(d)?.id === 'keys');

// keys moved by a time map, their handles' time scaled by its stretch there, those `gone` dropped
const keysMoved = (keys, map, stretch, gone) => keys.filter((key) => !gone(key.t)).map((key) => {
  const k = stretch(key.t), scaled = (h) => (h ? [h[0] * k, h[1]] : h);
  return { ...key, t: +map(key.t).toFixed(6), ...(key.l && { l: scaled(key.l) }), ...(key.r && { r: scaled(key.r) }) };
}).sort((p, q) => p.t - q.t);
const keyDataMoved = (d, map, stretch, gone = () => false) => ({ ...d, fcurves: d.fcurves.map((c) => ({ ...c, keys: keysMoved(c.keys, map, stretch, gone) })),
  ...(d.frames && { frames: Math.max(1, Math.round(map((d.frames - 1) / d.fps) * d.fps) + 1) }) });
const markersMoved = (markers, map) => markers.map((m) => ({ ...m, at: +map(m.at).toFixed(4), ...(m.end !== undefined && { end: +map(m.end).toFixed(4) }) }));

// a time mapped by the retime of [a, b] onto [a2, b2], and whether a time outside the span lands in it (its key gives way)
function spanMap([a, b], [a2, b2], ripple) {
  const k = (b2 - a2) / Math.max(1e-9, b - a), by = ripple ? b2 - b : 0;
  const map = (t) => (t < a - 1e-9 ? t : t <= b + 1e-9 ? a2 + (t - a) * k : t + by);
  return { k, map, lands: (t) => (t < a - 1e-9 || t > b + 1e-9) && map(t) >= a2 - 1e-9 && map(t) <= b2 + 1e-9 };
}

export function retimeSpan(clip, from, to, { ripple = false } = {}) {
  const { k, map, lands } = spanMap(from, to, ripple), inside = (t) => t >= from[0] - 1e-9 && t <= from[1] + 1e-9;
  if (!retimable(clip)) return { ...clip, warp: { keys: warpScaled(clip.warp?.keys ?? [], from, k) } };
  const data = Object.fromEntries(Object.entries(clip.data).map(([kind, d]) => [kind, keyDataMoved(d, map, (t) => (inside(t) ? k : 1), lands)]));
  const tracks = clip.tracks.map((t) => ({ ...t, strips: t.strips.map((s) => ({ ...s, start: +map(s.start).toFixed(4) })) }));
  return { ...clip, data, markers: markersMoved(clip.markers, map), tracks };
}

// A Clip with its Time Warp applied: keys and markers at the times they play, frames resampled where they play (kept in
// their format), each strip laid from where its start plays to where its end does; then no warp. Frames are resampled
// at as many times the Clip's rate as keep every joint within `tolerance` of the warped Clip at every moment checked
// (CHECK a second, off the frames), never fewer than skip no captured frame where it plays faster; Reduce Keys can thin them after.
const CHECK = 250, MOST = 8;
export function warpApplied(clip, resolve, { tolerance = TOLERANCE } = {}) {
  const w = timeWarpOf(clip); if (!w) return clip;
  const alone = (kind, d, warp) => ({ ...clip, data: { [kind]: d }, tracks: [], markers: [], warp });
  const fastest = Math.min(1, ...clip.warp.keys.map((k) => k.v)), least = Math.ceil(1 / fastest - 1e-9);
  const within = (e) => !e || (e.cm <= tolerance.cm && e.deg <= tolerance.deg);
  const resampled = (kind, d) => {
    const truth = bakeClip(alone(kind, d, clip.warp), resolve, CHECK).data[kind];
    let frames;
    for (let n = Math.min(least, MOST); n <= MOST; n++) {
      frames = bakeClip(alone(kind, d, clip.warp), resolve, d.fps * n).data[kind];
      if (kind !== 'body' || n === MOST || within(compared(kind, ...sameLength(truth, bakeClip(alone(kind, frames), resolve, CHECK).data[kind])))) break;
    }
    return formatOf(d).id === 'samples' ? frames : bake(frames, formatOf(d).id, {}, kind);
  };
  const data = Object.fromEntries(Object.entries(clip.data).map(([kind, d]) => [kind, formatOf(d)?.id === 'keys' ? keyDataMoved(d, w.played, w.scale) : resampled(kind, d)]));
  const tracks = clip.tracks.map((t) => ({ ...t, strips: t.strips.map((s) => {
    const end = stripEnd(s, clipLength(sourceOf(s, resolve).clip, resolve)), a = w.played(s.start), b = w.played(end);
    return { ...s, start: +a.toFixed(4), speed: s.speed * (end - s.start) / Math.max(1e-6, b - a) };
  }) }));
  const { warp: _, ...rest } = clip;
  return { ...rest, data, markers: markersMoved(clip.markers ?? [], w.played), tracks };
}
