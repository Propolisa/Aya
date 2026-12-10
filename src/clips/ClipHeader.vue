<script setup>
// The Clip editor's header: the Clip shown (pick another, make one, or close it), the way in when a strip's Clip is entered, each
// step a link back, Add Strip, the transport and the playhead's time, then what Record records (each mode framing the
// Character's part in the 3D Viewport), the pace you perform at, and Record.
import WarpedToggle from './WarpedToggle.vue';
import AutoKeyToggle from './AutoKeyToggle.vue';
import { computed } from 'vue';
import { ChevronRight, Circle, Film, Gauge, Pause, Play, Plus, SkipBack, Square, X } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { invoke } from '@/ui/input/invoke.js';
import { openMenu } from '@/ui/menu.js';
import { openClipMenu } from './clip-menu.js';
import { clock } from '@/timeline/ruler.js';
import { clipEditor, clipNameAt, shownAt } from './editor.js';
import { newKey } from './clips.commands.js';
import { clipKeys, savedClips, valueAt } from './library.js';
import { tagColour } from './tags.js';
import { parsePath } from '@/core/paths.js';
import { picked } from '@/motions/selection.js';
import { capture } from '@/mocap/capture.js';

const record = () => { clipEditor.status = ''; run('clip.record').catch((e) => { clipEditor.recording = null; clipEditor.status = e.message; }); };

// the pace performed at: slower is steadier and sharper on a webcam; the Clip plays along at it, the take back at full speed
const PACES = [1, 0.75, 0.5, 0.25], paceOf = (v) => (v === 1 ? 'Full Speed' : `${v * 100}% Speed`);
const pickPace = (e) => openMenu(PACES.map((v) => ({ label: paceOf(v), checked: clipEditor.pace === v, run: () => { clipEditor.pace = v; } })), e.currentTarget, { title: 'Perform At' });
const attempt = (name, input) => run(name, input).catch(() => {});
const BUTTON = 'grid size-row shrink-0 place-items-center rounded-widget hover:bg-widget disabled:opacity-40';
const LABELLED = 'flex h-row shrink-0 items-center gap-1 rounded-widget bg-widget px-1.5 hover:bg-widget-hover disabled:opacity-40';
const keys = computed(() => clipKeys(state.value));
// (the Clip shown has unsaved edits, its own or its Global datablock's: Save writes them)
const unsaved = computed(() => { const key = (clipEditor.trail[0] ?? clipEditor.path)?.match(/^clips\["(.+)"\]$/)?.[1]; return !!key && savedClips.unsaved(key); });
const shownTags = computed(() => (clipEditor.path ? valueAt(state.value, parsePath(clipEditor.path))?.tags ?? [] : []));
const pick = (e) => openClipMenu(e.currentTarget, keys.value, (k) => ({ label: k, checked: clipEditor.path === `clips["${k}"]`, run: () => attempt('clip.open', { clip: k }) }),
  { tail: ['-', { label: 'New Clip', run: () => invoke('clip.new', { key: newKey(), keys: true }) }], title: 'Clip' });
const addAt = (k) => attempt('clip.strip_add', { path: clipEditor.path || undefined, clip: k, start: clipEditor.time });
// (the clips selected in the Motions browser, each a strip)
const add = (e) => openClipMenu(e.currentTarget, keys.value.filter((k) => clipEditor.path !== `clips["${k}"]`), (k) => ({ label: k, run: () => addAt(k) }),
  { tail: picked.value.size ? ['-', { label: `Selected Library Clips (${picked.value.size})`, run: async () => { for (const k of picked.value) await addAt(k); } }] : [], title: 'Add Strip' });
</script>

<template>
  <div class="contents">
    <button v-tip="{ command: 'clip.open', label: 'Clip', description: 'The Clip shown: pick another, or make one' }" type="button" :class="LABELLED" data-clip-pick @click="pick">
      <Film class="size-3.5" />{{ clipEditor.path ? clipNameAt(clipEditor.trail[0] ?? clipEditor.path) : 'New Clip' }}
      <span v-if="unsaved" v-tip="{ command: 'wm.save_mainfile', description: 'Unsaved edits: Save keeps them, Clip > Revert Clip lets them go' }" class="size-1.5 shrink-0 rounded-full bg-weak" data-clip-unsaved></span>
    </button>
    <button v-if="clipEditor.path" v-tip="{ command: 'clip.close', label: 'Close Clip', description: 'Show no Clip here; the Clip itself is kept' }" type="button" :disabled="!!clipEditor.recording" :class="BUTTON" data-clip-close @click="attempt('clip.close')"><X class="size-3.5" /></button>
    <template v-for="(step, i) in clipEditor.trail.slice(1).concat(clipEditor.trail.length ? [clipEditor.path] : [])" :key="step">
      <ChevronRight class="size-3 text-muted-foreground" />
      <button v-if="i < clipEditor.trail.length - 1" type="button" class="rounded-widget px-1 hover:bg-widget" @click="attempt('clip.leave', { to: i + 1 })">{{ clipNameAt(step) }}</button>
      <span v-else class="px-1 text-text-hi">{{ clipNameAt(step) }}</span>
    </template>
    <span v-for="t in shownTags" :key="t" class="ml-0.5 h-4 shrink-0 rounded-full px-1.5 text-[11px] leading-4 text-white" :style="{ background: tagColour(t) }" data-header-tag>{{ t }}</span>
    <button v-tip="{ command: 'clip.strip_add', label: 'Add Strip', description: 'Add a Clip as a strip on a new track, at the playhead' }" type="button" :class="[LABELLED, 'ml-2']" data-strip-add @click="add"><Plus class="size-3.5" />Strip</button>
    <WarpedToggle v-if="clipEditor.path" />
    <span data-spacer class="flex-1"></span>
    <button v-tip="{ command: 'clip.change_frame', input: { time: 0 }, label: 'Jump to Start' }" type="button" :class="BUTTON" @click="attempt('clip.change_frame', { time: 0 })"><SkipBack class="size-3.5" /></button>
    <button v-tip="{ command: 'clip.play', label: clipEditor.playing ? 'Pause' : 'Play' }" type="button" :disabled="!clipEditor.path" :class="BUTTON" @click="attempt('clip.play')"><component :is="clipEditor.playing ? Pause : Play" class="size-3.5" /></button>
    <span class="ml-1 min-w-14 rounded-widget bg-field px-1.5 text-center leading-(--row) tabular-nums">{{ clock(shownAt(clipEditor.time)) }}</span>
    <AutoKeyToggle v-if="clipEditor.path" />
    <span data-spacer class="flex-1"></span>
    <span v-if="clipEditor.recording?.status || clipEditor.status" class="truncate px-1 text-muted-foreground">{{ clipEditor.recording?.status ?? clipEditor.status }}</span>
    <button v-tip="{ label: 'Perform At', description: 'Record at a slower pace: you move slowly, steadier and sharper on a webcam, as the Clip plays along at that pace; the take plays back at full speed' }" type="button"
      :disabled="!!clipEditor.recording" :class="[LABELLED, clipEditor.pace !== 1 && 'bg-select text-text-hi hover:bg-select']" data-record-pace @click="pickPace"><Gauge class="size-3.5" />{{ clipEditor.pace === 1 ? '1×' : `${clipEditor.pace}×` }}</button>
    <button v-tip="{ label: 'Keep Video', description: 'Keep the video of every camera with each take, so it can be read again later with other settings. A take kept without its video cannot be read again' }" type="button" role="switch" :aria-checked="capture.keepVideo"
      :disabled="!!clipEditor.recording" :class="[BUTTON, capture.keepVideo && 'bg-select text-text-hi hover:bg-select']" data-keep-video @click="capture.keepVideo = !capture.keepVideo"><Film class="size-3.5" /></button>
    <button v-tip="{ command: 'clip.record', label: clipEditor.recording ? 'Stop Recording' : 'Record' }" type="button"
      :disabled="clipEditor.recording?.solving" :class="[LABELLED, clipEditor.recording && 'text-fail']" data-record @click="record">
      <component :is="clipEditor.recording ? Square : Circle" class="size-3.5 text-fail" fill="currentColor" />{{ clipEditor.recording ? 'Stop' : 'Record' }}
    </button>
  </div>
</template>
