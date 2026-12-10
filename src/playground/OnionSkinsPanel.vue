<script setup>
// The 3D Viewport sidebar's Onion Skins, laid out as Blender's onion skin and motion path panels: how many ghosts show
// before and after the frame shown, each side's colour, how many seconds apart and whether they snap to those steps,
// how they are drawn, and how they fade and blend with distance (Viewport Overlays > Onion Skins shows them while
// paused).
import { z } from 'zod';
import Row from '@/ui/props/Row.vue';
import LayoutPanel from '@/ui/props/LayoutPanel.vue';
import { liveSetting } from '@/ui/props/live.js';
import { labelOf } from '@/ui/props/schema.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { run } from '@/aya.js';
import { OnionSkins, overlays } from './overlays.js';
import { sheetOf } from './sprite-sheet.js';
import { viewHere } from '../viewport/instances.js';

const ONION = OnionSkins.shape, SHOW = z.boolean().meta({ description: 'Show the Onion Skins overlay: the ghosts and Motion Curves about the frame shown, each on or off below' });
const SIDES = [
  { key: 'onionBefore', swatch: 'bg-onion-before', tip: { label: 'Past Colour', description: 'Ghosts before the frame shown are drawn in this colour, fading with their distance' } },
  { key: 'onionAfter', swatch: 'bg-onion-after', tip: { label: 'Future Colour', description: 'Ghosts after the frame shown are drawn in this colour, fading with their distance' } },
];
// (grouped as Blender's sub-panels: what Motion Curves draw, and how a drag on them edits)
const CURVES = ['onionCurvesOf', 'onionCurvesCount', 'onionCurveStyle', 'onionCurveColour', 'onionCurveWidth', 'onionCurveDash', 'onionCurveThin'], EDITING = ['onionCurveTool'];
// (the width and thinning only tubes and ribbons take; how far an edit reaches is the header's Proportional and Temporal
// Editing, tool-settings.js)
const curveShown = (k) => !['onionCurveWidth', 'onionCurveThin'].includes(k) || overlays.onionCurveStyle !== 'lines';
const schemaOf = (k) => ONION[k];
const LOOK = ['onionStyle', 'onionLit', 'onionBlueprintCell', 'onionBlueprintLine', 'onionOpacity', 'onionFade', 'onionFalloff', 'onionColourFade', 'onionColourTo', 'onionBlend'];
const SHEET_SETTINGS = ['onionSheet', 'onionSheetCell', 'onionSheetStyle', 'onionAlignRoot'];
const LOOK_FADE = ['onionOpacity', 'onionFade', 'onionFalloff', 'onionColourFade', 'onionColourTo', 'onionBlend'];
// (the settings only some styles take, shown while one of them is the style or the sheet's)
const ONLY = { onionLit: ['flat', 'blueprint'], onionBlueprintCell: ['blueprint'], onionBlueprintLine: ['blueprint'] };
const styled = (key) => !ONLY[key] || [overlays.onionStyle, overlays.onionSheetStyle].some((style) => ONLY[key].includes(style));
const live = liveSetting(overlays, (key, value) => run('view3d.onion_skins', { [key]: value }).catch(() => {}));
const curvesOn = (on) => run('view3d.onion_skins', { onionCurves: on }).catch(() => {});
const sheetOn = (on) => run('view3d.sprite_sheet', { show: on }).catch(() => {});
const show = (on) => run('view3d.overlay_toggle', { overlay: 'onion', show: on }).catch(() => {});
</script>

<template>
  <div class="flex flex-col gap-1 text-xs" data-onion-skins>
    <Row name="onion" :schema="SHOW" :model-value="overlays.onion" text="Show Onion Skins" @commit="show" />
    <Row name="onionGhosts" :schema="ONION.onionGhosts" :model-value="overlays.onionGhosts" v-bind="live('onionGhosts')" />
    <Row v-for="side in SIDES" :key="side.key" :name="side.key" :schema="ONION[side.key]" :model-value="overlays[side.key]" v-bind="live(side.key)">
      <template #label>
        <span v-tip="side.tip" :data-onion-swatch="side.key" class="mr-1.5 inline-block size-2.5 rounded-full align-middle" :class="side.swatch" />{{ labelOf(side.key, ONION[side.key]) }}
      </template>
    </Row>
    <Row name="onionEvery" :schema="ONION.onionEvery" :model-value="overlays.onionEvery" v-bind="live('onionEvery')" />
    <Row name="onionSnap" :schema="ONION.onionSnap" :model-value="overlays.onionSnap" v-bind="live('onionSnap')" />
    <LayoutPanel id="onion.display" label="Display" data-onion-group="display">
      <Row v-for="key in LOOK.filter((k) => styled(k) && !LOOK_FADE.includes(k))" :key :name="key" :schema="ONION[key]" :model-value="overlays[key]" v-bind="live(key)" />
      <LayoutPanel id="onion.fade" label="Fade" closed>
        <Row v-for="key in LOOK_FADE" :key :name="key" :schema="ONION[key]" :model-value="overlays[key]" v-bind="live(key)" />
      </LayoutPanel>
    </LayoutPanel>
    <LayoutPanel id="onion.curves" label="Motion Curves" :check="overlays.onionCurves" data-onion-group="curves" @check="curvesOn">
      <Row v-for="key in CURVES.filter(curveShown)" :key :name="key" :schema="ONION[key]" :model-value="overlays[key]" v-bind="live(key)" />
      <LayoutPanel id="onion.curves.editing" label="Editing">
        <Row v-for="key in EDITING.filter(curveShown)" :key :name="key" :schema="schemaOf(key)" :model-value="overlays[key]" v-bind="live(key)" />
      </LayoutPanel>
    </LayoutPanel>
    <LayoutPanel id="onion.sheet" label="Sprite Sheet" :check="sheetOf(viewHere()).on" closed data-onion-group="sheet" @check="sheetOn">
      <Row v-for="key in SHEET_SETTINGS" :key :name="key" :schema="ONION[key]" :model-value="overlays[key]" v-bind="live(key)" />
    </LayoutPanel>
  </div>
</template>
