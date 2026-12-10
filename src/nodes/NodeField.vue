<script setup>
// One field row of a node, edited at its data path as the Properties editor edits it: a stage's method (a new one gets
// its defaults), the model's pipeline and detail, a layer's weight, blend and mask, a rule's situation, action and input,
// a rule's own layers (each one's enable), the gait's moves.
import { computed } from 'vue';
import { z } from 'zod';
import { Eye, EyeOff } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { getAt, parsePath } from '@/core/paths.js';
import Prop from '@/ui/props/Prop.vue';
import Row from '@/ui/props/Row.vue';
import { vTip } from '@/ui/panels/tooltip.js';
import { BONE_GROUPS, isWholeBody } from '@/motion/bones.js';
import { stages, choiceFor } from '@/motion/stages.js';

const props = defineProps({ node: { type: Object, required: true }, field: { type: String, required: true }, graph: { type: Object, required: true } });
const value = computed(() => props.node.path && getAt(state.value, parsePath(props.node.path)));

const stage = computed(() => stages.get(props.node.stage));
const methods = computed(() => stage.value && z.enum([...stage.value.methods.keys()]).meta({ title: 'Method', description: stage.value.describe,
  descriptions: Object.fromEntries([...stage.value.methods.values()].map((m) => [m.name, m.describe])) }));
const chosen = computed(() => choiceFor(state.value.pipelines?.[props.graph.pipeline], props.node.stage).method.name);
const choose = (method) => run('pipeline.set_method', { pipeline: props.graph.pipeline, stage: props.node.stage, method }).catch(() => {});

const mask = computed(() => {
  const m = value.value?.mask;
  return isWholeBody(m) ? 'Whole body' : [...m.groups.map((g) => BONE_GROUPS[g].label), ...m.bones].join(', ');
});
const ruleLayer = computed(() => props.node.layers?.[+props.field.split(' ')[1]]);
const enable = (path, on) => run('data.set', { path: `${path}.enabled`, value: !on }).catch(() => {});
</script>

<template>
  <template v-if="field === 'method'">
    <Row v-if="graph.pipeline && state.pipelines?.[graph.pipeline]" name="method" :schema="methods" :model-value="chosen" :path="`${node.path}.method`" text="" @commit="choose" />
    <span v-else class="truncate text-label">No pipeline</span>
  </template>
  <Prop v-else-if="field === 'pipeline' || field === 'detail'" :path="`${graph.path}.${field}`" text="" class="flex-1" />
  <Prop v-else-if="field === 'expr'" :path="`${node.path}.expr`" text="" class="flex-1 font-mono" />
  <Prop v-else-if="field === 'smooth'" :path="`${node.path}.smooth`" text="" inline="Smooth" class="flex-1" />
  <Prop v-else-if="field === 'group'" :path="`${node.path}.settings.group`" text="" class="flex-1" />
  <Prop v-else-if="field === 'weight'" :path="`${node.path}.weight`" text="" inline="Weight" class="flex-1" />
  <div v-else-if="field === 'blend'" class="grid flex-1 grid-cols-[3fr_2fr] gap-px">
    <Prop :path="`${node.path}.blend.time`" text="" inline="Blend" />
    <Prop :path="`${node.path}.blend.curve`" text="" />
  </div>
  <span v-else-if="field === 'mask'" v-tip="{ label: 'Mask', description: 'The bones it moves; edit it in the Sidebar (N)', path: `${node.path}.mask` }" class="truncate text-label">Mask: {{ mask }}</span>
  <Prop v-else-if="['situation', 'action', 'input'].includes(field)" :path="`${node.path}.${field}`" class="flex-1" />
  <div v-else-if="ruleLayer" class="flex min-w-0 flex-1 items-center gap-1">
    <button v-tip="{ label: ruleLayer.enabled ? 'Disable' : 'Enable', description: 'Whether this layer the rule adds applies while its move plays', path: `${ruleLayer.path}.enabled` }" type="button"
      class="grid size-4 shrink-0 place-items-center rounded-field hover:bg-field-hover" :class="ruleLayer.enabled ? 'text-panel-title' : 'text-label'" @click="enable(ruleLayer.path, ruleLayer.enabled)">
      <component :is="ruleLayer.enabled ? Eye : EyeOff" class="size-3" />
    </button>
    <span class="truncate" :class="!ruleLayer.enabled && 'text-label'">Adds {{ ruleLayer.name }}</span>
  </div>
  <span v-else class="truncate text-label">{{ field.replace(/^text /, '') }}</span>
</template>
