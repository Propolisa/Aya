<script setup>
// The project's scripts as a folder tree, by the paths their ids name (tools/rope is rope in the tools folder): the one
// shown highlighted, a click shows another. A module (helpers the others import) is drawn as such.
import { computed } from 'vue';
import { FileCode, Folder, Package } from '@lucide/vue';
import { state } from '@/aya.js';
import { ui } from '@/ui/registry.js';
import { contractOf } from './script.js';
import { scriptId, statuses } from './scripts.view.js';

// rows in order, folders before what they hold, each indented by its depth
const rows = computed(() => {
  const ids = Object.keys(state.value.scripts ?? {}).sort(), out = [], folders = new Set();
  for (const id of ids) {
    const parts = id.split('/');
    parts.slice(0, -1).forEach((name, depth) => { const path = parts.slice(0, depth + 1).join('/'); if (!folders.has(path)) { folders.add(path); out.push({ path, name, depth, folder: true }); } });
    out.push({ path: id, name: parts.at(-1), depth: parts.length - 1, module: contractOf(state.value.scripts[id]) === 'module', failed: !!statuses.value[id]?.error });
  }
  return out;
});
const show = (id) => { ui.active = { ...ui.active, scripts: id }; };
</script>

<template>
  <div class="flex flex-col text-xs" data-script-tree>
    <p v-if="!rows.length" class="m-0 text-label">No scripts.</p>
    <button v-for="r in rows" :key="r.path" type="button" :data-script="r.folder ? undefined : r.path" :disabled="r.folder"
      class="flex h-(--row) items-center gap-1 rounded-field px-1 text-left" :class="r.path === scriptId ? 'bg-selected text-foreground' : 'text-label hover:bg-field-hover'"
      :style="{ paddingLeft: `${4 + r.depth * 12}px` }" @click="show(r.path)">
      <component :is="r.folder ? Folder : r.module ? Package : FileCode" class="size-3.5 shrink-0 opacity-80" />
      <span class="truncate" :class="r.failed && 'text-fail'">{{ r.name }}{{ r.folder ? '/' : '.js' }}</span>
    </button>
  </div>
</template>
