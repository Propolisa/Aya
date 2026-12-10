<script setup>
// The 3D Viewport header's Weight Paint toggle, while the Clip editor shows a Clip
import { PaintBucket } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { clipEditor } from './editor.js';
import { paint } from './influence-paint.js';
</script>

<template>
  <button v-if="clipEditor.path || paint.on" v-tip="{ command: 'clip.influence_paint' }" type="button" :aria-pressed="paint.on" data-influence-paint-toggle
    :class="['ml-1 flex h-row items-center gap-1 rounded-widget px-2', paint.on ? 'bg-selection text-selection-foreground' : 'bg-widget text-foreground hover:bg-widget-hover']"
    @click="run('clip.influence_paint').catch(() => {})"><PaintBucket class="size-3.5" />Weight Paint</button>
</template>
