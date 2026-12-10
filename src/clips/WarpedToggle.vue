<script setup>
// Warped Time's header toggle, lit when on: the time editors show the Clip where it plays (Shift W). Its clock alone, as
// Blender's header toggles, unless `label`
import { Clock } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { clipEditor, shownWarp } from './editor.js';

const { label = false } = defineProps({ label: Boolean });
</script>

<template>
  <button v-tip="{ command: 'clip.warped_toggle', label: 'Warped Time', description: shownWarp ? 'Show the Clip where it plays, through its Time Warp: real time, still editable' : 'Show the Clip where it plays through a Time Warp; this Clip has none' }"
    type="button" :aria-pressed="clipEditor.warped" data-warped-toggle
    :class="['ml-1 flex h-row shrink-0 items-center gap-1 whitespace-nowrap rounded-widget', label ? 'px-1.5' : 'px-1', clipEditor.warped ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']"
    @click="run('clip.warped_toggle').catch(() => {})"><Clock class="size-3.5" /><template v-if="label">Warped Time</template></button>
</template>
