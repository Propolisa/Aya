<script setup>
// The Pose Composition overlay's panel beside the pointer (composition.js): the joint, then a row per step of the
// pipeline that changed it, largest first, each with its share as a bar. A row selects what it names; a source clip
// previews on hover and its span on the Timeline is chosen on click.
import { computed } from 'vue';
import { PanelRight, Pin, X } from '@lucide/vue';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import { vTip } from '@/ui/panels/tooltip.js';
import MovePreview from '@/motion/MovePreview.vue';
import { fixed, joint, openInSidebar, reveal, revealSource, sourceLabel, unpin } from './composition.js';

// (OFFSET: px from the pointer; WIDTH: px the panel takes, so near the view's right side it opens left of the pointer)
const SOURCES = 3, OFFSET = 16, WIDTH = 300;
const ORDER = 'Each step\'s change to this joint in pipeline order, given what the steps before it left: a later step can undo an earlier one. Degrees: its own turn. Cm: how far its end moved; with the chain on, its parents\' turns count too, by their falloff.';
// (shown over the view of `area`, when the joint is of its instance)
const props = defineProps({ area: { type: String, default: '' } });
const r = computed(() => joint.result), most = computed(() => Math.max(1e-6, ...(r.value?.rows.map((row) => row.impact) ?? [])));
// beside the pointer, toward the view's middle
const place = computed(() => {
  const [x, y] = joint.at, [w, h] = joint.view;
  return { left: `${x + OFFSET + WIDTH > w ? Math.max(0, x - OFFSET - WIDTH) : x + OFFSET}px`, [y > h / 2 ? 'bottom' : 'top']: `${y > h / 2 ? h - y + OFFSET : y + OFFSET}px` };
});
const sourcesOf = (row) => [...row.sources].sort((a, b) => b.share - a.share).slice(0, SOURCES);
const attempt = (p) => p?.catch?.(() => {});
</script>

<template>
  <div v-if="joint.area === props.area && joint.bone >= 0 && !joint.docked && (r || joint.note)" class="bl-ui absolute z-[4] flex w-72 flex-col gap-0.5 rounded-widget bg-menu p-1.5 text-ui text-menu-foreground shadow-lg"
    :class="joint.pinned ? 'pointer-events-auto' : 'pointer-events-none'" :style="place" data-pose-composition>
    <div class="flex items-center gap-1.5 pb-0.5">
      <span v-tip="{ label: 'Pose Composition', description: ORDER }" class="min-w-0 flex-1 truncate font-medium">{{ r?.joint }}</span>
      <span v-if="r" class="text-menu-muted tabular-nums">{{ fixed(r.total.deg) }}° from rest{{ r.chain ? ', chain' : '' }}{{ joint.paused ? ', paused' : '' }}</span>
      <button v-tip="{ label: 'Open in Sidebar', description: 'Every step, source and control for this joint, in the Joint tab of the 3D Viewport sidebar' }" type="button" class="grid size-4 place-items-center rounded-widget hover:bg-widget" data-open-sidebar @click="openInSidebar"><PanelRight class="size-3" /></button>
      <Pin v-if="joint.pinned" class="size-3 text-menu-muted" />
      <button v-if="joint.pinned" v-tip="{ label: 'Unpin', description: 'Follow the pointer again (Esc)' }" type="button" class="grid size-4 place-items-center rounded-widget hover:bg-widget" @click="unpin"><X class="size-3" /></button>
    </div>
    <div v-if="joint.via" class="text-ui-sm text-menu-muted" data-joint-via>{{ joint.via }} has no joint in the motion skeleton: it moves with {{ r?.joint }}, its own turn set when the Character is posed (Bone Weights shows it)</div>
    <div v-if="joint.note" class="text-menu-muted">{{ joint.note }}</div>
    <div v-for="row in r?.rows ?? []" :key="row.key" class="flex flex-col" :data-step="row.key">
      <button v-tip="{ label: row.label, description: row.targets.length ? `Aims: ${row.targets.join('; ')}` : 'Select it' }" type="button"
        class="grid grid-cols-[minmax(0,1fr)_4.5rem_5.5rem] items-center gap-1.5 rounded-widget px-1 text-left hover:bg-widget" @click="attempt(reveal(row))">
        <span class="truncate">{{ row.label }}</span>
        <span class="h-1.5 overflow-hidden rounded-full bg-field-inset"><span class="block h-full rounded-full bg-select" :style="{ width: `${100 * row.impact / most}%` }"></span></span>
        <span class="text-right text-menu-muted tabular-nums">{{ fixed(row.impact) }} cm, {{ fixed(row.deg) }}°</span>
      </button>
      <HoverCard v-for="s in sourcesOf(row)" :key="`${s.clip}${s.span}`" :open-delay="300" :close-delay="100">
        <HoverCardTrigger as-child>
          <button type="button" class="truncate rounded-widget pl-3 text-left text-ui-sm text-menu-muted hover:bg-widget hover:text-menu-foreground" data-source @click="attempt(revealSource())">{{ sourceLabel(s) }}</button>
        </HoverCardTrigger>
        <HoverCardContent side="right" class="bl-ui w-40 border-0 bg-tooltip p-1 text-ui-sm text-tooltip-foreground">
          <MovePreview :move="s" class="aspect-square" />
          <div class="pt-1 text-tooltip-muted">Click: its span on the Timeline</div>
        </HoverCardContent>
      </HoverCard>
      <span v-if="row.sources.length > SOURCES" class="pl-3 text-ui-sm text-menu-muted">and {{ row.sources.length - SOURCES }} more</span>
      <span v-for="t in row.targets.slice(0, 2)" :key="t" class="truncate pl-3 text-ui-sm text-menu-muted">{{ t }}</span>
    </div>
  </div>
</template>
