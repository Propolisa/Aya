<script setup>
// Preferences > Storage: the stores the project is kept in, the first holding it and the rest synced with it, each with
// its state, its conflicts (keep one side) and what it needs (allow a folder again, stop syncing).
import { Folder, HardDrive, Server } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { storage, usingBrowser } from './storage.js';
import { computed, ref } from 'vue';
import { DEV_SERVER } from '@/core/dev-server.js';
import { ayaFolder, keptBy } from './aya-folder.js';
import { moving } from './transfer.commands.js';
import { dataFolder } from './projects.js';

const ICON = { server: Server, browser: HardDrive, folder: Folder };
const STATE = { synced: 'Synced', syncing: 'Syncing', conflicts: 'Conflicts', permission: 'Needs Access', offline: 'Offline', error: 'Error' };
const TONE = { synced: 'text-good', conflicts: 'text-weak', permission: 'text-weak', offline: 'text-label', error: 'text-fail' };
const attempt = (name, input = {}) => run(name, input).catch(() => {});
const time = (t) => (t ? new Date(t).toLocaleTimeString([], { hour12: false }) : '');
const BUTTON = 'ui-button shrink-0';
const kept = computed(() => keptBy(dataFolder())), receipt = ref('');
</script>

<template>
  <div class="flex min-w-0 flex-col gap-1">
    <section class="flex min-w-0 flex-col gap-px rounded-field bg-field-inset p-1" data-aya-folder>
      <div class="flex h-(--row) min-w-0 items-center gap-1.5 px-1">
        <component :is="ICON[kept.kind]" class="size-3.5 shrink-0 text-label" />
        <span v-tip="{ label: 'Aya Folder', description: kept.describe }" class="min-w-0 flex-1 truncate">Aya Folder: {{ kept.kind === 'folder' ? `"${kept.label}"` : kept.label }}</span>
        <template v-if="DEV_SERVER">
          <button v-tip="{ command: 'storage.import_aya_folder' }" type="button" :class="BUTTON" @click="attempt('storage.import_aya_folder')">Import...</button>
        </template>
        <template v-else>
          <button v-if="ayaFolder.state === 'ask'" v-tip="{ command: 'storage.allow_aya_folder' }" type="button" :class="BUTTON" @click="attempt('storage.allow_aya_folder')">Allow</button>
          <button v-tip="{ command: 'storage.choose_aya_folder' }" type="button" :class="BUTTON" @click="attempt('storage.choose_aya_folder')">Choose Folder...</button>
          <button v-if="ayaFolder.state !== 'browser'" v-tip="{ command: 'storage.forget_aya_folder' }" type="button" :class="BUTTON" @click="attempt('storage.forget_aya_folder')">Use Browser Storage</button>
          <button v-if="ayaFolder.state === 'browser'" v-tip="{ command: 'storage.export_aya_folder' }" type="button" :class="BUTTON" :disabled="!!moving.busy" @click="attempt('storage.export_aya_folder')">Export...</button>
        </template>
      </div>
      <p v-if="moving.busy" class="m-0 px-1 text-label">{{ moving.busy }}...</p>
      <div v-if="!DEV_SERVER && ayaFolder.state === 'browser' && moving.exported" class="flex min-w-0 flex-wrap items-center gap-1.5 px-1" data-clear-browser>
        <span class="min-w-0 flex-1 text-label">Exported {{ new Date(moving.exported.at).toLocaleString() }}, {{ moving.exported.files }} files. Imported it? The import's receipt clears this browser's copy.</span>
        <input v-model="receipt" class="h-(--row) w-28 rounded-field bg-field px-1 font-mono" placeholder="receipt" aria-label="Receipt">
        <button v-tip="{ command: 'storage.clear_browser_data' }" type="button" :class="BUTTON" :disabled="!receipt.trim()" @click="attempt('storage.clear_browser_data', { receipt })">Clear Browser Data</button>
      </div>
    </section>
    <section v-for="s in storage.stores" :key="s.id" class="flex min-w-0 flex-col gap-px rounded-field bg-field-inset p-1" :data-store="s.id">
      <div class="flex h-(--row) min-w-0 items-center gap-1.5 px-1">
        <component :is="ICON[s.kind]" class="size-3.5 shrink-0 text-label" />
        <span v-tip="{ label: s.label, description: s.role === 'project' ? 'The project opens from here and is saved here as autosave or Save writes it' : 'A sync target: mirrored both ways' }" class="min-w-0 truncate">{{ s.label }}</span>
        <span class="shrink-0 text-label">{{ s.role === 'project' ? 'Project' : 'Sync' }}</span>
        <span class="flex-1"></span>
        <span v-tip="{ label: STATE[s.state], description: s.error ?? (s.synced ? `Last synced ${time(s.synced)}` : '') }" class="shrink-0" :class="TONE[s.state]">{{ STATE[s.state] }}</span>
        <button v-if="s.state === 'permission'" v-tip="{ command: 'storage.allow' }" type="button" :class="BUTTON" @click="attempt('storage.allow', { store: s.id })">Allow</button>
        <button v-if="s.role === 'sync'" v-tip="{ command: 'storage.remove' }" type="button" :class="BUTTON" @click="attempt('storage.remove', { store: s.id })">Stop Syncing</button>
      </div>
      <div v-for="path in s.conflicts" :key="path" class="flex h-(--row) min-w-0 items-center gap-1.5 rounded-field px-1 odd:bg-row-alt" :data-conflict="path">
        <span v-tip="{ label: path, description: 'Changed in the project and here since they last agreed: both versions are kept until one is picked' }" class="min-w-0 flex-1 truncate font-mono text-weak">{{ path }}</span>
        <button v-tip="{ command: 'storage.resolve', label: 'Keep Project\'s', description: 'Copy the version Aya has open over this one' }" type="button" :class="BUTTON"
          @click="attempt('storage.resolve', { store: s.id, path, keep: 'project' })">Keep Project's</button>
        <button v-tip="{ command: 'storage.resolve', label: 'Keep This', description: 'Copy this version over the one Aya has open' }" type="button" :class="BUTTON"
          @click="attempt('storage.resolve', { store: s.id, path, keep: 'target' })">Keep This</button>
      </div>
      <p v-for="[path, problem] in s.problems" :key="path" class="m-0 truncate px-1 text-fail" :title="problem">{{ path }} cannot be read: {{ problem }}</p>
    </section>
    <div class="flex flex-wrap gap-1">
      <button v-tip="{ command: 'storage.save_to_folder' }" type="button" :class="BUTTON" @click="attempt('storage.save_to_folder')">Save to Folder...</button>
      <button v-tip="{ command: 'storage.use_browser' }" type="button" :class="BUTTON" @click="attempt('storage.use_browser', { use: !usingBrowser() })">{{ usingBrowser() ? 'Stop Using Browser Storage' : 'Use Browser Storage' }}</button>
      <button v-tip="{ command: 'storage.open_folder' }" type="button" :class="BUTTON" @click="attempt('storage.open_folder')">Open Folder...</button>
      <button v-tip="{ command: 'storage.sync' }" type="button" :class="BUTTON" @click="attempt('storage.sync')">Sync Now</button>
    </div>
  </div>
</template>
