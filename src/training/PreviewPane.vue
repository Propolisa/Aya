<script setup>
// What a hovered thing stands for, played small with the Motions player: the clip, or the window of it a cycle spans.
// It is offered retargeted (and on a character) only once the run has read the clip, as training reads it then;
// before that, or for a clip left out, it plays the file as it is, on its own skeleton. Without the file in the
// library it plays the frames the run sent, as training read them.
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { play, view } from '@/motions/player.js';
import { LABEL, jointMotion, load, loadRaw, windowOf } from '@/motions/clips.js';
import { load as loadLibrary } from '@/motions/library.js';
import { STATUS } from './run.js';
import { itemOf } from './training.js';

// (tick: the run's event count, as the run changes in place)
const props = defineProps({ source: { type: Object, default: null }, run: { type: Object, required: true }, tick: { type: Number, default: 0 } });
const canvas = ref(null), mode = ref('trained'), failed = ref('');
const SEGMENT = 'h-row rounded-none px-2 text-ui first:rounded-l-widget last:rounded-r-widget data-[state=off]:bg-widget data-[state=on]:bg-select data-[state=on]:text-text-hi';
loadLibrary();

const clip = computed(() => {
  const i = props.source?.clip; props.tick; if (i === undefined || i < 0) return null;
  const { clips, sets } = props.run;
  return { i, name: clips.name[i], set: sets[clips.set[i]], status: clips.status[i], item: itemOf(props.run, i), pose: props.run.poses.get(i) };
});
// read by the run by now, and not left out: training has it retargeted (100STYLE is on the training skeleton already)
const retargeted = computed(() => clip.value && clip.value.status >= STATUS.read && clip.value.status !== STATUS.left);
const shown = computed(() => (retargeted.value ? mode.value : 'file'));
const why = computed(() => {
  const c = clip.value; if (!c) return '';
  if (!c.item) return c.pose ? 'not in the library: the frames the run sent, as training read them' : 'not in the library, and the run sent no frames of it';
  if (c.status === STATUS.left) return 'left out of the run: the file as it is';
  if (!retargeted.value) return 'not read yet at this point of the run: the file as it is';
  return shown.value === 'file' ? 'the file as it is, on its own skeleton' : c.set === '100style' ? 'as training reads it (the file is on the training skeleton)' : 'retargeted, as training reads it';
});

let player = null;
const FPS = 30;
function motionFor(c, span) {
  if (!c.item) return Promise.resolve(jointMotion(props.run.skeleton, Float32Array.from(c.pose.frames.flat()), c.pose.fps));
  if (shown.value === 'file') return loadRaw(c.item);
  return load(c.item).then((m) => (span ? windowOf(m, span[0] * FPS, span[1] * FPS) : m));
}
watch(() => [clip.value?.i, clip.value?.item, shown.value, props.source?.span?.join()], () => {
  const c = clip.value, span = props.source?.span;
  player?.stop(); player = null; failed.value = '';
  if (!c || !canvas.value || (!c.item && !c.pose)) return;
  const motion = motionFor(c, span); motion.catch((e) => { failed.value = e.message; });
  player = play(canvas.value, c.item, false, { motion, stick: shown.value === 'file' || !c.item });
}, { flush: 'post' });
onBeforeUnmount(() => player?.stop());
</script>

<template>
  <div v-show="clip" class="bl-ui flex w-56 flex-col gap-1 rounded-area bg-panel/95 p-1.5 text-ui-sm shadow-lg">
    <div class="truncate font-semibold" :title="clip?.name">{{ clip?.name }}</div>
    <div class="text-muted-foreground">{{ LABEL[clip?.set] ?? clip?.set }}<template v-if="source?.note"> · {{ source.note }}</template></div>
    <canvas ref="canvas" class="aspect-square w-full rounded-widget bg-card"></canvas>
    <div class="text-muted-foreground">{{ failed ? `could not load: ${failed}` : why }}</div>
    <div v-if="retargeted && clip?.item" class="flex gap-1">
      <ToggleGroup :model-value="mode" type="single" class="gap-px" @update:model-value="(v) => v && (mode = v)">
        <ToggleGroupItem value="trained" :class="SEGMENT" title="As training reads it">Retargeted</ToggleGroupItem>
        <ToggleGroupItem value="file" :class="SEGMENT" title="The file as it is, on its own skeleton">File</ToggleGroupItem>
      </ToggleGroup>
      <ToggleGroup v-if="mode === 'trained'" :model-value="view.mode" type="single" class="gap-px" @update:model-value="(v) => v && (view.mode = v)">
        <ToggleGroupItem value="stick" :class="SEGMENT">Stick</ToggleGroupItem>
        <ToggleGroupItem value="character" :class="SEGMENT">Character</ToggleGroupItem>
      </ToggleGroup>
    </div>
  </div>
</template>
