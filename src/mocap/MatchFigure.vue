<script setup>
// The Mocap layer's Body Match: each part of the body on one scale from its animation through your pose to your
// touches, a gradient the figure (you, facing the camera) is coloured along. Hovering a part highlights it on the
// Character. `compact`: only the small figure, for a header. Each part shows its Paint Capture weights' mean, and moving
// its slider brings them to it (match.js withScale); it commits { match, weights }, or in Properties (`path`, the
// layer's match) sets them on the layer itself.
import { computed, onBeforeUnmount, reactive } from 'vue';
import { vTip } from '@/ui/panels/tooltip.js';
import { PARTS, ROOTS, SCALE, drivenOf, keysOf, scaleOf, topOf, withScale } from './match.js';
import { run, state } from '@/aya.js';
import { getAt, parsePath } from '@/core/paths.js';
import { hovered } from './highlight.js';

const props = defineProps({ schema: Object, modelValue: { type: Object, default: () => ({}) }, label: String, path: String, compact: Boolean, weights: { type: Object, default: null } });
const emit = defineEmits(['commit']);
const SHAPES = {
  head: { circle: { cx: 30, cy: 9, r: 7 } },
  torso: { rect: { x: 22, y: 18, width: 16, height: 31, rx: 3 } },
  right_arm: { rect: { x: 13, y: 19, width: 8, height: 27, rx: 3 } },
  left_arm: { rect: { x: 39, y: 19, width: 8, height: 27, rx: 3 } },
  right_hand: { circle: { cx: 17, cy: 51, r: 4.2 } },
  left_hand: { circle: { cx: 43, cy: 51, r: 4.2 } },
  legs: { path: { d: 'M23 50h6.5v44h-6.5z M30.5 50h6.5v44h-6.5z' } },
  face: { ellipse: { cx: 30, cy: 9.5, rx: 3.6, ry: 4.2 } },
};
// the scale's colours: the animation's, your pose's and your touches'
const STOPS = ['var(--widget)', 'var(--select)', 'var(--good)'];
const colourAt = (v) => (v <= 1 ? `color-mix(in oklab, ${STOPS[1]} ${v * 100}%, ${STOPS[0]})` : `color-mix(in oklab, ${STOPS[2]} ${(v - 1) * 100}%, ${STOPS[1]})`);
const track = (part) => `linear-gradient(to right, ${STOPS.slice(0, topOf(part) + 1).join(', ')})`;
// a slider's value while it is dragged, committed when let go
const dragging = reactive({});
// (in Properties, the layer's settings hold its weights beside its match)
const settingsPath = computed(() => props.path?.replace(/\.match$/, ''));
const weights = computed(() => (props.path ? getAt(state.value, parsePath(settingsPath.value))?.weights : props.weights) ?? {});
const shown = computed(() => drivenOf(props.modelValue, weights.value));
const valueOf = (part) => dragging[part] ?? scaleOf(shown.value, part);
// (a part whose bones are painted unevenly says so)
const uneven = (part) => keysOf(part).some((k) => k in weights.value);
const paintWord = (part) => (uneven(part) ? ', painted' : '');
const commit = (part) => {
  if (!(part in dragging)) return;
  const set = withScale(props.modelValue, weights.value, part, dragging[part]); delete dragging[part];
  if (props.path) run('data.set', { path: settingsPath.value, value: { ...getAt(state.value, parsePath(settingsPath.value)), ...set } });
  else emit('commit', set);
};
const wordFor = (v) => (v === 0 ? 'Animation' : v < 1 ? `${Math.round(v * 100)}% your pose` : v === 1 ? 'Your pose' : `Your pose, ${Math.round((v - 1) * 100)}% touches`);
const hover = (part) => { hovered.part = part; };
onBeforeUnmount(() => { hovered.part = null; });
</script>

<template>
  <svg v-if="compact" viewBox="0 0 60 96" class="h-(--row) w-auto" aria-hidden="true">
    <component :is="Object.keys(shape)[0]" v-for="(shape, part) in SHAPES" :key="part" v-bind="Object.values(shape)[0]" :fill="colourAt(valueOf(part))" stroke="var(--outline)" stroke-width="0.8" />
  </svg>
  <div v-else class="bl-ui flex flex-col gap-3 text-ui">
    <div class="flex items-center gap-3">
      <figure class="m-0 flex shrink-0 flex-col items-center">
        <svg viewBox="-8 0 76 96" class="h-32 w-auto" aria-label="Body Match">
          <text x="-7" y="36" class="fill-text-label text-[9px]">R</text>
          <text x="61" y="36" class="fill-text-label text-[9px]">L</text>
          <component :is="Object.keys(shape)[0]" v-for="(shape, part) in SHAPES" :key="part" v-bind="Object.values(shape)[0]" :data-part="part" :fill="colourAt(valueOf(part))"
            :stroke="hovered.part === part ? 'var(--text-hi)' : 'var(--outline)'" :stroke-width="hovered.part === part ? 1.5 : 0.8" @pointerenter="hover(part)" @pointerleave="hover(null)">
            <title>{{ PARTS[part].label }}: {{ wordFor(valueOf(part)) }}{{ paintWord(part) }}</title>
          </component>
        </svg>
        <figcaption class="text-xs whitespace-nowrap text-label">You, facing the camera</figcaption>
      </figure>
      <ol class="m-0 flex list-none flex-col gap-2 p-0 text-xs">
        <li v-for="(s, i) in SCALE" :key="s.at" class="flex gap-1.5">
          <span class="mt-0.5 size-2.5 shrink-0 rounded-sm shadow-[inset_0_0_0_1px_var(--outline)]" :style="{ background: STOPS[i] }" />
          <div><b class="text-text-hi">{{ s.label }}</b><div class="text-label">{{ s.tip }}</div></div>
        </li>
      </ol>
    </div>
    <div class="flex flex-col gap-1.5" data-mocap-parts>
      <div class="grid grid-cols-[5rem_1fr] text-xs text-label">
        <span />
        <div class="flex justify-between"><span>Animation</span><span>Your pose</span><span>Your touches</span></div>
      </div>
      <label v-for="(p, part) in PARTS" :key="part" class="grid grid-cols-[5rem_1fr] items-center rounded-widget px-0.5" :class="hovered.part === part && 'bg-widget'"
        :data-mocap-part="part" :title="`${p.label}: ${wordFor(valueOf(part))}`" @pointerenter="hover(part)" @pointerleave="hover(null)">
        <span :class="valueOf(part) ? 'text-text-hi' : 'text-label'">{{ p.label }}</span>
        <div :style="{ width: `${topOf(part) * 50}%` }">
          <input type="range" min="0" :max="topOf(part)" step="0.05" :value="valueOf(part)" :aria-label="`${p.label}: from its animation to your ${topOf(part) > 1 ? 'touches' : 'pose'}`"
            :aria-valuetext="wordFor(valueOf(part))" class="h-row w-full cursor-pointer appearance-none bg-transparent
              [&::-webkit-slider-runnable-track]:h-2 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-(image:--track)
              [&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-text-hi [&::-webkit-slider-thumb]:shadow-[0_0_0_2px_var(--outline)]
              [&::-moz-range-track]:h-2 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-(image:--track) [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-text-hi"
            :style="{ '--track': track(part) }" @input="dragging[part] = +$event.target.value" @change="commit(part)">
        </div>
      </label>
      <div class="grid grid-cols-[5rem_1fr] items-center px-0.5" data-mocap-root>
        <span class="text-label">Root</span>
        <div class="flex gap-px rounded-widget bg-widget">
          <button v-for="(r, v) in ROOTS" :key="v" v-tip="{ label: r.label, description: r.tip }" type="button" :class="['flex-1 rounded-widget px-1 hover:bg-widget-hover', (modelValue.root ?? 'place') === v && 'bg-select text-text-hi']"
            :aria-pressed="(modelValue.root ?? 'place') === v" @click="path ? run('data.set', { path: `${settingsPath}.match.root`, value: v }) : emit('commit', { match: { ...modelValue, root: v }, weights })">{{ r.label }}</button>
        </div>
      </div>
    </div>
  </div>
</template>
