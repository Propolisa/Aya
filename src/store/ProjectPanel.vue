<script setup>
// Properties > Project: what the project is (title, author, version, licence, copyright, website, description), each
// set with wm.project_set, so a project that never set one keeps no settings file for it.
import { computed } from 'vue';
import { run, state } from '@/aya.js';
import ObjectField from '@/ui/props/ObjectField.vue';
import { About } from './projects.commands.js';

const values = computed(() => About.parse(state.value.settings?.project ?? {}));
const set = (value, [key]) => run('wm.project_set', { values: { [key]: value } }).catch(() => {});
</script>

<template>
  <ObjectField :schema="About" :model-value="values" @commit="set" />
</template>
