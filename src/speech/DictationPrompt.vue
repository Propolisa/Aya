<script setup>
// The talk prompt by the free-text field focused: for a player on the pad, hold RB to speak into it; for anyone, what the
// dictation is doing while it runs. A keyboard player who does not talk sees none of it.
import { computed, ref, watch } from 'vue';
import { used } from '@/input/devices.js';
import { playtest } from '@/playtest/settings.js';
import PromptGlyph from '@/components/PromptGlyph.vue';
import { TALK, dictation } from './fields.js';

const place = ref(null);
const busy = computed(() => ['loading', 'listening', 'finishing', 'error'].includes(dictation.live?.state));
const shown = computed(() => !!dictation.field && (busy.value || (used.kind === 'gamepad' && playtest.padText === 'speech')));
const state = computed(() => ({ loading: `Loading speech ${Math.round(100 * (dictation.live?.progress ?? 0))}%`, listening: 'Listening…', finishing: 'Finishing…', error: 'Speech is off' }[dictation.live?.state] ?? 'Hold to talk'));
// (in a text box's lower right corner; under a single line field, or over it when it sits low on the screen)
const INSIDE = 96;
watch(() => shown.value && dictation.field, (field) => {
  if (!field) return (place.value = null);
  const r = field.getBoundingClientRect(), right = `${innerWidth - r.right + 6}px`;
  place.value = r.height >= INSIDE ? { right, top: `${r.bottom - 42}px` } : { right, top: `${r.bottom + 44 < innerHeight ? r.bottom + 6 : r.top - 40}px` };
}, { immediate: true });
</script>

<template>
  <div v-if="shown && place" class="pointer-events-none fixed z-[60] flex items-center gap-2 rounded-full border border-hud-edge bg-hud-back py-1 pr-3.5 font-sans text-sm font-semibold text-hud-text shadow-[0_8px_24px_var(--hud-shade)] backdrop-blur-md"
    :class="[used.kind === 'gamepad' ? 'pl-1' : 'pl-3.5', dictation.live?.state === 'listening' && 'shadow-[0_0_0_2px_var(--hud-accent),0_0_20px_var(--hud-glow)]']" :style="place" data-dictation-prompt>
    <PromptGlyph v-if="used.kind === 'gamepad'" :pad="TALK" />
    <span :class="dictation.live?.state === 'listening' && 'text-hud-accent'">{{ state }}</span>
  </div>
</template>
