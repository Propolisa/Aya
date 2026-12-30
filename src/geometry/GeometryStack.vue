<script setup>
// A Body's geometry stack as Blender's modifier stack: Add Geometry lists the kinds, each entry opens to its settings
// and says why it applies to nothing on this model.
import { computed, ref } from 'vue';
import { AlertTriangle, ChevronDown, ChevronRight, Eye, EyeOff, Plus, X } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { getAt, parsePath } from '@/core/paths.js';
import { openMenu } from '@/ui/menu.js';
import { vTip } from '@/ui/panels/tooltip.js';
import Prop from '@/ui/props/Prop.vue';
import ObjectField from '@/ui/props/ObjectField.vue';
import { useProperty } from '@/ui/props/edit.js';
import { geometryKinds } from './kinds.js';
import { issueOf } from './geometry.js';

const props = defineProps({ body: { type: String, required: true } });
const path = computed(() => `bodies["${props.body}"].geometry`);
const edits = computed(() => getAt(state.value, parsePath(path.value)) ?? []);
const adder = ref(null), open = ref({});
const add = () => openMenu([...geometryKinds.values()].map((k) => ({ command: 'geometry.add', input: { body: props.body, kind: k.kind }, label: k.label, describe: k.describe })), adder.value, { title: 'Add Geometry' });
const remove = (index) => run('geometry.remove', { body: props.body, index }).catch(() => {});
const enable = (i) => run('data.set', { path: `${path.value}[${i}].enabled`, value: !edits.value[i].enabled }).catch(() => {});
const settingsOf = (e) => geometryKinds.get(e.kind)?.settings.safeParse(e.settings).data ?? e.settings;
const on = (i) => useProperty(() => `${path.value}[${i}].settings`).on.value;
</script>

<template>
  <div class="flex flex-col gap-1">
    <button ref="adder" v-tip="{ label: 'Add Geometry', description: 'Change the model as loaded, never its file: these belong to this Body' }" type="button"
      class="flex h-(--row) items-center justify-center gap-1 rounded-field bg-field text-xs text-field-foreground hover:bg-field-hover" @click="add">
      <Plus class="size-3.5" />Add Geometry<ChevronDown class="size-3 opacity-70" />
    </button>
    <p v-if="!edits.length" class="m-0 text-xs text-label">No geometry changes: the model is drawn as it is.</p>
    <section v-for="(e, i) in edits" :key="e.name" class="flex flex-col rounded-panel bg-panel" :data-geometry="e.name">
      <header class="flex h-(--panel-header-height) items-center gap-1 rounded-panel bg-panel-header pr-1 text-xs text-panel-title" :class="open[e.name] && 'rounded-b-none'">
        <button type="button" :aria-label="open[e.name] ? 'Close' : 'Open'" class="grid h-full w-5 shrink-0 place-items-center" @click="open[e.name] = !open[e.name]">
          <ChevronRight class="size-3.5 opacity-80 transition-transform" :class="open[e.name] && 'rotate-90'" />
        </button>
        <Prop :path="`${path}[${i}].name`" text="" class="min-w-0 flex-1" :class="!e.enabled && 'opacity-60'" />
        <button v-tip="{ label: e.enabled ? 'Disable' : 'Enable', description: 'Whether it applies', path: `${path}[${i}].enabled` }" type="button" :aria-pressed="e.enabled"
          class="grid size-(--row) shrink-0 place-items-center rounded-field hover:bg-field-hover" :class="e.enabled ? 'text-panel-title' : 'text-label'" @click="enable(i)">
          <component :is="e.enabled ? Eye : EyeOff" class="size-3.5" />
        </button>
        <button v-tip="{ command: 'geometry.remove', label: 'Remove Geometry' }" type="button" aria-label="Remove Geometry"
          class="grid size-(--row) shrink-0 place-items-center rounded-field text-label hover:bg-field-hover hover:text-foreground" @click="remove(i)">
          <X class="size-3.5" />
        </button>
      </header>
      <p v-if="e.enabled && issueOf(e)" class="m-0 flex items-start gap-1 px-(--panel-pad) pt-1 text-xs text-fail" data-geometry-issue>
        <AlertTriangle class="mt-0.5 size-3 shrink-0" />{{ issueOf(e) }}
      </p>
      <div v-if="open[e.name] && geometryKinds.has(e.kind)" class="flex flex-col gap-1 p-(--panel-pad)" :class="!e.enabled && 'opacity-60'">
        <ObjectField :schema="geometryKinds.get(e.kind).settings" :model-value="settingsOf(e)" :path="`${path}[${i}].settings`" v-bind="on(i)" />
      </div>
    </section>
  </div>
</template>
