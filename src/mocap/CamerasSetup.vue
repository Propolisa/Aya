<script setup>
// Several cameras set up from the Mocap header: pick the cameras beside the main one, place them, check each sees you
// in good light, then calibrate from you stopping, walking and turning as it asks. The rig is kept on this device.
import { computed, ref } from 'vue';
import { pref, setPref } from '@/store/device.js';
import { Lock } from '@lucide/vue';
import { qrPath } from '@/lib/qr.js';
import { phones, pair, unpair, disconnect, secureHere, accept, shareCameras } from './phones.js';
import { capture } from './capture.js';
import { z } from 'zod';
import NumberField from '@/ui/props/NumberField.vue';
import { several, pick, forget, syncViews, startCalibrating, stopCalibrating, setPersonHeight, SECONDS, STOPS } from './views.js';
import { toggleCamera } from './session.js';
import { printSheets } from './print-sheets.js';
import { moves } from './moved.js';
import { roomGuide, setRoomGuide } from './guide.js';
import { sub, add, scale, dot, unit, cross } from './solve.js';

const BUTTON = 'ui-button';
const live = computed(() => capture.source === 'camera');
const others = computed(() => capture.cameras.filter((c) => c.id !== capture.camera));
const picked = (id) => several.picked.includes(id);
const toggle = (id, on) => { pick(id, on); if (live.value) syncViews(capture); };
const seen = (id) => several.seen[id];
// (a camera moved since calibrating says so until it is placed again)
const MOVING = { moved: 'moved', placing: 'placing again', out: 'left out until calibrated again' };
const state = (id) => (!live.value || (id !== capture.camera && !picked(id)) ? null : MOVING[moves[id]?.state] ?? (!seen(id) ? 'starting' : seen(id).sees ? 'sees you' : 'no body'));
const ready = computed(() => live.value && several.views.length > 0 && [capture.camera, ...several.views.map((v) => v.id)].every((id) => seen(id)?.sees));
const result = computed(() => several.result ?? several.rig);
const label = (id) => capture.cameras.find((c) => c.id === id)?.label ?? 'Camera';
// the marker sheets a camera sees, as its row tells them
const sheetsOf = (id) => (several.sheets[id]?.length ? ` · sheet ${several.sheets[id].map((m) => m.id + 1).sort((a, b) => a - b).join(', ')}` : '');
const sheetCount = (n) => `${n} sheet${n > 1 ? 's' : ''}`;
const STATE = { 'sees you': 'text-good', 'no body': 'text-fail', starting: 'text-weak', moved: 'text-weak', 'placing again': 'text-weak', 'left out until calibrated again': 'text-label' };
// (a camera that sees no one but sees a sheet can still calibrate, so it is not shown as failing)
const stateClass = (id) => (state(id) === 'no body' && several.sheets[id]?.length ? 'text-label' : STATE[state(id)]);
const QUALITY = { good: 'text-good', fair: 'text-weak', poor: 'text-fail' };
// (a picture darker than DIM, or a person in it with edges weaker than SOFT, is too dim or blurred to calibrate well)
const DIM = 0.25, SOFT = 0.04;
const dim = computed(() => Object.entries(several.light).filter(([, l]) => l.brightness < DIM || l.sharpness < SOFT && l.sharpness !== null).map(([id]) => label(id)));
const PHONE = { waiting: ['Waiting for phone', 'text-weak'], connecting: ['Connecting', 'text-weak'], connected: ['Connected', 'text-good'], closed: ['Disconnected', 'text-label'], away: ['Away · rejoins on its own', 'text-weak'], failed: ["Couldn't verify this phone", 'text-fail'] };
// (a known device whose link broke is away: it rejoins when it offers itself again)
const phoneState = (p) => PHONE[p.state === 'closed' && p.device ? 'away' : p.state];
const PRIVATE = 'Encrypted, on your network only. Nothing is stored.';
// (where pairing fails on http, this page over HTTPS is offered)
const secure = location.protocol === 'https:', httpsPage = ref('');
if (!secure) secureHere().then((url) => { httpsPage.value = url; });
const qr = computed(() => phones.pairing && qrPath(phones.pairing.url));
const STAGE = { capturing: 'Capturing', reading: 'Reading the frames again', solving: 'Solving' };
// the rig seen from above: each camera's place and heading and each sheet, in metres, with a box round them all
const plan = computed(() => {
  const r = result.value; if (!r?.cameras || !r.floor) return null;
  const up = r.floor.up, flat = (v) => sub(v, scale(up, dot(up, v))), a = unit(flat([0, 0, 1])), b = cross(up, a), at = (X) => [dot(X, b), -dot(X, a)];
  const centre = (c) => scale(c.R.map((_, i) => c.R[0][i] * c.t[0] + c.R[1][i] * c.t[1] + c.R[2][i] * c.t[2]), -1);
  const cams = r.cameras.map((c) => { const C = centre(c); return { label: c.label, at: at(C), to: at(add(C, scale(unit(flat(c.R[2])), 0.6))) }; });
  const sheets = (r.sheets?.places ?? []).map((p) => { const points = p.corners.map(at); return { n: p.id + 1, at: [0, 1].map((i) => points.reduce((a, q) => a + q[i], 0) / 4) }; });
  const all = [...cams.flatMap((c) => [c.at, c.to]), ...sheets.map((p) => p.at)], xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const pad = 0.6, box = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + 2 * pad, Math.max(...ys) - Math.min(...ys) + 2 * pad];
  return { box, cams, sheets, text: Math.max(box[2], box[3]) / 18 };
});
// step by step, one step a page, unless turned off on this device; it opens at the first step not yet done
const STEPS = ['Cameras', 'Place them', 'Check', 'Calibrate'];
const wizard = ref(pref('aya:mocap-wizard', '1') === '1');
const setWizard = (on) => { wizard.value = on; setPref('aya:mocap-wizard', on ? 1 : 0); };
const done = (n) => [several.picked.length > 0, several.picked.length > 0, ready.value, !!several.rig][n - 1];
const step = ref(several.rig ? 4 : several.picked.length ? 2 : 1);
const shows = (n) => !wizard.value || step.value === n;
// (the person's height in cm, as the field edits it)
const HEIGHT = z.number().int().min(100).max(230).meta({ unit: 'cm', step: 1 });
</script>

<template>
  <div class="flex flex-col gap-3 text-ui" data-mocap-cameras>
    <div>
      <h3 class="m-0 font-semibold text-text-hi">Several Cameras</h3>
      <p class="m-0 text-xs text-label">Each joint is placed from every camera that sees it, so depth and hidden limbs read truer. Set up once on this device.</p>
    </div>
    <section v-show="shows(1)" class="flex flex-col gap-1">
      <h4 class="m-0 font-semibold">1. Cameras</h4>
      <div class="flex items-center gap-2"><input type="checkbox" checked disabled><span class="flex-1 truncate">{{ label(capture.camera) }} <span class="text-label">(main)</span></span><span v-if="state(capture.camera)" :class="stateClass(capture.camera)">{{ state(capture.camera) }}{{ sheetsOf(capture.camera) }}</span></div>
      <label v-for="c in others" :key="c.id" class="flex items-center gap-2" data-mocap-camera-pick>
        <input type="checkbox" :checked="picked(c.id)" @change="toggle(c.id, $event.target.checked)"><span class="flex-1 truncate">{{ c.label }}</span>
        <span v-if="state(c.id)" :class="stateClass(c.id)">{{ state(c.id) }}<template v-if="seen(c.id)?.fps">, {{ seen(c.id).fps }} fps</template>{{ sheetsOf(c.id) }}</span>
      </label>
      <template v-for="p in phones.list" :key="p.id">
        <div v-if="p.state === 'waiting'" class="flex items-center gap-3 rounded-widget bg-widget p-2" data-mocap-pairing>
          <svg v-if="qr" :viewBox="`0 0 ${qr.size} ${qr.size}`" class="size-28 shrink-0 rounded-sm bg-qr-light text-qr-dark" shape-rendering="crispEdges"><path :d="qr.d" fill="currentColor" /></svg>
          <div class="flex flex-col gap-1 text-xs">
            <span>Scan with {{ p.name || 'your phone' }} on this network{{ p.name ? ': Scan QR Code on it' : '' }}.</span>
            <span class="text-label">Private pairing: this code works once, for 5 minutes, on your network.</span>
            <span class="text-weak">Waiting for phone</span>
            <button type="button" :class="[BUTTON, 'self-start']" @click="unpair">Cancel</button>
          </div>
        </div>
        <div v-else class="flex items-center gap-2" data-mocap-phone>
          <input type="checkbox" :checked="picked(p.id)" :disabled="p.state !== 'connected'" @change="toggle(p.id, $event.target.checked)">
          <span class="flex min-w-0 flex-1 items-center gap-1 truncate">{{ p.name }}<Lock v-if="p.state === 'connected'" class="size-3 shrink-0 text-good" :title="PRIVATE" /></span>
          <span :class="state(p.id) && p.state === 'connected' ? stateClass(p.id) : phoneState(p)[1]">{{ state(p.id) && p.state === 'connected' ? state(p.id) + sheetsOf(p.id) : phoneState(p)[0] }}</span>
          <button v-if="p.state === 'connected'" type="button" :class="BUTTON" title="Stop this camera and forget it" @click="disconnect(p.id)">Disconnect</button>
          <template v-else-if="['closed', 'failed'].includes(p.state)">
            <button type="button" :class="BUTTON" title="Pair this phone again: scan the code with Scan QR Code on it" data-mocap-repair @click="pair(p.id)">Show QR Code</button>
            <button type="button" :class="BUTTON" title="Forget this camera" @click="disconnect(p.id)">Forget</button>
          </template>
        </div>
      </template>
      <div v-for="o in phones.offers" :key="o.id" class="flex items-center gap-2" data-mocap-offer>
        <span class="min-w-0 flex-1 truncate">{{ o.name }} <span class="text-label">offers its camera</span></span>
        <button type="button" :class="BUTTON" data-mocap-accept @click="accept(o)">Accept</button>
      </div>
      <button v-if="!phones.pairing" type="button" :class="[BUTTON, 'self-start']" data-mocap-add-phone @click="pair()">Add Phone</button>
      <p class="m-0 flex items-center gap-2 text-xs text-label"><button type="button" :class="[BUTTON, 'shrink-0 whitespace-nowrap']" data-mocap-share @click="shareCameras">Share My Camera</button>to make this device a camera for another computer running Aya.</p>
      <p v-if="phones.error" class="m-0 text-xs text-fail">{{ phones.error }}<template v-if="!secure"> <a :href="httpsPage" class="text-select">Open Aya over HTTPS</a></template></p>
    </section>
    <section v-show="shows(2)" class="flex flex-col gap-1">
      <h4 class="m-0 font-semibold">2. Place them</h4>
      <p class="m-0 text-xs text-label">About 90° apart around where you stand, at chest height or higher, 2 to 4 m away, each seeing you from head to feet. Keep them still once calibrated.</p>
      <p class="m-0 text-xs text-label">For exact size, print floor markers, each where two or more cameras see it. Higher cameras read sheets on the floor; chest-height ones read sheets taped upright facing them. Each camera above lists the sheets it sees.</p>
      <button type="button" :class="[BUTTON, 'self-start']" data-mocap-print-sheets @click="printSheets(Math.max(2, several.views.length + 1))">Print Floor Markers</button>
    </section>
    <section v-show="shows(3)" class="flex flex-col gap-1">
      <h4 class="m-0 font-semibold">3. Check</h4>
      <p v-if="!live" class="m-0 flex items-center gap-2 text-xs text-label"><button type="button" :class="BUTTON" @click="toggleCamera">Start Cameras</button>to see each camera beside the main one.</p>
      <p v-else class="m-0 text-xs" :class="ready ? 'text-good' : 'text-label'">{{ ready ? 'Every camera sees you.' : 'Stand where every camera says it sees you.' }}</p>
      <p v-if="live && dim.length" class="m-0 text-xs text-weak" data-mocap-light>Brighter is better: {{ dim.join(', ') }} {{ dim.length > 1 ? 'look' : 'looks' }} dim or blurred. Add light, or face a window.</p>
    </section>
    <section v-show="shows(4)" class="flex flex-col gap-1">
      <h4 class="m-0 font-semibold">4. Calibrate</h4>
      <p class="m-0 text-xs text-label">Set your height, press Calibrate and follow the prompts for {{ SECONDS }} s: stand still with your arms out at {{ STOPS }} spots, walking and turning between them.</p>
      <div v-if="several.stage" class="flex flex-col gap-1" data-mocap-calibrating>
        <b v-if="several.prompt" class="text-text-hi" data-mocap-prompt>{{ several.prompt }}</b>
        <div class="h-1.5 overflow-hidden rounded-full bg-widget"><div class="h-full bg-select" :style="{ width: `${several.progress * 100}%` }" /></div>
        <span class="text-xs tabular-nums text-label">
          <template v-if="several.stage === 'capturing'">{{ Math.ceil(SECONDS * (1 - several.progress)) }} s left, seen by {{ several.coverage.map((c) => `${Math.round(c * 100)}%`).join(', ') }}</template>
          <template v-else>{{ several.stage === 'reading' ? `${STAGE.reading} ${Math.round(several.progress * 100)}%` : STAGE[several.stage] }}</template>
        </span>
      </div>
      <div class="flex w-48" title="Your height sets the size of everything the cameras place, the floor and how far you move, where no floor marker does" data-mocap-height>
        <NumberField :schema="HEIGHT" inline="Your Height" :model-value="Math.round(several.height * 100)" @commit="(cm) => setPersonHeight(cm / 100)" />
      </div>
      <div class="flex items-center gap-1">
        <button v-if="!several.stage" type="button" :class="BUTTON" :disabled="!live || !several.views.length" data-mocap-calibrate @click="startCalibrating">Calibrate</button>
        <button v-else type="button" :class="BUTTON" @click="stopCalibrating">Cancel</button>
        <button v-if="several.rig" type="button" :class="BUTTON" title="Forget the calibration: each camera is shown but only the main one drives the Character" @click="forget">Clear</button>
      </div>
      <label class="flex items-center gap-2 text-xs" title="Calibration steps, and a camera that moved and its placing again, shown large on every phone or laptop sending a camera, so you read them on the one nearest you" data-mocap-room-guide>
        <input type="checkbox" :checked="roomGuide.on" @change="setRoomGuide($event.target.checked)">Show prompts on every camera device
      </label>
      <p v-if="several.rig" class="m-0 text-xs text-label">A camera bumped or moved is set aside and placed again on its own: put it back about where it was, or walk where it sees you.</p>
      <div v-if="result" class="flex flex-col gap-0.5 rounded-widget bg-widget p-2 text-xs" data-mocap-calibration>
        <span v-if="result.cameras" class="tabular-nums"><b :class="QUALITY[result.quality]">{{ result.quality }}</b>, error {{ result.error }} px<template v-if="!result.sheets?.alone">; seen {{ result.cameras.map((c, k) => `${c.label} ${Math.round(result.coverage[k] * 100)}%`).join(', ') }}</template><template v-if="result.cameras.some((c) => c.offset)">; late {{ result.cameras.slice(1).map((c) => `${Math.round((c.offset ?? 0) * 1000)} ms`).join(', ') }}</template><template v-if="result.sheets?.used.length">; {{ sheetCount(result.sheets.used.length) }}</template><template v-else-if="result.floor">; floor found</template></span>
        <span :class="!result.cameras && 'text-fail'">{{ result.hint }}</span>
        <svg v-if="plan" :viewBox="plan.box.join(' ')" class="mt-1 h-40 w-full rounded-sm bg-field" data-mocap-plan>
          <title>The cameras and sheets seen from above</title>
          <g v-for="p in plan.sheets" :key="`s${p.n}`"><rect :x="p.at[0] - plan.text * 0.6" :y="p.at[1] - plan.text * 0.6" :width="plan.text * 1.2" :height="plan.text * 1.2" class="fill-good" /><text :x="p.at[0]" :y="p.at[1] + plan.text * 0.35" :font-size="plan.text" text-anchor="middle" class="fill-black font-bold">{{ p.n }}</text></g>
          <g v-for="c in plan.cams" :key="c.label"><line :x1="c.at[0]" :y1="c.at[1]" :x2="c.to[0]" :y2="c.to[1]" :stroke-width="plan.text / 4" class="stroke-select" /><circle :cx="c.at[0]" :cy="c.at[1]" :r="plan.text / 2" class="fill-select" /><text :x="c.at[0]" :y="c.at[1] - plan.text * 0.8" :font-size="plan.text" text-anchor="middle" class="fill-text">{{ c.label }}</text></g>
        </svg>
      </div>
    </section>
    <p v-if="several.status" class="m-0 text-xs text-fail">{{ several.status }}</p>
    <div class="flex items-center gap-1 border-t border-border pt-2" data-mocap-wizard>
      <template v-if="wizard">
        <button v-for="(name, k) in STEPS" :key="name" type="button" class="size-2 rounded-full" :class="step === k + 1 ? 'bg-select' : done(k + 1) ? 'bg-good' : 'bg-widget-hover'" :title="name" :aria-label="name" @click="step = k + 1" />
        <span class="flex-1" />
        <button type="button" :class="BUTTON" :disabled="step === 1" @click="step--">Back</button>
        <button v-if="step < STEPS.length" type="button" :class="[BUTTON, done(step) && 'primary']" data-mocap-next @click="step++">Next</button>
      </template>
      <span v-else class="flex-1" />
      <label class="ml-2 flex items-center gap-1 text-xs text-label" title="Show the set up a step at a time, or all at once, on this device"><input type="checkbox" :checked="wizard" @change="setWizard($event.target.checked)">Step by Step</label>
    </div>
  </div>
</template>
