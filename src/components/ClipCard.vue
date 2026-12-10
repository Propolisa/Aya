<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { play } from '@/motions/player.js';
import { load } from '@/motions/clips.js';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import Thumbs from './Thumbs.vue';

const VERDICT = { excellent: 'text-good', good: 'text-good', weak: 'text-weak', fail: 'text-fail' };
// the source checks' grade, where they changed or flagged the clip
const GRADE = { fixed: 'bg-good text-background', flagged: 'bg-weak text-background', excluded: 'bg-fail text-background' };

const props = defineProps({ item: { type: Object, required: true }, selected: Boolean, rating: { type: Number, default: 0 }, comments: { type: Number, default: 0 }, note: { type: String, default: '' } });
const emit = defineEmits(['open', 'rate']);
const root = ref(null), canvas = ref(null), failed = ref(''), quality = ref(null);
const problemsOf = (q) => q.spans.map((s) => `${s.check}: ${s.reason}`).join('\n');
let playing = null, seen = null;
onMounted(() => {
  seen = new IntersectionObserver(([e]) => {
    if (e.isIntersecting && !playing) { playing = play(canvas.value, props.item); load(props.item).then((m) => { quality.value = m.quality; }, (err) => { failed.value = err.message; }); }
    else if (!e.isIntersecting && playing) { playing.stop(); playing = null; }
  }, { rootMargin: '200px' });
  seen.observe(root.value);
});
onBeforeUnmount(() => { seen.disconnect(); playing?.stop(); });
</script>

<template>
  <div ref="root" :class="['relative flex cursor-pointer flex-col overflow-hidden rounded-[10px] border bg-card',
      rating < 0 && 'border-fail opacity-70', rating > 0 && 'border-good', selected && 'bg-selected outline-2 outline-ring']"
    :aria-selected="selected" role="option" @dblclick="emit('open')">
    <canvas ref="canvas" class="block aspect-square w-full touch-pan-y"></canvas>
    <div class="absolute top-1.5 right-1.5"><Thumbs :rating="rating" @rate="(r) => emit('rate', r)" /></div>
    <span v-if="GRADE[quality?.grade]" :class="['absolute top-2 rounded-full px-1.5 text-[10.5px] font-bold uppercase', GRADE[quality.grade], comments ? 'left-8' : 'left-2']" :title="problemsOf(quality)">{{ quality.grade }}</span>
    <span v-if="comments" class="absolute top-2 left-2 rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground" :title="`${comments} comment threads`">{{ comments }}</span>
    <div class="px-2 pt-1.5 pb-2">
      <div class="text-[13px] font-semibold break-words"><span data-text>{{ item.name }}</span></div>
      <div v-if="item.prompt" class="line-clamp-3 text-[11.5px] text-muted-foreground"><span data-text>{{ item.prompt }}</span></div>
      <div v-if="item.verdict" class="mt-1">
        <Tooltip>
          <TooltipTrigger as-child><span :class="['cursor-help text-[10.5px] font-bold tracking-wide uppercase', VERDICT[item.verdict]]">{{ item.verdict }}</span></TooltipTrigger>
          <TooltipContent v-if="item.why" class="max-w-72">{{ item.why }}</TooltipContent>
        </Tooltip>
      </div>
      <div v-if="failed" class="mt-1 text-[11.5px] text-fail">Failed to load: {{ failed }}</div>
      <div v-if="note" class="mt-1 text-[11.5px] italic text-muted-foreground"><span data-text>{{ note }}</span></div>
    </div>
  </div>
</template>
