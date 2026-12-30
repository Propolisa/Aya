<script setup>
// The Timeline's header, as Blender's: the transport in the middle (jump to the first frame, play or pause, jump to the
// newest, record and stop), the playhead's time, and the range with Save and Submit for Review beside it. An open
// Recording shows its name with Close. With two or more players, the player whose Character it follows. What a
// settings change while paused does (Fork or Recompute) and Compare, with the replay's progress while one runs. Where a
// 3D Viewport shows the Cloth Lab, the Lab's transport (geometry/LabTimelineHeader.vue).
import { computed } from 'vue';
import { SquareDashed, MoveHorizontal, Circle, GitFork, Layers, Pause, Play, RefreshCw, Save, SkipBack, SkipForward, Square, X, MessageSquarePlus } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { invoke } from '@/ui/input/invoke.js';
import { stageState } from '../viewport/view.js';
import { playing as cast } from '@/playground/character.js';
import { openMenu } from '@/ui/menu.js';
import { forks, timeline } from './live.js';
import { clock } from './ruler.js';
import LabTimelineHeader from '@/geometry/LabTimelineHeader.vue';
import { labViews } from '@/geometry/lab-view.js';

const attempt = (name, input) => run(name, input).catch(() => {});
// (what a drag on the Timeline does; Ctrl held gives the other)
const TOOLS = { scrub: { icon: MoveHorizontal, label: 'Scrub', tip: 'A drag moves the playhead (Ctrl: select a range)' }, select: { icon: SquareDashed, label: 'Select Range', tip: 'A drag selects a range (Ctrl: scrub)' } };
const BUTTON = 'grid size-row shrink-0 place-items-center rounded-widget hover:bg-widget disabled:opacity-40 disabled:hover:bg-transparent';
const LABELLED = 'flex h-row shrink-0 items-center gap-1 rounded-widget bg-widget px-1.5 hover:bg-widget-hover disabled:opacity-40 disabled:hover:bg-widget';
const playing = computed(() => timeline.replaying || (!timeline.recording && stageState.playing && !timeline.scrubbing));
const opened = computed(() => timeline.recording && state.value.recordings?.[timeline.recording]);
const live = computed(() => timeline.ready && !timeline.recording);
const MODES = [
  { mode: 'fork', label: 'Fork', icon: GitFork, description: 'A settings change while paused keeps the future played as a reference and replays its inputs under the new settings on a branch beside it, both compared at the playhead' },
  { mode: 'recompute', label: 'Recompute', icon: RefreshCw, description: 'A settings change while paused replays the future in place under the new settings' },
];
const follows = (e) => openMenu(cast.cast.map((c) => ({ label: `Player ${c.player}: ${c.name}`, checked: cast.follows === c.player - 1, run: () => attempt('character.follow', { player: c.player }) })), e.currentTarget, { title: 'Follow' });
</script>

<template>
  <LabTimelineHeader v-if="labViews.size" />
  <div v-else class="contents">
    <div class="flex rounded-widget bg-widget" data-timeline-tool>
      <button v-for="(t, id) in TOOLS" :key="id" v-tip="{ command: 'timeline.tool_set', input: { tool: id }, label: t.label, description: t.tip }" type="button" :aria-pressed="timeline.tool === id"
        :class="['grid size-row place-items-center rounded-widget', timeline.tool === id ? 'bg-select text-text-hi' : 'hover:bg-widget-hover']" @click="attempt('timeline.tool_set', { tool: id })"><component :is="t.icon" class="size-3.5" /></button>
    </div>
    <span data-spacer class="flex-1"></span>
    <div class="flex items-center gap-px">
      <button v-tip="{ command: 'screen.frame_jump', input: { end: false }, label: 'Jump to Start' }" type="button" :class="BUTTON" @click="attempt('screen.frame_jump', { end: false })"><SkipBack class="size-3.5" /></button>
      <button v-tip="{ command: 'screen.animation_play', label: playing ? 'Pause' : 'Play' }" type="button" :disabled="!stageState.ready" :class="BUTTON" @click="attempt('screen.animation_play')">
        <component :is="playing ? Pause : Play" class="size-3.5" />
      </button>
      <button v-tip="{ command: 'screen.frame_jump', input: { end: true }, label: 'Jump to Newest' }" type="button" :class="BUTTON" @click="attempt('screen.frame_jump', { end: true })"><SkipForward class="size-3.5" /></button>
      <button v-tip="{ command: 'timeline.record', input: { on: true }, label: 'Record' }" type="button" :disabled="!live || !!timeline.taking" :aria-pressed="!!timeline.taking"
        :class="[BUTTON, 'ml-1', timeline.taking && 'bg-widget text-fail']" @click="attempt('timeline.record', { on: true })"><Circle class="size-3" :fill="timeline.taking ? 'currentColor' : 'none'" /></button>
      <button v-tip="{ command: 'timeline.record', input: { on: false }, label: 'Stop and Save' }" type="button" :disabled="!timeline.taking" :class="BUTTON" @click="attempt('timeline.record', { on: false })"><Square class="size-3" /></button>
      <span class="ml-1 min-w-14 rounded-widget bg-field px-1.5 text-center leading-(--row) tabular-nums">{{ clock(timeline.time) }}</span>
    </div>
    <div class="ml-2 flex items-center gap-1">
      <span v-if="timeline.range" class="text-muted-foreground tabular-nums">{{ clock(timeline.range.from) }} to {{ clock(timeline.range.to) }}</span>
      <button v-tip="{ command: 'timeline.save_recording' }" type="button" :disabled="!live || !timeline.range" :class="LABELLED" @click="invoke('timeline.save_recording')"><Save class="size-3.5" />Save</button>
      <button v-tip="{ command: 'timeline.submit_review' }" type="button" :disabled="!(live && timeline.range) && !timeline.recording" :class="LABELLED" @click="invoke('timeline.submit_review')"><MessageSquarePlus class="size-3.5" />Review</button>
    </div>
    <div class="ml-2 flex items-center gap-px rounded-widget bg-field p-px" data-settings-mode>
      <button v-for="m in MODES" :key="m.mode" v-tip="{ command: 'timeline.settings_mode', input: { mode: m.mode }, label: `Settings Changes: ${m.label}`, description: m.description }" type="button"
        :aria-pressed="forks.mode === m.mode" :class="[LABELLED, forks.mode === m.mode ? 'text-text-hi' : 'bg-transparent text-muted-foreground']" @click="attempt('timeline.settings_mode', { mode: m.mode })"><component :is="m.icon" class="size-3.5" />{{ m.label }}</button>
    </div>
    <button v-tip="{ command: timeline.compare ? 'timeline.compare_stop' : 'timeline.compare' }" type="button" :disabled="!timeline.ready" :aria-pressed="!!timeline.compare" data-compare
      :class="[LABELLED, 'ml-1', timeline.compare && 'text-text-hi']" @click="attempt(timeline.compare ? 'timeline.compare_stop' : 'timeline.compare')">
      <component :is="timeline.compare ? X : Layers" class="size-3.5" />{{ timeline.compare ? 'Stop Comparing' : 'Compare' }}
    </button>
    <span v-if="timeline.rework && !timeline.rework.finished" class="ml-1 text-muted-foreground tabular-nums" data-rework>Replaying {{ timeline.rework.done }} of {{ timeline.rework.total }}</span>
    <button v-if="cast.cast.length > 1" v-tip="{ command: 'character.follow', label: 'Follow Player', description: 'The player whose Character the Timeline and the checks follow' }" type="button" :class="[LABELLED, 'ml-2']" data-follows @click="follows">Player {{ cast.follows + 1 }}</button>
    <div v-if="opened" class="ml-2 flex items-center gap-1 rounded-widget bg-widget pl-1.5">
      <span class="max-w-40 truncate">{{ opened.name }}</span>
      <button v-tip="{ command: 'recording.close' }" type="button" :class="BUTTON" @click="attempt('recording.close')"><X class="size-3" /></button>
    </div>
    <span data-spacer class="flex-1"></span>
  </div>
</template>
