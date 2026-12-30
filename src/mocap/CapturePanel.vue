<script setup>
// The Mocap sidebar's Capture tab: how the camera is read. Its resolution, Mirror, and the engine each part of you is read with.
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { capture, RESOLUTIONS, setResolution } from './capture.js';
import EnginesSetup from './EnginesSetup.vue';

const FIELD = 'h-row gap-1 rounded-widget border-0 bg-widget px-2 text-ui';
</script>

<template>
  <div class="flex flex-col gap-2 p-1 text-ui" data-mocap-capture-panel>
    <label class="flex items-center gap-2"><span class="w-20 text-label">Resolution</span>
      <Select :model-value="capture.resolution" @update:model-value="setResolution">
        <SelectTrigger size="sm" :class="[FIELD, 'flex-1']" aria-label="Resolution" title="Auto: the lowest resolution that keeps you big enough for the pose and hand models, so the camera runs fastest"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem v-for="r in RESOLUTIONS" :key="r" :value="r">{{ r === 'auto' ? 'Auto' : r }}</SelectItem></SelectContent>
      </Select></label>
    <label class="flex items-center gap-2" title="Show the camera as a mirror shows you (your right hand always drives the Character's right)"><input v-model="capture.mirror" type="checkbox">Mirror the picture</label>
    <EnginesSetup />
  </div>
</template>
