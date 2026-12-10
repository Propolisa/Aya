<script setup>
import { context2d } from '@/ui/canvas.js';
// Each source check's reading over a clip under its timeline, over the check's limit (the dashed line at 1, clipped at
// 2): the frames trimmed shaded, each problem a band in its check's colour, the span under review outlined and the
// playhead; a click or drag seeks.
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue';
import { useResizeObserver } from '@vueuse/core';
import { seriesToken } from '@/training/draw.js';

const props = defineProps({ quality: { type: Object, required: true }, checks: { type: Array, required: true }, frame: { type: Number, default: 0 }, span: { type: Object, default: null } });
const emit = defineEmits(['seek']);
const canvas = useTemplateRef('canvas'), TOP = 2;
const colourOf = (k) => getComputedStyle(document.documentElement).getPropertyValue(`--${seriesToken(k)}`).trim();
const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();

function draw() {
  const c = canvas.value; if (!c) return;
  const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight, n = props.quality.frames, ctx = context2d(c);
  if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  const x = (f) => f / Math.max(1, n - 1) * w, y = (v) => h - 2 - Math.min(v, TOP) / TOP * (h - 4), [a, b] = props.quality.decision.keep;
  ctx.fillStyle = token('fail'); ctx.globalAlpha = 0.18; ctx.fillRect(0, 0, x(a), h); ctx.fillRect(x(b), 0, w - x(b), h);
  props.checks.forEach((check, k) => {
    ctx.fillStyle = colourOf(k); ctx.globalAlpha = 0.16;
    for (const s of props.quality.spans) if (s.check === check.id) ctx.fillRect(x(s.from), 0, Math.max(2, x(s.to + 1) - x(s.from)), h);
  });
  ctx.globalAlpha = 1; ctx.strokeStyle = token('muted-foreground'); ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, y(1)); ctx.lineTo(w, y(1)); ctx.stroke(); ctx.setLineDash([]);
  props.checks.forEach((check, k) => {
    const over = props.quality.checks?.[check.id]?.over; if (!over) return;
    ctx.strokeStyle = colourOf(k); ctx.lineWidth = 1.25; ctx.beginPath();
    // (one point a pixel: the most of the frames under it)
    const step = Math.max(1, n / w);
    for (let f = 0; f < n; f += step) { let v = 0; for (let i = Math.floor(f); i < Math.min(n, f + step); i++) v = Math.max(v, over[i]); f ? ctx.lineTo(x(f), y(v)) : ctx.moveTo(x(f), y(v)); }
    ctx.stroke();
  });
  if (props.span) { ctx.strokeStyle = token('foreground'); ctx.lineWidth = 1; ctx.strokeRect(x(props.span.from) + 0.5, 0.5, Math.max(2, x(props.span.to + 1) - x(props.span.from)), h - 1); }
  ctx.fillStyle = token('playhead'); ctx.fillRect(x(props.frame) - 0.5, 0, 1.5, h);
}
watch(() => [props.quality, props.frame, props.span, props.checks], draw);
useResizeObserver(canvas, draw);
onMounted(draw);
const media = matchMedia('(prefers-color-scheme: dark)'); media.addEventListener('change', draw); onBeforeUnmount(() => media.removeEventListener('change', draw));
const seekAt = (e) => { if (e.buttons !== 1 && e.type !== 'pointerdown') return; const r = e.currentTarget.getBoundingClientRect(); emit('seek', Math.round((e.clientX - r.left) / r.width * (props.quality.frames - 1))); };
</script>

<template>
  <div class="flex flex-col gap-1">
    <canvas ref="canvas" class="block h-24 w-full cursor-col-resize touch-none rounded-sm bg-muted" @pointerdown="seekAt" @pointermove="seekAt" />
    <div class="flex flex-wrap gap-x-3 gap-y-0.5 text-ui-sm text-muted-foreground">
      <span v-for="(c, k) in checks" :key="c.id" class="flex items-center gap-1" :title="c.describe">
        <i class="inline-block h-0.5 w-3" :style="{ background: `var(--${seriesToken(k)})` }" />{{ c.label }}
        <b class="font-normal tabular-nums text-foreground">{{ (quality.checks?.[c.id]?.worst ?? 0).toFixed(2) }}x</b>
      </span>
    </div>
  </div>
</template>
