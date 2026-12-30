<script setup>
// The Timeline where a 3D Viewport shows the Cloth Lab: a ruler over the scene's length, its activity as it played (how
// far its cloth is from its skinned pose) under it, and the playhead. A drag scrubs: the cloth starts afresh from its
// skinned pose at the time scrubbed to, and plays on from there.
import { useTemplateRef } from 'vue';
import { token, useCanvas } from '@/timeline/canvas.js';
import { clock, tickLabel, tickStep, ticks } from '@/timeline/ruler.js';
import { lab, labTrack, labViews } from './lab-view.js';

const PAD = 12, TICK_GAP = 64, HEADER = 22;
const canvas = useTemplateRef('canvas');
const { size } = useCanvas(canvas, draw, () => [lab.time, lab.seconds, labTrack.length]);
const pxAt = (t, width) => PAD + (t / Math.max(lab.seconds, 1e-6)) * (width - 2 * PAD);
const timeAt = (x, width) => Math.max(0, Math.min(lab.seconds, ((x - PAD) / (width - 2 * PAD)) * lab.seconds));

function draw(ctx, { width, height }) {
  ctx.fillStyle = token('--header'); ctx.fillRect(0, 0, width, HEADER);
  const step = tickStep((width - 2 * PAD) / Math.max(lab.seconds, 1e-6), TICK_GAP);
  ctx.fillStyle = token('--muted-foreground'); ctx.textAlign = 'left';
  for (const t of ticks(0, lab.seconds, step)) { const x = Math.round(pxAt(t, width)) + 0.5; ctx.fillRect(x, 0, 1, HEADER); ctx.fillText(tickLabel(t, step), x + 3, HEADER / 2 - 1); }
  const most = labTrack.reduce((m, [, v]) => Math.max(m, v), 1e-3), y = (v) => height - 6 - (v / most) * (height - HEADER - 12);
  ctx.strokeStyle = token('--branch'); ctx.lineWidth = 1.5; ctx.beginPath();
  labTrack.forEach(([t, v], k) => (k ? ctx.lineTo(pxAt(t, width), y(v)) : ctx.moveTo(pxAt(t, width), y(v))));
  ctx.stroke();
  ctx.fillStyle = token('--playhead'); ctx.fillRect(Math.round(pxAt(lab.time, width)) - 1, 0, 2, height);
}
function scrub(e) {
  const view = labViews.values().next().value; if (!view) return;
  const at = (ev) => view.scrubTo(timeAt(ev.clientX - canvas.value.getBoundingClientRect().left, size().width));
  e.currentTarget.setPointerCapture(e.pointerId); at(e);
  const move = (ev) => at(ev), up = () => { e.target.removeEventListener('pointermove', move); e.target.removeEventListener('pointerup', up); };
  e.target.addEventListener('pointermove', move); e.target.addEventListener('pointerup', up);
}
</script>

<template>
  <div class="bl-ui relative size-full bg-region text-ui-sm select-none" data-lab-timeline>
    <canvas ref="canvas" class="absolute inset-0 size-full cursor-ew-resize touch-none" @pointerdown="scrub"></canvas>
    <span class="pointer-events-none absolute right-2 bottom-1 text-muted-foreground tabular-nums">{{ clock(lab.time) }} of {{ clock(lab.seconds) }}, activity: how far the cloth is from its skinned pose</span>
  </div>
</template>
