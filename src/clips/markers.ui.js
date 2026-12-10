// Markers in the time editors, as Blender's: M adds one at the playhead (Shift M a range), and over the marker band a
// click selects (Shift adds), a drag or G moves, X deletes, F2 or Ctrl M renames. Ctrl while dragging anything in time
// snaps it to the nearest marker end within a few pixels, else to frames. The Clip editor's Markers tab lists them with
// the active one's settings.
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { run } from '@/aya.js';
import { defineKeymap, defineMenu, definePanel } from '@/ui/registry.js';
import { pointer } from '@/ui/input/index.js';
import { openProps } from '@/ui/dialog.js';
import { clipEditor, clipView, dragTime, frameTimes, pressedAt, pxAt, shownLength } from './editor.js';
import { clearMarkers, constraintOf, markerAtPx, placedMarkers, markerById, markerEdit, pickMarker, selectedMarkers, snapTimes } from './marker-band.js';
import { nearTime, snapSpan, snapTime } from './markers.js';
import { watch } from 'vue';
import { labelling } from './markers.commands.js';
import { characterFrame } from '@/playground/character.js';
import { clipSkeleton } from './clip-view.js';
import MarkersPanel from './MarkersPanel.vue';

const FPS = 30, RANGE = 1;
const attempt = (name, input) => run(name, input).catch((e) => { clipEditor.status = e.message; });
const shown = () => !!clipEditor.path;
// a time in the Clip editor's time, Ctrl snapped to the markers and frames
const snapping = () => ({ zoom: clipView.zoom, times: snapTimes(), fps: FPS });
export const snapped = (t) => snapTime(t, snapping());
// the marker end near t, or null
export const markerNear = (t) => nearTime(t, snapping());
// a span from t snapped by either end
export const snappedSpan = (t, span) => snapSpan(t, span, snapping());
// the time selection a range is added over, when there is one ({ from, to })
export const timeSelection = { get: () => null };
watch(() => clipEditor.path, clearMarkers);
labelling.skeleton = () => characterFrame()?.skeleton ?? clipSkeleton.value;

defineCommand({
  name: 'marker.add', label: 'Add Marker', effect: 'view', poll: shown,
  describe: 'Add a marker at the playhead to the Clip shown, or a range over the time selection (or a second from the playhead)',
  input: z.object({ range: z.boolean().default(false) }),
  run: async (_, { range }) => {
    const sel = timeSelection.get(), from = range && sel ? sel.from : Math.round(clipEditor.time * FPS) / FPS;
    const to = range ? (sel ? sel.to : Math.min(Math.max(shownLength.value, from + RANGE), from + RANGE)) : undefined;
    const id = await run('clip.marker_add', { path: clipEditor.path, at: from, ...(to !== undefined && { end: to }), fps: FPS });
    pickMarker(id);
  },
});
// the band's x of the pointer, and the marker there
const bandHit = (event) => { const el = event?.target?.closest?.('[data-marker-band]'); if (!el) return null; const x = (event.x ?? pointer.x) - el.getBoundingClientRect().left; return markerAtPx(x, pxAt); };
defineCommand({
  name: 'marker.select', label: 'Select Marker', effect: 'view', poll: shown, describe: 'Select the marker under the pointer; Shift adds it, nothing deselects',
  input: z.object({ id: z.string().optional(), extend: z.boolean().default(false) }),
  run: (_, { id, extend }) => pickMarker(id, extend),
  invoke: (_, input, event) => { pickMarker(input.id ?? bandHit(event)?.marker.id, input.extend); },
});
defineCommand({
  name: 'marker.view', label: 'View Marker', effect: 'view', poll: shown, describe: 'Select a marker, move the playhead to it and frame the time editors on it (a range with a margin either side)',
  input: z.object({ id: z.string() }),
  run: (_, { id }) => {
    const m = markerById(id); if (!m) throw new CommandError('no such marker in the Clip shown');
    const end = m.end ?? m.at, pad = Math.max(0.25, (end - m.at) / 2);
    pickMarker(id, false); frameTimes(Math.max(0, m.at - pad), end + pad);
    return run('clip.change_frame', { time: m.at });
  },
});
defineCommand({
  name: 'marker.move', label: 'Move Marker', effect: 'view', poll: shown,
  describe: 'Move the selected markers in time with the pointer: typed seconds, Ctrl snaps to markers and frames, Esc puts them back. A drag on a range end moves that end',
  input: z.object({}),
  invoke: (_, __, event) => {
    const hit = event?.type === 'LEFTMOUSE' ? bandHit(event) : null;
    if (hit && !markerEdit.selected.includes(hit.marker.id)) pickMarker(hit.marker.id);
    const ids = selectedMarkers(); if (!ids.length) return false;
    const ends = hit && ids.length === 1 ? hit.ends : 'both', first = markerById(ids[0]), origin = ends === 'end' ? first.end : first.at, from = pressedAt(origin, event);
    const preview = (t) => { markerEdit.moving = { ids, by: t - origin, ends }; };
    preview(from);
    dragTime({ value: from, label: 'Time', snap: snapped, held: event?.type === 'LEFTMOUSE' ? 'LEFTMOUSE' : undefined, change: preview,
      done: (t) => { markerEdit.moving = null; if (t !== origin) attempt('clip.markers_move', { path: clipEditor.path, ids, by: t - origin, ends }); },
      cancel: () => { markerEdit.moving = null; } });
  },
  run: () => { throw new CommandError('drag markers in the marker band, or run clip.markers_move'); },
});
defineCommand({
  name: 'marker.delete', label: 'Delete Markers', effect: 'view', poll: () => shown() && selectedMarkers().length > 0, describe: 'Delete the selected markers',
  input: z.object({}),
  run: async () => { await run('clip.markers_remove', { path: clipEditor.path, ids: selectedMarkers() }); clearMarkers(); },
});
defineCommand({
  name: 'marker.rename', label: 'Rename Marker', effect: 'view', poll: () => shown() && !!markerById(markerEdit.active || selectedMarkers()[0]), describe: 'Rename the active marker',
  input: z.object({}),
  invoke: (_, __, event) => { const m = markerById(markerEdit.active || selectedMarkers()[0]); openProps('clip.marker_rename', { path: clipEditor.path, id: m.id, name: m.name }, event); },
  run: () => {},
});
defineCommand({
  name: 'marker.jump', label: 'Jump to Marker', effect: 'view', poll: shown, describe: 'Move the playhead to the next or previous marker',
  input: z.object({ next: z.boolean().default(true) }),
  run: (_, { next }) => {
    const times = snapTimes().filter((t) => (next ? t > clipEditor.time + 1e-4 : t < clipEditor.time - 1e-4)).sort((a, b) => a - b);
    const to = next ? times[0] : times.at(-1); if (to !== undefined) return run('clip.change_frame', { time: to });
  },
});

// everywhere in the Clip editor and the Graph Editor (markers and the time selection: span.js)
defineCommand({
  name: 'marker.lines_toggle', label: 'Show Marker Lines', effect: 'view', describe: "Draw every marker's line up through the rows, not only the selected and hovered markers'",
  input: z.object({}), run: () => { markerEdit.lines = !markerEdit.lines; },
});
defineKeymap('Clip Time', [['M', 'marker.add'], ['shift M', 'marker.add', { range: true }], ['ctrl M', 'marker.rename'], ['ESC', 'clip.span_clear'], ['shift W', 'clip.warped_toggle']]);
// over the marker band
defineKeymap('Markers', [
  ['LEFTMOUSE click', 'marker.select'], ['shift LEFTMOUSE click', 'marker.select', { extend: true }], ['LEFTMOUSE drag', 'marker.move'],
  ['G', 'marker.move'], ['X', 'marker.delete'], ['DEL', 'marker.delete'], ['F2', 'marker.rename'], ['ctrl M', 'marker.rename'], ['M', 'marker.add'], ['shift M', 'marker.add', { range: true }],
  ['RIGHTMOUSE', 'wm.call_menu', { name: 'CLIP_MT_marker_context' }],
]);
// the Marker menu, as Blender's
defineMenu({ id: 'CLIP_MT_marker', label: 'Marker', items: () => [
  'marker.add', { command: 'marker.add', input: { range: true }, label: 'Add Range' }, 'marker.rename', 'marker.delete', '-',
  { command: 'marker.jump', input: { next: true }, label: 'Jump to Next Marker' }, { command: 'marker.jump', input: { next: false }, label: 'Jump to Previous Marker' }, '-',
  { command: 'clip.markers_label', input: { path: clipEditor.path || undefined } },
] });
// the band's context menu: the node a range under the pointer (or selected) applies, on or muted, then the markers' own
const pointed = () => markerById(markerEdit.hover) ?? markerById(markerEdit.selected.at(-1));
function constraintItems() {
  const m = pointed(), node = m && constraintOf(m.id); if (!node) return [];
  return [{ label: `Constraint: ${node.name}`, checked: node.enabled !== false, describe: 'The node applied during this range: on, or muted', run: () => run('clip.constraint_mute', { path: clipEditor.path, marker: m.id, muted: node.enabled !== false }) }, '-'];
}
defineMenu({ id: 'CLIP_MT_marker_context', label: 'Marker', items: () => [...constraintItems(), 'marker.rename', 'marker.delete', '-', { command: 'marker.add', input: { range: true }, label: 'Add Range' }] });
definePanel({ id: 'CLIP_PT_markers', editor: 'clip', region: 'sidebar', category: 'Markers', label: 'Markers', component: MarkersPanel });


// (for scripts: where a time is on the Clip editor's axis, and the markers placed in the Clip shown)
globalThis.aya = { ...globalThis.aya, markers: { pxAt, placed: () => placedMarkers.value, edit: markerEdit } };
