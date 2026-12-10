<script setup>
// The Mocap editor's header: the camera (and Cameras, several at once, each lit while it sees you), its resolution, the Engines reading each part, Start or Stop, Open Video (read into the Clip
// shown, as the Clip editor's Record keeps a recording), a preset for the Body Match, and the Body Match itself: which
// parts of you, the face among them, drive the playing Character (through its Mocap layer, added on the first change) (added from a preset, then its Match figure); then the contacts it holds
// (hovered, each shows its target on the camera's picture and the Character) and how fast and late the capture runs.
import { computed, onBeforeUnmount } from 'vue';
import { FileVideo, Lock, Pause, Play, Square } from '@lucide/vue';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { vTip } from '@/ui/panels/tooltip.js';
import { capture, RESOLUTIONS, pauseCapture, setResolution, running } from './capture.js';
import { stats, touches } from './feed.js';
import { hovered } from './highlight.js';
import { said } from './contacts.js';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { session, match, setMatch, toggleCamera } from './session.js';
import { frameJoint } from '@/clips/record.js';
import { run } from '@/aya.js';
import { PARTS, PRESETS } from './match.js';
import EyesToggle from '@/geometry/EyesToggle.vue';
import MatchFigure from './MatchFigure.vue';
import CamerasSetup from './CamerasSetup.vue';
import EnginesSetup from './EnginesSetup.vue';
import { several, camerasOf } from './views.js';
import { phones, watchOffers } from './phones.js';
// (offers from other devices looked for while the header shows)
onBeforeUnmount(watchOffers());

const FIELD = 'h-row gap-1 rounded-widget border-0 bg-widget px-2 text-ui', BUTTON = 'ui-button';
const live = computed(() => capture.source === 'camera');
// the preset the Match is set to, if any: every part's mode as it sets them
// a preset set on the Body Match, the 3D Viewport turned to show that part of the Character from in front
const pickPreset = (id) => { const { match: chosen, frame } = PRESETS[id]; setMatch(chosen); frameJoint(frame.joint, frame.distance, frame.lift); };
// the cameras live together, the main one first, each lit while it sees you; and the rig's error when it places the body
const together = computed(() => (several.views.length ? [capture.camera, ...several.views.map((v) => v.id)] : []));
const cameraTip = computed(() => together.value.map((id) => `${camerasOf(capture).find((c) => c.id === id)?.label ?? 'Camera'}: ${several.seen[id]?.sees ? 'sees you' : 'no body'}, ${several.seen[id]?.fps ?? 0} fps`).join(', ')
  || 'Use several cameras at once: each joint placed from every camera that sees it');
const placing = computed(() => several.rig && together.value.length > 1 && several.rig.cameras.some((c) => c.id === capture.camera));
const engineTip = computed(() => `What reads each part of you. Body: ${running('body').label}, hands: ${running('hands').label}, face: ${running('face').label}`);
const presetOn = computed(() => Object.keys(PRESETS).find((id) => Object.keys(PARTS).every((part) => (match.value[part] ?? 'off') === PRESETS[id].match[part])));
</script>

<template>
  <div class="flex min-w-max items-center gap-1.5">
    <button type="button" :class="[BUTTON, live && 'primary']" :disabled="capture.source === 'clip'" @click="toggleCamera">
      <component :is="live ? Square : Play" class="size-3" />{{ live ? 'Stop' : 'Camera' }}
    </button>
    <button v-if="live" type="button" :class="[BUTTON, capture.paused && 'primary']" :aria-pressed="capture.paused" data-camera-pause
      :title="capture.paused ? 'Go on from the camera' : 'Freeze the camera on this frame: the Character holds what it shows'" @click="pauseCapture()"><component :is="capture.paused ? Play : Pause" class="size-3" />{{ capture.paused ? 'Resume' : 'Pause' }}</button>
    <Select :model-value="presetOn ?? ''" @update:model-value="pickPreset">
      <SelectTrigger size="sm" :class="[FIELD, 'w-40']" aria-label="Preset" title="Start the Body Match from a preset: which parts of you drive the Character"><SelectValue placeholder="Custom" /></SelectTrigger>
      <SelectContent><SelectItem v-for="(p, id) in PRESETS" :key="id" :value="id">{{ p.label }}</SelectItem></SelectContent>
    </Select>
    <Popover>
      <PopoverTrigger :class="BUTTON" title="Choose which parts of you drive the Character, your face among them, and how"><MatchFigure compact :model-value="match" class="pointer-events-none" />Body Match</PopoverTrigger>
      <PopoverContent class="bl-ui flex w-[23rem] flex-col gap-2 p-3" data-mocap-match>
        <div>
          <h3 class="m-0 text-ui font-semibold text-text-hi">Body Match</h3>
          <p class="m-0 text-xs text-label">Choose which parts of you drive the Character, your face among them. The rest keeps playing its animation.</p>
        </div>
        <MatchFigure :model-value="match" @commit="setMatch" />
      </PopoverContent>
    </Popover>
    <EyesToggle :button-class="BUTTON" on-class="primary" />
    <Popover>
      <PopoverTrigger :class="BUTTON" :title="cameraTip" data-mocap-cameras-button>
        {{ several.picked.length ? 'Cameras' : 'Add Camera' }}
        <span v-if="phones.offers.length" class="rounded-full bg-select px-1.5 text-text-hi" :title="`${phones.offers.length} offered by other devices`" data-mocap-offers>{{ phones.offers.length }}</span>
        <template v-for="id in together" :key="id"><span class="size-1.5 rounded-full" :class="several.seen[id]?.sees ? 'bg-good' : 'bg-fail'" /><Lock v-if="id.startsWith('phone:')" class="size-2.5 text-label" /></template>
        <span v-if="placing" class="tabular-nums text-muted-foreground">{{ several.rig.error }} px</span>
      </PopoverTrigger>
      <PopoverContent class="bl-ui w-[23rem] p-3"><CamerasSetup /></PopoverContent>
    </Popover>
    <Select v-model="capture.camera">
      <SelectTrigger size="sm" :class="[FIELD, 'w-40']" aria-label="Camera"><SelectValue placeholder="Default camera" /></SelectTrigger>
      <SelectContent><SelectItem v-for="c in capture.cameras" :key="c.id" :value="c.id">{{ c.label }}</SelectItem></SelectContent>
    </Select>
    <Select :model-value="capture.resolution" @update:model-value="setResolution">
      <SelectTrigger size="sm" :class="[FIELD, 'w-24']" aria-label="Resolution" title="Auto: the lowest resolution that keeps you big enough for the pose and hand models, so the camera runs fastest"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem v-for="r in RESOLUTIONS" :key="r" :value="r">{{ r === 'auto' ? 'Auto' : r }}</SelectItem></SelectContent>
    </Select>
    <Popover>
      <PopoverTrigger :class="BUTTON" :title="engineTip" data-mocap-engines-button>Engines</PopoverTrigger>
      <PopoverContent class="bl-ui w-[23rem] p-3"><EnginesSetup /></PopoverContent>
    </Popover>
    <label class="flex h-row items-center gap-1 px-1 text-ui" title="Show the camera as a mirror shows you (your right hand always drives the Character's right)"><input v-model="capture.mirror" type="checkbox">Mirror</label>
    <button type="button" :class="BUTTON" :disabled="!!capture.source" title="Read videos frame by frame into the Clip shown, at the playhead, as Record keeps a recording: one take's cameras together" data-open-video @click="run('mocap.import_videos')"><FileVideo class="size-3" />Open Video</button>
    <span v-for="t in touches.now" :key="t.side" class="flex h-row items-center rounded-widget bg-widget px-2 text-good" data-mocap-contact
      title="A contact the Mocap layer holds: hover to see its target on the camera's picture and the Character" @pointerenter="hovered.contact = t.side" @pointerleave="hovered.contact = null">{{ said(t.side, t.id) }}</span>
    <span class="ml-2 text-muted-foreground tabular-nums" data-mocap-stats>
      <template v-if="capture.source">{{ stats.fps.toFixed(0) }} fps, inference {{ stats.inference.toFixed(0) }} ms<template v-if="stats.applied">, camera to character {{ stats.latency.toFixed(0) }} ms</template>, {{ capture.delegate }}<span v-if="capture.source === 'camera' && capture.crop.body" title="How big the pose model sees you, and the smaller hand, in px (Auto keeps them at least 256 and 224)" data-mocap-crop>, crop {{ capture.crop.body }}<template v-if="capture.fingers && capture.crop.hand">/{{ capture.crop.hand }}</template> px</span></template>
      <template v-if="capture.source === 'clip'"> {{ (capture.progress * 100).toFixed(0) }}%</template>
      <template v-if="capture.source && capture.handsOut"> <span class="text-weak">hand not seen</span></template>
      {{ capture.status || session.status }}
    </span>
  </div>
</template>
