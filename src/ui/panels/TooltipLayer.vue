<script setup>
import { nextTick, ref, watch } from 'vue';
import { tip } from './tooltip.js';

const el = ref(null), at = ref({});
const MARGIN = 4;
watch(tip, async (t) => {
  if (!t) return;
  at.value = { left: `${t.rect.left}px`, top: `${t.rect.bottom + MARGIN}px` };
  await nextTick();
  const box = el.value.getBoundingClientRect();
  const left = Math.max(MARGIN, Math.min(t.rect.left, innerWidth - box.width - MARGIN));
  const top = t.rect.bottom + MARGIN + box.height > innerHeight ? t.rect.top - box.height - MARGIN : t.rect.bottom + MARGIN;
  at.value = { left: `${left}px`, top: `${top}px` };
});
</script>

<template>
  <div v-if="tip" ref="el" role="tooltip" class="bl-ui pointer-events-none fixed z-50 flex max-w-96 flex-col gap-1 rounded-md bg-tooltip px-2.5 py-2 text-xs text-tooltip-foreground shadow-lg" :style="at">
    <div class="font-medium">{{ tip.label }}</div>
    <div v-if="tip.description" class="whitespace-pre-line text-tooltip-muted">{{ tip.description }}</div>
    <div v-if="tip.source" :class="tip.custom ? 'text-overridden' : 'text-tooltip-muted'">{{ tip.source }}</div>
    <div v-if="tip.path || tip.command || tip.keys" class="flex flex-col font-mono text-tooltip-muted opacity-80">
      <span v-if="tip.keys">Shortcut: {{ tip.keys }}</span>
      <span v-if="tip.path">Path: {{ tip.path }}</span>
      <span v-if="tip.command">Command: {{ tip.command }}</span>
    </div>
  </div>
</template>
