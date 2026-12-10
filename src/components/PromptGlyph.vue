<script setup>
// The control an action is bound to, as the device used last shows it: a keycap, a pad's face button in its colour (A,
// B, X, Y or ✕, ○, □, △), its other buttons as a plate; nothing by touch, where the button itself is tapped. device: shown
// as this kind of device shows it, not the one in hand; text: a control by its name, as a keycap.
import { computed } from 'vue';
import { keycaps, padGlyph } from '@/input/prompts.js';
import { used } from '@/input/devices.js';

const props = defineProps({ keyType: { type: String, default: null }, pad: { type: String, default: null }, text: { type: String, default: null }, device: { type: String, default: null }, small: { type: Boolean, default: false } });
const glyph = computed(() => {
  const kind = props.device ?? used.kind;
  if (kind === 'gamepad' && props.pad) return { kind: 'pad', ...padGlyph(props.pad) };
  if (props.text) return { kind: 'key', text: props.text };
  if (kind !== 'touch' && props.keyType) return { kind: 'key', text: keycaps(props.keyType) };
  return null;
});
const faceColour = computed(() => glyph.value?.face && `var(--${glyph.value.layout === 'playstation' ? 'ps' : 'pad'}-${glyph.value.face})`);
</script>

<template>
  <span v-if="glyph?.kind === 'key'" :class="['inline-grid place-items-center border border-keycap-edge bg-keycap font-sans font-bold whitespace-nowrap text-keycap-text shadow-[0_2px_6px_var(--hud-shade)]', small ? 'h-4.5 min-w-4.5 rounded-[4px] border-b-2 px-1 text-[0.65rem]' : 'h-7 min-w-7 rounded-[7px] border-b-[3px] px-1.5 text-[0.8rem]']" data-glyph="key">{{ glyph.text }}</span>
  <span v-else-if="glyph" :class="['inline-grid place-items-center rounded-full font-sans font-black whitespace-nowrap shadow-[0_2px_6px_var(--hud-shade),inset_0_-2px_0_rgba(0,0,0,0.25)]', small ? 'h-4.5 min-w-4.5 text-[0.62rem]' : 'h-7 min-w-7 text-[0.8rem]', !glyph.face && (small ? 'px-1.5' : 'px-2')]"
    :style="!glyph.face ? { background: 'var(--pad-other)', color: 'var(--hud-text)' } : glyph.layout === 'playstation' ? { background: 'var(--pad-other)', color: faceColour } : { background: faceColour, color: 'var(--pad-face-text)' }" :aria-label="glyph.name" data-glyph="pad">{{ glyph.text }}</span>
</template>
