// The time axis the Timeline and the Graph Editor share, as Blender's animation editors sync their View2D in time: one
// zoom (px per s) and offset, so both show the same span, playhead and range. While the scene plays live the view
// follows the newest frame; a pan or a scrub leaves it where it is put.
import { defineView2D } from '@/ui/input/index.js';
import { pointer } from '@/ui/input/events.js';
import { shownHistory, shownTreeNow, timeline } from './live.js';

// px per second at first; where the newest frame is kept while followed, as a share of the width
const ZOOM = 40, FOLLOW_AT = 0.85;

// every branch of the tree shown, from the oldest frame kept to the newest
const span = () => { const list = shownTreeNow()?.branches().filter((b) => b.frames) ?? []; return list.length ? { x0: Math.min(...list.map((b) => b.from)), x1: Math.max(...list.map((b) => b.to)), y0: 0, y1: 1 } : null; };
export const timeView = defineView2D('time', {
  axis: 'x', zoom: ZOOM, zoomRange: [0.2, 2000], bounds: span,
  selected: () => (timeline.range ? { x0: timeline.range.from, x1: timeline.range.to, y0: 0, y1: 1 } : span()),
});

export const pxAt = (t) => t * timeView.zoom + timeView.x;
export const timeAtPx = (x) => (x - timeView.x) / timeView.zoom;
// the span shown in an element `width` px wide
export const shownSpan = (width) => ({ t0: timeAtPx(0), t1: timeAtPx(width) });
// whether history lies past the view's edge in a direction (above 0: on in time, past its right edge)
export const historyPast = (direction, width) => { const s = span(); return !!s && (direction > 0 ? s.x1 > timeAtPx(width) : s.x0 < timeAtPx(0)); };

// the branch under the pointer, by the hit test of the editor drawing branches there (an element with data-lanes)
const laneHits = new WeakMap();
export const branchHits = (el, at) => laneHits.set(el, at);
export const branchAtPointer = (target) => { const el = target?.closest?.('[data-lanes]'); return el ? laneHits.get(el)?.(pointer.y) : undefined; };

// Following scrolls by the newest frame's own advance once it is past FOLLOW_AT, so it never undoes a pan; once a frame.
// A history begun anew (cleared, a scenario watched, a Recording opened) is placed again: whole when it fits, else the
// newest frame of the branch shown at FOLLOW_AT.
let shown = null, followed = -1, was = 0;
export function follow(width) {
  if (!width || followed === timeline.version) return;
  followed = timeline.version;
  const tree = shownTreeNow(), head = shownHistory()?.head() ?? 0, advance = (head - was) * timeView.zoom, restarted = tree !== shown; was = head;
  if (restarted) {
    shown = tree; const s = span(), start = s?.x0 ?? 0;
    timeView.x = (head - start) * timeView.zoom <= FOLLOW_AT * width ? (1 - FOLLOW_AT) / 2 * width - start * timeView.zoom : FOLLOW_AT * width - head * timeView.zoom;
    return;
  }
  if (timeline.scrubbing || timeline.recording) return;
  const x = pxAt(head), past = x - FOLLOW_AT * width;
  if (advance > 0 && x - advance >= 0 && x - advance <= width && past > 0) timeView.x -= Math.min(advance, past);
}
