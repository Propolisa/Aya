<script setup>
// A game overlay's button: its prompt glyph and label, run by its key, its pad button, a click or a tap, or by A or
// Return while it is the menu's focused button (the pointer focuses it too). Accent marks the choice the menu leads
// with, selected one switched on; small sits in a dense card. It slides in after the buttons above it (index), glows
// while focused and flashes as it runs.
import { computed } from 'vue';
import { flashed, focusOn, focused } from '@/input/prompts.js';
import PromptGlyph from './PromptGlyph.vue';

const props = defineProps({ action: { type: Object, required: true }, accent: { type: Boolean, default: false }, selected: { type: Boolean, default: false },
  small: { type: Boolean, default: false }, index: { type: Number, default: 0 } });
const lit = computed(() => flashed.id === props.action.id);
const isFocused = computed(() => focused.value === props.action.id);
const filled = computed(() => props.accent || props.selected);
</script>

<template>
  <button type="button" :style="{ '--i': index }"
    :class="['hud-in group relative flex items-center rounded-hud border text-left font-sans font-semibold tracking-wide transition-all duration-150 outline-none',
      small ? 'min-h-8 gap-2 px-2 py-1 text-[0.8rem]' : 'min-h-12 gap-3 px-3.5 py-2 text-[0.95rem]',
      filled ? 'border-transparent bg-hud-accent text-hud-accent-text' : 'border-hud-edge bg-hud-raised text-hud-text',
      isFocused ? 'hud-focus z-[1] scale-[1.02] border-transparent' : filled ? 'opacity-90' : 'hover:border-hud-accent',
      lit && 'scale-[0.97] brightness-125']"
    :data-action="action.id" :data-focused="isFocused || undefined" @pointerenter="$event.pointerType === 'mouse' && focusOn(action.id)" @click="action.run?.()">
    <PromptGlyph :key-type="action.key" :pad="action.pad" :small="small" />
    <span class="flex min-w-0 flex-col">
      <span>{{ action.label }}</span>
      <span v-if="action.hint" :class="['text-[0.75rem] font-medium tracking-normal', filled ? 'opacity-75' : 'text-hud-muted']">{{ action.hint }}</span>
    </span>
  </button>
</template>
