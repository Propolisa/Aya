<script setup>
// The Mocap editor's footer, as Blender's status bar: how the capture runs now. Each camera lit while it sees you and
// the rig's error, phones offering a camera, the contacts held (hovered, each shows its target on the camera's picture
// and the Character), frames a second, inference and latency, the crop, what it says, and the capture backend where a
// part's engine can run there.
import { computed, onUnmounted } from 'vue';
import { Lock } from '@lucide/vue';
import { capture } from './capture.js';
import { stats, touches } from './feed.js';
import { hovered } from './highlight.js';
import { said } from './contacts.js';
import { session } from './session.js';
import { several, camerasOf } from './views.js';
import { phones } from './phones.js';
import { backend, startBackend, watchBackend } from './backend.js';
import { CHOICES } from './engines.js';

// the cameras live together, the main one first; and the rig's error when it places the body
const together = computed(() => (several.views.length ? [capture.camera, ...several.views.map((v) => v.id)] : []));
const label = (id) => camerasOf(capture).find((c) => c.id === id)?.label ?? 'Camera';
onUnmounted(watchBackend());
const wantsBackend = computed(() => Object.entries(capture.engines).some(([part, id]) => CHOICES[part].find((c) => c.id === id)?.runs?.includes('backend')));
const backendSaid = computed(() => `Faster capture ${backend.kind === 'local' ? 'on this computer' : `on ${new URL(backend.url).host}`}: ${backend.starting ? 'starting' : backend.running ? 'on' : 'off'}`);
const placing = computed(() => several.rig && together.value.length > 1 && several.rig.cameras.some((c) => c.id === capture.camera));
</script>

<template>
  <div class="flex h-row min-w-0 items-center gap-3 px-2 text-ui-sm text-muted-foreground" data-mocap-footer>
    <span v-if="together.length" class="flex items-center gap-1" data-mocap-cameras-state>
      <template v-for="id in together" :key="id"><span class="size-1.5 rounded-full" :class="several.seen[id]?.sees ? 'bg-good' : 'bg-fail'" :title="`${label(id)}: ${several.seen[id]?.sees ? 'sees you' : 'no body'}, ${several.seen[id]?.fps ?? 0} fps`" /><Lock v-if="id.startsWith('phone:')" class="size-2.5" /></template>
      <span v-if="placing" class="tabular-nums" title="How far the rig's cameras disagree on where your joints are">{{ several.rig.error }} px</span>
    </span>
    <span v-if="phones.offers.length" class="text-text" data-mocap-offers>{{ phones.offers.length }} phone{{ phones.offers.length > 1 ? 's' : '' }} offering a camera: Cameras in the sidebar</span>
    <span v-for="t in touches.now" :key="t.side" class="rounded-widget bg-widget px-1.5 text-good" data-mocap-contact
      title="A contact the Mocap layer holds: hover to see its target on the camera's picture and the Character" @pointerenter="hovered.contact = t.side" @pointerleave="hovered.contact = null">{{ said(t.side, t.id) }}</span>
    <span v-if="capture.source && capture.handsOut" class="text-weak">hand not seen</span>
    <span v-if="backend.url && (backend.running || wantsBackend)" class="flex shrink-0 items-center gap-1" :title="`A program beside Aya that reads the camera faster than the browser can (${backend.url}). Capture works without it.`" data-mocap-backend>{{ backendSaid }}
      <button v-if="backend.kind === 'local' && !backend.running" class="ui-button" :disabled="backend.starting" title="Start the capture backend on this machine" @click="startBackend">Start</button></span>
    <span class="ml-auto truncate">{{ capture.status || session.status }}</span>
    <span v-if="capture.source" class="shrink-0 tabular-nums" data-mocap-stats>
      {{ stats.fps.toFixed(0) }} fps · inference {{ stats.inference.toFixed(0) }} ms<template v-if="stats.applied"> · camera to character {{ stats.latency.toFixed(0) }} ms</template> · {{ capture.delegate }}<span v-if="capture.source === 'camera' && capture.crop.body" title="How big the pose model sees you, and the smaller hand, in px (Auto keeps them at least 256 and 224)" data-mocap-crop> · crop {{ capture.crop.body }}<template v-if="capture.fingers && capture.crop.hand">/{{ capture.crop.hand }}</template> px</span><template v-if="capture.source === 'clip'"> · {{ (capture.progress * 100).toFixed(0) }}%</template>
    </span>
  </div>
</template>
