<script setup>
// The Gym editor: the gym's scenarios with each runtime's verdict, their numbers side by side (the better one marked), and
// the contact sheet of the scenarios selected (a spread of six when none are). The list selects as Blender's File Browser:
// click, Ctrl click toggles, Shift click selects up to, drag boxes, A all, Alt A none; on touch a long press starts
// selecting, then a tap adds or removes. A double click watches a scenario in the 3D Viewport; the one playing is marked,
// and each watched shows its verdict as played.
import { computed } from 'vue';
import { Play } from '@lucide/vue';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import { view, gym, comparison, usePoses, picked, selected, keyOf, pair } from './gym.view.js';
import { watching } from './watch.js';
import { STANDARD_GYMS } from './preset-library.js';
import { run } from '@/aya.js';
import { sheetSvg } from './sheet.js';
import { checks } from '@/checks/index.js';

// the problems, each quality check's score (its own label and unit) and where the run ends
const scored = [...checks.values()].filter((c) => c.score).map((c) => [c.id, [c.score.label, c.score.unit].filter(Boolean).join(' ')]);
const COLUMNS = { problems: 'Problems', ...Object.fromEntries(scored), base: 'Ends m' };
const SHEET_ROWS = 6;
pair();
const poses = usePoses();

const rows = computed(() => comparison.value?.rows ?? []);
// and the scores of checks registered since (a script's), as the runs have them
const columns = computed(() => ({ ...COLUMNS, ...Object.fromEntries(rows.value.flatMap((r) => Object.keys(r.metrics)).filter((k) => !(k in COLUMNS) && checks.get(k)?.score).map((k) => [k, checks.get(k).score.label])) }));
const shown = computed(() => (picked.value.length ? rows.value.filter((r) => picked.value.includes(r.id)) : rows.value));
const sheetScenarios = computed(() => {
  const all = gym.value?.scenarios ?? [], chosen = all.filter((s) => picked.value.includes(s.id));
  return (chosen.length ? chosen : all.filter((_, k) => k % Math.max(1, Math.floor(all.length / SHEET_ROWS)) === 0)).slice(0, SHEET_ROWS);
});
const sheet = computed(() => gym.value && sheetSvg({ scenarios: sheetScenarios.value, runs: view.runtimes.map((runtime) => ({ runtime, poses: poses.value[runtime] ?? {} })) }));

// the runtimes compared that have no results on this gym
const notRun = computed(() => view.runtimes.filter((_, side) => comparison.value?.passed[side] === null));
const add = (gyms) => run('gym.add_standard', { gyms }).catch(() => {});
const verdict = (p) => (p === null ? 'bg-muted' : p ? 'bg-good' : 'bg-fail');
const key = (id) => keyOf(gym.value.id, id);
// the scenario the 3D Viewport plays, and each watched's verdict as played
const playingNow = computed(() => { const item = watching.items[watching.at]; return item?.gym === gym.value?.id && watching.phase !== 'idle' ? item.scenario : null; });
const watched = computed(() => new Map(watching.items.flatMap((item, k) => (item.gym === gym.value?.id && watching.results[k] ? [[item.scenario, watching.results[k]]] : []))));
const watchedTitle = (w) => `watched: ${w.taken ? 'taken over' : w.passed ? 'passed' : w.problems.join('; ')}`;

// a long press on touch starts selecting: its release, and each tap after, adds or removes a scenario
const LONG = 450, STILL = 10;
let press = null;
function down(e) {
  if (e.pointerType !== 'touch' || view.touch) return;
  press = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { press = null; view.touch = true; navigator.vibrate?.(15); }, LONG) };
}
function moved(e) { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > STILL) cancel(); }
function cancel() { clearTimeout(press?.timer); press = null; }
</script>

<template>
  <div class="bl-ui flex size-full min-h-0 bg-region text-ui">
    <div v-if="!gym" class="m-auto flex max-w-80 flex-col items-center gap-2 p-4 text-center">
      <p class="m-0 text-label">This project has no gyms yet. The standard ones link from the presets and play on its own Characters.</p>
      <button type="button" class="h-row rounded-widget bg-widget px-3 hover:bg-widget-hover" @click="add(STANDARD_GYMS)">Add Standard Gyms</button>
      <div class="flex flex-wrap justify-center gap-1">
        <button v-for="id in STANDARD_GYMS" :key="id" type="button" class="h-row rounded-widget px-2 text-label hover:bg-widget-hover" @click="add([id])">{{ id }}</button>
      </div>
    </div>
    <ResizablePanelGroup v-else direction="horizontal" class="min-h-0 flex-1">
      <ResizablePanel :default-size="26" :min-size="14">
        <div role="listbox" aria-label="Scenarios" aria-multiselectable="true" data-select="gym" :data-keymap="view.touch ? 'Gym Touch' : undefined"
          class="flex h-full touch-pan-y flex-col overflow-y-auto py-1" @pointermove="moved" @pointerup="cancel" @pointercancel="cancel" @contextmenu="view.touch && $event.preventDefault()">
          <div v-for="r in rows" :key="r.id" role="option" :data-key="key(r.id)" :aria-selected="selected.has(key(r.id))"
            class="flex h-(--row) shrink-0 cursor-default select-none items-center gap-2 px-2"
            :class="selected.has(key(r.id)) ? 'bg-selection-muted' : 'hover:bg-field-inset-hover'" @pointerdown="down">
            <span v-for="(p, side) in r.passed" :key="side" class="size-2 shrink-0 rounded-full" :class="verdict(p)" :title="`${view.runtimes[side]}: ${p === null ? 'not run' : p ? 'passed' : r.problems[side].join('; ')}`" />
            <span class="min-w-0 flex-1 truncate">{{ r.name }}</span>
            <Play v-if="playingNow === r.id" class="size-3 shrink-0 text-select" aria-label="playing in the 3D Viewport" />
            <span v-else-if="watched.has(r.id)" class="size-2 shrink-0 rounded-sm" :class="watched.get(r.id).taken ? 'bg-muted' : verdict(watched.get(r.id).passed)" :title="watchedTitle(watched.get(r.id))" />
          </div>
        </div>
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel>
        <ResizablePanelGroup direction="vertical">
          <ResizablePanel :default-size="45" class="overflow-auto">
            <p v-if="notRun.length" class="m-0 px-2 py-1 text-label">Not run yet on {{ notRun.join(' or ') }}: Run plays these in the background. A double click watches one live in the 3D Viewport.</p>
            <table class="w-full border-collapse tabular-nums">
              <thead class="sticky top-0 bg-region">
                <tr class="text-label">
                  <th class="px-2 py-1 text-left font-normal">Scenario <span class="text-muted-foreground">({{ view.runtimes.join(' / ') }})</span></th>
                  <th v-for="(label, key) in columns" :key="key" class="px-2 py-1 text-right font-normal">{{ label }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in shown" :key="r.id" class="border-t border-border">
                  <td class="px-2 py-0.5">{{ r.name }}</td>
                  <td v-for="(_, key) in columns" :key="key" class="px-2 py-0.5 text-right whitespace-nowrap">
                    <template v-for="(v, side) in r.metrics[key]?.values ?? view.runtimes.map(() => null)" :key="side">
                      <span v-if="side" class="text-muted-foreground"> / </span>
                      <span :class="r.metrics[key]?.better === side ? 'font-semibold text-good' : r.metrics[key]?.better === 1 - side ? 'text-muted-foreground' : ''">{{ v ?? '-' }}</span>
                    </template>
                  </td>
                </tr>
              </tbody>
            </table>
            <p v-for="(e, side) in comparison?.errors ?? []" v-show="e" :key="side" class="px-2 text-fail">{{ view.runtimes[side] }}: {{ e }}</p>
          </ResizablePanel>
          <ResizableHandle />
          <ResizablePanel class="overflow-auto bg-background p-2">
            <div class="w-max" v-html="sheet" />
          </ResizablePanel>
        </ResizablePanelGroup>
      </ResizablePanel>
    </ResizablePanelGroup>
  </div>
</template>
