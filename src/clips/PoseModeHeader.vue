<script setup>
// The 3D Viewport header's pose mode: a toggle while the Clip editor shows a Clip, and while it is on the Pose menu and
// the active bone's name.
import { Bone } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import MenuButton from '@/ui/MenuButton.vue';
import { clipEditor } from './editor.js';
import { poseMode } from './pose-mode.js';
</script>

<template>
  <div v-if="clipEditor.path || poseMode.on" class="flex items-center gap-1" data-pose-mode-header>
    <button v-tip="{ command: 'pose.mode_toggle' }" type="button" :aria-pressed="poseMode.on" data-pose-mode-toggle
      :class="['flex h-row items-center gap-1 rounded-widget px-2', poseMode.on ? 'bg-selection text-selection-foreground' : 'bg-widget text-foreground hover:bg-widget-hover']"
      @click="run('pose.mode_toggle').catch(() => {})"><Bone class="size-3.5" />Pose Mode</button>
    <template v-if="poseMode.on">
      <MenuButton menu="VIEW3D_MT_pose" />
      <span class="truncate text-text-hi" data-pose-active-bone>{{ poseMode.active || 'Click a bone' }}</span>
    </template>
  </div>
</template>
