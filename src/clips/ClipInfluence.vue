<script setup>
// Over the 3D Viewport's top left while a Clip editor shows a Clip: that the Character plays it (and over what), with a
// toggle for the Clip editor's influence, so the Character can be seen as it plays without it.
import { computed } from 'vue';
import { Eye, EyeOff, Film } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { parsePath } from '@/core/paths.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { clipEditor } from './editor.js';
import { valueAt } from './library.js';
import { REST } from './preview.js';

const name = computed(() => clipEditor.path && (valueAt(state.value, parsePath(clipEditor.path))?.name || clipEditor.path.slice(7, -2)));
const over = computed(() => (clipEditor.base === REST ? 'alone' : clipEditor.base ? `over ${clipEditor.base}` : 'over its motion'));
</script>

<template>
  <button v-if="clipEditor.shown && clipEditor.path" v-tip="{ command: 'clip.influence_toggle', label: clipEditor.influence ? 'Clip Editor On' : 'Clip Editor Off' }" type="button"
    :aria-pressed="clipEditor.influence" data-clip-influence
    :class="['pointer-events-auto mb-0.5 flex h-row max-w-full items-center gap-1.5 self-start rounded-widget px-1.5 [text-shadow:none]', clipEditor.influence ? 'bg-select text-text-hi' : 'bg-widget/80 text-muted-foreground line-through decoration-1']"
    @click="run('clip.influence_toggle').catch(() => {})">
    <component :is="clipEditor.influence ? Eye : EyeOff" class="size-3.5 shrink-0" /><Film class="size-3.5 shrink-0" />
    <span class="truncate">Editing {{ name }}, {{ over }}</span>
  </button>
</template>
