<script setup>
// The Report Moment card over the 3D Viewport, clear of the character at its centre: the range and the Timeline's
// playhead, how to move and mark them, the picture of the moment, the text (typed, or spoken while the talk
// button is held), the quick tags, camera angles and its choices as button prompts for the device in hand.
import { computed, nextTick, ref, watch } from 'vue';
import { Mic, X } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { clock } from '@/timeline/ruler.js';
import { shownHistory, timeline } from '@/timeline/live.js';
import { used } from '@/input/devices.js';
import { dictation } from '@/speech/fields.js';
import PromptButton from '@/components/PromptButton.vue';
import PromptGlyph from '@/components/PromptGlyph.vue';
import { playtest, report, reportActions } from './report.commands.js';
import { TAGS } from './report.js';

const attempt = (name, input) => run(name, input).catch(() => {});
const byId = computed(() => Object.fromEntries(reportActions().map((a) => [a.id, a])));
const talks = computed(() => used.kind === 'gamepad' && playtest.padText === 'speech');
const field = ref(null);

// the range within the last minute kept, as fractions of the bar
const bar = computed(() => {
  timeline.version;
  const h = shownHistory(), r = timeline.range;
  if (!h?.count || !r) return null;
  const hi = h.head(), lo = Math.max(h.time(h.first), hi - 60), at = (t) => `${(100 * (t - lo)) / (hi - lo || 1)}%`;
  return { from: at(r.from), width: `${(100 * (r.to - r.from)) / (hi - lo || 1)}%`, at: at(timeline.time), length: `${(r.to - r.from).toFixed(1)} s`, start: clock(r.from), end: clock(r.to) };
});
const placeholder = computed(() => (talks.value ? 'Hold to talk, or type what you noticed' : 'Type what you noticed'));

// (the text field keeps the focus: every control is heard while typing, and the talk button speaks into it)
watch(() => report.open, (open) => open && nextTick(() => field.value?.focus()), { immediate: true });
const talk = (on) => attempt('timeline.report_dictate', { on });
</script>

<template>
  <section v-if="report.open" class="hud-panel-in absolute right-3 bottom-3 z-[5] flex w-[min(22rem,calc(100%-1.5rem))] max-sm:static max-sm:w-full max-sm:rounded-none max-sm:border-x-0 max-sm:border-b-0 max-sm:px-11 flex-col gap-2.5 rounded-hud border border-hud-edge bg-hud-back p-3 font-sans text-sm text-hud-text shadow-[0_16px_48px_var(--hud-shade)] backdrop-blur-xl"
    aria-label="Report Moment" data-report-moment>
    <header class="flex items-center gap-2">
      <span class="size-2 rounded-full bg-hud-accent shadow-[0_0_10px_var(--hud-glow)]" />
      <span class="font-bold tracking-[0.08em] uppercase">Report</span>
      <span v-if="bar" class="ml-auto text-xs text-hud-muted tabular-nums">{{ bar.start }} to {{ bar.end }}, {{ bar.length }}</span>
    </header>
    <div class="flex gap-2.5">
      <img v-if="report.picture" :src="report.picture" alt="The moment" class="h-14 w-auto shrink-0 rounded-[10px] object-cover" data-report-picture />
      <div class="flex min-w-0 flex-1 flex-col justify-center gap-2">
        <div v-if="bar" class="relative h-3 rounded-full bg-hud-raised" data-report-range>
          <div class="absolute inset-y-0 rounded-full bg-hud-accent/40" :style="{ left: bar.from, width: bar.width }" />
          <div class="absolute inset-y-[-3px] w-1 rounded-full bg-hud-accent" :style="{ left: bar.from }" />
          <div class="absolute inset-y-[-3px] w-1 -translate-x-full rounded-full bg-hud-accent" :style="{ left: `calc(${bar.from} + ${bar.width})` }" />
          <div :class="['absolute inset-y-[-4px] w-0.5 rounded-full', report.previewing ? 'bg-hud-text/70' : 'bg-hud-text shadow-[0_0_8px_var(--hud-glow)]']" :style="{ left: bar.at }" data-report-playhead />
        </div>
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-hud-muted">
          <span v-if="used.kind === 'gamepad'" class="flex items-center gap-1"><PromptGlyph pad="leftStick" small />Scrub</span>
          <span v-else class="flex items-center gap-1"><PromptGlyph :key-type="byId.earlier.key" small /><PromptGlyph :key-type="byId.later.key" small />Frame</span>
          <span class="flex items-center gap-1"><PromptGlyph :key-type="byId.start.key" :pad="byId.start.pad" small />Start</span>
          <span class="flex items-center gap-1"><PromptGlyph :key-type="byId.end.key" :pad="byId.end.pad" small />End</span>
          <span v-if="used.kind === 'gamepad'">hold to drag</span>
        </div>
      </div>
    </div>
    <div class="relative">
      <textarea ref="field" v-model="report.text" :placeholder="placeholder" rows="2"
        class="block min-h-16 w-full resize-none rounded-[12px] border border-hud-edge bg-hud-raised p-2.5 pr-10 text-sm text-hud-text placeholder:text-hud-muted outline-none focus:border-hud-accent focus:shadow-[0_0_14px_var(--hud-glow)]" data-report-text />
      <button v-tip="{ command: 'timeline.report_dictate', label: 'Hold to Talk' }" type="button" aria-label="Hold to talk"
        :class="['absolute top-2 right-2 grid size-7 place-items-center rounded-full', dictation.live?.state === 'listening' ? 'bg-hud-accent text-hud-accent-text shadow-[0_0_12px_var(--hud-glow)]' : 'text-hud-muted hover:bg-hud-back hover:text-hud-text']"
        @pointerdown.prevent="talk(true)" @pointerup="talk(false)" @pointerleave="dictation.live?.state === 'listening' && talk(false)"><Mic class="size-4" /></button>
    </div>
    <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Tags">
      <button v-for="t in TAGS" :key="t.id" v-tip="{ command: 'timeline.report_tag', label: t.label, description: t.describe }" type="button" :aria-pressed="report.tags.includes(t.id)"
        :class="['flex h-7 items-center gap-1.5 rounded-full border pr-2.5 pl-1 text-xs font-semibold transition-colors', report.tags.includes(t.id) ? 'border-transparent bg-hud-accent text-hud-accent-text' : 'border-hud-edge bg-hud-raised text-hud-text hover:border-hud-accent']"
        :data-tag="t.id" @click="byId[t.id].run()">
        <PromptGlyph :key-type="byId[t.id].key" :pad="t.pad" small />{{ t.label }}
      </button>
    </div>
    <div v-if="report.angles.length" class="flex items-center gap-1.5 overflow-x-auto" role="group" aria-label="Camera angles">
      <div v-for="(a, k) in report.angles" :key="k" class="relative shrink-0" data-report-angle>
        <img :src="a.picture" :alt="`Angle ${k + 1}`" class="h-10 w-auto rounded-[8px]" />
        <button v-tip="{ command: 'timeline.report_angle_remove' }" type="button" :aria-label="`Remove angle ${k + 1}`" class="absolute top-0.5 right-0.5 grid size-4 place-items-center rounded-full bg-hud-back text-hud-text"
          @click="attempt('timeline.report_angle_remove', { index: k })"><X class="size-3" /></button>
      </div>
    </div>
    <footer class="grid grid-cols-3 gap-1.5">
      <PromptButton v-tip="{ command: 'timeline.report_angle' }" :action="byId.angle" small data-report-capture />
      <PromptButton v-tip="{ command: 'timeline.report_cancel' }" :action="byId.cancel" small />
      <PromptButton v-tip="{ command: 'timeline.report_send' }" :action="byId.send" accent small data-report-send />
    </footer>
  </section>
</template>
