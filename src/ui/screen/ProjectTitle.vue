<script setup>
// The project open in this window, as Blender's title names the .blend: its title (click to rename it, an edit like any,
// undone with Ctrl Z), a dot while it has unsaved edits, and on hover where it is kept and what every project shares.
// `compact` (a narrow top bar): the title kept short, Example left to the tooltip.
import { computed, nextTick, ref } from 'vue';
import { Folder, HardDrive, Server } from '@lucide/vue';
import { run, saving } from '@/aya.js';
import { EXAMPLE_OPEN } from '@/core/global.js';
import { dataFolder, keptAt, projectTitle } from '@/store/projects.js';
import { keptBy } from '@/store/aya-folder.js';
import { vTip } from '@/ui/panels/tooltip.js';

defineProps({ compact: Boolean });
const editing = ref(false), field = ref(null), draft = ref('');
const example = !!EXAMPLE_OPEN;
const HOST = { server: Server, browser: HardDrive, folder: Folder };
const host = computed(() => keptBy(dataFolder()));
const tip = computed(() => ({ label: projectTitle(), description: [
  host.value.describe,
  keptAt() && `This project: ${keptAt()}.`,
  saving.state.unsaved ? `${saving.state.unsaved} unsaved changes: File > Save writes them.` : 'Saved.',
  example && 'An example kept with Aya, read-only: File > Save keeps your edits as a project of your own.',
  'Click to rename; its author, licence and description are in Properties > Project.',
  'Reviews are kept in Global, shared by every project.'].filter(Boolean).join(' ') }));
async function edit() {
  draft.value = projectTitle(); editing.value = true;
  await nextTick(); field.value?.select();
}
function commit() {
  if (!editing.value) return;
  editing.value = false;
  const title = draft.value.trim();
  if (title && title !== projectTitle()) run('wm.project_set', { values: { title } }).catch(() => {});
}
</script>

<template>
  <div v-tip="tip" class="flex h-row min-w-0 items-center gap-1.5 rounded-widget text-ui text-muted-foreground" :class="[compact ? 'max-w-28 px-1' : 'max-w-64 px-2', !editing && 'hover:bg-widget']" data-project-title>
    <span class="flex shrink-0 items-center gap-1 rounded-widget bg-widget px-1.5 text-ui-sm" :class="host.kind === 'browser' ? 'text-weak' : 'text-good'" :aria-label="`Kept by ${host.label}`" data-kept-by>
      <component :is="HOST[host.kind]" class="size-3" /><span v-if="!compact" class="max-w-24 truncate">{{ host.label }}</span>
    </span>
    <input v-if="editing" ref="field" v-model="draft" aria-label="Project title" class="h-full min-w-0 flex-1 rounded-field bg-field-edit px-1 text-field-foreground outline-none"
      @keydown.enter.prevent="commit" @keydown.esc.prevent="editing = false" @blur="commit">
    <button v-else type="button" class="min-w-0 truncate text-foreground" :aria-label="`Project ${projectTitle()}`" @click="edit">{{ projectTitle() }}</button>
    <span v-if="example && !editing && !compact" class="shrink-0 text-ui-sm">Example</span>
    <span v-if="saving.state.unsaved" class="size-1.5 shrink-0 rounded-full bg-foreground" aria-label="Unsaved changes" />
  </div>
</template>
