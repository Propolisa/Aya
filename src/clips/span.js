// The time selection on the Clip editor's and Graph Editor's rulers, as the Timeline's range: Ctrl drag on a ruler makes
// it, its ends snapping to markers and frames; Ctrl click or Esc clears it. Outside it is shaded, and each end is a
// handle: a drag moves that end, Alt retimes what lies in it about the other end, R ripples what comes after. A retime
// is one function (retime.js retimeSpan): keys move on a Clip kept as keys; captured motion has its Time Warp scaled.
import { z } from 'zod';
import { defineCommand } from '@/core/commands.js';
import { run, state } from '@/aya.js';
import { parsePath } from '@/core/paths.js';
import { addModal, pointer } from '@/ui/input/index.js';
import { toast } from '@/ui/toast.js';
import { token } from '@/timeline/canvas.js';
import { ClipBody } from './clip.js';
import { clipEditor, dragTime, pressedAt, timeAtPx } from './editor.js';
import { draft, valueAt } from './library.js';
import { formatOf } from './formats.js';
import { retimeSpan } from './retime.js';
import { snapped, timeSelection } from './markers.ui.js';

const LEAST = 1 / 60;
timeSelection.get = () => clipEditor.span;

// the span over a time editor: what lies outside darkened from `top` down, as Blender's preview range (its ends:
// SpanEdges.vue)
export function drawSpan(ctx, { pxAt, width, height, top }) {
  const s = clipEditor.span; if (!s) return;
  const a = pxAt(s.from), b = pxAt(s.to);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.5)'; ctx.fillRect(0, top, a, height - top); ctx.fillRect(b, top, width - b, height - top);
}
// its part of the ruler lit, over the ruler drawn
export function drawSpanRuler(ctx, { pxAt, top }) {
  const s = clipEditor.span; if (!s) return;
  ctx.save(); ctx.globalAlpha = 0.3; ctx.fillStyle = token('--select'); ctx.fillRect(pxAt(s.from), 0, pxAt(s.to) - pxAt(s.from), top); ctx.restore();
}

// the time under the pointer on the editor's axis, Ctrl snapped
const timeAt = (event) => { const el = event.target.closest('[data-view2d]')?.parentElement ?? event.target, t = timeAtPx(pointer.x - el.getBoundingClientRect().left); return pointer.ctrl ? snapped(t) : t; };
const ordered = (a, b) => ({ from: Math.min(a, b), to: Math.max(a, b) });

defineCommand({
  name: 'clip.span_set', label: 'Select Time', effect: 'view',
  describe: 'Select a span of the Clip shown, from and to (s); a Ctrl drag on the ruler draws it, a Ctrl click clears it',
  input: z.object({ from: z.number(), to: z.number() }),
  run: (_, { from, to }) => { clipEditor.span = Math.abs(to - from) < LEAST ? null : ordered(from, to); },
  invoke: (_, input, event) => {
    if (input.from !== undefined) return run('clip.span_set', input).catch(() => {});
    if (!event?.target?.closest) return false;
    const from = timeAt(event), was = clipEditor.span;
    const stop = addModal({
      hints: [{ keys: 'Release', label: 'Confirm' }, { keys: 'Esc', label: 'Cancel' }, { keys: 'Ctrl', label: 'Snap' }],
      handle: (e) => {
        if (e.type === 'MOUSEMOVE') run('clip.span_set', { from, to: timeAt(event) }).catch(() => {});
        else if (e.type === 'LEFTMOUSE' && e.value === 'RELEASE') { stop(); if (Math.abs(timeAt(event) - from) < LEAST) clipEditor.span = null; } else if (e.type === 'ESC' && e.value === 'PRESS') { stop(); clipEditor.span = was; }
        return true;
      },
    });
  },
});
defineCommand({
  name: 'clip.span_clear', label: 'Clear Time Selection', effect: 'view', poll: () => !!clipEditor.span, describe: 'Clear the time selection',
  input: z.object({}), run: () => { clipEditor.span = null; },
});

// A retime of the span shown live: the Clip's markers and strips as reshaped, its keys as a draft (what the Graph Editor
// and the Character show)
function previewRetime(clip, from, to, ripple) {
  const out = retimeSpan(clip, from, to, { ripple }), body = out.data.body;
  clipEditor.reshaped = { path: clipEditor.path, clip: { markers: out.markers, tracks: out.tracks, warp: out.warp } };
  draft.value = body && formatOf(body)?.id === 'keys' ? { path: clipEditor.path, kind: 'body', edits: body.fcurves } : null;
}
const endPreview = () => { clipEditor.reshaped = null; draft.value = null; };
defineCommand({
  name: 'clip.span_resize', label: 'Resize Time Selection', effect: 'view', poll: () => !!clipEditor.span,
  describe: "Drag an end of the time selection: it moves; Alt retimes what lies in it about the other end; R ripples what comes after",
  input: z.object({ side: z.enum(['from', 'to']).optional() }),
  run: () => {},
  invoke: (_, input, event) => {
    const side = input.side ?? event?.target?.closest?.('[data-span-edge]')?.dataset.spanEdge; if (!side || !clipEditor.span) return false;
    const was = { ...clipEditor.span }, path = clipEditor.path, toggles = { R: { label: 'Ripple', on: false } };
    const clip = ClipBody.parse(valueAt(state.value, parsePath(path)));
    // (the span moved, and what it retimes: with Alt its contents over it; with R alone, what follows the end dragged)
    const spans = (t) => { const now = { ...was, [side]: t }; return { now: ordered(now.from, now.to), from: pointer.alt ? [was.from, was.to] : [was[side], was[side]], to: pointer.alt ? [now.from, now.to] : side === 'to' ? [was.to, t] : [t, t] }; };
    const retimes = () => pointer.alt || toggles.R.on;
    const preview = (t) => { const s = spans(t); clipEditor.span = s.now; if (retimes()) previewRetime(clip, s.from, s.to, toggles.R.on); else endPreview(); };
    const value = pressedAt(was[side], event);
    dragTime({ value, label: side === 'from' ? 'Start' : 'End', snap: snapped, held: event?.type === 'LEFTMOUSE' ? 'LEFTMOUSE' : undefined,
      hints: [{ keys: 'Alt', label: 'Retime' }], toggles, change: preview,
      done: (t) => {
        const s = spans(t), wanted = pointer.alt || toggles.R.on; endPreview(); clipEditor.span = s.now;
        if (wanted) run('clip.span_retime', { path, from: s.from, to: s.to, ripple: toggles.R.on }).catch((e) => toast(e.message));
      },
      cancel: () => { endPreview(); clipEditor.span = was; } });
  },
});
