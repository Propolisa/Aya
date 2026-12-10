<script setup>
import { run } from '@/aya.js';
import { nextTick, ref, watch } from 'vue';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { play, view, rangeOf } from '@/motions/player.js';
import { LABEL, keyOf, load } from '@/motions/clips.js';
import { reviews } from '@/motions/review.js';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import Thumbs from './Thumbs.vue';
import ClipQuality from './ClipQuality.vue';
import { available, tagsOf } from '@/semantic/search.js';
import { humanize } from '@/ui/props/schema.js';

const item = defineModel({ type: Object });
const canvas = ref(null), frame = ref(0), frames = ref(0), playing = ref(true), seconds = ref(''), tags = ref([]), quality = ref(null);
let s = null, drag = null;
watch(item, async (it) => {
  s?.stop(); s = null; tags.value = []; if (!it) return;
  if (available) tagsOf(keyOf(it)).then((t) => { if (item.value === it) tags.value = t; });
  await nextTick(); await nextTick();
  s = play(canvas.value, it, true); playing.value = true;
  if (it.at) load(it).then((m) => { if (s?.item === it) s.t = Math.min(m.n - 1, it.at * m.fps); });
  s.onFrame = (f, m) => { frame.value = f; frames.value = m.n; quality.value = m.quality; seconds.value = `${m.n} frames, ${(m.n / m.fps).toFixed(1)} s`; };
});
const toggle = () => { playing.value = !playing.value; if (s) s.playing = playing.value; };
const seek = (f) => { if (!s?.motion) return; const [a, b] = rangeOf(s.motion); playing.value = s.playing = false; s.t = Math.max(a, Math.min(b - 1, f)); };
const key = (e) => { if (e.target.matches('input')) return; if (e.key === ' ') { e.preventDefault(); toggle(); } if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') seek(Math.round(s?.t ?? 0) + (e.key === 'ArrowRight' ? 1 : -1)); };
const down = (e) => { if (!s) return; drag = { x: e.clientX, yaw: s.yaw }; e.target.setPointerCapture(e.pointerId); };
const move = (e) => {
  if (!drag) return;
  if (s.canvas.view) { s.canvas.view.turn((e.clientX - drag.x) * 0.01); drag.x = e.clientX; } else s.yaw = drag.yaw + (e.clientX - drag.x) * 0.01;
};
// (the viewer closes as the copy opens in the Clips workspace)
const editCopy = () => { const key = keyOf(item.value); item.value = null; run('clip.edit', { clip: key }).catch(() => {}); };
const note = (e) => run('motions.note', { clip: keyOf(item.value), text: e.target.value });
</script>

<template>
  <Dialog :open="!!item" @update:open="(o) => !o && (item = null)">
    <DialogContent class="bl-ui max-h-full w-[min(760px,100%)] max-w-none overflow-auto bg-card p-3 sm:max-w-none" @keydown="key">
      <template v-if="item">
        <DialogTitle class="text-sm">{{ item.name }} <span class="font-normal text-muted-foreground">({{ LABEL[item.set] }}{{ item.seed !== undefined ? `, seed ${item.seed}` : '' }}) {{ seconds }}</span></DialogTitle>
        <DialogDescription class="text-xs">{{ item.prompt }}</DialogDescription>
        <p v-if="tags.length" class="text-xs text-muted-foreground" title="Zero-shot labels from a research model (dev server tool, never exported)">Looks like: {{ tags.map(([t, score]) => `${humanize(t)} ${score.toFixed(2)}`).join(', ') }}</p>
        <canvas ref="canvas" class="block aspect-[4/3] w-full touch-none rounded-lg bg-background" @pointerdown="down" @pointermove="move" @pointerup="drag = null"></canvas>
        <div class="flex items-center gap-2">
          <Button variant="outline" size="sm" class="min-w-16" @click="toggle">{{ playing ? 'Pause' : 'Play' }}</Button>
          <Button variant="outline" size="sm" title="Edit a copy of it as a Clip: its curves in the Graph Editor, in the Clips workspace" @click="editCopy">Edit as Clip</Button>
          <input type="range" class="flex-1" min="0" :max="Math.max(0, frames - 1)" :value="frame" @input="seek(+$event.target.value)">
          <span class="min-w-[88px] text-right text-xs text-muted-foreground tabular-nums">{{ frame + 1 }} / {{ frames }}</span>
        </div>
        <ClipQuality v-if="quality" :quality="quality" :frame="frame" @seek="seek" />
        <Tooltip v-if="item.verdict">
          <TooltipTrigger as-child><b class="w-fit cursor-help text-xs uppercase">{{ item.verdict }}</b></TooltipTrigger>
          <TooltipContent v-if="item.why" class="max-w-96">{{ item.why }}</TooltipContent>
        </Tooltip>
        <div class="flex items-center gap-2">
          <Thumbs :rating="reviews[keyOf(item)]?.rating ?? 0" @rate="(r) => run('motions.rate', { clips: [keyOf(item)], rating: r })" />
          <Input class="h-8 text-xs" placeholder="Note (optional)" :model-value="reviews[keyOf(item)]?.note ?? ''" @change="note" @keydown.enter="$event.target.blur()" />
        </div>
        <p class="text-xs text-muted-foreground">Drag the figure to turn the view.</p>
      </template>
    </DialogContent>
  </Dialog>
</template>
