<script setup>
// The active gym in the Properties editor: its generator and settings (Regenerate remakes its level and scenarios from
// them), or the results each runtime got.
import { computed } from 'vue';
import { run, state } from '@/aya.js';
import { activeId, activePath } from '@/ui/props/active.js';
import MethodFields from '@/ui/props/MethodFields.vue';
import Split from '@/ui/props/Split.vue';
import { generators } from './gym.js';

defineProps({ part: { type: String, required: true } });
const id = computed(() => activeId('gyms')), path = computed(() => activePath('gyms')), gym = computed(() => state.value.gyms[id.value]);
const settings = computed(() => generators.get(gym.value.generator)?.settings.parse(gym.value.settings ?? {}) ?? {});
const choose = (generator) => run('data.set', { path: `${path.value}.generator`, value: generator }).catch(() => {});
const regenerate = () => run('gym.generate', { gym: id.value }).catch(() => {});
const passed = (r) => Object.values(r.scenarios).filter((s) => s.passed).length;
const runs = computed(() => Object.entries(gym.value.results ?? {}).map(([runtime, r]) => ({ runtime, passed: passed(r), of: Object.keys(r.scenarios).length, at: r.at, error: r.error })));
const when = (at) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
</script>

<template>
  <template v-if="part === 'generator'">
    <MethodFields :methods="generators" :chosen="gym.generator" :settings :path="`${path}.generator`" :settings-path="`${path}.settings`" label="Generator" @choose="choose" />
    <button type="button" class="h-(--row) rounded-field bg-field text-field-foreground shadow-field hover:bg-field-hover" @click="regenerate">Regenerate</button>
    <p class="m-0 text-label">{{ gym.level.boxes.length }} boxes, {{ gym.scenarios.length }} scenarios</p>
  </template>
  <template v-else>
    <p v-if="!runs.length" class="m-0 text-label">No runs yet: Run Gym plays its scenarios on a runtime.</p>
    <Split v-for="r in runs" :key="r.runtime" :label="r.runtime">
      <span class="leading-(--row)" :class="r.error ? 'text-fail' : r.passed === r.of ? 'text-good' : 'text-field-foreground'">{{ r.error ?? `${r.passed} of ${r.of} passed` }}, {{ when(r.at) }}</span>
    </Split>
  </template>
</template>
