<script setup>
// The 3D Viewport sidebar's Background Images, as Blender's: Add Image, then each image's own sub-panel (shown or not,
// removed) with where it shows, how it is drawn and placed, for a movie or GIF how it keeps time, and its background
// removed, live or baked.
import { computed, ref, watchEffect } from 'vue';
import { z } from 'zod';
import { X } from '@lucide/vue';
import Row from '@/ui/props/Row.vue';
import LayoutPanel from '@/ui/props/LayoutPanel.vue';
import { liveSetting } from '@/ui/props/live.js';
import { invoke } from '@/ui/input/index.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { run } from '@/aya.js';
import { BackgroundImage, backgroundIn, missingMedia } from './background-images.js';
import { baking } from './matte.js';

const props = defineProps({ area: { type: String, required: true } });
const SHAPE = BackgroundImage.shape, SHOW = z.boolean().meta({ description: "Show this view's background images" });
const PLACE = ['axis', 'opacity', 'depth', 'size', 'rotation', 'x', 'y', 'flipX', 'flipY'], TIME = ['sync', 'start', 'offset', 'speed', 'loop'];
const kept = computed(() => backgroundIn(props.area));
const set = (index) => liveSetting(kept.value.images[index], (key, value) => run('view3d.background_image_set', { area: props.area, index, [key]: value }).catch(() => {}));
const attempt = (name, input) => run(name, { area: props.area, ...input }).catch(() => {});
// (the images whose file this device has not)
const missing = ref(new Set());
watchEffect(async () => { const images = kept.value.images; missing.value = new Set((await Promise.all(images.map(missingMedia))).flatMap((m, i) => (m ? [i] : []))); });
</script>

<template>
  <div class="flex flex-col gap-1 text-xs" data-background-images>
    <Row name="show" :schema="SHOW" :model-value="kept.show" text="Show Background Images" @commit="(show) => attempt('view3d.background_images_show', { show })" />
    <button v-tip="{ command: 'view3d.background_image_add', label: 'Add Image', description: 'Add an image, a movie or a GIF; a file dropped on the view adds one too' }" type="button"
      class="h-row rounded-widget bg-widget px-2 hover:bg-widget-hover" @click="invoke('view3d.background_image_add', { area })">Add Image</button>
    <LayoutPanel v-for="(image, index) in kept.images" :id="`background.${index}`" :key="`${index}|${image.media}`" :label="image.name || image.kind" :check="image.show"
      @check="(show) => attempt('view3d.background_image_set', { index, show })">
      <template #actions>
        <button v-tip="{ command: 'view3d.background_image_remove', input: { index }, label: 'Remove Image' }" type="button" class="grid size-4 place-items-center rounded-widget hover:bg-widget-hover"
          @click.stop="attempt('view3d.background_image_remove', { index })"><X class="size-3" /></button>
      </template>
      <p v-if="missing.has(index)" class="m-0 text-fail">Its file is not on this device: add it again here.</p>
      <Row v-for="key in PLACE" :key :name="key" :schema="SHAPE[key]" :model-value="image[key]" v-bind="set(index)(key)" />
      <LayoutPanel v-if="image.kind !== 'image'" :id="`background.${index}.time`" label="Time">
        <Row v-for="key in TIME" :key :name="key" :schema="SHAPE[key]" :model-value="image[key]" v-bind="set(index)(key)" />
      </LayoutPanel>
      <LayoutPanel :id="`background.${index}.matte`" label="Remove Background" :check="image.removeBackground" data-matte
        @check="(removeBackground) => attempt('view3d.background_image_set', { index, removeBackground })">
        <Row name="matteSize" :schema="SHAPE.matteSize" :model-value="image.matteSize" v-bind="set(index)('matteSize')" />
        <p v-if="image.media in baking" class="m-0 text-label">Baking {{ Math.round(baking[image.media] * 100) }}%</p>
        <div v-else class="flex gap-1">
          <button v-tip="{ command: 'view3d.background_image_matte_bake', input: { index } }" type="button" class="h-row flex-1 rounded-widget bg-widget px-2 hover:bg-widget-hover"
            @click="attempt('view3d.background_image_matte_bake', { index })">{{ image.matteBaked ? 'Bake Again' : 'Bake Matte' }}</button>
          <button v-if="image.matteBaked" v-tip="{ command: 'view3d.background_image_matte_clear', input: { index } }" type="button" class="h-row rounded-widget bg-widget px-2 hover:bg-widget-hover"
            @click="attempt('view3d.background_image_matte_clear', { index })">Clear</button>
        </div>
      </LayoutPanel>
    </LayoutPanel>
  </div>
</template>
