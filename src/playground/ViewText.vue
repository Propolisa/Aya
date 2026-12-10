<script setup>
// Blender's text info over a 3D Viewport, fading as its sprite sheet blends in.
defineProps({ sheet: { type: Object, required: true } });
</script>

<template>
  <div class="pointer-events-none absolute top-2 left-3 z-[3] flex max-w-[70%] flex-col text-ui-sm text-foreground/80 tabular-nums [text-shadow:0_1px_2px_var(--window)]" :style="{ opacity: 1 - sheet.e }">
    <slot />
  </div>
</template>
