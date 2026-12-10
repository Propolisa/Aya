<script setup>
// A node's controls, drawn by the same panels the Properties editor draws for its datablock: a stage's method and
// settings, a layer's weight, blend, settings and mask, a rule's situation, input and layers, the model's character
// settings. The Node Editor's sidebar shows the active node's; the Pose Composition sidebar each step's.
import { computed, h } from 'vue';
import { run, state } from '@/aya.js';
import { panels } from '@/ui/registry.js';
import { getAt, parsePath } from '@/core/paths.js';
import StagePanel from '@/motion/StagePanel.vue';
import LayerPanel from '@/motion/LayerPanel.vue';
import ObjectField from '@/ui/props/ObjectField.vue';
import { useProperty } from '@/ui/props/edit.js';
import { State, Transition, Alias } from '@/motion/layers/state-machine.js';

const props = defineProps({ graph: { type: Object, required: true }, node: { type: Object, required: true } });
const layer = computed(() => props.node.kind === 'layer' && getAt(state.value, parsePath(props.node.path)));
const order = computed(() => [...props.graph.nodes.values()].filter((n) => n.kind === 'layer').indexOf(props.node) + 1);
const panel = (id) => ({ render: () => h('div', { class: 'flex flex-col gap-1' }, [h('div', { class: 'mt-1 text-xs text-label' }, panels.get(id).label), h(panels.get(id).component)]) });
const RULE = ['RULE_PT_situation', 'RULE_PT_input', 'RULE_PT_layers'].map(panel), MODEL = panel('CHARACTER_PT_character');
// (a State Machine's state, transition or alias, edited through its schema's fields)
const PART = { state: State, transition: Transition, alias: Alias };
const part = computed(() => PART[props.node.kind] && props.node.path && { schema: PART[props.node.kind], value: getAt(state.value, parsePath(props.node.path)) });
const { on } = useProperty(() => props.node.path ?? '');
const remove = () => run('node.delete', { character: props.graph.id, nodes: [props.node.key] }).catch(() => {});
</script>

<template>
  <div class="flex flex-col gap-1">
    <StagePanel v-if="node.kind === 'stage' || node.kind === 'build'" :stage="node.stage" />
    <LayerPanel v-else-if="layer" :path="node.path" :layer :order @remove="remove" />
    <template v-else-if="node.kind === 'rule'"><component :is="p" v-for="(p, i) in RULE" :key="i" /></template>
    <component :is="MODEL" v-else-if="node.kind === 'model'" />
    <ObjectField v-else-if="part?.value" :schema="part.schema" :model-value="part.value" :path="node.path" :skip="['id', 'name']" v-bind="on" />
    <p v-else-if="node.kind === 'behaviour'" class="m-0 text-xs text-label">Turn its rules on or off in the node; Tab enters it to edit them as nodes.</p>
    <p v-else class="m-0 text-xs text-label">Nothing to set: it is the runtime's own.</p>
  </div>
</template>
