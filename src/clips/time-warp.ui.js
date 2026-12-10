// Time Warp in the time editors: Warped Time (Shift W, the header's clock, View > Warped Time) shows the Clip where it
// plays, and the Graph Editor's Time Warp lanes edit warps as small graphs of their own: the Clip's, always in content
// time, and each F-curve input of the active node (a Follow Arrow's Into and Out), as Blender's Graph Editor shows any
// animated property of the active object. A click picks a key in its lane, a drag or G moves it (X or Y locks), S scales
// the slowing, I inserts a key at the playhead, X deletes, T sets the interpolation; its menu applies or clears the warp.
// Each change is one undoable step, shown live.
import { computed, reactive } from 'vue';
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { run, state } from '@/aya.js';
import { getAt, parsePath } from '@/core/paths.js';
import { socketTypes } from '@/motion/interface.js';
import { layerKinds } from '@/motion/stages.js';
import { mainGraph } from '@/nodes/graph.js';
import { selection } from '@/nodes/state.js';
import { dragValue, pointer } from '@/ui/input/index.js';
import { defineKeymap, defineMenu } from '@/ui/registry.js';
import { INTERPOLATIONS } from './fcurve.js';
import { token } from '@/timeline/canvas.js';
import { clipEditor, clipView, pxAt, shownClip } from './editor.js';
import { snapped } from './markers.ui.js';
import { scaleAt } from './time-warp.js';
import { toolSettings } from './tool-settings.js';
import './time-warp.commands.js';

// lane: the lane edited, by id; selected: its keys picked, by index in time order; preview: keys shown while a drag goes
export const warpEdit = reactive({ lane: null, selected: [], preview: null });
export const LANE = 56;
const attempt = (name, input) => run(name, input).catch(() => {});
export const warpKeys = () => shownClip.value?.warp?.keys ?? [];

// The lanes: { id, label, about, keys, write(keys), clip }. The Clip's warp (from 0, its content's start), then each
// keyed input of the active node, keyed in its own s (before 0 too), written to the node's saved value
const clipLane = { id: 'clip', label: 'Time Warp', about: '1× normal · 2× half speed', clip: true, least: 0, keys: warpKeys,
  write: (keys) => attempt('clip.warp_set', { path: clipEditor.path, keys }) };
function nodeLanes() {
  const graph = selection.character && mainGraph(selection.character, state.value), node = graph?.nodes.get(selection.active);
  const inputs = node?.kind === 'layer' ? layerKinds.get(node.layerKind)?.node?.interface.inputs ?? [] : [];
  return inputs.filter((s) => socketTypes.get(s.type)?.keyed).map((s) => {
    const path = `${node.path}.settings.inputs.${s.name}.value`;
    return { id: path, label: `${node.label} ${s.name[0].toUpperCase()}${s.name.slice(1)}`, about: s.description ?? '', least: -Infinity,
      keys: () => (getAt(state.value, parsePath(path)) ?? s.default)?.keys ?? [], write: (keys) => attempt('data.set', { path, value: { keys } }) };
  });
}
export const warpLanes = computed(() => [...(clipEditor.path ? [clipLane] : []), ...nodeLanes()]);
const shown = () => warpLanes.value.length > 0;
export const activeLane = () => warpLanes.value.find((l) => l.id === warpEdit.lane) ?? warpLanes.value[0] ?? null;
// a lane's keys as shown: those a drag is moving, else its own
export const laneKeys = (lane) => (warpEdit.preview?.lane === lane?.id ? warpEdit.preview.keys : lane?.keys() ?? []);
const keysNow = () => laneKeys(activeLane());
// (the lane an event is over made the one edited, its picks dropped when it changes)
function pickLane(event) {
  const id = laneEl(event)?.dataset.warpLane;
  if (id && id !== activeLane()?.id) Object.assign(warpEdit, { lane: id, selected: [] });
}

// ---- the lane's own axes: content time along x (the ruler's px), the slowing up its height on a log scale, 1 at the middle
export const laneSpan = (keys = keysNow()) => Math.max(1.25, ...keys.map((k) => Math.abs(Math.log2(k.v)) + 0.25));
export const laneY = (v, height = LANE, span = laneSpan()) => height / 2 - (Math.log2(v) / span) * (height / 2 - 6);
export const laneX = (t) => t * clipView.zoom + clipView.x;
const laneT = (x) => (x - clipView.x) / clipView.zoom;
const laneEl = (event) => event?.target?.closest?.('[data-warp-lane]') ?? document.querySelector(`[data-warp-lane="${CSS.escape(activeLane()?.id ?? '')}"]`);
const local = (event) => { const r = laneEl(event).getBoundingClientRect(); return [(event?.x ?? pointer.x) - r.left, (event?.y ?? pointer.y) - r.top]; };
// the key under a point of the lane, by index, or -1
export function warpKeyAt([x, y], keys = keysNow()) {
  let best = -1, d = 7;
  keys.forEach((k, i) => { const e = Math.hypot(laneX(k.t) - x, laneY(k.v) - y); if (e < d) { d = e; best = i; } });
  return best;
}

// on a ruler showing the time a warped Clip is kept in, a small badge at its right end: what it shows is not played time
export function drawWarpBadge(ctx, width, height) {
  if (clipEditor.warped || !warpKeys().length) return;
  const text = 'warped', w = ctx.measureText(text).width + 8, x = width - w - 4;
  // (hidden under the playhead's time)
  if (Math.abs(pxAt(clipEditor.time) - (x + w / 2)) < w / 2 + 40) return;
  ctx.fillStyle = token('--select'); ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.roundRect(x, 3, w, height - 6, 3); ctx.fill(); ctx.globalAlpha = 1;
  ctx.fillStyle = token('--text-hi'); ctx.textAlign = 'left'; ctx.fillText(text, x + 4, height / 2 + 3);
}

// a change of the active lane shown live as the drag goes (the Clip's curves too), written as one step at its end
function showWarp(keys) {
  const lane = activeLane(); warpEdit.preview = { lane: lane.id, keys };
  if (lane.clip) clipEditor.reshaped = { path: clipEditor.path, clip: { warp: keys.length ? { keys } : undefined } };
}
const endShow = () => { warpEdit.preview = null; clipEditor.reshaped = null; };
const write = (keys) => activeLane()?.write(keys);
const isClip = () => !!activeLane()?.clip;
// keys in time order with the selection carried along
function ordered(keys) {
  const tagged = keys.map((k, i) => ({ k, on: warpEdit.selected.includes(i) })).sort((a, b) => a.k.t - b.k.t);
  return { keys: tagged.map((x) => x.k), selected: tagged.flatMap((x, i) => (x.on ? [i] : [])) };
}

defineCommand({
  name: 'clip.warped_toggle', label: 'Warped Time', effect: 'view',
  describe: "Show the Clip where it plays, through its Time Warp: keys, curves, markers and the ruler in played time, still editable; off shows the time it is kept in",
  input: z.object({}), run: () => { clipEditor.warped = !clipEditor.warped; },
});
defineCommand({
  name: 'clip.warp_key_insert', label: 'Insert Time Warp Key', effect: 'view', poll: shown,
  describe: "Key the Time Warp at the playhead, at how slowly it plays there (1, normal speed, when it has no warp), eased (Bezier, auto clamped)",
  input: z.object({}),
  run: () => {
    const keys = keysNow(), t = +clipEditor.time.toFixed(4), k = { t, v: scaleAt(keys, t), interp: 'bezier' };
    const next = [...keys.filter((x) => Math.abs(x.t - t) > 1e-4), k].sort((a, b) => a.t - b.t);
    warpEdit.selected = [next.indexOf(k)];
    return write(next);
  },
});
defineCommand({
  name: 'clip.warp_select', label: 'Select Time Warp Key', effect: 'view', poll: shown,
  describe: 'Pick the Time Warp key under the pointer (Shift adds or takes it away); a click on nothing picks none',
  input: z.object({ index: z.number().int().optional(), extend: z.boolean().default(false) }),
  run: (_, { index, extend }) => {
    const i = index ?? -1;
    if (!extend) warpEdit.selected = i >= 0 ? [i] : [];
    else if (i >= 0) warpEdit.selected = warpEdit.selected.includes(i) ? warpEdit.selected.filter((x) => x !== i) : [...warpEdit.selected, i];
  },
  invoke: (_, input, event) => { pickLane(event); return run('clip.warp_select', { ...input, index: input.index ?? warpKeyAt(local(event)) }).catch(() => {}); },
});
defineCommand({
  name: 'clip.warp_select_all', label: 'Select All Time Warp Keys', effect: 'view', poll: shown, describe: 'Pick every Time Warp key, or none when all are',
  input: z.object({}), run: () => { const n = keysNow().length; warpEdit.selected = warpEdit.selected.length === n ? [] : [...Array(n).keys()]; },
});
// a modal change of the selected keys: grab moves them in time and slowing, scale scales their slowing about normal speed
function transformWarp(mode, event) {
  const start = keysNow(), least = activeLane().least, sel = warpEdit.selected.filter((i) => i < start.length); if (!sel.length) return false;
  const unit = (LANE / 2 - 6) / laneSpan(start), anchor = start[sel[0]].t;
  const moved = ([dt, du]) => {
    const by = pointer.ctrl && mode === 'grab' ? snapped(anchor + dt) - anchor : dt;
    return start.map((k, i) => {
      if (!sel.includes(i)) return k;
      if (mode === 'scale') return { ...k, v: 2 ** (Math.log2(k.v) * Math.max(0, 1 + dt * clipView.zoom / 100)) };
      return { ...k, t: Math.max(least, k.t + by), v: 2 ** (Math.log2(k.v) - du * clipView.zoom / unit) };
    });
  };
  let now = start;
  dragValue({ value: mode === 'scale' ? 0 : [0, 0], label: mode === 'scale' ? 'Scale Slowing' : 'Move Key', speed: 1 / clipView.zoom, snap: (x) => x,
    held: event?.type === 'LEFTMOUSE' ? 'LEFTMOUSE' : undefined,
    change: (v) => { now = moved([v].flat().concat(0)); showWarp(now); },
    done: () => { endShow(); const o = ordered(now); warpEdit.selected = o.selected; write(o.keys); },
    cancel: endShow });
  return true;
}
defineCommand({
  name: 'clip.warp_transform', label: 'Transform Time Warp Keys', effect: 'view', poll: () => shown() && keysNow().length > 0,
  describe: 'Move the selected Time Warp keys in time and slowing (G; X or Y locks one, Ctrl snaps the time), or scale their slowing about normal speed (S)',
  input: z.object({ mode: z.enum(['grab', 'scale']) }),
  run: () => {},
  invoke: (_, { mode }, event) => {
    if (event?.type === 'LEFTMOUSE') pickLane(event);
    const i = event?.type === 'LEFTMOUSE' ? warpKeyAt(local(event)) : -1;
    if (i >= 0 && !warpEdit.selected.includes(i)) warpEdit.selected = [i];
    return transformWarp(mode, event);
  },
});
defineCommand({
  name: 'clip.warp_keys_delete', label: 'Delete Time Warp Keys', effect: 'view', poll: () => shown() && warpEdit.selected.length > 0, describe: 'Delete the selected Time Warp keys',
  input: z.object({}), run: () => { const keys = keysNow().filter((_, i) => !warpEdit.selected.includes(i)); warpEdit.selected = []; return write(keys); },
});
defineCommand({
  name: 'clip.warp_interpolation', label: 'Time Warp Interpolation', effect: 'view', poll: () => shown() && warpEdit.selected.length > 0,
  describe: 'How the Time Warp goes on from each selected key: held (constant), straight (linear) or eased (bezier)',
  input: z.object({ interp: z.enum(INTERPOLATIONS) }),
  run: (_, { interp }) => write(keysNow().map((k, i) => (warpEdit.selected.includes(i) ? { ...k, interp } : k))),
});
defineCommand({
  name: 'clip.warp_clear', label: 'Clear Time Warp', effect: 'view', poll: () => shown() && keysNow().length > 0, describe: 'Remove the Time Warp: the Clip plays as kept, or the input keeps no curve',
  input: z.object({}), run: () => { warpEdit.selected = []; return write([]); },
});
defineCommand({
  name: 'clip.warp_apply_shown', label: 'Apply Time Warp', effect: 'view', poll: () => isClip() && warpKeys().length > 0,
  describe: 'Bake the Time Warp into the Clip, as Blender applies a modifier: keys and markers move to where they play, captured frames are resampled there; then it has no warp',
  input: z.object({}),
  run: () => { if (!clipEditor.path) throw new CommandError('no Clip shown'); warpEdit.selected = []; return run('clip.warp_apply', { path: clipEditor.path, tolerance: { cm: toolSettings.toleranceCm, deg: toolSettings.toleranceDeg } }); },
});

defineMenu({ id: 'CLIP_MT_warp_interpolation', label: 'Interpolation', items: () => INTERPOLATIONS.map((interp) => ({ command: 'clip.warp_interpolation', input: { interp }, label: interp[0].toUpperCase() + interp.slice(1) })) });
defineMenu({ id: 'CLIP_MT_time_warp', label: 'Time Warp', items: () => [
  'clip.warp_key_insert', { command: 'clip.warp_transform', input: { mode: 'grab' }, label: 'Move Keys' }, { command: 'clip.warp_transform', input: { mode: 'scale' }, label: 'Scale Slowing' },
  { menu: 'CLIP_MT_warp_interpolation' }, 'clip.warp_keys_delete', '-',
  { command: 'clip.warped_toggle', checked: clipEditor.warped }, '-', 'clip.warp_apply_shown', 'clip.warp_clear',
] });
defineKeymap('Time Warp Lane', [
  ['LEFTMOUSE click', 'clip.warp_select'], ['shift LEFTMOUSE click', 'clip.warp_select', { extend: true }], ['LEFTMOUSE drag', 'clip.warp_transform', { mode: 'grab' }],
  ['G', 'clip.warp_transform', { mode: 'grab' }], ['S', 'clip.warp_transform', { mode: 'scale' }], ['I', 'clip.warp_key_insert'], ['A', 'clip.warp_select_all'],
  ['X', 'clip.warp_keys_delete'], ['DEL', 'clip.warp_keys_delete'], ['T', 'wm.call_menu', { name: 'CLIP_MT_warp_interpolation' }],
  ['RIGHTMOUSE', 'wm.call_menu', { name: 'CLIP_MT_time_warp' }],
]);
