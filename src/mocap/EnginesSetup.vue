<script setup>
// The engine each part of you is read with, in the Mocap sidebar's Capture tab: the body's, the hands' and the face's, each a model
// of MediaPipe's or RTMPose's. A choice the cameras calibrated don't allow yet is shown greyed, with why; the one picked
// says what it drives and links its licence; a model fetched from its source on first use shows how far it has come.
// Given a `setup` ({ engines, model, calibrated }), it shows that one's instead and says each pick (`pick`), as a
// re-read's Custom does. A choice that reads faster on the capture backend says when it reads in the browser instead.
import { computed } from 'vue';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CHOICES, MODELS } from './engines.js';
import { capture, running, whyNot, pickEngine } from './capture.js';
import { whereOf } from './backend.js';

const PARTS = { body: 'Body', hands: 'Hands', face: 'Face' }, ENGINES = { mediapipe: 'MediaPipe', rtmpose: 'RTMPose', gnm: 'GNM' };
const FIELD = 'h-row gap-1 rounded-widget border-0 bg-widget px-2 text-ui';
const props = defineProps({ setup: { type: Object, default: null } });
const emit = defineEmits(['pick']);
const now = () => props.setup ?? capture;
const why = (part, c) => whyNot(part, c, now()), runs = (part) => running(part, now());
const pick = (part, id) => (props.setup ? emit('pick', part, id) : pickEngine(part, id));
const picked = (part) => CHOICES[part].find((c) => c.id === now().engines[part]) ?? runs(part);
// (a whole-body choice runs the body's model, so its licence is that model's)
const licenceOf = (c) => c.licence ?? MODELS[picked('body').model]?.licence;
const inBrowser = (c) => c.runs?.includes('backend') && whereOf(c) === 'browser';
const fetching = computed(() => Object.entries(capture.fetching).map(([model, p]) => ({ label: MODELS[model]?.label ?? model, share: p.total ? Math.round((100 * p.got) / p.total) : 0 })));
</script>

<template>
  <div class="flex flex-col gap-2 text-ui" data-mocap-engines>
    <div>
      <h3 class="m-0 font-semibold text-text-hi">Engines</h3>
      <p class="m-0 text-xs text-label">What reads each part of you. The defaults suit one webcam. RTMPose needs two or more calibrated cameras.</p>
    </div>
    <div v-for="(name, part) in PARTS" :key="part" class="flex flex-col gap-0.5" :data-mocap-engine="part">
      <div class="flex items-center gap-2">
        <span class="w-12">{{ name }}</span>
        <Select :model-value="now().engines[part]" @update:model-value="(id) => pick(part, id)">
          <SelectTrigger size="sm" :class="[FIELD, 'flex-1']" :aria-label="`${name} engine`"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectGroup v-for="(engineName, engine) in ENGINES" :key="engine">
              <SelectLabel>{{ engineName }}</SelectLabel>
              <template v-for="c in CHOICES[part].filter((x) => x.engine === engine)" :key="c.id">
                <span v-if="why(part, c)" class="block" :title="why(part, c)"><SelectItem :value="c.id" disabled>{{ c.label }}</SelectItem></span>
                <SelectItem v-else :value="c.id" :title="`Drives ${c.drives}`">{{ c.label }}</SelectItem>
              </template>
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      <p class="m-0 pl-14 text-xs text-label">
        Drives {{ picked(part).drives }}.
        <a v-if="licenceOf(picked(part))" :href="licenceOf(picked(part)).url" target="_blank" rel="noreferrer" class="text-select">{{ licenceOf(picked(part)).name }}</a>
        <span v-if="runs(part).id !== picked(part).id" class="block text-weak">{{ why(part, picked(part)) }}. {{ runs(part).label }} runs until then.</span>
        <span v-else-if="inBrowser(picked(part))" class="block text-weak" data-mocap-backend-hint>Reads in the browser. Turn on Faster capture, below the video, to read it faster.</span>
      </p>
    </div>
    <p v-for="f in fetching" :key="f.label" class="m-0 text-xs tabular-nums text-weak" data-mocap-fetching>Fetching {{ f.label }} from its source: {{ f.share }}%</p>
  </div>
</template>
