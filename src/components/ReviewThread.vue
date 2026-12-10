<script setup>
// One comment thread: the clips it is about (a click shows them, or opens the Recording it is on), its messages, and
// Reply and Resolve.
import { ref } from 'vue';
import { ctx, run } from '@/aya.js';
import { keepRange, rangeChosen } from '@/timeline/timeline.commands.js';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { setOf } from '@/motions/library.js';
import { showEditor } from '@/ui/screen/screen.js';
import { globalBlock } from '@/core/global.js';
import { levelQuery, projectName } from '@/motions/review.commands.js';

const props = defineProps({ thread: { type: Object, required: true } });
const answering = ref(false), text = ref('');
const when = (at) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const RECORDING = 'recordings/';
// a Recording opened with its branches compared: as kept, and each fix replayed from the same start
const openShown = async (recording) => { showEditor('timeline'); await run('recording.open', { recording }); await run('timeline.compare', {}); };
// a thread from another project (a trial's: its settings with it) opens in a window of that project, in its level
const elsewhere = () => { const { project, recording, id } = props.thread, level = recording && globalBlock('recordings', recording)?.level;
  window.open(`?${new URLSearchParams({ project, review: id, ...levelQuery(level) })}`, '_blank'); };
const show = async () => {
  if (props.thread.project && props.thread.project !== projectName) return elsewhere();
  const [first] = props.thread.clips;
  if (first.startsWith(RECORDING)) return openShown(first.slice(RECORDING.length));
  await run('motions.show', { set: setOf(first) }); await run('motions.select', { clips: props.thread.clips });
};
// a camera angle kept with it: its Recording opened, seen from there
const showAngle = async (angle) => { await show(); await run('review.show_angle', { thread: props.thread.id, angle }); };
// (the range chosen on the Timeline goes with the reply as a new Recording)
const send = async () => { const said = text.value.trim(); if (!said) return; await run('review.reply', { id: props.thread.id, text: said, recording: keepRange(ctx, said) }); text.value = ''; answering.value = false; };
</script>

<template>
  <div class="rounded-widget bg-field p-2">
    <button type="button" class="mb-1 text-left text-ui-sm text-ring hover:underline" @click="show">{{ thread.clips.length === 1 ? thread.clips[0] : `${thread.clips.length} clips` }}</button>
    <div v-if="thread.picture || thread.angles?.length" class="mb-1 flex gap-1 overflow-x-auto" data-thread-pictures>
      <button v-for="(a, k) in thread.angles" :key="k" type="button" class="shrink-0" :aria-label="`See it from angle ${k + 1}`" @click="showAngle(k)"><img :src="a.picture" :alt="`Angle ${k + 1}`" class="h-16 w-auto rounded-field" /></button>
      <button v-if="thread.picture" type="button" class="shrink-0" aria-label="Open the Recording" @click="show"><img :src="thread.picture" alt="The moment reported" class="h-16 w-auto rounded-field" /></button>
    </div>
    <div v-for="(m, i) in [thread, ...thread.replies]" :key="i" :class="['mt-1 whitespace-pre-wrap', m.by === 'claude' && 'rounded-md bg-secondary p-1.5']">
      <span class="text-ui-sm text-muted-foreground">{{ m.by === 'claude' ? 'Claude' : 'You' }}, {{ when(m.at) }}</span><br>{{ m.text }}
      <button v-if="i && m.recording" type="button" class="mt-1 block text-ui-sm text-ring hover:underline" @click="openShown(m.recording)">Open {{ m.recording }}</button>
    </div>
    <div v-if="answering" class="mt-2"><Textarea v-model="text" rows="2" autofocus @keydown.ctrl.enter="send" @keydown.meta.enter="send" />
      <p v-if="rangeChosen()" class="m-0 mt-1 text-label" data-reply-range>With the {{ (rangeChosen().to - rangeChosen().from).toFixed(1) }} s chosen on the Timeline as a Recording</p></div>
    <div class="mt-2 flex gap-1">
      <Button v-if="!answering" size="xs" variant="ghost" @click="answering = true; text = ''">Reply</Button>
      <template v-else><Button size="xs" @click="send">Send</Button><Button size="xs" variant="ghost" @click="answering = false">Cancel</Button></template>
      <Button size="xs" variant="ghost" @click="run('review.resolve', { id: thread.id, resolved: !thread.resolved })">{{ thread.resolved ? 'Reopen' : 'Resolve' }}</Button>
    </div>
  </div>
</template>
