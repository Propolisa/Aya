// Markers as the time editors show them, as Blender's: a band along the bottom of the Clip editor and the Graph Editor,
// each marker a flag there with its name (and, selected or hovered, a line up through the rows), a range two flags with its span shaded
// between. A computed marker is hollow and dashed. Markers of the Clips its strips play show too, dimmer, mapped into
// its time; only the Clip's own are picked and edited here (enter a strip to edit its Clip's).
import { computed, reactive } from 'vue';
import { state } from '@/aya.js';
import { token } from '@/timeline/canvas.js';
import { tip } from '@/ui/panels/tooltip.js';
import { clock } from '@/timeline/ruler.js';
import { clipEditor, pxAt, shownClip } from './editor.js';
import { resolver } from './library.js';
import { clipLength } from './graph.js';
import { crossed, endsOf, markersIn, playedBy } from './markers.js';
import { playedAt } from './played.js';
import { PREVIEW } from './preview.js';
import { nameColour } from './tags.js';

// selected: the shown Clip's markers by id; active: the last picked; moving: a move being dragged, { ids, by, ends };
// hover: the marker under the pointer; lines: every marker's line drawn up through the rows (View > Show Marker Lines),
// else only the selected and hovered markers'
export const markerEdit = reactive({ selected: [], active: '', moving: null, hover: '', lines: false });
export const BAND = 18;
const FLAG = 5, NEAR = 6;

export const colourOf = (m) => m.colour ?? nameColour(m.name || 'marker');
// the shown Clip's node applied during a range marker (a pin), or null
export const constraintOf = (id) => shownClip.value?.layers?.find((l) => l.during?.marker === id) ?? null;
// (a move being dragged, shown where it would go)
function moved(m) {
  const mv = markerEdit.moving; if (!mv?.ids.includes(m.marker.id) || m.depth) return m;
  const at = mv.ends === 'end' ? m.at : m.at + mv.by, end = m.end === undefined ? undefined : mv.ends === 'start' ? m.end : m.end + mv.by;
  return { ...m, at: end === undefined ? at : Math.min(at, end), end: end === undefined ? undefined : Math.max(at, end) };
}
// the shown Clip's markers and its strips', placed in its time: [{ marker, at, end, depth, muted }]
export const placedMarkers = computed(() => {
  const clip = shownClip.value; if (!clip) return [];
  return markersIn(clip, resolver(state.value)).map(moved);
});
// the shown Clip's own markers, by id
export const ownMarkers = computed(() => shownClip.value?.markers ?? []);
export const markerById = (id) => ownMarkers.value.find((m) => m.id === id);
// every marker end to snap to, those being moved left out
export const snapTimes = () => endsOf(placedMarkers.value.filter((m) => m.depth || !markerEdit.moving?.ids.includes(m.marker.id)));
// (the selection kept to markers that are there)
export const selectedMarkers = () => markerEdit.selected.filter((id) => markerById(id));

// Markers drawn over a time editor's rows (from `top` down) and in its band at the bottom
export function drawMarkers(ctx, { pxAt, width, height, top, placed = placedMarkers.value, band = true }) {
  const y0 = band ? height - BAND : height;
  if (band) { ctx.fillStyle = token('--region-side'); ctx.fillRect(0, y0, width, BAND); ctx.fillStyle = token('--outline'); ctx.fillRect(0, y0, width, 1); }
  const sorted = [...placed].sort((a, b) => a.at - b.at);
  for (const [k, m] of sorted.entries()) {
    const x = Math.round(pxAt(m.at)) + 0.5, x1 = m.end === undefined ? x : Math.round(pxAt(m.end)) + 0.5, own = !m.depth;
    if (x1 < -FLAG || x > width + FLAG) continue;
    // (a range a node applies during in the node's colour, dimmed while the node is muted)
    const on = own && markerEdit.selected.includes(m.marker.id), computed = m.marker.source === 'computed', node = own && constraintOf(m.marker.id);
    const colour = node ? nameColour(node.name) : colourOf(m.marker), muted = m.muted || node?.enabled === false;
    ctx.globalAlpha = (muted ? 0.3 : own ? 1 : 0.55);
    if (m.end !== undefined) { ctx.save(); ctx.globalAlpha *= 0.08; ctx.fillStyle = colour; ctx.fillRect(x, top, x1 - x, y0 - top); ctx.restore(); }
    ctx.strokeStyle = on ? token('--text-hi') : colour; ctx.lineWidth = 1; ctx.setLineDash(computed ? [3, 3] : []);
    const lineTop = markerEdit.lines || raised(m) || !band ? top : y0;
    for (const lx of m.end === undefined ? [x] : [x, x1]) { ctx.beginPath(); ctx.moveTo(lx, lineTop); ctx.lineTo(lx, y0 + (band ? 3 : 0)); ctx.stroke(); }
    ctx.setLineDash([]);
    if (!band) { ctx.globalAlpha = 1; continue; }
    const fy = y0 + 3;
    if (m.end !== undefined) { ctx.fillStyle = colour; ctx.globalAlpha *= computed && !node ? 0.35 : 0.6; ctx.fillRect(x, fy + 2, x1 - x, node ? 4 : 3); ctx.globalAlpha = muted ? 0.3 : own ? 1 : 0.55; }
    for (const fx of m.end === undefined ? [x] : [x, x1]) {
      ctx.beginPath(); ctx.moveTo(fx - FLAG, fy); ctx.lineTo(fx + FLAG, fy); ctx.lineTo(fx, fy + FLAG + 2); ctx.closePath();
      if (computed) { ctx.fillStyle = token('--region-side'); ctx.fill(); ctx.strokeStyle = on ? token('--text-hi') : colour; ctx.stroke(); } else { ctx.fillStyle = on ? token('--text-hi') : colour; ctx.fill(); }
    }
    const next = sorted[k + 1], room = (next ? pxAt(next.at) - FLAG : width) - x - FLAG - 3, label = shortName(m.marker);
    if (label && !raised(m) && ctx.measureText(label).width <= room) { ctx.fillStyle = token('--foreground'); ctx.fillText(label, x + FLAG + 2, y0 + BAND / 2 + 2); }
    ctx.globalAlpha = 1;
  }
  // (the selected and hovered markers' full names last, over the others')
  if (band) for (const m of sorted.filter(raised)) drawRaisedName(ctx, m, pxAt(m.at), y0);
}
// a marker's name on the band: a computed footfall by its side's initial (its full name in the tooltip and panel)
export const shortName = (m) => (m.source === 'computed' && m.event?.kind === 'footfall' ? m.name.slice(0, 1) : m.name);
const raised = (m) => !m.depth && (markerEdit.selected.includes(m.marker.id) || markerEdit.hover === m.marker.id);
function drawRaisedName(ctx, m, x, y0) {
  const name = m.marker.name; if (!name) return;
  const w = ctx.measureText(name).width + 6, left = Math.round(x) + FLAG + 1;
  ctx.fillStyle = token('--region-side'); ctx.fillRect(left, y0 + 2, w, BAND - 4);
  ctx.strokeStyle = colourOf(m.marker); ctx.lineWidth = 1; ctx.strokeRect(left + 0.5, y0 + 2.5, w - 1, BAND - 5);
  ctx.fillStyle = token('--text-hi'); ctx.fillText(name, left + 3, y0 + BAND / 2 + 2);
}

// The shown Clip's own marker at x px in a band, and which of a range's ends: { marker, ends: 'both' | 'start' | 'end' }
export function markerAtPx(x, pxAt) {
  let best = null, d = NEAR;
  for (const m of placedMarkers.value) {
    if (m.depth) continue;
    const ends = m.end === undefined ? [['both', m.at]] : [['start', m.at], ['end', m.end]];
    for (const [which, t] of ends) { const e = Math.abs(pxAt(t) - x); if (e <= d) { d = e; best = { marker: m.marker, ends: which }; } }
  }
  if (best) return best;
  const inside = placedMarkers.value.find((m) => !m.depth && m.end !== undefined && pxAt(m.at) < x && x < pxAt(m.end));
  return inside ? { marker: inside.marker, ends: 'both' } : null;
}
// a marker of the shown Clip picked: alone, or added to (and taken from, when it was the active one) the selection
export function pickMarker(id, extend = false) {
  if (!extend) return Object.assign(markerEdit, { selected: id ? [id] : [], active: id ?? '' });
  if (!id) return;
  const on = markerEdit.selected.includes(id), active = markerEdit.active === id;
  markerEdit.selected = on && active ? markerEdit.selected.filter((k) => k !== id) : [...new Set([...markerEdit.selected, id])];
  markerEdit.active = on && active ? '' : id;
}
// (a Clip shown afresh starts with none selected)
export const clearMarkers = () => Object.assign(markerEdit, { selected: [], active: '', moving: null });
export const shownPath = () => clipEditor.path;

// The markers the Clips played along a Timeline history passed, at the history's times: [{ marker, at, end }], a range
// from where it started to where it ended (or the history's end). Each frame is gone over once as it is kept: all again
// only when the Clips or the frames already kept change.
const historyCache = new WeakMap();
export function historyMarkers(h, data) {
  let c = historyCache.get(h);
  if (c?.data !== data || c.clip !== shownClip.value || c.edits !== h.edits || c.end > h.end) {
    const resolve = resolver(data), placed = new Map();
    const markersOf = (key) => placed.get(key) ?? placed.set(key, (() => {
      const clip = key === PREVIEW ? shownClip.value : resolve(key);
      return clip ? { list: markersIn(clip, resolve).filter((m) => !m.muted).map(playedBy(clip)), length: clipLength(clip, resolve) } : { list: [], length: 0 };
    })()).get(key);
    c = { data, clip: shownClip.value, edits: h.edits, end: h.first, markersOf, last: new Map(), open: new Map(), out: [] };
    historyCache.set(h, c);
  }
  const { markersOf, last, open, out } = c;
  for (let s = Math.max(c.end, h.first); s < h.end; s++) {
    for (const p of playedAt(h, s)) {
      const { list, length } = markersOf(p.clip), id = p.key ?? p.clip, before = last.get(id); last.set(id, p.at);
      // (back in time only by looping round, the shorter way; a seek back passes nothing)
      if (!list.length || before === undefined || p.at === before || (p.at < before && length - before + p.at > before - p.at)) continue;
      const t = h.time(s);
      for (const e of crossed(list, before, p.at, length)) {
        const k = `${id} ${e.marker.id}`;
        if (e.start) { const m = { marker: e.marker, at: t }; out.push(m); if (list.find((f) => f.marker === e.marker)?.end !== undefined) open.set(k, Object.assign(m, { end: t })); } else if (open.has(k)) { open.get(k).end = t; open.delete(k); }
      }
    }
  }
  c.end = h.end;
  for (const m of open.values()) m.end = h.time(h.end - 1);
  // (those the history has let go of dropped)
  const from = h.time(h.first) - h.step(h.first);
  let gone = 0; while (gone < out.length && (out[gone].end ?? out[gone].at) < from) gone++;
  if (gone) out.splice(0, gone);
  return out;
}

// The band's hover: the marker under the pointer raised, its name, time, source and note as a tooltip
const TIP_DELAY = 500;
let timer = 0;
export function hoverBand(e) {
  const hit = e.buttons ? null : markerAtPx(e.clientX - e.currentTarget.getBoundingClientRect().left, pxAt), id = hit?.marker.id ?? '';
  if (id === markerEdit.hover) return;
  markerEdit.hover = id; clearTimeout(timer); tip.value = null;
  if (!hit) return;
  const m = hit.marker, when = m.end === undefined ? clock(m.at) : `${clock(m.at)} to ${clock(m.end)}`;
  const what = [when, m.source === 'computed' ? `found by ${m.by || 'a labeler'}` : '', m.event?.on ? `emits ${m.event.kind}` : '', m.note].filter(Boolean).join(' · ');
  timer = setTimeout(() => { tip.value = { label: m.name || 'Marker', description: what, rect: { left: e.clientX, right: e.clientX, top: e.clientY - 8, bottom: e.clientY + 8, width: 0, height: 16 } }; }, TIP_DELAY);
}
export const leaveBand = () => { markerEdit.hover = ''; clearTimeout(timer); tip.value = null; };
