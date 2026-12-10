<script setup>
// A stage's method in the Properties editor, one of those registered for the stage, and that method's settings: a
// pipeline's stage (pipeline.set_method gives a new one its defaults), or a stage picked by a datablock of its own (a
// Parkour), its whole block the pick.
import { computed } from 'vue';
import { run, state } from '@/aya.js';
import { activeId, activePath } from '@/ui/props/active.js';
import MethodFields from '@/ui/props/MethodFields.vue';
import { stages, choiceFor } from './stages.js';

const props = defineProps({ stage: { type: String, required: true } });
const own = computed(() => stages.get(props.stage).block), collection = computed(() => own.value ?? 'pipelines'), id = computed(() => activeId(collection.value));
const path = computed(() => (own.value ? activePath(own.value) : `${activePath('pipelines')}.stages.${props.stage}`));
const choice = computed(() => { const block = state.value[collection.value]?.[id.value]; return choiceFor(own.value ? { stages: { [props.stage]: block } } : block, props.stage); });
const choose = (method) => run(own.value ? 'parkour.set_method' : 'pipeline.set_method', own.value ? { parkour: id.value, method } : { pipeline: id.value, stage: props.stage, method }).catch(() => {});
</script>

<template>
  <MethodFields v-if="id" :methods="stages.get(stage).methods" :chosen="choice.method.name" :settings="choice.settings" :path="`${path}.method`" :settings-path="`${path}.settings`"
    @choose="choose" />
</template>
