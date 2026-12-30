<script setup>
// The Mocap editor's header: what you do most, as Blender's headers keep their modes and main operators. The camera on
// or off and paused, which camera, what to capture (a preset, the Body Match, Paint Capture) and Open Video. How it is
// read (engines, resolution, mirror, several cameras) is in the sidebar (N), and how it runs in the footer.
import { computed, onBeforeUnmount } from 'vue';
import { FileVideo, PaintBucket, Pause, Play, Square } from '@lucide/vue';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { capture, pauseCapture } from './capture.js';
import { session, match, rawMatch, layerWeights, pickPreset, setMatch, toggleCamera } from './session.js';
import { run } from '@/aya.js';
import { PRESETS, presetOf } from './match.js';
import { capturePainting } from './capture-paint.js';
import MatchFigure from './MatchFigure.vue';
import { watchOffers } from './phones.js';
// (offers from other devices looked for while the header shows)
onBeforeUnmount(watchOffers());

const FIELD = 'h-row gap-1 rounded-widget border-0 bg-widget px-2 text-ui', BUTTON = 'ui-button';
const live = computed(() => capture.source === 'camera');
const presetOn = computed(() => presetOf(match.value));
</script>

<template>
  <div class="flex min-w-max items-center gap-1.5">
    <button type="button" :class="[BUTTON, live && 'primary']" :disabled="capture.source === 'clip'" @click="toggleCamera">
      <component :is="live ? Square : Play" class="size-3" />{{ live ? 'Stop' : 'Camera' }}
    </button>
    <button v-if="live" type="button" :class="[BUTTON, capture.paused && 'primary']" :aria-pressed="capture.paused" data-camera-pause
      :title="capture.paused ? 'Go on from the camera' : 'Freeze the camera on this frame: the Character holds what it shows'" @click="pauseCapture()"><component :is="capture.paused ? Play : Pause" class="size-3" />{{ capture.paused ? 'Resume' : 'Pause' }}</button>
    <Select v-model="capture.camera">
      <SelectTrigger size="sm" :class="[FIELD, 'w-32']" aria-label="Camera"><SelectValue placeholder="Default camera" /></SelectTrigger>
      <SelectContent><SelectItem v-for="c in capture.cameras" :key="c.id" :value="c.id">{{ c.label }}</SelectItem></SelectContent>
    </Select>
    <span class="mx-1 h-4 w-px bg-border" />
    <Select :model-value="presetOn ?? ''" @update:model-value="pickPreset">
      <SelectTrigger size="sm" :class="[FIELD, 'w-36']" aria-label="Preset" title="Start the Body Match from a preset: which parts of you drive the Character"><SelectValue placeholder="Custom" /></SelectTrigger>
      <SelectContent><SelectItem v-for="(p, id) in PRESETS" :key="id" :value="id">{{ p.label }}</SelectItem></SelectContent>
    </Select>
    <Popover>
      <PopoverTrigger :class="BUTTON" title="Choose which parts of you drive the Character, your face among them, and how"><MatchFigure compact :model-value="rawMatch" :weights="layerWeights" class="pointer-events-none" />Body Match</PopoverTrigger>
      <PopoverContent class="bl-ui flex w-[23rem] flex-col gap-2 p-3" data-mocap-match>
        <div>
          <h3 class="m-0 text-ui font-semibold text-text-hi">Body Match</h3>
          <p class="m-0 text-xs text-label">Choose which parts of you drive the Character, your face among them. The rest keeps playing its animation.</p>
        </div>
        <MatchFigure :model-value="rawMatch" :weights="layerWeights" @commit="(s) => setMatch(s.match, s.weights)" />
      </PopoverContent>
    </Popover>
    <button type="button" :class="[BUTTON, capturePainting() && 'primary']" :aria-pressed="capturePainting()" title="Paint on the Character which bones and regions of the face the camera takes in, blue none to red all: the live Character shows it and a take keeps it" data-mocap-capture-paint @click="run('mocap.capture_paint').catch((e) => (session.status = e.message))"><PaintBucket class="size-3" />Paint Capture</button>
    <span class="mx-1 h-4 w-px bg-border" />
    <button type="button" :class="BUTTON" :disabled="!!capture.source" title="Read videos frame by frame into the Clip shown, at the playhead, as Record keeps a take: one take's cameras together" data-open-video @click="run('mocap.import_videos')"><FileVideo class="size-3" />Open Video</button>
  </div>
</template>
