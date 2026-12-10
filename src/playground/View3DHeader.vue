<script setup>
// The 3D Viewport header: what it shows (Play or a Clip), its modes; on its right as Blender's, for Play the views as one
// row of toggles beside the popover that picks how the follow camera handles occlusion and the camera's pivot; then the
// sprite sheet and the overlays, a toggle for all of them beside the popover that sets each.
import { Check, ChevronDown, Eye, LayoutGrid, Layers2, Map as MapIcon, Orbit, PersonStanding, Shirt, Smile, Video } from '@lucide/vue';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { weights } from './composition.js';
import { run, state } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { OVERLAYS, overlays } from './overlays.js';
import { CAMERAS, stageState } from '../viewport/view.js';
import { viewMode } from './camera.js';
import { sheetOf } from './sprite-sheet.js';
import { viewIn } from '../viewport/instances.js';
import { CAMERA_PRESETS, PIVOTS, playCamera } from '@/motion/camera.js';
import { cameraPresetOf } from './camera.ui.js';
import PoseModeHeader from '@/clips/PoseModeHeader.vue';
import ViewHeader from '@/nodes/ViewHeader.vue';
import InfluenceHeader from '@/clips/InfluenceHeader.vue';
import ProportionalHeader from '@/clips/ProportionalHeader.vue';

import { SHOWS, showsIn } from './shows.js';

defineProps({ area: { type: String, default: '' } });
const ICONS = { follow: Video, free: Orbit, first: Eye, top: MapIcon };
const PIVOT_ICONS = [['head', 'Head', Smile], ['torso', 'Torso', Shirt], ['body', 'Full Body', PersonStanding]];
const SECTIONS = Object.entries(Object.groupBy(OVERLAYS, (o) => o.section));
const attempt = (name, input) => run(name, input).catch(() => {});
const toggle = (on) => ['grid size-row place-items-center', on ? 'bg-selection text-selection-foreground' : 'bg-widget text-foreground hover:bg-widget-hover'];
</script>

<template>
  <div class="contents">
    <div class="mr-1.5 flex gap-px" role="group" aria-label="Shows" data-view3d-shows>
      <button v-for="(label, shows) in SHOWS" :key="shows" v-tip="{ command: 'view3d.shows_set', input: { shows }, label: `Show ${label}` }" type="button"
        :aria-pressed="showsIn(area) === shows" :class="['h-row px-1.5 first:rounded-l-widget last:rounded-r-widget', showsIn(area) === shows ? 'bg-selection text-selection-foreground' : 'bg-widget text-foreground hover:bg-widget-hover']"
        @click="attempt('view3d.shows_set', { shows, area })">{{ label }}</button>
    </div>
    <PoseModeHeader />
    <ViewHeader />
    <InfluenceHeader />
    <span data-spacer class="flex-1"></span>
    <ProportionalHeader class="mx-1.5" />
    <span class="flex-1"></span>
    <template v-if="showsIn(area) === 'play'">
    <div class="flex gap-px" role="group" aria-label="Camera">
      <button v-for="c in CAMERAS" :key="c.mode" v-tip="{ command: 'view3d.camera_set', input: { mode: c.mode }, label: c.mode === 'free' ? 'Free View' : `${c.label} Camera`, description: c.describe }" type="button"
        :aria-pressed="viewMode() === c.mode" :disabled="!stageState.ready" :class="[toggle(viewMode() === c.mode), 'first:rounded-l-widget disabled:opacity-50']"
        @click="attempt('view3d.camera_set', { mode: c.mode })"><component :is="ICONS[c.mode]" class="size-3.5" /></button>
      <Popover>
        <PopoverTrigger as-child>
          <button v-tip="{ label: 'Occlusion', description: 'How the follow camera handles what stands between it and the character' }" type="button" class="grid h-row w-4 place-items-center rounded-r-widget bg-widget hover:bg-widget-hover"><ChevronDown class="size-3" /></button>
        </PopoverTrigger>
        <PopoverContent align="end" :side-offset="4" class="bl-ui flex w-56 flex-col gap-0.5 bg-menu p-2 text-ui text-menu-foreground">
          <div class="pb-1 font-medium">Occlusion</div>
          <button v-for="(p, id) in CAMERA_PRESETS" :key="id" v-tip="{ command: 'camera.preset_apply', input: { preset: id }, label: p.name, description: p.describe }" type="button" role="menuitemradio" :aria-checked="cameraPresetOf(state) === id"
            class="group flex h-row items-center gap-1.5 rounded-widget px-1 text-left hover:bg-widget" @click="attempt('camera.preset_apply', { preset: id })">
            <span :class="['grid size-3.5 place-items-center rounded-full', cameraPresetOf(state) === id ? 'bg-selection text-selection-foreground' : 'bg-field group-hover:bg-field-hover']">
              <Check v-if="cameraPresetOf(state) === id" class="size-3" :stroke-width="3" />
            </span>{{ p.name }}
          </button>
          <button v-tip="{ command: 'properties.context', input: { context: 'cameras' }, label: 'Camera Properties' }" type="button" class="mt-1 flex h-row items-center rounded-widget px-1 text-left text-menu-muted hover:bg-widget hover:text-menu-foreground"
            @click="attempt('properties.context', { context: 'cameras' })">Camera Properties</button>
        </PopoverContent>
      </Popover>
    </div>
    <div class="ml-1.5 flex gap-px" role="group" aria-label="Camera Pivot" data-camera-pivot>
      <button v-for="[pivot, label, icon] in PIVOT_ICONS" :key="pivot" v-tip="{ command: 'camera.pivot_set', input: { pivot }, label: `Pivot on ${label}`, description: PIVOTS[pivot] }" type="button"
        :aria-pressed="playCamera(state).pivot === pivot" :class="[toggle(playCamera(state).pivot === pivot), 'first:rounded-l-widget last:rounded-r-widget']"
        @click="attempt('camera.pivot_set', { pivot })"><component :is="icon" class="size-3.5" /></button>
    </div>
    </template>
    <button v-tip="{ command: 'view3d.sprite_sheet', label: 'Sprite Sheet', description: 'Lay the onion skins out as a sprite sheet on white, the frame shown in the centre cell; again, everything glides back' }" type="button" data-sprite-sheet
      :aria-pressed="sheetOf(viewIn(area)).on" :disabled="!viewIn(area)" :class="[toggle(sheetOf(viewIn(area)).on), 'ml-1.5 rounded-widget disabled:opacity-50']" @click="attempt('view3d.sprite_sheet', {})"><LayoutGrid class="size-3.5" /></button>
    <div class="ml-1.5 flex gap-px">
      <button v-tip="{ command: 'view3d.overlay_toggle', input: { overlay: 'show' }, label: 'Show Overlays' }" type="button" :aria-pressed="overlays.show"
        :class="[toggle(overlays.show), 'rounded-l-widget']" @click="attempt('view3d.overlay_toggle', { overlay: 'show' })"><Layers2 class="size-3.5" /></button>
      <Popover>
        <PopoverTrigger as-child>
          <button v-tip="{ label: 'Overlays', description: 'Choose what is drawn over the scene' }" type="button" class="grid h-row w-4 place-items-center rounded-r-widget bg-widget hover:bg-widget-hover"><ChevronDown class="size-3" /></button>
        </PopoverTrigger>
        <PopoverContent align="end" :side-offset="4" class="bl-ui flex w-80 flex-col gap-1 bg-menu p-2 text-ui text-menu-foreground">
          <div class="pb-1 font-medium">Viewport Overlays</div>
          <section v-for="[section, list] in SECTIONS" :key="section" class="grid grid-cols-2 gap-x-2 gap-y-0.5 border-t border-border/60 pt-1 pb-1" :data-overlay-section="section">
            <div class="col-span-2 flex h-row items-center text-xs text-panel-title">{{ section }}</div>
            <button v-for="o in list" :key="o.id" v-tip="{ label: o.label, description: o.describe, command: 'view3d.overlay_toggle' }" type="button" role="checkbox" :aria-checked="overlays[o.id]"
              :class="['group flex h-row items-center gap-1.5 rounded-widget px-1 text-left hover:bg-widget', !overlays.show && !o.always && 'opacity-50']"
              @click="attempt('view3d.overlay_toggle', { overlay: o.id, show: !overlays[o.id] })">
              <span :class="['grid size-3.5 place-items-center rounded-sm', overlays[o.id] ? 'bg-selection text-selection-foreground' : 'bg-field group-hover:bg-field-hover']">
                <Check v-if="overlays[o.id]" class="size-3" :stroke-width="3" />
              </span>{{ o.label }}
            </button>
            <div v-if="list.some((o) => o.id === 'weights') && overlays.weights" class="col-span-2 flex flex-col gap-0.5 pl-5" data-bone-weights>
              <Select :model-value="weights.bone || undefined" @update:model-value="(bone) => attempt('view3d.bone_weights', { bone })">
                <SelectTrigger v-tip="{ label: 'Bone', description: 'The bone shown: hover the mesh, click to keep it, Esc to hover again', command: 'view3d.bone_weights' }" size="sm" class="h-row w-full gap-1 rounded-widget border-0 bg-widget px-2 text-ui">
                  <SelectValue :placeholder="weights.names.length ? 'Hover the mesh' : 'No mesh shown'" />
                </SelectTrigger>
                <SelectContent class="max-h-72"><SelectItem v-for="n in weights.names" :key="n" :value="n">{{ n }}</SelectItem></SelectContent>
              </Select>
            </div>
          </section>
        </PopoverContent>
      </Popover>
    </div>
  </div>
</template>
