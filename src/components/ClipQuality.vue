<script setup>
// A clip's source checks under its player's timeline: the trimmed ends shaded, each problem marked where it is (its
// colour says whether trimming or a repair took it out), the clip as recorded on a toggle, and the problems listed.
import { computed } from 'vue';
import { Button } from '@/components/ui/button';
import { view } from '@/motions/player.js';

const props = defineProps({ quality: { type: Object, required: true }, frame: { type: Number, default: 0 } });
const emit = defineEmits(['seek']);
const GRADE = { clean: 'text-good', fixed: 'text-good', flagged: 'text-weak', excluded: 'text-fail' };
const n = computed(() => props.quality.frames), keep = computed(() => props.quality.decision.keep);
const at = (f) => `${(100 * f / n.value).toFixed(2)}%`, width = (a, b) => `${(100 * Math.max(1, b - a) / n.value).toFixed(2)}%`;
const removed = (p) => p.to < keep.value[0] || p.from >= keep.value[1] || props.quality.decision.repair.some(([a, b]) => p.from >= a && p.to <= b + 1);
const spans = computed(() => props.quality.spans.map((p) => ({ ...p, removed: removed(p) })));
</script>

<template>
  <div class="bl-ui flex flex-col gap-1">
    <div class="flex items-center gap-2">
      <Button variant="outline" size="sm" class="min-w-16" :aria-pressed="view.recorded" :title="view.recorded ? 'Showing the clip as recorded' : 'Showing the clip as the corpus keeps it'" @click="view.recorded = !view.recorded">{{ view.recorded ? 'Recorded' : 'Kept' }}</Button>
      <div class="relative h-3 flex-1 overflow-hidden rounded-sm bg-muted" @click="emit('seek', Math.floor($event.offsetX / $event.currentTarget.clientWidth * n))">
        <div class="absolute inset-y-0 left-0 bg-fail/35" :style="{ width: at(keep[0]) }" title="Trimmed" />
        <div class="absolute inset-y-0 right-0 bg-fail/35" :style="{ width: at(n - keep[1]) }" title="Trimmed" />
        <div v-for="([a, b], k) in quality.decision.repair" :key="`r${k}`" class="absolute inset-y-0 bg-good/60" :style="{ left: at(a), width: width(a, b + 1) }" title="Repaired" />
        <div v-for="(p, k) in spans" :key="k" :class="['absolute bottom-0 h-1.5', p.removed ? 'bg-muted-foreground' : 'bg-weak']" :style="{ left: at(p.from), width: width(p.from, p.to + 1) }" :title="`${p.check}: ${p.reason}`" />
        <div class="absolute inset-y-0 w-px bg-foreground" :style="{ left: at(frame) }" />
      </div>
      <span :class="['min-w-[88px] text-right text-xs font-bold uppercase', GRADE[quality.grade]]">{{ quality.grade }}</span>
    </div>
    <ul v-if="spans.length" class="max-h-24 overflow-auto text-xs text-muted-foreground">
      <li v-for="(p, k) in spans" :key="k" class="cursor-pointer hover:text-foreground" @click="emit('seek', p.from)">
        <span :class="p.removed ? '' : 'text-weak'">{{ p.removed ? (p.to < keep[0] || p.from >= keep[1] ? 'trimmed' : 'repaired') : 'flagged' }}</span>
        frames {{ p.from + 1 }}-{{ p.to + 1 }}, {{ p.check }}: {{ p.reason }}
      </li>
    </ul>
  </div>
</template>
