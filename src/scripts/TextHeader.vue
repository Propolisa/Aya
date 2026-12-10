<script setup>
// The Text Editor's header: the script shown, New (a template per contract) and Run.
import { ref } from 'vue';
import { ChevronDown, ExternalLink, Play, Plus } from '@lucide/vue';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { state } from '@/aya.js';
import { ui } from '@/ui/registry.js';
import { openMenu } from '@/ui/menu.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { script, scriptId, status, registeredAs, applyDraft } from './scripts.view.js';
import { projects } from '@/store/projects.js';
import { usingServer } from '@/store/storage.js';

// the script's file on disk, when the project is a folder the dev server keeps (VS Code opens it by its path)
const fileUrl = () => (usingServer() && projects.path && scriptId.value ? `vscode://file/${projects.path.replace(/\\/g, '/').replace(/\/+$/, '')}/scripts/${scriptId.value}.js` : null);

const FIELD = 'h-row gap-1 rounded-widget border-0 bg-widget px-2 text-ui', BUTTON = 'ui-button';
const adder = ref(null);
const show = (id) => { ui.active = { ...ui.active, scripts: id }; };
</script>

<template>
  <div class="flex min-w-max items-center gap-1.5">
    <Select :model-value="scriptId" @update:model-value="show">
      <SelectTrigger size="sm" :class="[FIELD, 'w-40']"><SelectValue placeholder="No script" /></SelectTrigger>
      <SelectContent><SelectItem v-for="s in Object.values(state.scripts ?? {})" :key="s.id" :value="s.id">{{ s.name }}</SelectItem></SelectContent>
    </Select>
    <button ref="adder" v-tip="{ label: 'New Script', description: 'A new script from a template: a working placeholder for its contract' }" type="button" :class="BUTTON"
      @click="openMenu('TEXT_MT_new', adder)"><Plus class="size-3" />New<ChevronDown class="size-3 opacity-70" /></button>
    <button v-tip="{ label: 'Run Script', description: 'Load the script now (Ctrl Enter or Alt P in the editor)' }" type="button" :class="BUTTON" :disabled="!script" @click="applyDraft(scriptId)">
      <Play class="size-3" />Run
    </button>
    <a v-if="fileUrl()" v-tip="{ label: 'Open in VS Code', description: 'Edit its file in VS Code: saving there reloads it here' }" :href="fileUrl()" :class="BUTTON" data-open-vscode>
      <ExternalLink class="size-3" />VS Code
    </a>
    <span v-if="script" class="ml-1 text-muted-foreground">{{ registeredAs(script) }}</span>
    <span v-if="status" class="size-2 rounded-full" :class="status.error ? 'bg-fail' : 'bg-good'" :title="status.error ? status.error.message : 'Loaded'" />
  </div>
</template>
