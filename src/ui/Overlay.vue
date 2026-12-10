<script setup>
// Everything drawn over the screen: open menus, a command's dialog, the offer to pick up unsaved work, the reset's
// question, Use on Phone, tooltips, a selection gesture and a drag and drop (what it carries, what takes it, where).
import { levels, tip } from './menu.js';
import { dialog } from './dialog.js';
import { gesture } from './input/gestures.js';
import { dragging } from './input/dnd.js';
import MenuPopup from './MenuPopup.vue';
import PropsDialog from './PropsDialog.vue';
import TooltipLayer from './panels/TooltipLayer.vue';
import RecoveryPrompt from '@/store/RecoveryPrompt.vue';
import ResetPrompt from './preferences/ResetPrompt.vue';
import PhoneDialog from './phone/PhoneDialog.vue';
import PhonePrompt from './phone/PhonePrompt.vue';

const tipStyle = (rect) => ({ left: `${rect.left + 16}px`, top: `${rect.bottom + 4}px` });
</script>

<template>
  <Teleport to="body">
    <MenuPopup v-for="(menu, i) in levels" :key="menu.uid" :menu="menu" :level="i" />
    <PropsDialog v-if="dialog" :dialog="dialog" />
    <RecoveryPrompt />
    <ResetPrompt />
    <PhoneDialog />
    <PhonePrompt />
    <TooltipLayer />
    <template v-if="dragging.items">
      <div v-if="dragging.rect" class="pointer-events-none fixed z-50 rounded-area bg-select/25 outline-2 -outline-offset-2 outline-select" data-drop-area
        :style="{ left: `${dragging.rect.left}px`, top: `${dragging.rect.top}px`, width: `${dragging.rect.width}px`, height: `${dragging.rect.height}px` }" />
      <div class="bl-ui pointer-events-none fixed z-50 max-w-96 truncate rounded-widget bg-popover px-2 py-1 text-xs shadow-lg" data-drag-label
        :class="dragging.box ? 'text-popover-foreground' : 'text-muted-foreground'" :style="{ left: `${dragging.x + 14}px`, top: `${dragging.y + 14}px` }">{{ dragging.label }}</div>
    </template>
    <div v-if="tip?.rect" class="bl-ui pointer-events-none fixed z-50 max-w-80 rounded-md border bg-popover px-2 py-1.5 text-xs text-popover-foreground shadow-lg" :style="tipStyle(tip.rect)">
      <div>{{ tip.row.describe }}</div>
      <div class="mt-0.5 font-mono text-ui-sm text-muted-foreground">{{ tip.row.command }} {{ JSON.stringify(tip.row.input) === '{}' ? '' : JSON.stringify(tip.row.input) }}</div>
    </div>
    <svg v-if="gesture" class="pointer-events-none fixed inset-0 z-50 size-full" :class="gesture.subtract ? 'text-gesture-subtract' : 'text-gesture'"
      fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1" stroke-dasharray="4 3">
      <rect v-if="gesture.kind === 'box'" :x="gesture.x0 + 0.5" :y="gesture.y0 + 0.5" :width="gesture.x1 - gesture.x0" :height="gesture.y1 - gesture.y0" />
      <circle v-else-if="gesture.kind === 'circle'" :cx="gesture.x" :cy="gesture.y" :r="gesture.radius" />
      <polygon v-else-if="gesture.kind === 'lasso'" :points="gesture.points.map((p) => p.join(',')).join(' ')" />
      <g v-else-if="gesture.kind === 'cross'" fill="none">
        <line x1="0" :y1="gesture.y + 0.5" x2="100%" :y2="gesture.y + 0.5" />
        <line :x1="gesture.x + 0.5" y1="0" :x2="gesture.x + 0.5" y2="100%" />
      </g>
    </svg>
  </Teleport>
</template>
