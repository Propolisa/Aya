<script setup>
import { toasts } from './toast.js';
</script>

<template>
  <div class="bl-ui pointer-events-none fixed bottom-10 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-1.5" aria-live="polite">
    <div v-for="t in toasts" :key="t.id" role="status" class="flex max-w-96 flex-col gap-0.5 rounded-md bg-tooltip px-3 py-2 text-xs text-tooltip-foreground shadow-lg" data-toast>
      <span class="font-semibold">{{ t.text }}</span>
      <span v-if="t.hint" class="text-tooltip-muted">{{ t.hint }}</span>
    </div>
  </div>
</template>
