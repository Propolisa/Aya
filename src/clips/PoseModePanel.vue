<script setup>
// The Pose panel, while pose mode is on: the active bone and the selection, keying at the playhead, the selected
// bones' keys' interpolation, each button naming its key, and Auto IK, as Blender's Pose Options.
import { computed } from 'vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { clock } from '@/timeline/ruler.js';
import { clipEditor } from './editor.js';
import { bodyShown, keyMarks, poseMode } from './pose-mode.js';
import { toolSettings } from './tool-settings.js';
import { Check } from '@lucide/vue';

const attempt = (command, input = {}) => run(command, input).catch((e) => { clipEditor.status = e.message; });
const here = computed(() => keyMarks.value.find((k) => k.here));
const posed = computed(() => Object.keys(poseMode.live).length);
const ROW = 'flex min-h-row items-center gap-1', BUTTON = 'ui-button flex-1';
</script>

<template>
  <div class="flex flex-col gap-1 p-1 text-xs" data-pose-panel>
    <div :class="ROW"><span class="w-20 shrink-0 text-label">Active</span><span class="truncate text-text-hi" data-pose-active>{{ poseMode.active || 'None: click a bone' }}</span></div>
    <div :class="ROW"><span class="w-20 shrink-0 text-label">Selected</span><span class="truncate text-foreground">{{ poseMode.selected.length ? poseMode.selected.join(', ') : 'None' }}</span></div>
    <div :class="ROW"><span class="w-20 shrink-0 text-label">At {{ clock(clipEditor.time) }}</span>
      <span class="truncate text-muted-foreground">{{ here ? (here.lit ? 'Keyed' : 'Keyed, not these bones') : 'No key' }}{{ posed ? `, ${posed} posed` : '' }}</span></div>
    <template v-if="bodyShown">
      <div :class="ROW">
        <button v-tip="{ command: 'clip.key_insert' }" type="button" :class="BUTTON" :disabled="!poseMode.selected.length" @click="attempt('clip.key_insert')">Insert Key</button>
        <button v-tip="{ command: 'clip.key_delete' }" type="button" :class="BUTTON" :disabled="!here?.lit" @click="attempt('clip.key_delete')">Delete Key</button>
      </div>
      <div :class="ROW"><span class="w-20 shrink-0 text-label">Interpolation</span>
        <button v-for="interp in ['constant', 'linear', 'bezier']" :key="interp" v-tip="{ command: 'clip.key_interpolation_set', input: { interp } }" type="button" :class="BUTTON" :disabled="!poseMode.selected.length"
          @click="attempt('clip.key_interpolation_set', { interp })">{{ interp[0].toUpperCase() + interp.slice(1) }}</button>
      </div>
    </template>
    <p v-else class="m-0 text-muted-foreground">This Clip keeps no body of its own to key: make a new Clip to key it.</p>
    <button v-tip="{ command: 'tool.settings_toggle', input: { setting: 'autoIk' } }" type="button" role="checkbox" :aria-checked="toolSettings.autoIk" data-auto-ik
      class="group flex h-row items-center gap-1.5 rounded-widget px-1 text-left text-foreground hover:bg-widget" @click="attempt('tool.settings_toggle', { setting: 'autoIk' })">
      <span :class="['grid size-3.5 place-items-center rounded-sm', toolSettings.autoIk ? 'bg-selection text-selection-foreground' : 'bg-field group-hover:bg-field-hover']"><Check v-if="toolSettings.autoIk" class="size-3" :stroke-width="3" /></span>Auto IK
    </button>
    <div :class="ROW">
      <button v-tip="{ command: 'pose.rot_clear' }" type="button" :class="BUTTON" :disabled="!poseMode.selected.length" @click="attempt('pose.rot_clear')">Clear Rotation</button>
      <button v-tip="{ command: 'pose.loc_clear' }" type="button" :class="BUTTON" @click="attempt('pose.loc_clear')">Clear Location</button>
    </div>
  </div>
</template>
