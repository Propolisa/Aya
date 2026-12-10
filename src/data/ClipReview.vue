<script setup>
// The clip under review: the Motions player, as a skeleton whose bones are coloured by how far each joint disagrees
// with the corpus's covariance or passes its range of motion (or by side), playing the problem picked or the whole
// clip; the checks' graph under its timeline, each joint's weight as real data, the clip as recorded or as kept, its
// obstacles, and its own decisions.
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { run } from '@/aya.js';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { play, rangeOf } from '@/motions/player.js';
import { LABEL } from '@/motions/clips.js';
import { reviews } from '@/motions/review.js';
import Thumbs from '@/components/Thumbs.vue';
import ClipQuality from '@/components/ClipQuality.vue';
import { data, rowOf, checkList, checkOf } from './data.js';
import { effectiveOf } from './decisions.js';
import { GRADE_CLASS } from './format.js';
import ChecksGraph from './ChecksGraph.vue';
import WeightLanes from './WeightLanes.vue';
import ObstacleView from './ObstacleView.vue';

const canvas = useTemplateRef('canvas'), frame = ref(0), playing = ref(true), quality = shallowRef(null), motion = shallowRef(null), whole = ref(false);
const row = computed(() => (data.clip ? rowOf(data.clip.key) : null)), key = computed(() => row.value?.key);
const effective = computed(() => row.value && effectiveOf(row.value, reviews.value[row.value.key]));
// (PAD: frames played either side of a problem)
const PAD = 12;
let s = null;

// a bone's colour: neutral within half its limit, warning up to it, failing past it
const COLOURS = ['muted-foreground', 'weak', 'fail'], css = () => Object.fromEntries(COLOURS.map((t) => [t, getComputedStyle(document.documentElement).getPropertyValue(`--${t}`).trim()]));
let palette = null;
function tintOf(m) {
  if (data.colour === 'side') return null;
  const ex = m.excess(), values = data.colour === 'covariance' ? ex.covariance : ex.range, limit = data.colour === 'covariance' ? checkOf('covariance')?.limit ?? 1 : 1;
  palette ??= css();
  return (f, j) => { const v = values[f * ex.J + j] / limit; return palette[v >= 1 ? 'fail' : v >= 0.5 ? 'weak' : 'muted-foreground']; };
}
const spanRange = (m) => (data.clip?.span && !whole.value ? [Math.max(0, data.clip.span.from - PAD), Math.min(m.n, data.clip.span.to + 1 + PAD)] : null);

watch(() => data.clip, async (clip) => {
  s?.stop(); s = null; quality.value = null; motion.value = null;
  const r = clip && rowOf(clip.key); if (!r) return;
  await nextTick();
  s = play(canvas.value, { set: r.set, file: r.file, name: r.name, cut: r.cut }, true, { stick: true });
  s.playing = playing.value;
  s.onFrame = (f, m) => { frame.value = f; if (quality.value !== m.quality) { quality.value = m.quality; motion.value = m; s.tint = tintOf(m); s.range = spanRange(m); if (s.range) s.t = s.range[0]; } };
}, { immediate: true });
watch(() => data.colour, () => { if (s?.motion) s.tint = tintOf(s.motion); });
watch(whole, () => { if (s?.motion) s.range = spanRange(s.motion); });
onBeforeUnmount(() => s?.stop());

const toggle = () => { playing.value = !playing.value; if (s) s.playing = playing.value; };
const seek = (f) => { if (!s?.motion) return; const [a, b] = s.range ?? rangeOf(s.motion); playing.value = s.playing = false; s.t = Math.max(a, Math.min(b - 1, f)); };
const attempt = (name, input) => run(name, { clips: [key.value], ...input }).catch(() => {});
const trimHere = (end) => { const keep = effective.value.decision?.keep ?? [0, row.value.frames]; attempt('data.decide', { action: 'trim', keep: end ? [keep[0], frame.value + 1] : [frame.value, keep[1]] }); };
const SEGMENT = 'h-row rounded-none px-2 text-ui first:rounded-l-widget last:rounded-r-widget data-[state=off]:bg-widget data-[state=on]:bg-select data-[state=on]:text-text-hi';
</script>

<template>
  <div class="bl-ui flex h-full flex-col gap-1.5 overflow-auto p-2">
    <p v-if="!row" class="text-muted-foreground">Pick a clip in the table or a problem in the list (N and P step through the problems).</p>
    <template v-else>
      <div class="flex flex-wrap items-baseline gap-x-2">
        <b class="text-text-hi">{{ row.name }}</b>
        <span class="text-muted-foreground">{{ LABEL[row.set] ?? row.set }}, {{ row.frames }} frames<template v-if="row.types?.length">, {{ row.types.join(', ') }}</template></span>
        <span :class="['ml-auto text-ui-sm font-bold uppercase', GRADE_CLASS[effective.grade]]">{{ effective.grade }}<template v-if="reviews[row.key]?.decision"> (owner)</template></span>
      </div>
      <p v-if="data.clip.span" class="text-ui-sm text-muted-foreground">{{ checkOf(data.clip.span.check)?.label ?? data.clip.span.check }}, frames {{ data.clip.span.from + 1 }}-{{ data.clip.span.to + 1 }}</p>
      <canvas ref="canvas" class="mx-auto block aspect-[4/3] w-full max-w-md shrink-0 touch-none rounded-lg bg-background"></canvas>
      <div class="flex flex-wrap items-center gap-1.5">
        <Button variant="outline" size="sm" class="h-row min-w-14" @click="toggle">{{ playing ? 'Pause' : 'Play' }}</Button>
        <ToggleGroup :model-value="whole ? 'whole' : 'span'" type="single" class="gap-px" :disabled="!data.clip.span" @update:model-value="(v) => v && (whole = v === 'whole')">
          <ToggleGroupItem value="span" :class="SEGMENT" title="Play just the problem">Problem</ToggleGroupItem>
          <ToggleGroupItem value="whole" :class="SEGMENT" title="Play the whole clip">Whole</ToggleGroupItem>
        </ToggleGroup>
        <ToggleGroup :model-value="data.colour" type="single" class="gap-px" @update:model-value="(v) => v && (data.colour = v)">
          <ToggleGroupItem value="covariance" :class="SEGMENT" title="Bones by their share of the pose's distance from the corpus's covariance">Covariance</ToggleGroupItem>
          <ToggleGroupItem value="range" :class="SEGMENT" title="Bones by how far past their range of motion they bend or twist">Range</ToggleGroupItem>
          <ToggleGroupItem value="side" :class="SEGMENT" title="Bones by side">Side</ToggleGroupItem>
        </ToggleGroup>
        <span class="ml-auto text-ui-sm text-muted-foreground tabular-nums">{{ frame + 1 }} / {{ row.frames }}</span>
      </div>
      <template v-if="quality">
        <ChecksGraph :quality="quality" :checks="checkList" :frame="frame" :span="whole ? null : data.clip.span" @seek="seek" />
        <WeightLanes v-if="motion?.weights" :motion="motion" :decision="effective.decision ?? quality.decision" :frame="frame" @seek="seek" @mask="(mask) => attempt('data.decide', { action: 'mask', mask })" />
        <ClipQuality :quality="{ ...quality, decision: effective.decision ?? quality.decision }" :frame="frame" @seek="seek" />
      </template>
      <ObstacleView :clip="row.key" :frame="frame" @seek="seek" />
      <div class="flex flex-wrap items-center gap-1.5">
        <Thumbs :rating="reviews[row.key]?.rating ?? 0" @rate="(r) => attempt('motions.rate', { rating: r })" />
        <Button size="xs" variant="secondary" class="h-row" title="Keep from this frame" @click="trimHere(false)">Trim Start Here</Button>
        <Button size="xs" variant="secondary" class="h-row" title="Keep up to this frame" @click="trimHere(true)">Trim End Here</Button>
        <Button size="xs" variant="secondary" class="h-row" @click="attempt('data.decide', { action: effective.decision?.exclude ? 'include' : 'exclude' })">{{ effective.decision?.exclude ? 'Include' : 'Exclude' }}</Button>
        <Button v-if="data.clip.span" size="xs" variant="secondary" class="h-row" :title="`This clip's ${checkOf(data.clip.span.check)?.label} problems are its intended style`" @click="attempt('data.accept', { checks: [data.clip.span.check] })">Accept {{ checkOf(data.clip.span.check)?.label }}</Button>
        <Button v-if="reviews[row.key]?.decision || reviews[row.key]?.accepted?.length" size="xs" variant="ghost" class="h-row" @click="attempt('data.decide', { action: 'reset' })">Reset</Button>
      </div>
    </template>
  </div>
</template>
