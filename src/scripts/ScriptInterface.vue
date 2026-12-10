<script setup>
// A Script's interface, its inputs and outputs as Groups and Clips have them (motion/interface.js): each a box of its
// name, type, default and description. Edits write the datablock. While its source declares its own (export const
// node), that one is used: shown here read only, with a note and the actions to take it into the datablock or clear it.
import { computed } from 'vue';
import { z } from 'zod';
import { Plus, X } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { getAt, parsePath } from '@/core/paths.js';
import { vTip } from '@/ui/panels/tooltip.js';
import Row from '@/ui/props/Row.vue';
import { socketTypes, schemaOf, defaultOf } from '@/motion/interface.js';
import { interfaceOf } from './script.js';

const props = defineProps({ path: { type: String, required: true } });
const script = computed(() => getAt(state.value, parsePath(props.path)));
const face = computed(() => interfaceOf(script.value));
const TYPE = z.enum([...socketTypes.keys()].filter((t) => t !== 'unknown')).meta({ description: 'The kind of value it carries' });
const TEXT = z.string();
const SIDES = [['inputs', 'Inputs', 'An input its code reads as inputs.<name>, drawn as a field and set by wires, drivers and links'], ['outputs', 'Outputs', 'An output it gives, wired to what reads it']];
const BUTTON = 'ui-button text-xs';

// (the datablock's interface written whole, the inputs kept before it cleared once it has its own)
const write = (next) => run('data.set', { path: `${props.path}.interface`, value: { inputs: face.value.inputs, outputs: face.value.outputs, state: face.value.state, ...next } })
  .then(() => script.value.inputs?.length && run('data.set', { path: `${props.path}.inputs`, value: [] })).catch(() => {});
const setSocket = (side, i, key, value) => write({ [side]: face.value[side].map((s, k) => (k === i ? { ...s, [key]: value, ...(key === 'type' && { default: undefined }) } : s)) });
const freeName = (side) => { const taken = new Set(face.value[side].map((s) => s.name)); for (let n = 1; ; n++) if (!taken.has(`${side.slice(0, -1)}${n}`)) return `${side.slice(0, -1)}${n}`; };
const takeDeclared = () => write({});
const clearOwn = () => run('data.set', { path: `${props.path}.interface`, value: { inputs: [], outputs: [], state: {} } }).catch(() => {});
</script>

<template>
  <div class="flex flex-col gap-1" data-script-interface>
    <template v-if="face.declared">
      <p class="m-0 text-xs text-label">Its source declares its interface (export const node), so that one is used.</p>
      <p v-if="face.differs" data-interface-differs class="m-0 text-xs text-fail">The script declares its own interface; the datablock's is ignored.</p>
      <div class="flex gap-1">
        <button v-tip="{ label: 'Copy Here', description: 'Keep the interface the source declares in the datablock too' }" type="button" :class="[BUTTON, 'flex-1']" @click="takeDeclared">Copy Here</button>
        <button v-if="face.differs" v-tip="{ label: 'Clear', description: 'Drop the interface the datablock keeps, so only the source declares one' }" type="button" :class="[BUTTON, 'flex-1']" @click="clearOwn">Clear</button>
      </div>
    </template>
    <template v-for="[side, label, about] in SIDES" :key="side">
      <p class="m-0 mt-1 text-xs font-medium text-label">{{ label }}</p>
      <p v-if="!face[side].length" class="m-0 text-xs text-label">None.</p>
      <p v-for="s in face.declared ? face[side] : []" :key="s.name" :data-socket="s.name" class="m-0 text-xs"><span class="text-foreground">{{ s.name }}</span> <span class="text-label">{{ s.type }}{{ s.description ? `: ${s.description}` : '' }}</span></p>
      <section v-for="(s, i) in face.declared ? [] : face[side]" :key="`${side}${i}`" :data-socket="s.name" class="flex flex-col gap-1 rounded-panel bg-panel p-(--panel-pad)">
        <div class="flex items-center gap-1">
          <Row class="min-w-0 flex-1" name="name" :model-value="s.name" :schema="TEXT" @commit="(v) => setSocket(side, i, 'name', v)" />
          <button v-tip="{ label: 'Remove' }" type="button" aria-label="Remove" class="grid size-(--row) shrink-0 place-items-center rounded-field text-label hover:bg-field-hover hover:text-foreground"
            @click="write({ [side]: face[side].filter((_, k) => k !== i) })"><X class="size-3.5" /></button>
        </div>
        <Row name="type" :model-value="s.type" :schema="TYPE" @commit="(v) => setSocket(side, i, 'type', v)" />
        <Row v-if="side === 'inputs' && socketTypes.get(s.type)?.field !== false" name="default" :model-value="s.default ?? defaultOf(s)" :schema="schemaOf(s)" @commit="(v) => setSocket(side, i, 'default', v)" />
        <Row name="description" :model-value="s.description" :schema="TEXT" @commit="(v) => setSocket(side, i, 'description', v)" />
      </section>
      <button v-if="!face.declared" v-tip="{ label: `Add ${label.slice(0, -1)}`, description: about }" type="button" :class="BUTTON"
        @click="write({ [side]: [...face[side], { name: freeName(side), type: 'number', description: '' }] })"><Plus class="size-3.5" />Add {{ label.slice(0, -1) }}</button>
    </template>
  </div>
</template>
