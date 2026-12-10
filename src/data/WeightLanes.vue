<script setup>
import { context2d } from '@/ui/canvas.js';
// How much each joint of the clip is real data over its frames (src/corpus/weights.js), a lane per joint group: full
// height where measured, lower where inferred, generated, repaired or flagged, empty where missing. Each lane shows its
// least measured joint. A drag across a lane paints the brush's weight over its joints for those frames (the owner's
// mask, kept with the clip's decision); a click seeks.
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { useResizeObserver } from '@vueuse/core';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { WEIGHT, lower } from '@/corpus/weights.js';

const props = defineProps({ motion: { type: Object, required: true }, decision: { type: Object, default: null }, frame: { type: Number, default: 0 } });
const emit = defineEmits(['seek', 'mask']);
const LANES = [['Head', /^(Neck|Head)$/], ['Spine', /^(Hips|Chest\d?)$/], ['Right arm', /^Right(Collar|Shoulder|Elbow|Wrist)$/], ['Left arm', /^Left(Collar|Shoulder|Elbow|Wrist)$/], ['Right leg', /^Right(Hip|Knee|Ankle|Toe)$/], ['Left leg', /^Left(Hip|Knee|Ankle|Toe)$/]];
const BRUSHES = { measured: 1, inferred: WEIGHT.inferred, missing: 0 }, LANE = 14;
const canvas = useTemplateRef('canvas'), brush = ref('missing'), painting = ref(null);
const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
const names = computed(() => props.motion.joints.map((j) => j.name)), lanes = computed(() => LANES.map(([label, test]) => ({ label, bones: names.value.flatMap((n, b) => (test.test(n) ? [b] : [])) })).filter((l) => l.bones.length));

// the clip's weights as training takes them: its source's and set's, then its decision's repairs and masks
const weights = computed(() => {
  const { n, J } = props.motion, w = Float32Array.from(props.motion.weights ?? new Float32Array(n * J).fill(1)), d = props.decision;
  for (const [a, b] of d?.repair ?? []) lower(w, J, a, b, WEIGHT.repaired);
  for (const [a, b, v, bones] of d?.weights ?? []) lower(w, J, a, b, v, bones?.length ? bones.map((x) => names.value.indexOf(x)) : null);
  return w;
});
const laneAt = (lane, f) => Math.min(...lane.bones.map((b) => weights.value[f * props.motion.J + b]));
const share = (lane) => { let s = 0; for (let f = 0; f < props.motion.n; f++) s += laneAt(lane, f); return s / props.motion.n; };

function draw() {
  const c = canvas.value; if (!c) return;
  const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight, n = props.motion.n, ctx = context2d(c);
  if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  const x = (f) => f / Math.max(1, n - 1) * w, full = token('select'), part = token('weak'), none = token('fail');
  lanes.value.forEach((lane, k) => {
    const top = k * LANE, step = Math.max(1, n / w);
    for (let f = 0; f < n; f += step) {
      let v = 1; for (let i = Math.floor(f); i < Math.min(n, f + step); i++) v = Math.min(v, laneAt(lane, i));
      const left = x(f), width = Math.max(1, x(f + step) - left);
      if (!v) { ctx.fillStyle = none; ctx.globalAlpha = 0.25; ctx.fillRect(left, top + 1, width, LANE - 2); continue; }
      ctx.globalAlpha = 1; ctx.fillStyle = v >= 1 ? full : part; ctx.fillRect(left, top + 1 + (LANE - 2) * (1 - v), width, (LANE - 2) * v);
    }
  });
  ctx.globalAlpha = 1;
  if (painting.value) { const { lane, from, to } = painting.value; ctx.strokeStyle = token('foreground'); ctx.strokeRect(x(Math.min(from, to)) + 0.5, lane * LANE + 0.5, Math.max(2, x(Math.abs(to - from) + 1)), LANE - 1); }
  ctx.fillStyle = token('playhead'); ctx.fillRect(x(props.frame) - 0.5, 0, 1.5, h);
}
watch(() => [props.motion, props.decision, props.frame, painting.value], draw, { deep: true });
useResizeObserver(canvas, draw);
onMounted(draw);
const media = matchMedia('(prefers-color-scheme: dark)'); media.addEventListener('change', draw); onBeforeUnmount(() => media.removeEventListener('change', draw));

const at = (e) => { const r = canvas.value.getBoundingClientRect(); return { f: Math.max(0, Math.min(props.motion.n - 1, Math.round((e.clientX - r.left) / r.width * (props.motion.n - 1)))), lane: Math.min(lanes.value.length - 1, Math.max(0, Math.floor((e.clientY - r.top) / LANE))) }; };
const down = (e) => { const { f, lane } = at(e); e.currentTarget.setPointerCapture(e.pointerId); painting.value = { lane, from: f, to: f }; };
const move = (e) => { if (painting.value) painting.value = { ...painting.value, to: at(e).f }; };
function up() {
  const p = painting.value; painting.value = null; if (!p) return;
  if (p.from === p.to) return emit('seek', p.from);
  emit('mask', { from: Math.min(p.from, p.to), to: Math.max(p.from, p.to), weight: BRUSHES[brush.value], bones: lanes.value[p.lane].bones.map((b) => names.value[b]) });
}
const SEGMENT = 'h-row rounded-none px-2 text-ui first:rounded-l-widget last:rounded-r-widget data-[state=off]:bg-widget data-[state=on]:bg-select data-[state=on]:text-text-hi';
</script>

<template>
  <div class="flex flex-col gap-1" data-weight-lanes>
    <div class="flex items-start gap-1.5">
      <div class="flex w-16 shrink-0 flex-col text-ui-sm text-muted-foreground">
        <span v-for="lane in lanes" :key="lane.label" class="truncate" :style="{ height: `${LANE}px`, lineHeight: `${LANE}px` }" :title="`${lane.label}: ${Math.round(share(lane) * 100)}% measured over the clip`">{{ lane.label }}</span>
      </div>
      <canvas ref="canvas" class="block w-full cursor-crosshair touch-none rounded-sm bg-muted" :style="{ height: `${lanes.length * LANE}px` }" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="painting = null" />
    </div>
    <div class="flex flex-wrap items-center gap-1.5 text-ui-sm text-muted-foreground">
      <span title="How much each joint counts as real data in training: drag across a lane to paint the brush over its joints">Joint weights, brush</span>
      <ToggleGroup :model-value="brush" type="single" class="gap-px" @update:model-value="(v) => v && (brush = v)">
        <ToggleGroupItem v-for="(v, b) in BRUSHES" :key="b" :value="b" :class="SEGMENT" :title="`Paints ${v}: ${b}`">{{ b[0].toUpperCase() + b.slice(1) }}</ToggleGroupItem>
      </ToggleGroup>
    </div>
  </div>
</template>
