<script setup>
// The status bar's export state: an export running with its stage, one that failed or needs its folder allowed again,
// a package held for a datablock, else the Export Targets' last export. A click opens what it needs: the folder's
// permission, or the list of exports.
import { computed } from 'vue';
import { Check, LoaderCircle, TriangleAlert, Radio } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { invoke } from '@/ui/input/invoke.js';
import { exporting, targetName } from './targets.js';
import { waiting as held } from '@/motion/game/publisher.js';

const named = (id) => { const t = exporting.targets.find((x) => x.id === id); return t ? targetName(t) : 'Export'; };
const when = (at) => `at ${new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
const shown = computed(() => {
  const runs = Object.entries(exporting.runs), of = (state) => runs.find(([, r]) => r.state === state);
  const running = of('running'), waiting = of('permission'), broken = of('error');
  if (running) { const [id, r] = running; return { icon: LoaderCircle, spin: true, text: `${named(id)}: ${r.stage}${r.total > 1 ? ` ${Math.round((100 * r.done) / r.total)}%` : ''}` }; }
  if (waiting) return { icon: TriangleAlert, text: `Allow ${exporting.targets.find((t) => t.id === waiting[0])?.folder ?? 'export folder'}`, tone: 'text-weak', click: () => run('export.target_allow', { target: waiting[0] }).catch(() => {}) };
  if (broken) return { icon: TriangleAlert, text: `${named(broken[0])}: ${broken[1].error}`, tone: 'text-fail' };
  const [hold] = Object.entries(held);
  if (hold) return { icon: LoaderCircle, spin: true, text: `${hold[0]}'s package waits for ${hold[1].join(', ')}` };
  if (!exporting.targets.length) return null;
  const last = runs.filter(([id]) => id !== 'once').map(([, r]) => r.at).sort().at(-1);
  return { icon: exporting.targets.some((t) => t.live) ? Radio : Check, text: last ? `Exported ${when(last)}` : 'Not exported' };
});
const tip = computed(() => exporting.targets.map((t) => { const r = exporting.runs[t.id]; return `${targetName(t)}${t.live ? ', live' : ''}: ${r ? (r.state === 'done' ? `${r.written} written ${when(r.at)}` : r.error ?? r.state) : 'not exported'}`; }).join('\n'));
</script>

<template>
  <button v-if="shown" v-tip="{ command: 'export.status', label: 'Exports', description: tip || shown.text }" type="button" data-command="export.status"
    class="bl-ui flex min-w-0 shrink-0 items-center gap-1 hover:text-foreground" :class="shown.tone" @click="shown.click ? shown.click() : invoke('export.status')">
    <component :is="shown.icon" class="size-3 shrink-0" :class="shown.spin && 'animate-spin'" /><span class="max-w-72 truncate">{{ shown.text }}</span>
  </button>
</template>
