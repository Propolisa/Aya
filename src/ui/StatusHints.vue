<script setup>
// The status bar's hints (ui.hints): a mouse button's picture or a key, then what it does; with a pad in hand, the pad
// button of a hint that has one (an action layer's: input/prompts.js).
import { ui } from './registry.js';
import { used } from '@/input/devices.js';
import PromptGlyph from '@/components/PromptGlyph.vue';

const BUTTON = { LMB: 0, MMB: 1, RMB: 2 };
const mouse = (keys) => BUTTON[keys.split(' ').find((k) => k in BUTTON)];
// (an action layer's hint, which has a pad field, shows for the device in hand only)
const shown = (hint) => !('pad' in hint) || (used.kind === 'gamepad' ? !!hint.pad : !!hint.keys);
const rest = (keys) => keys.split(' ').filter((k) => !(k in BUTTON)).join(' ');
</script>

<template>
  <div class="bl-ui flex min-w-0 items-center gap-3 overflow-hidden whitespace-nowrap text-muted-foreground">
    <span v-for="(hint, i) in ui.hints.filter(shown)" :key="i" class="flex items-center gap-1">
      <PromptGlyph v-if="used.kind === 'gamepad' && hint.pad" :pad="hint.pad" small />
      <svg v-else-if="mouse(hint.keys) !== undefined" viewBox="0 0 12 16" class="h-3.5 w-2.5 shrink-0" fill="none" stroke="currentColor" aria-hidden="true">
        <rect x="0.5" y="0.5" width="11" height="15" rx="5.5" />
        <path v-if="mouse(hint.keys) === 0" d="M6 0.5 A5.5 5.5 0 0 0 0.5 6 V7 H6 Z" fill="currentColor" />
        <path v-else-if="mouse(hint.keys) === 2" d="M6 0.5 A5.5 5.5 0 0 1 11.5 6 V7 H6 Z" fill="currentColor" />
        <rect v-else x="5" y="2.5" width="2" height="4" rx="1" fill="currentColor" />
      </svg>
      <kbd v-if="used.kind !== 'gamepad' && rest(hint.keys)" class="rounded-sm bg-widget px-1 font-sans text-foreground">{{ rest(hint.keys) }}</kbd>
      <span class="text-foreground">{{ hint.label }}</span>
    </span>
  </div>
</template>
