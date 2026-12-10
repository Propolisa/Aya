<script setup>
// A binding's controls in the controls overlay (controls-of.js): each as its device shows it, an axis of four keys as a
// cluster, up over left, down and right.
import PromptGlyph from '@/components/PromptGlyph.vue';

defineProps({ entry: { type: Object, required: true }, device: { type: String, required: true }, small: { type: Boolean, default: false } });
// (the arrow keys drawn as arrows, as their keycaps print them)
const ARROWS = { 'key.ArrowUp': '↑', 'key.ArrowLeft': '←', 'key.ArrowDown': '↓', 'key.ArrowRight': '→' };
const padControl = (glyph) => (glyph.startsWith('pad.') ? glyph.slice(4).replace(/\.(\w)/g, (_, c) => c.toUpperCase()) : null);
</script>

<template>
  <span v-if="entry.axis" class="inline-grid grid-cols-3 justify-items-center gap-0.5">
    <PromptGlyph v-for="(g, i) in entry.glyphs" :key="g" :class="['col-start-2', 'col-start-1'][i]" :device="device" :pad="padControl(g)" :text="ARROWS[g] ?? entry.names[i]" :small="small" />
  </span>
  <span v-else class="inline-flex gap-1">
    <PromptGlyph v-for="(g, i) in entry.glyphs" :key="g" :device="device" :pad="padControl(g)" :text="entry.names[i]" :small="small" />
  </span>
</template>
