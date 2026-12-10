// The Clip editor's commands: open a Clip or close it, enter a strip's Clip and leave it, fold, select, scrub, play, resize a strip
// by its ends, and move a strip by dragging it as Blender's transform does (typed seconds, Ctrl snaps either end to
// markers or its start to frames, Esc puts it back).
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { run, state } from '@/aya.js';
import { addModal, pointer } from '@/ui/input/index.js';
import { parsePath } from '@/core/paths.js';
import { setPath } from '@/core/builtins.js';
import { clipEditor, dragTime, enterClip, leaveClip, openClip, pressedAt, rows, shownLength, timeAtPx } from './editor.js';
import { clipAtPointer } from './hits.js';
import { clipKeys, resolver, valueAt } from './library.js';
import { useClip } from './clips.commands.js';
import { ClipBody } from './clip.js';
import { withStripResized } from './graph.js';
import { playClip, seekClip } from './clock.js';
import { snapped, snappedSpan } from './markers.ui.js';

const Path = z.string().meta({ description: 'A strip\'s data path; the one under the pointer when left out' });
const stripUnder = (event) => clipAtPointer(event?.target)?.item;
const strip = (path) => valueAt(state.value, parsePath(path));
const pathOr = (input, event) => input.path ?? stripUnder(event)?.path ?? clipEditor.selected;

defineCommand({
  name: 'clip.open', label: 'Open Clip', effect: 'edit',
  describe: 'Show a Clip in the Clip editor; one kept in Global is linked into the project so it can be edited here',
  input: z.object({ clip: z.string().meta({ ref: 'clips', description: 'The Clip' }) }),
  run: (ctx, { clip }) => { if (!clipKeys(ctx.doc.data).includes(clip)) throw new CommandError(`no clip ${clip}`); useClip(ctx, clip); openClip(`clips["${clip}"]`); },
});
defineCommand({
  name: 'clip.close', label: 'Close Clip', effect: 'view', describe: 'Show no Clip in the Clip editor; the Clip itself is kept', input: z.object({}), poll: () => !!clipEditor.path,
  run: () => { if (clipEditor.recording) throw new CommandError('stop recording first'); playClip(false); openClip(''); },
});
defineCommand({
  name: 'clip.enter', label: 'Enter Strip', effect: 'view',
  describe: "Show a strip's Clip in place of the one shown, to edit it: its own copy, or the Clip it follows by key; clip.leave goes back",
  input: z.object({ path: Path.optional() }),
  run: (ctx, input) => {
    const path = input.path ?? clipEditor.selected, s = path && strip(path); if (!s?.clip) throw new CommandError('no strip to enter');
    enterClip(typeof s.clip === 'string' ? `clips["${s.clip}"]` : `${path}.clip`);
  },
  invoke: (_, input, event) => run('clip.enter', { path: pathOr(input, event) }).catch(() => {}),
});
defineCommand({
  name: 'clip.leave', label: 'Leave Strip', effect: 'view', describe: 'Go back to the Clip the one shown was entered from',
  input: z.object({ to: z.number().int().min(0).optional().meta({ description: 'How far along the way in to go back to; one step when left out' }) }),
  run: (_, { to }) => { if (!clipEditor.trail.length) throw new CommandError('not inside a strip'); leaveClip(to); },
});
defineCommand({
  name: 'clip.fold', label: 'Fold', effect: 'view', describe: "Unfold a composite strip to show its Clip's tracks in place, or fold it again",
  input: z.object({ path: Path.optional(), open: z.boolean().optional() }),
  run: (_, { path = clipEditor.selected, open }) => { if (!path) throw new CommandError('no strip'); clipEditor.open[path] = open ?? !clipEditor.open[path]; },
  invoke: (_, input, event) => run('clip.fold', { ...input, path: pathOr(input, event) }).catch(() => {}),
});
defineCommand({
  name: 'clip.select', label: 'Select Strip', effect: 'view', describe: 'Select a strip, to edit in the Properties sidebar; nothing when left out',
  input: z.object({ path: z.string().optional() }),
  run: (_, { path = '' }) => { clipEditor.selected = path; },
  invoke: (_, input, event) => {
    const hit = clipAtPointer(event?.target);
    if (!input.path && hit && !hit.item && event) return run('clip.change_frame', { time: hit.time }).catch(() => {});
    run('clip.select', { path: input.path ?? hit?.item?.path ?? '' }).catch(() => {});
  },
});

// the time under the pointer on the editor's axis, Ctrl snapped to markers and frames
const timeHere = (event) => { const el = event.target.closest('[data-view2d]').offsetParent ?? event.target, t = timeAtPx(pointer.x - el.getBoundingClientRect().left); return pointer.ctrl ? snapped(t) : t; };
// (within the Clip: its end is the instant before it loops, which shows its last frame and not its first)
const END = 1e-4, clampTime = (t) => Math.max(0, Math.min(shownLength.value - END, t));
defineCommand({
  name: 'clip.change_frame', label: 'Change Frame', effect: 'view', describe: 'Move the Clip editor\'s playhead; dragging scrubs',
  doc: 'Paused, the Character shows the frame that played that time, or plays on to it. A drag shows only frames that played, so it never plays on; let go, it settles on the time.',
  input: z.object({ time: z.number().optional(), played: z.boolean().default(false).meta({ description: 'Show the nearest frame that played it, never playing on' }) }),
  run: (_, { time = clipEditor.time, played }) => seekClip(clampTime(time), { played }),
  invoke: (_, input, event) => {
    if (input.time !== undefined || !event?.target?.closest) return run('clip.change_frame', input).catch(() => {});
    const to = (played) => run('clip.change_frame', { time: timeHere(event), played }).catch(() => {});
    to(true);
    const stop = addModal({ hints: [{ keys: 'Release', label: 'Confirm' }], handle: (e) => { if (e.type === 'MOUSEMOVE') to(true); else if (e.type === 'LEFTMOUSE' && e.value === 'RELEASE') { stop(); to(false); } return true; } });
  },
});

defineCommand({
  name: 'clip.influence_toggle', label: 'Clip Editor Influence', effect: 'view',
  describe: 'Whether the Clip the Clip editor shows plays on the Character in the 3D Viewport, or the Character plays as it would without it',
  input: z.object({ on: z.boolean().optional() }),
  run: (_, { on = !clipEditor.influence }) => { clipEditor.influence = on; },
});
// (the playhead is the stage's clock: clock.js)
defineCommand({
  name: 'clip.play', label: 'Play', effect: 'view', describe: "Play the Clip shown from the playhead, looping, or pause it: the stage's play and pause, the Onion Skins about the playhead once paused",
  input: z.object({ on: z.boolean().optional() }),
  run: (_, { on = !clipEditor.playing }) => playClip(on),
});

defineCommand({
  name: 'clip.strip_move', label: 'Move Strip', effect: 'edit', describe: 'Move a strip to start at a time in its track (s); dragging moves it with the pointer',
  input: z.object({ path: Path.optional(), start: z.number().optional() }),
  run: (ctx, { path = clipEditor.selected, start }) => {
    if (!path || start === undefined) throw new CommandError('a strip and its start');
    setPath(ctx, { path: `${path}.start`, value: +start.toFixed(4) });
  },
  invoke: (_, input, event) => {
    const path = pathOr(input, event); if (!path) return;
    if (input.start !== undefined) return run('clip.strip_move', { path, start: input.start }).catch(() => {});
    const hit = event?.type === 'LEFTMOUSE' && clipAtPointer(event.target, event.x ?? pointer.x, event.y ?? pointer.y);
    if (hit?.edge) return resizeStrip(hit.item, hit.edge, event);
    clipEditor.selected = path;
    const was = strip(path).start, item = rows.value.flatMap((r) => r.items).find((i) => i.path === path), span = item ? item.end - item.start : 0;
    const preview = (start) => { clipEditor.moving = { path, start }; };
    dragTime({ value: was, label: 'Start', snap: (start) => snappedSpan(start, span), held: event?.type === 'LEFTMOUSE' ? 'LEFTMOUSE' : undefined, change: preview,
      done: (start) => { clipEditor.moving = null; run('clip.strip_move', { path, start }).catch(() => {}); }, cancel: () => { clipEditor.moving = null; } });
  },
});

// A strip's end dragged, as video editors trim: the end follows the pointer (typed seconds, Ctrl snaps to markers and
// frames), Alt stretches it about its other end, R ripples what comes after; the Clip shows it live until let go
function resizeStrip(item, side, event) {
  const keys = parsePath(item.path), owner = clipEditor.path, from = pressedAt(item[side], event), toggles = { R: { label: 'Ripple', on: false } };
  const how = (to) => ({ side, to, stretch: pointer.alt, ripple: toggles.R.on });
  const preview = (to) => { clipEditor.reshaped = { path: owner, clip: withStripResized(ClipBody.parse(valueAt(state.value, parsePath(owner))), keys.at(-3), keys.at(-1), resolver(state.value), how(to)) }; };
  clipEditor.selected = item.path;
  preview(from);
  dragTime({ value: from, label: side === 'start' ? 'Start' : 'End', snap: snapped, held: event?.type === 'LEFTMOUSE' ? 'LEFTMOUSE' : undefined,
    hints: [{ keys: 'Alt', label: 'Stretch' }], toggles, change: preview,
    done: (to) => { clipEditor.reshaped = null; run('clip.strip_resize', { path: item.path, ...how(to) }).catch(() => {}); },
    cancel: () => { clipEditor.reshaped = null; } });
}
