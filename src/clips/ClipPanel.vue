<script setup>
// The Clip shown: its name and its tags, changed at any time (F2 in the Clip editor names it), and how well it loops: its
// end-to-start seam with a lamp, green within the Tolerance (Clip > Loop finds and matches loops).
import { computed, ref, watch } from 'vue';
import { run, state } from '@/aya.js';
import { parsePath } from '@/core/paths.js';
import { clipEditor } from './editor.js';
import { valueAt } from './library.js';
import TagField from './TagField.vue';
import { formatOf } from './formats.js';
import { keyTolerance } from './tool-settings.js';
import { LAMPS, loopGap } from './loop.js';
import { vTip } from '@/ui/panels/tooltip.js';

const clip = computed(() => (clipEditor.path ? valueAt(state.value, parsePath(clipEditor.path)) : null));
const top = computed(() => clipEditor.path && parsePath(clipEditor.path).length === 2);
const name = ref('');
watch(() => clip.value?.name, (n) => { name.value = n ?? ''; }, { immediate: true });
const attempt = (cmd, input) => run(cmd, { path: clipEditor.path, ...input }).catch((e) => { clipEditor.status = e.message; });
const rename = () => { if (name.value.trim() && name.value !== clip.value?.name) attempt('clip.name_set', { name: name.value }); else name.value = clip.value?.name ?? ''; };
const ROW = 'flex min-h-row items-center gap-1';
const loop = computed(() => { const body = clip.value?.data?.body; return body && formatOf(body) ? loopGap(body, keyTolerance()) : null; });
const LAMP = { green: 'bg-good', yellow: 'bg-weak', red: 'bg-fail' };
const LOOP_ABOUT = "How far the Clip's end is from its start, its travel left out: the worst joint's place and turn, and how much its speed jumps at the seam. Green within the Tolerance; Clip > Loop finds and matches loops";
</script>

<template>
  <div v-if="clip && top" class="flex flex-col gap-1 p-1" data-clip-panel>
    <label :class="ROW"><span class="w-16 shrink-0 text-label">Name</span>
      <input v-model="name" spellcheck="false" autocomplete="off" data-clip-name
        class="h-(--row) min-w-0 flex-1 rounded-field bg-field-inset px-2 text-xs text-field-foreground outline-none focus:bg-field-edit"
        @keydown.enter="$event.target.blur()" @keydown.esc="name = clip.name ?? ''; $event.target.blur()" @blur="rename"></label>
    <div :class="ROW"><span class="w-16 shrink-0 text-label">Tags</span><TagField :tags="clip.tags ?? []" @change="(tags) => attempt('clip.tags_set', { tags })" /></div>
    <div v-if="loop" v-tip="{ label: LAMPS[loop.lamp], description: `${loop.cm.toFixed(1)} cm, ${loop.deg.toFixed(1)}°, its speed jumping ${loop.speed.toFixed(0)} cm/s. ${LOOP_ABOUT}` }" :class="ROW" data-loop-gap>
      <span class="w-16 shrink-0 text-label">Loop</span><span :class="['size-2 shrink-0 rounded-full', LAMP[loop.lamp]]" :data-lamp="loop.lamp"></span>
      <span class="truncate tabular-nums">{{ loop.cm.toFixed(1) }} cm · {{ loop.deg.toFixed(0) }}°</span>
    </div>
  </div>
  <p v-else class="p-2 text-muted-foreground">No Clip shown</p>
</template>
