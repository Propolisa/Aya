<script setup>
// The Import Videos dialog: videos whose names don't say which take they belong to, grouped into takes to check,
// regroup and order as the rig's cameras, then all read with one setup.
import { computed, ref } from 'vue';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import RegroupList from '@/ui/RegroupList.vue';
import { run } from '@/aya.js';
import { importing, warnings } from './import.commands.js';
import { NAMING } from './imports.js';
import { READS } from './engines.js';
import { capture } from './capture.js';
import { several } from './views.js';

const preset = ref('best');
const rig = computed(() => several.rig?.cameras ?? []);
const reading = computed(() => Object.values(importing.reads).some((r) => r.state === 'reading'));
const cameraOf = (i) => (importing.cameras[i] === null ? 'by its order' : rig.value[importing.cameras[i]]?.label ?? `camera ${importing.cameras[i]}`);
const length = (i) => `${importing.videos[i].duration.toFixed(1)} s`;
const offsets = (r) => r.starts.map((s) => (s === null ? 'not synced' : `${s >= 0 ? '+' : ''}${s.toFixed(3)} s`)).join(', ');
const said = (group) => {
  const r = importing.reads[group.take];
  if (!r) return '';
  if (r.state === 'reading') return `reading ${Math.round(100 * capture.progress)}%`;
  return r.state === 'kept' ? `kept as ${r.take}${r.starts?.length ? `, starts ${offsets(r)}` : ''}` : `failed: ${r.error}`;
};
</script>

<template>
  <Dialog v-model:open="importing.open">
    <DialogContent class="bl-ui max-h-[90dvh] w-[min(640px,100%)] gap-3 overflow-y-auto bg-popover p-4 text-xs" data-import-videos>
      <DialogTitle class="text-sm">Import Videos</DialogTitle>
      <DialogDescription class="text-xs text-muted-foreground">Each group is one take: its videos are its cameras, the main one first. Drag a video to another take or below them all for a take of its own.</DialogDescription>
      <section class="flex items-center gap-2">
        <span>Read with</span>
        <Select v-model="preset">
          <SelectTrigger class="h-row w-40" data-import-preset><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem v-for="(r, id) in READS" :key="id" :value="id">{{ r.label }}</SelectItem></SelectContent>
        </Select>
        <span class="text-muted-foreground">{{ READS[preset].describe }}</span>
      </section>
      <section class="rounded-sm bg-secondary p-2 text-muted-foreground" data-import-naming>
        Videos named this way are grouped for you: <span v-for="n in NAMING" :key="n" class="block font-mono">{{ n }}</span>
        Others are grouped by when they were made and how long they run.
        <span v-if="!rig.length" class="block text-text">No cameras are calibrated on this device: each take is read from its main camera alone. Calibrating the cameras would read the others too.</span>
      </section>
      <RegroupList :groups="importing.groups" :label="(i) => importing.videos[i].name"
        @move="(video, group, at) => run('mocap.import_move', { video, group, at })" @split="(group, at) => run('mocap.import_split', { group, at })" @merge="(into, group) => run('mocap.import_merge', { into, group })">
        <template #group="{ group }">
          <b class="text-text-hi">{{ group.take }}</b>
          <span class="text-muted-foreground">{{ group.items.length > 1 ? `${group.items.length} cameras` : '1 camera, read without the rig' }}{{ group.how === 'guessed' && group.items.length > 1 ? ', grouped by time and length' : '' }}</span>
          <span v-for="w in warnings(group)" :key="w" class="text-weak" data-import-warning>{{ w }}</span>
          <span class="text-text" data-import-state>{{ said(group) }}</span>
        </template>
        <template #item="{ item, index }">
          <img v-if="importing.videos[item].thumb" :src="importing.videos[item].thumb" alt="" draggable="false" class="h-9 rounded-widget">
          <span class="text-text-hi">{{ importing.videos[item].name }}</span>
          <span class="text-muted-foreground">{{ length(item) }}, {{ index === 0 ? 'main camera' : 'beside it' }}, {{ cameraOf(item) }}</span>
        </template>
      </RegroupList>
      <footer class="flex justify-end gap-2">
        <Button size="xs" variant="secondary" @click="importing.open = false">Close</Button>
        <Button size="xs" :disabled="reading || !importing.groups.length" data-import-read @click="run('mocap.import_read', { preset })">Read {{ importing.groups.length }} {{ importing.groups.length === 1 ? 'Take' : 'Takes' }}</Button>
      </footer>
    </DialogContent>
  </Dialog>
</template>
