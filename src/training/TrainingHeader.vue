<script setup>
// The Training editor's header: which run it shows, by the model it trained (live, acted out, or saved), play and speed,
// and keeping a run; and what changed in the training stages since the export was trained, with Rebuild.
import { computed, onMounted, ref, useTemplateRef } from 'vue';
import { run } from '@/aya.js';
import { Pause, Play } from '@lucide/vue';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { player, open, openFile, eventsText, togglePlay, listRuns, SOURCES, MODELS } from './training.js';

const file = useTemplateRef('file');
const SPEEDS = [0.5, 1, 2, 4];
const FIELD = 'h-row gap-1 rounded-widget border-0 bg-widget px-2 text-ui';
const load = async (e) => { const f = e.target.files?.[0]; if (f) openFile(await f.text(), f.name); e.target.value = ''; };
const keep = () => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([eventsText()], { type: 'application/x-ndjson' })), download: `${player.label.replace(/\W+/g, '-')}.events.ndjson` }); a.click(); URL.revokeObjectURL(a.href); };
const time = (ms) => `${(ms / 1000).toFixed(1)} s`;
const groups = computed(() => Object.entries(MODELS).map(([id, label]) => ({ id, label, sources: SOURCES.value.filter((s) => s.trains === id) })).filter((g) => g.sources.length));
const drift = ref(null), minutes = (ms) => (ms < 60e3 ? 'under a minute' : `about ${Math.round(ms / 60e3)} min`);
onMounted(async () => {
  listRuns();
  const d = await run('training.drift', { export: 'fast' }).catch(() => null), changed = d?.drift.filter((s) => s.level !== 'silent') ?? [];
  drift.value = changed.length ? { ...d, drift: changed, reasons: changed.map((s) => `${s.stage} (${s.level}): ${s.reasons.join('; ')}`).join('\n') } : null;
});
</script>

<template>
  <div class="flex min-w-max items-center gap-1.5">
    <Select :model-value="player.source" @update:model-value="open" @update:open="(o) => o && listRuns()">
      <SelectTrigger size="sm" :class="[FIELD, 'w-56']" title="The run shown, by the model it trained"><SelectValue :placeholder="player.label || 'Run'" /></SelectTrigger>
      <SelectContent>
        <SelectGroup v-for="g in groups" :key="g.id">
          <SelectLabel>{{ g.label }}</SelectLabel>
          <SelectItem v-for="s in g.sources" :key="s.id" :value="s.id" :title="s.describe">{{ s.label }}</SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
    <button type="button" :class="[FIELD, 'w-7 justify-center']" :title="player.playing ? 'Pause' : 'Play'" @click="togglePlay"><component :is="player.playing ? Pause : Play" class="size-3.5" /></button>
    <Select :model-value="String(player.speed)" @update:model-value="(v) => (player.speed = +v)">
      <SelectTrigger size="sm" :class="[FIELD, 'w-16']" title="Run time per second"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem v-for="s in SPEEDS" :key="s" :value="String(s)">{{ s }}x</SelectItem></SelectContent>
    </Select>
    <span class="text-ui-sm text-muted-foreground tabular-nums">{{ time(player.clock) }} of {{ time(player.end) }}<template v-if="player.status">, {{ player.status }}</template></span>
    <button type="button" :class="FIELD" title="Open a saved run (.events.ndjson)" @click="file.click()">Open Run...</button>
    <button type="button" :class="FIELD" title="Save this run's events to replay later" :disabled="!player.count" @click="keep">Save Run</button>
    <template v-if="drift">
      <span class="text-ui-sm text-muted-foreground" :title="drift.reasons">
        Stages changed: {{ drift.drift.map((s) => s.stage).join(', ') }}; rebuild {{ minutes(drift.estimate) }}{{ drift.blocking ? ', old results in use until then' : '' }}</span>
      <button type="button" :class="FIELD" title="Train the export again with the stages as they are now" @click="run('training.run', { export: 'fast' }); drift = null">Rebuild</button>
    </template>
    <input ref="file" type="file" accept=".ndjson,.json" class="hidden" @change="load">
  </div>
</template>
