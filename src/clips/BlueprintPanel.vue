<script setup>
// The Clip shown at the playhead as its data is, on no Character: the body as bones on the game skeleton, seen from the
// front; the face as its point mesh (MediaPipe's tesselation) with its strongest blend shapes. The rawest view of a
// capture.
import { computed, ref, useTemplateRef, watch } from 'vue';
import { FaceLandmarker } from '@mediapipe/tasks-vision';
import { state } from '@/aya.js';
import { token, useCanvas } from '@/timeline/canvas.js';
import { worldPose } from '@/corpus/analysis.js';
import { targetSkeleton } from '@/corpus/retarget.js';
import { clipEditor, shownClip } from './editor.js';
import { CANONICAL } from './face-cage.js';
import { programOf, resolver } from './library.js';

const EDGES = FaceLandmarker.FACE_LANDMARKS_TESSELATION, STRONGEST = 4;
const canvas = useTemplateRef('canvas'), skel = ref(null);
targetSkeleton().then((s) => (skel.value = s)).catch(() => {});
const program = computed(() => (shownClip.value ? programOf(clipEditor.path, resolver(state.value), state.value) : null));
const kinds = computed(() => [...(program.value?.layout.kinds.keys() ?? [])].filter((k) => k === 'body' || k === 'face'));

// each kind's values at the playhead, over its rest (bones unturned, the face's points where the Clip keeps them)
function valuesOf(p, kind, acc) {
  const k = p.layout.kinds.get(kind), base = new Float64Array(k.size);
  k.types.forEach((t, o) => { if (t.size === 4) base[k.at[o]] = 1; });
  return { k, v: p.poseOver(acc, kind, base) };
}
// points fitted into a cell (x right, y up), a margin kept
function fit(points, [x0, y0, w, h]) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]), lo = [Math.min(...xs), Math.min(...ys)], span = Math.max(Math.max(...xs) - lo[0], Math.max(...ys) - lo[1], 1e-6);
  const s = 0.86 * Math.min(w, h) / span, ox = x0 + (w - (Math.max(...xs) - lo[0]) * s) / 2, oy = y0 + (h + (Math.max(...ys) - lo[1]) * s) / 2;
  return points.map(([x, y]) => [ox + (x - lo[0]) * s, oy - (y - lo[1]) * s]);
}
function drawBody(ctx, { k, v }, cell) {
  const S = skel.value; if (!S) return;
  const q = S.names.map((n) => { const o = k.index.get(n); return o === undefined ? [1, 0, 0, 0] : Array.from(v.subarray(k.at[o], k.at[o] + 4)); });
  const at = fit(worldPose({ root: [0, 0, 0], q }, S).at.map(([x, y]) => [-x, y]), cell);
  ctx.beginPath(); S.parents.forEach((p, b) => { if (p >= 0) { ctx.moveTo(...at[p]); ctx.lineTo(...at[b]); } }); ctx.stroke();
  at.forEach(([x, y]) => ctx.fillRect(x - 1.5, y - 1.5, 3, 3));
}
function drawFace(ctx, { k, v }, cell) {
  // (the canonical face moved by each point's offset, seen from the front: its left on the right)
  const points = CANONICAL.map(([x, y], i) => { const o = k.index.get(`p${i}`); return o === undefined ? [x, y] : [x + v[k.at[o]], y + v[k.at[o] + 1]]; });
  const at = fit(points, cell);
  ctx.beginPath(); for (const { start, end } of EDGES) { ctx.moveTo(...at[start]); ctx.lineTo(...at[end]); } ctx.stroke();
}
function drawShapes(ctx, { k, v }, [x, y, w]) {
  const top = k.parts.map((n, o) => [n, v[k.at[o]]]).sort((a, b) => b[1] - a[1]).slice(0, STRONGEST);
  top.forEach(([n, s], i) => {
    const row = y + i * 14; ctx.fillStyle = token('--select'); ctx.globalAlpha = 0.45; ctx.fillRect(x, row, w * s, 12); ctx.globalAlpha = 1;
    ctx.fillStyle = token('--text-hi'); ctx.fillText(`${n} ${s.toFixed(2)}`, x + 3, row + 6);
  });
}
function draw(ctx, { width, height }) {
  const p = program.value; if (!p || !kinds.value.length) return;
  const acc = p.evaluate(clipEditor.time), shapes = p.layout.kinds.has('shapes'), cells = kinds.value.length, below = shapes ? STRONGEST * 14 + 4 : 0;
  ctx.fillStyle = token('--field'); ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = ctx.fillStyle = token('--select'); ctx.lineWidth = 0.6;
  kinds.value.forEach((kind, i) => {
    const cell = [i * width / cells, 0, width / cells, height - below];
    (kind === 'body' ? drawBody : drawFace)(ctx, valuesOf(p, kind, acc), cell);
  });
  if (shapes) { drawShapes(ctx, valuesOf(p, 'shapes', acc), [4, height - below, width - 8]); }
}
// (redrawn when the playhead moves or the Clip's program is made again)
const made = ref(0);
watch(program, () => made.value++);
useCanvas(canvas, draw, () => [made.value, clipEditor.time, kinds.value, !!skel.value]);
</script>

<template>
  <div class="p-1" data-blueprint>
    <canvas v-if="kinds.length" ref="canvas" class="block aspect-square w-full rounded-widget" />
    <p v-else class="m-0 p-1 text-muted-foreground">The Clip shown has no body or face data to draw.</p>
  </div>
</template>
