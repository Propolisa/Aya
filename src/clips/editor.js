// The Clip editor's state and rows. It shows one Clip (by data path: a Clip, or a strip's own copy of one, entered as
// a group is), a row per track with its strips, and under a strip unfolded its Clip's rows in place, indented and in
// this Clip's time; folding is a view only. Each strip says what its Clip is made of (shapeOf): basic or composite,
// the keys it follows, baked.
import { computed, nextTick, reactive, watch } from 'vue';
import { state } from '@/aya.js';
import { defineView2D } from '@/ui/input/index.js';
import { modals, pointer } from '@/ui/input/events.js';
import { frame } from '@/ui/input/view2d.commands.js';
import { clipAt, resolver, valueAt } from './library.js';
import { parsePath } from '@/core/paths.js';
import { clipLength, contentLength, dataLength, shapeOf, sourceOf, spanOf, stripEnd } from './graph.js';
import { chosen } from './clips.commands.js';
import { preview } from './preview.js';
import { libraryPreview } from '@/motions/assets.js';
import { picked } from '@/motions/selection.js';
import { boundTo } from '../motion/interface.js';
import { formatOf, withEdits } from './formats.js';
import { markersIn, playedBy, throughStrip } from './markers.js';
import { timeWarpOf, playedTime } from './time-warp.js';
import { dragValue } from '@/ui/input/drag.js';

// path: the Clip shown; trail: the paths entered on the way to it; open: the strip paths unfolded; selected: a strip's path
// (moving: a strip being dragged, { path, start }, shown where it would go; reshaped: the Clip's parts as a drag of a
// strip's or a time selection's end would leave them, { path, clip }; span: the time selection, { from, to } in the
// Clip's time; warped: Warped Time, the time editors showing the Clip where it plays; shown: how many Clip editors are
// on screen;
// base, facing: what the Character plays the Clip over, and how: preview.js; inputs: the values the Preview gives a Clip's
// inputs, by its path (view state, never the Clip's);
// influence: whether the Clip shown plays on the Character; recording: { start, status } while it records; draft: a kind's edits being dragged in its format's own form (formats.js), { kind, edits }, played
// and drawn as they would be until written; painting: its influence's weights as a brush stroke paints them, played until written)
// character: the Clip plays on the Character in the 3D Viewport, over its motion and on the stage's clock, rather than in
// a 3D Viewport that shows a Clip (clip-view.js)
export const clipEditor = reactive({ warped: false, reshaped: null, span: null, character: false, path: '', trail: [], open: {}, selected: '', time: 0, playing: false, moving: null, draft: null, painting: null, shown: 0, base: '', facing: 'character', corrections: true, recording: null, status: '', pace: 1, influence: true, root: 'origin', inputs: {} });
Object.assign(chosen, { strip: () => clipEditor.selected, clip: () => clipEditor.path, open: (path) => Object.assign(clipEditor, { path, trail: [], selected: '' }) });
export const clipView = defineView2D('clip-time', { axis: 'x', zoom: 80, zoomRange: [2, 2000], bounds: () => ({ x0: 0, x1: Math.max(1, shownAt(shown.value?.length ?? 1)), y0: 0, y1: 1 }) });
// The time editors' axis. What they edit (keys, strips, markers, the playhead) is in the shown Clip's content time; with
// Warped Time on they lay it where it plays, through its Time Warp (its time shown: shownAt; back: contentAt), and the
// ruler counts played seconds
export const shownWarp = computed(() => timeWarpOf(shownClip.value));
const warpShown = () => (clipEditor.warped ? shownWarp.value : null);
export const shownAt = (t) => warpShown()?.played(t) ?? t;
export const contentAt = (T) => warpShown()?.content(T) ?? T;
export const rulerPx = (T) => T * clipView.zoom + clipView.x;
export const pxAt = (t) => rulerPx(shownAt(t));
export const timeAtPx = (x) => contentAt((x - clipView.x) / clipView.zoom);
// s the pointer moved since a drag's press, on the axis shown, so what it drags starts where the pointer is
export const sincePress = (event) => (event?.x === undefined ? 0 : (pointer.x - event.x) / clipView.zoom);
// where the pointer is now for a drag of time t pressed by `event`, in content time
export const pressedAt = (t, event) => contentAt(shownAt(t) + sincePress(event));
// a drag in time (drag.js dragValue) of a content time, made along the axis shown: its value, snap, change and done in
// content time
export const dragTime = ({ value, snap, change, done, ...rest }) => dragValue({ ...rest, value: shownAt(value), speed: 1 / clipView.zoom,
  ...(snap && { snap: (T) => shownAt(snap(contentAt(T))) }), change: change && ((T) => change(contentAt(T))), done: done && ((T) => done(contentAt(T))) });

// a path's short name: a Clip's name, or the name of the strip it is the copy of
export const clipNameAt = (path) => (path.match(/^clips\["([^"]+)"\]$/) ? valueAt(state.value, parsePath(path))?.name || path.slice(7, -2) : null) ?? (valueAt(state.value, parsePath(path.replace(/\.clip$/, '')))?.name || 'strip');
export const shownClip = computed(() => {
  const clip = clipEditor.path ? clipAt(state.value, clipEditor.path) : null, draft = clipEditor.draft, d = draft && clip?.data?.[draft.kind];
  const drafted = d && formatOf(d) ? { ...clip, data: { ...clip.data, [draft.kind]: withEdits(d, draft.edits) } } : clip;
  const reshaped = clipEditor.reshaped?.path === clipEditor.path ? { ...drafted, ...clipEditor.reshaped.clip } : drafted;
  return reshaped && clipEditor.painting ? { ...reshaped, influence: { ...reshaped.influence, weights: clipEditor.painting } } : reshaped;
});
const shown = computed(() => { const clip = shownClip.value; if (!clip) return null; const resolve = resolver(state.value); return { clip, length: contentLength(clip, resolve), played: clipLength(clip, resolve) }; });
// how long the shown Clip's content is, and how long it plays
export const shownLength = computed(() => shown.value?.length ?? 0);
export const playedLength = computed(() => shown.value?.played ?? 0);
// The time editors framed on the Clip's length when it opens, as Home frames them, and again when its length changes while
// the view is still as framed (a zoom or pan of the user's is kept, and a drag's preview never moves it). They share one
// time axis, so the narrowest fits it.
let framed = null;
// (the narrowest time editor showing the Clip, whose view the others share)
const timeCanvas = () => [...document.querySelectorAll('canvas[data-view2d="clip-time"]')].filter((c) => c.clientWidth).sort((a, b) => a.clientWidth - b.clientWidth)[0];
// the time editors framed on the content times [a, b]
export function frameTimes(a, b) { const el = timeCanvas(); if (el) frame({ el, view: clipView }, { x0: shownAt(a), x1: shownAt(b), y0: 0, y1: 1 }); }
function frameClip(opened) {
  const length = shownLength.value, el = timeCanvas();
  if (opened) framed = { x: clipView.x, zoom: clipView.zoom };
  if (!length || !el || modals.length || framed?.x !== clipView.x || framed?.zoom !== clipView.zoom) return;
  frameTimes(0, length);
  framed = { x: clipView.x, zoom: clipView.zoom };
}
if (globalThis.document) {
  watch(() => clipEditor.path, () => nextTick(() => frameClip(true)));
  watch(shownLength, () => nextTick(() => frameClip(false)));
}

// (a Clip viewport plays what was chosen last: the Library's pick, looping, or the Clip editor's Clip at its playhead; the
// other when that has nothing; the Character's own motion only when neither has. The Clip shown plays on the Character
// in the 3D Viewport too.)
const last = reactive({ from: 'editor' });
watch(() => libraryPreview.key, (key) => { if (key) last.from = 'library'; }, { flush: 'sync' });
// (its Clip opened, or its clock played, paused or sought: clip-view.js)
export const chooseEditor = () => { if (clipEditor.path) last.from = 'editor'; };
watch(() => clipEditor.path, chooseEditor, { flush: 'sync' });
watch(picked, (keys) => { if (!keys.size) libraryPreview.key = ''; });
const editorPlays = () => !!clipEditor.shown && !!clipEditor.path && shownLength.value > 0;
export const libraryPlays = () => !!libraryPreview.key && (last.from === 'library' || !editorPlays());
const library = libraryPlays;
// the key of the Clip a Clip viewport plays ('' none)
export const shownKey = () => (libraryPlays() && libraryPreview.key) || /^clips\["(.+)"\]$/.exec(clipEditor.path)?.[1] || '';
const libraryClip = computed(() => (libraryPreview.key ? resolver(state.value)(libraryPreview.key) : null));
preview.shown = () => (library() ? libraryClip.value : shownClip.value);
// (while it records, the Clip runs on past its end at the pace performed)
watch(() => (library() ? [`clips["${libraryPreview.key}"]`, '', 'character', clipEditor.root, clipEditor.corrections, 1, true, undefined]
  : [clipEditor.shown && clipEditor.influence ? clipEditor.path : '', clipEditor.base, clipEditor.facing, clipEditor.root, clipEditor.corrections, clipEditor.recording ? clipEditor.pace : 1, !clipEditor.recording, clipEditor.inputs[clipEditor.path]]),
([path, base, facing, root, corrections, speed, loop, values]) => Object.assign(preview, { clip: path, base, facing, root, corrections, speed, loop, inputs: boundTo(values) }), { flush: 'sync', immediate: true });
watch(() => clipEditor.character && !library(), (on) => { preview.character = on; }, { flush: 'sync', immediate: true });

// A row: { key, label, depth, path (a track's data path), muted, items, window ([from, to] it shows within), parent (the
// strip unfolded into it), folds (that strip, on its first row) }; an item:
// { path, start, end, label, shape, linked, mode, weight, muted, composite, open, markers (its Clip's, placed) } in the
// shown Clip's time
export const rows = computed(() => {
  const clip = shownClip.value; if (!clip) return [];
  const resolve = resolver(state.value), out = [];
  const walk = (c, path, depth, at, window, seen, parent) => {
    if (Object.keys(c.data).length) {
      const end = Math.max(...Object.entries(c.data).map(([kind, d]) => dataLength(kind, d)));
      out.push({ key: `${path}.data`, label: 'Data', depth, window, parent, items: [{ path: `${path}.data`, start: at(0), end: at(end), label: Object.keys(c.data).join(', '), shape: { kind: 'data' } }] });
    }
    c.tracks.forEach((track, i) => {
      const trackPath = `${path}.tracks[${i}]`, items = [];
      out.push({ key: trackPath, label: track.name || `Track ${i + 1}`, depth, path: trackPath, muted: track.mute, window, parent, items });
      track.strips.forEach((placed, j) => {
        const own = `${trackPath}.strips[${j}]`, s = clipEditor.moving?.path === own ? { ...placed, start: clipEditor.moving.start } : placed;
        const src = sourceOf(s, resolve, seen), length = clipLength(src.clip, resolve, src.seen), shape = shapeOf(src.clip);
        const item = { path: own, start: at(s.start), end: at(stripEnd(s, Math.max(length, src.missing ? 1 : 0))), label: s.name || (typeof s.clip === 'string' ? s.clip : 'Clip'), shape, missing: src.missing, linked: typeof s.clip === 'string' ? s.clip : '',
          mode: s.mode, weight: s.weight, muted: s.mute, repeat: s.repeat, length, composite: shape.kind === 'composite', open: !!clipEditor.open[own],
          markers: src.missing ? [] : markersIn(src.clip, resolve, src.seen).map(playedBy(src.clip)).flatMap((m) => throughStrip(s, length, m)).map((m) => ({ ...m, at: at(m.at), end: m.end === undefined ? undefined : at(m.end) })) };
        items.push(item);
        if (!item.open || src.missing) return;
        // (the strip's Clip in this Clip's time, its first pass, through its Time Warp)
        const inner = (t) => at(s.start + (playedTime(src.clip, t) - s.from) / s.speed), span = spanOf(s, length);
        walk(src.clip, typeof s.clip === 'string' ? `clips["${s.clip}"]` : `${own}.clip`, depth + 1, inner, [item.start, at(s.start + span / s.speed)], src.seen, own);
      });
    });
  };
  walk(clip, clipEditor.path, 0, (t) => t, null, [], '');
  // (what records grows from the playhead it started at, on the new track it will be)
  const rec = clipEditor.recording;
  if (rec) out.push({ key: 'recording', label: `Track ${clip.tracks.length + 1}`, depth: 0, window: null, parent: '', items: [{ path: '', start: rec.start, end: Math.max(rec.start + 0.05, clipEditor.time), label: rec.status, shape: { kind: 'data' }, recording: true }] });
  return out.map((r, k) => ({ ...r, folds: r.parent && out[k - 1]?.parent !== r.parent ? r.parent : '' }));
});

// the item at a time on a row
export const itemAt = (row, t) => row?.items.findLast((i) => i.start <= t && t < i.end) ?? null;
// a strip's description: what it is made of, what it follows, how it plays
export function describeItem(i) {
  if (i.recording) return `${i.label}: it becomes a strip on a new track when it stops`;
  if (i.shape.kind === 'data') return `Recorded data: ${i.label}`;
  if (i.missing) return `Plays nothing: ${i.missing}`;
  const made = i.shape.kind === 'composite' ? `Composite: ${i.shape.references.length ? `follows ${i.shape.references.join(', ')}` : 'its own strips'}` : `Basic: ${i.shape.kinds.join(', ') || 'no data'}`;
  return [made, i.linked ? `follows ${i.linked} by key` : 'its own copy', i.shape.baked && 'baked', i.mode === 'add' && 'adds', i.weight < 1 && `weight ${i.weight}`, i.repeat > 1 && `plays ${i.repeat} times`, i.muted && 'muted']
    .filter(Boolean).join(' · ');
}

// open a Clip (a data path), forgetting the way in; enter one within it, keeping the way back
export const openClip = (path) => Object.assign(clipEditor, { path, trail: [], selected: '', time: 0 });
export const enterClip = (path) => { clipEditor.trail.push(clipEditor.path); Object.assign(clipEditor, { path, selected: '', time: 0 }); };
export const leaveClip = (to = clipEditor.trail.length - 1) => { if (to < 0) return; clipEditor.path = clipEditor.trail[to]; clipEditor.trail.splice(to); clipEditor.selected = ''; };
