// The Graph Editor on a Clip, as Blender's (ClipGraph.vue draws it): the channels of the Clip editor's Clip of one kind,
// listed by bone and overlaid on one value axis, Normalize scaling each to -1..1; with Only Show Selected in pose mode,
// those of the bones selected there. Keys and their handles are selected by click, box, circle and lasso and by the
// Select menu's relations, moved and scaled with G and S as Blender's transform does (X keeps the time, Y the value,
// typed numbers, Ctrl snaps to frames), Proportional and Temporal Editing reaching the keys near them as they reach
// joints in the 3D Viewport; inserted, deleted, duplicated, copied and pasted, their interpolation and handles set.
// A change is drafted (library.js draft) while it is made, so the Character and its ghosts follow it, and kept as one
// undoable clip.curves_set.
import { computed, reactive, shallowRef, watch } from 'vue';
import { run, state } from '@/aya.js';
import { addModal, pointer } from '@/ui/input/events.js';
import { typedChar } from '@/ui/input/drag.js';
import { clipAt, draft } from './library.js';
import { clipEditor, dragTime, pressedAt } from './editor.js';
import { editsOf, formatOf } from './formats.js';
import { handled } from './fcurve.js';
import { kindShown } from './curves.js';
import { poseMode, pick } from './pose-mode.js';
import { channelReach, settingsOf, showReach } from './proportional.js';
import { fall, grown, resized, toolSettings } from './tool-settings.js';
import { characterFrame } from '@/playground/character.js';
import { clipSkeleton } from './clip-view.js';
import { markerNear, snapped } from './markers.ui.js';

// selected: keys and handles by id (`${channel}@${frame}`, a handle's with < or >); active: the last one picked;
// channels: the channels selected; hidden: those hidden; normalize: each curve scaled to -1..1; onlySelected: only the
// channels of the bones selected in pose mode; view: the value axis's middle and px a unit; sidebar: the F-Curve panel
export const graphEdit = reactive({ selected: [], active: '', channels: [], hidden: [], normalize: true, onlySelected: true, view: { y: 0, zoom: 80 }, sidebar: false });

// ---- what shows: the stored data (no draft) and as drafted, its channels with their keys, by bone
const bare = computed(() => { const d = clipEditor.path && kindShown.value && clipAt(state.value, clipEditor.path, true)?.data?.[kindShown.value]; return d && formatOf(d) ? d : null; });
const drafted = computed(() => { const d = clipEditor.path && kindShown.value && clipAt(state.value, clipEditor.path)?.data?.[kindShown.value]; return d && formatOf(d) ? d : null; });
const partOf = (id) => /^(.+)\[(\d+)\]$/.exec(String(id))?.slice(1) ?? [null, null];
const AXES = { 4: ['W', 'X', 'Y', 'Z'], 3: ['X', 'Y', 'Z'] };
// (a channel's colour as Blender's: X red, Y green, Z blue by its index, W and others a series colour)
const colourOf = (part, index, size) => (part == null ? `--series-${(index % 7) + 1}` : ({ X: '--axis-x', Y: '--axis-y', Z: '--axis-z' })[AXES[size]?.[index]] ?? '--muted-foreground');
export const frameOf = (data, t) => Math.round(t * data.fps);
export const keyId = (id, f, side = '') => `${id}@${f}${side}`;
export const parseKey = (k) => { const [, id, f, side] = /^(.+)@(\d+)([<>]?)$/.exec(k); return { id: /^\d+$/.test(id) ? +id : id, f: +f, side }; };

// every channel of the kind shown: { id, part, index, label, colour, curve, keys (each with its frame f), lo, hi }
export const channels = computed(() => {
  const data = drafted.value; if (!data) return [];
  const format = formatOf(data), kind = kindShown.value, sizes = new Map();
  for (const c of format.channels(data, kind)) { const [part] = partOf(c.id); if (part) sizes.set(part, (sizes.get(part) ?? 0) + 1); }
  return format.channels(data, kind).map((c) => {
    const [part, index] = partOf(c.id), keys = handled(format.keysOf(data, c.id, kind)).map((k) => ({ ...k, f: frameOf(data, k.t) }));
    const values = [...c.curve, ...keys.map((k) => k.v)], lo = Math.min(...values), hi = Math.max(...values);
    return { id: c.id, part, index: +(index ?? c.id), label: c.label, colour: colourOf(part, +(index ?? c.id), sizes.get(part)), curve: c.curve, keys, lo, hi };
  });
});
// the channels shown: with Only Show Selected in pose mode, those of the selected bones (the root's with the hips); not hidden
export const shownChannels = computed(() => channels.value.filter((c) => !graphEdit.hidden.includes(c.id)
  && (!graphEdit.onlySelected || !poseMode.on || c.part == null || poseMode.selected.includes(c.part === 'root' ? 'Hips' : c.part))));
// the channels by bone, in order: [{ part, channels }]
export const groups = computed(() => Object.entries(Object.groupBy(shownChannels.value, (c) => c.part ?? 'Components')).map(([part, list]) => ({ part, channels: list })));
export const fpsShown = () => drafted.value?.fps ?? 30;

// ---- the value axis: a channel's value to a shown one (normalised or not) and back; a curve that barely moves keeps
// a least range, so its noise stays flat
const LEAST = 0.02, rangeOf = (c) => Math.max(LEAST, c.hi - c.lo);
export const shownValue = (c, v) => (graphEdit.normalize ? (2 * (v - (c.lo + c.hi) / 2)) / rangeOf(c) : v);
export const valueOf = (c, n) => (graphEdit.normalize ? (n * rangeOf(c)) / 2 + (c.lo + c.hi) / 2 : n);

// ---- selection
const shownKeys = () => shownChannels.value.flatMap((c) => c.keys.map((k) => ({ c, k, id: keyId(c.id, k.f) })));
export const isSelected = (id) => graphEdit.selected.includes(id);
export function selectKeys(ids, active = graphEdit.active) {
  graphEdit.selected = [...new Set(ids)];
  graphEdit.active = graphEdit.selected.includes(active) ? active : graphEdit.selected.at(-1) ?? '';
}
// a key, handle or curve picked: alone, or with extend added and taken away when it was the active one
export function pickKey(id, extend = false) {
  if (!extend) return selectKeys(id ? [id] : [], id);
  if (!id) return;
  const on = isSelected(id), active = graphEdit.active === id;
  selectKeys(on && active ? graphEdit.selected.filter((k) => k !== id) : [...graphEdit.selected, id], on && active ? '' : id);
}
const ACTIONS = {
  select: () => shownKeys().map((k) => k.id),
  deselect: () => [],
  invert: () => shownKeys().map((k) => k.id).filter((id) => !isSelected(id)),
  toggle: () => (graphEdit.selected.length ? [] : shownKeys().map((k) => k.id)),
};
export const selectAll = (action) => selectKeys(ACTIONS[action]());
const keysSelected = () => graphEdit.selected.map(parseKey).filter((k) => !k.side);
// keys related to the selection, as Blender's Select menu: the neighbours of each (More) or those with both selected
// (Less), the whole curve (Linked), the frames of those selected on every curve (Columns), before or after the playhead
export const RELATIONS = {
  more: () => shownChannels.value.flatMap((c) => c.keys.filter((k, i) => [i - 1, i, i + 1].some((j) => c.keys[j] && isSelected(keyId(c.id, c.keys[j].f)))).map((k) => keyId(c.id, k.f))),
  less: () => shownChannels.value.flatMap((c) => c.keys.filter((k, i) => [i - 1, i, i + 1].every((j) => !c.keys[j] || isSelected(keyId(c.id, c.keys[j].f)))).map((k) => keyId(c.id, k.f))),
  linked: () => shownChannels.value.filter((c) => c.keys.some((k) => isSelected(keyId(c.id, k.f)))).flatMap((c) => c.keys.map((k) => keyId(c.id, k.f))),
  columns: () => { const fs = new Set(keysSelected().map((k) => k.f)); return shownKeys().filter(({ k }) => fs.has(k.f)).map((k) => k.id); },
  left: () => shownKeys().filter(({ k }) => k.t <= clipEditor.time + 1e-6).map((k) => k.id),
  right: () => shownKeys().filter(({ k }) => k.t >= clipEditor.time - 1e-6).map((k) => k.id),
};
export const selectRelated = (relation, extend = false) => selectKeys([...(extend ? graphEdit.selected : []), ...RELATIONS[relation]()]);
// a channel picked in the list: it and its bone, as Blender selects the bone of an F-curve picked
export function pickChannel(id, extend = false) {
  graphEdit.channels = extend ? (graphEdit.channels.includes(id) ? graphEdit.channels.filter((c) => c !== id) : [...graphEdit.channels, id]) : [id];
  const [part] = partOf(id); if (part && poseMode.on) pick(part === 'root' ? 'Hips' : part, extend);
}

// ---- changes: each channel's keys as they become, kept in the Clip's format, drafted while they are made
const skeleton = () => characterFrame()?.skeleton ?? clipSkeleton.value;
function written(keysBy) {
  const data = bare.value, format = formatOf(data), kind = kindShown.value;
  return Object.entries(keysBy).reduce((d, [id, keys]) => format.withKeys(d, /^\d+$/.test(id) ? +id : id, keys.map(({ f, edited, was, ...k }) => k), kind), data);
}
const show = (keysBy) => { draft.value = { path: clipEditor.path, kind: kindShown.value, edits: editsOf(written(keysBy)) }; };
export async function keep(keysBy) {
  const edits = editsOf(written(keysBy));
  try { await run('clip.curves_set', { path: clipEditor.path, kind: kindShown.value, edits }); } finally { draft.value = null; }
}
// (a channel's keys as kept: a keys body's handles left to Blender's auto stay so until one is moved)
const keptKeys = (data, id) => (formatOf(data).id === 'keys' ? data.fcurves.find((c) => `${c.part}[${c.index}]` === id)?.keys ?? [] : formatOf(data).keysOf(data, id, kindShown.value));
const keysNow = (id) => keptKeys(bare.value, id).map((k) => ({ ...k, f: frameOf(bare.value, k.t) }));
const byTime = (keys) => [...keys].sort((a, b) => a.t - b.t);

// the selected keys deleted, as X does
export function deleteKeys() {
  const by = Object.groupBy(keysSelected(), (k) => k.id), out = {};
  for (const [id, ks] of Object.entries(by)) { const fs = new Set(ks.map((k) => k.f)), c = channels.value.find((x) => String(x.id) === id); out[c.id] = keysNow(c.id).filter((k) => !fs.has(k.f)); }
  selectKeys([]);
  return keep(out);
}
// a key on each channel shown (the selected ones when any) at the playhead, the curve kept, as I does
export function insertKeys() {
  const data = bare.value, kind = kindShown.value, format = formatOf(data), t = Math.round(clipEditor.time * data.fps) / data.fps;
  const ids = (graphEdit.channels.length ? graphEdit.channels : shownChannels.value.map((c) => c.id));
  const out = Object.fromEntries(ids.map((id) => [id, handled(format.keysOf(format.keyed(data, id, t, {}, kind), id, kind))]));
  selectKeys(ids.map((id) => keyId(id, frameOf(data, t))));
  return keep(out);
}
// a key on the active channel at a time and shown value, as Ctrl right click does
export function insertAt(id, t, v) {
  const data = bare.value, kind = kindShown.value, format = formatOf(data);
  const keys = handled(format.keysOf(format.keyed(data, id, t, { v }, kind), id, kind));
  selectKeys([keyId(id, frameOf(data, t))]);
  return keep({ [id]: keys });
}
// each selected key's interpolation to the next key (a keys body's) or its handles' type
export function setInterpolation(interp) {
  const by = Object.groupBy(keysSelected(), (k) => k.id), out = {};
  for (const [id, ks] of Object.entries(by)) { const fs = new Set(ks.map((k) => k.f)), c = channels.value.find((x) => String(x.id) === id); out[c.id] = keysNow(c.id).map((k) => (fs.has(k.f) ? { ...k, interp } : k)); }
  return keep(out);
}
// handles as Blender's types: Auto Clamped (left to the neighbours), Vector (straight at them), Aligned (in line),
// Free (each its own); kept with the key so a drag keeps them so
export function setHandles(type) {
  const by = Object.groupBy(keysSelected(), (k) => k.id), out = {};
  for (const [id, ks] of Object.entries(by)) {
    const fs = new Set(ks.map((k) => k.f)), c = channels.value.find((x) => String(x.id) === id), keys = keysNow(c.id);
    out[c.id] = keys.map((k, i) => {
      if (!fs.has(k.f)) return k;
      const { l, r, handles, ...rest } = k;
      if (type === 'auto_clamped') return rest;
      if (type === 'vector') { const a = keys[i - 1], b = keys[i + 1]; return { ...rest, handles: type, l: a ? [(a.t - k.t) / 3, (a.v - k.v) / 3] : [0, 0], r: b ? [(b.t - k.t) / 3, (b.v - k.v) / 3] : [0, 0] }; }
      return { ...rest, handles: type, l, r };
    });
  }
  return keep(out);
}
// the active key changed as the sidebar sets it: its frame, value, a handle's end, or interpolation
export function setActiveKey({ f, v, l, r, interp }) {
  const p = parseKey(graphEdit.active), c = channels.value.find((x) => String(x.id) === String(p.id)), fps = bare.value.fps;
  const keys = keysNow(c.id).map((k) => (k.f !== p.f ? k : { ...k, ...(f != null && { t: f / fps, f }), ...(v != null && { v }), ...(l && { l, handles: k.handles ?? 'aligned' }), ...(r && { r, handles: k.handles ?? 'aligned' }), ...(interp && { interp }) }));
  if (f != null) graphEdit.active = keyId(c.id, f);
  return keep({ [c.id]: byTime(keys) });
}
// copied keys, by channel, their frames from the first: pasted at the playhead on the same channels
let clipboard = null;
export function copyKeys() {
  const ks = keysSelected(); if (!ks.length) return 0;
  const first = Math.min(...ks.map((k) => k.f));
  clipboard = Object.groupBy(ks.map((k) => ({ ...keysNow(channels.value.find((c) => String(c.id) === String(k.id)).id).find((x) => x.f === k.f), id: k.id, df: k.f - first })), (k) => k.id);
  return ks.length;
}
export function pasteKeys() {
  if (!clipboard) return 0;
  const fps = bare.value.fps, at = Math.round(clipEditor.time * fps), out = {}, picked = [];
  for (const [id, ks] of Object.entries(clipboard)) {
    const c = channels.value.find((x) => String(x.id) === id); if (!c) continue;
    const fs = new Set(ks.map((k) => at + k.df));
    out[c.id] = byTime([...keysNow(c.id).filter((k) => !fs.has(k.f)), ...ks.map(({ id: _, df, ...k }) => ({ ...k, t: (at + df) / fps, f: at + df }))]);
    picked.push(...[...fs].map((f) => keyId(c.id, f)));
  }
  selectKeys(picked);
  return keep(out);
}

// ---- G and S, as Blender's transform on keys: the pointer drives it (Shift finer), X keeps the time and Y the value,
// a typed number gives it (frames for a move in time, else the value or factor), Ctrl snaps the time to a marker or to
// frames, the wheel sizes Proportional Editing and Alt wheel Temporal Editing. Unselected keys the brush reaches follow
// by their weight. A click, the press's release or Enter keeps it; Esc or the right button puts it back.
// place: { pxAt, timeAtPx, yAt, valueAt } of the canvas (value in shown units)
export function transformKeys(mode, place, { held = false, duplicate = false } = {}) {
  const data = bare.value; if (!data || !graphEdit.selected.length) return false;
  const fps = data.fps, sel = graphEdit.selected.map(parseKey), touched = [...new Set(sel.map((k) => String(k.id)))];
  const startBy = Object.fromEntries(channels.value.filter((c) => touched.includes(String(c.id)) || toolSettings.proportional || toolSettings.temporal).map((c) => [c.id, keysNow(c.id)]));
  const of = (id) => channels.value.find((c) => String(c.id) === String(id));
  // (duplicates: the selected keys copied in place, moved instead of the originals)
  const isSel = (id, f, side = '') => graphEdit.selected.includes(keyId(id, f, side));
  // (the pivot of a scale: the selected keys' middle in time and shown value)
  const pts = sel.filter((k) => !k.side).map((k) => { const c = of(k.id), key = startBy[c.id]?.find((x) => x.f === k.f); return key && [key.t, shownValue(c, key.v)]; }).filter(Boolean);
  const pivot = pts.length ? [0, 1].map((e) => pts.reduce((a, p) => a + p[e], 0) / pts.length) : [clipEditor.time, 0];
  const start = [pointer.x, pointer.y], from = place.toLocal(start);
  let axis = null, typed = null, moved = [0, 0], last = [...start];
  const text = shallowRef('');
  const reach = () => {
    const sk = skeleton(), w = new Map();
    for (const k of sel.filter((s) => !s.side)) {
      const c = of(k.id), t = k.f / fps;
      for (const r of channelReach(data, sk, c.id, t, settingsOf())) for (const key of startBy[r.id] ?? []) { const id = keyId(r.id, key.f); w.set(id, Math.max(w.get(id) ?? 0, r.w(key.t))); }
    }
    return w;
  };
  let weights = reach();
  const number = () => (typed === null || typed === '-' || typed === '' ? null : +typed);
  // (Ctrl snaps the active key, else the first, to a marker end near it, else the move to frames)
  const anchor = parseKey(graphEdit.active || graphEdit.selected[0]).f / fps;
  let onMarker = false;
  function result(ctrl) {
    onMarker = false;
    const here = [start[0] + moved[0], start[1] + moved[1]], to = place.toLocal(here);
    let dt = to.t - from.t, dn = to.v - from.v, factor = 1;
    if (mode === 'grab') {
      if (number() !== null) { if (axis === 'Y') dn = number(); else { dt = number() / fps; if (!axis) dn = 0; } }
      if (axis === 'X') dn = 0; if (axis === 'Y') dt = 0;
      if (ctrl) { const near = markerNear(anchor + dt); dt = near === null ? Math.round(dt * fps) / fps : near - anchor; onMarker = near !== null; }
      text.value = `${axis !== 'Y' ? `${(dt * fps).toFixed(2)} frames` : ''}${axis ? '' : ', '}${axis !== 'X' ? `${dn.toFixed(3)}` : ''}`;
    } else {
      const p = place.toScreen(pivot), d0 = Math.hypot(start[0] - p[0], start[1] - p[1]) || 1;
      factor = number() ?? Math.hypot(here[0] - p[0], here[1] - p[1]) / d0;
      text.value = `${factor.toFixed(3)}${axis ? ` along ${axis === 'X' ? 'time' : 'value'}` : ''}`;
    }
    const out = {};
    for (const [id, keys] of Object.entries(startBy)) {
      const c = of(id), shaped = handled(keys), moves = keys.map((k, i) => {
        const own = isSel(c.id, k.f), w = own ? 1 : weights.get(keyId(c.id, k.f)) ?? 0, sides = ['<', '>'].filter((s) => isSel(c.id, k.f, s));
        if (!w && !sides.length) return k;
        const n = shownValue(c, k.v);
        let t = k.t, v = k.v;
        if (w && mode === 'grab') { t += dt * w; v = valueOf(c, n + dn * w); if (ctrl && own && !onMarker) t = Math.round(t * fps) / fps; }
        if (w && mode === 'scale') { if (axis !== 'Y') t = pivot[0] + (t - pivot[0]) * (1 + (factor - 1) * w); if (axis !== 'X') v = valueOf(c, pivot[1] + (n - pivot[1]) * (1 + (factor - 1) * w)); }
        const key = { ...k, t, v, f: Math.round(t * fps), was: k.f };
        // (a handle alone: its end moved, the other turned to stay in line unless Free)
        for (const side of w ? [] : sides) {
          const s = shaped[i], [h, o] = side === '<' ? ['l', 'r'] : ['r', 'l'], end = [k.t + s[h][0], shownValue(c, k.v + s[h][1])];
          const moved2 = mode === 'grab' ? [end[0] + dt, end[1] + dn] : [k.t + (end[0] - k.t) * factor, n + (end[1] - n) * factor];
          key[h] = [side === '<' ? Math.min(0, moved2[0] - k.t) : Math.max(0, moved2[0] - k.t), valueOf(c, moved2[1]) - k.v];
          if (k.handles !== 'free') { const len = Math.hypot(s[o][0] * fps, s[o][1]), dir = Math.hypot(key[h][0] * fps, key[h][1]) || 1; key[o] = [(-key[h][0] * len) / dir, (-key[h][1] * len) / dir]; }
          key.handles = k.handles === 'free' ? 'free' : 'aligned';
        }
        return key;
      });
      out[c.id] = byTime(duplicate ? [...keys.filter((k) => !isSel(c.id, k.f)), ...moves] : moves);
    }
    return out;
  }
  let now = null;
  // (the span the edit reaches in time, on the ruler in the weight colours)
  const times = sel.filter((k) => !k.side).map((k) => k.f / fps), size = toolSettings.temporal ? toolSettings.temporalSize : 0.5 / fps;
  const reachShown = () => showReach(clipEditor.path, [Math.min(...times) - size, Math.max(...times) + size], (x) => Math.max(0, ...times.map((t) => (toolSettings.temporal ? fall(toolSettings.temporalFalloff, Math.abs(x - t) / size) : +(Math.abs(x - t) < size)))));
  const update = (ctrl) => { now = result(ctrl); show(now); if (times.length) reachShown(); if (typed !== null) text.value = `[${typed}|]`; };
  const original = [...graphEdit.selected];
  let done = false;
  const finish = (ok) => {
    done = true; stop(); showReach();
    if (!ok) { draft.value = null; return; }
    // (the selection follows the keys moved)
    selectKeys(original.map((k) => { const p = parseKey(k), key = now?.[of(p.id).id]?.find((x) => x.was === p.f); return key ? keyId(p.id, key.f, p.side) : k; }));
    if (now) keep(now); else draft.value = null;
  };
  const stop = addModal({
    hints: () => [{ keys: '', label: `${mode === 'grab' ? 'Move' : 'Scale'} ${text.value}` }, { keys: held ? 'Release' : 'Click', label: 'Confirm' }, { keys: 'Esc', label: 'Cancel' },
      { keys: 'X', label: 'Time' }, { keys: 'Y', label: 'Value' }, { keys: 'Ctrl', label: 'Snap' },
      ...(toolSettings.proportional || toolSettings.temporal ? [{ keys: 'Wheel', label: toolSettings.temporal ? `Time Size ${toolSettings.temporalSize.toFixed(2)} s` : `Proportional Size ${toolSettings.proportionalSize.toFixed(2)} m` }] : [])],
    handle(e) {
      if (done) return true;
      if (e.type === 'MOUSEMOVE') { const k = e.shift ? 0.1 : 1; moved = [moved[0] + k * (pointer.x - last[0]), moved[1] + k * (pointer.y - last[1])]; last = [pointer.x, pointer.y]; update(e.ctrl); return true; }
      const press = e.value === 'PRESS', c = press && typedChar(e.type);
      if ((held && e.type === 'LEFTMOUSE' && e.value === 'RELEASE') || (!held && press && e.type === 'LEFTMOUSE') || (press && ['RET', 'NUMPAD_ENTER'].includes(e.type))) finish(true);
      else if (press && (e.type === 'ESC' || e.type === 'RIGHTMOUSE')) finish(false);
      else if (press && (e.type === 'X' || e.type === 'Y')) axis = axis === e.type ? null : e.type;
      else if (c) typed = (typed ?? '') + c;
      else if (press && ['MINUS', 'NUMPAD_MINUS'].includes(e.type)) typed = typed?.startsWith('-') ? typed.slice(1) : `-${typed ?? ''}`;
      else if (press && e.type === 'BACK_SPACE' && typed !== null) typed = typed.length > 1 ? typed.slice(0, -1) : null;
      else if (press && /^WHEEL(UP|DOWN)MOUSE$|^PAGE_(UP|DOWN)$/.test(e.type)) {
        const size = toolSettings.temporal ? 'temporalSize' : toolSettings.proportional ? 'proportionalSize' : null;
        if (size) { toolSettings[size] = resized(size, grown(e.type === 'WHEELDOWNMOUSE' || e.type === 'PAGE_UP')); weights = reach(); }
      } else if (!press) return true;
      if (!done) update(e.ctrl);
      return true;
    },
  });
  update(false);
  return true;
}

// ---- the box of the selected keys, as Unity's box handles and Unreal's Retime: its ends drag to scale the keys in it in
// time about the other end (typed seconds, Ctrl snaps to markers and frames), R ripples the keys beyond the end dragged
// (stretching: the end being dragged and where it is, { side, t })
const stretching = shallowRef(null);
export const keyBox = computed(() => {
  const keys = graphEdit.selected.map(parseKey).filter((k) => !k.side);
  if (keys.length < 2) return null;
  const fps = fpsShown(), ts = keys.map((k) => k.f / fps), from = Math.min(...ts), to = Math.max(...ts);
  return to - from > 1e-6 ? { from, to, keys, ...(stretching.value && { [stretching.value.side]: stretching.value.t }) } : null;
});
export function stretchKeys(side, event) {
  const box = keyBox.value, data = bare.value; if (!box || !data || !side) return false;
  const fps = data.fps, edge = box[side], pivot = side === 'from' ? box.to : box.from, beyond = (t) => (side === 'to' ? t > box.to + 1e-6 : t < box.from - 1e-6);
  const startBy = Object.fromEntries(channels.value.map((c) => [c.id, keysNow(c.id)])), toggles = { R: { label: 'Ripple', on: false } };
  const isSel = (id, f) => graphEdit.selected.includes(keyId(id, f));
  const result = (t) => {
    const k = Math.max(1e-3, (t - pivot) / (edge - pivot)), by = t - edge, out = {};
    for (const [id, keys] of Object.entries(startBy)) {
      const moved = keys.map((key) => {
        const own = isSel(id, key.f), at = own ? pivot + (key.t - pivot) * k : toggles.R.on && beyond(key.t) ? key.t + by : key.t;
        if (at === key.t) return key;
        const scale = (h) => (h && own ? [h[0] * k, h[1]] : h);
        return { ...key, t: at, f: Math.round(at * fps), was: key.f, ...(key.l && { l: scale(key.l) }), ...(key.r && { r: scale(key.r) }) };
      });
      if (moved.some((key, i) => key !== keys[i])) out[id] = byTime(moved);
    }
    return out;
  };
  let now = {};
  dragTime({ value: pressedAt(edge, event), label: side === 'from' ? 'Start' : 'End', snap: snapped, held: event?.type === 'LEFTMOUSE' ? 'LEFTMOUSE' : undefined,
    toggles,
    change: (t) => { now = result(t); show(now); stretching.value = { side, t }; },
    done: () => {
      stretching.value = null;
      selectKeys(graphEdit.selected.map((id) => { const p = parseKey(id), key = now[p.id]?.find((x) => x.was === p.f); return key ? keyId(p.id, key.f, p.side) : id; }));
      if (Object.keys(now).length) keep(now); else draft.value = null;
    },
    cancel: () => { stretching.value = null; draft.value = null; } });
  return true;
}

// (a Clip or kind shown anew keeps no selection of the last)
watch(() => [clipEditor.path, kindShown.value], () => { selectKeys([]); graphEdit.channels = []; graphEdit.hidden = []; });
