<script setup>
// The time selection's two ends as handles over a time editor, a bar with a grip on the ruler, lit on hover; a drag
// resizes the selection (span.js clip.span_resize).
import { vTip } from '@/ui/panels/tooltip.js';
import { clipEditor, pxAt } from './editor.js';

const TIP = { command: 'clip.span_resize', description: 'Drag to move this end; Alt retimes what lies in the selection, R ripples what comes after' };
</script>

<template>
  <template v-if="clipEditor.span">
    <div v-for="side in ['from', 'to']" :key="side" v-tip="TIP" data-view2d="clip-time" data-keymap="Clip Span" :data-span-edge="side"
      class="group absolute inset-y-0 z-10 flex w-4 -translate-x-1/2 cursor-ew-resize touch-none justify-center" :style="{ left: `${pxAt(clipEditor.span[side])}px` }">
      <div class="h-full w-0.5 bg-select group-hover:w-1"></div>
      <div class="absolute top-0 h-header w-2.5 rounded-sm bg-select group-hover:bg-text-hi"></div>
    </div>
  </template>
</template>
