<script setup>
// Blender's Text Editor for Scripts: the active script's source, loaded as you type (after a pause, or at once with Run:
// Ctrl Enter, Alt P), its error drawn on its line, and what runs named under it.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { run } from '@/aya.js';
import { CONTRACTS, contractOf, sourceOf } from './script.js';
import { codeView, showError } from './code.js';
import CheckGraph from './CheckGraph.vue';
import { script, scriptId, status, registeredAs, statusText, applyDraft, hasDraft, setDraft } from './scripts.view.js';

const host = ref(null);
let code = null;
const shown = () => { code.load(sourceOf(script.value)); showError(code.view, status.value?.error); };

onMounted(() => { code = codeView({ parent: host.value, changed: (text) => setDraft(scriptId.value, text), run: () => applyDraft(scriptId.value) }); shown(); });
watch(scriptId, (_, was) => { if (hasDraft(was)) applyDraft(was); shown(); });
watch(() => script.value && sourceOf(script.value), (source) => { if (source !== undefined && !hasDraft(scriptId.value)) code.sync(source); });
watch(() => status.value?.error, (error) => showError(code.view, error));
onBeforeUnmount(() => { if (hasDraft(scriptId.value)) applyDraft(scriptId.value); code.view.destroy(); });
</script>

<template>
  <div class="bl-ui flex size-full min-h-0 flex-col bg-region text-ui">
    <div v-show="script" ref="host" class="min-h-0 flex-1 overflow-hidden" />
    <div v-if="!script" class="m-auto flex flex-col items-center gap-2 text-label">
      <p class="m-0">No script yet. Make one from a template:</p>
      <div class="flex gap-1">
        <button v-for="(about, contract) in CONTRACTS" :key="contract" type="button" :title="about"
          class="flex h-row items-center rounded-widget bg-widget px-2 text-foreground hover:bg-widget-hover" @click="run('script.new', { contract }).catch(() => {})">
          {{ registeredAs({ contract }) }}
        </button>
      </div>
    </div>
    <footer v-if="script" data-script-status class="flex h-(--row) shrink-0 items-center gap-2 px-2 text-xs"
      :class="status?.error ? 'bg-fail/20 text-foreground' : 'text-label'">
      <span class="truncate">{{ statusText(script, status) }}</span>
      <CheckGraph v-if="contractOf(script) === 'check' && status?.running" :id="script.id" />
    </footer>
  </div>
</template>
