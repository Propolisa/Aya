<script setup>
// The clip table's footer while clips are selected: rate, trim, repair, exclude or include, accept as intended style,
// tag, or open a review thread on all of them; each a decision kept in the clips' reviews, undone with Ctrl Z.
import { ref } from 'vue';
import { run } from '@/aya.js';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { picked } from '@/motions/selection.js';
import Thumbs from '@/components/Thumbs.vue';

const asking = ref(null), text = ref('');
const attempt = (name, input) => run(name, input).catch(() => {});
const ACTIONS = [['trim', 'Trim', 'Keep each clip\'s longest stretch clear of problems'], ['repair', 'Repair', 'Rebuild each short problem from the frames either side'],
  ['exclude', 'Exclude', 'Leave the clips out of training'], ['include', 'Include', 'Bring excluded clips back'], ['reset', 'Reset', 'Back to the checks\' own decision']];
const ASK = { tag: ['data.tag', 'tag', 'A tag, such as mocap glitch'], thread: ['review.comment', 'text', 'A comment or question on these clips'] };
const send = async () => { const [command, field] = ASK[asking.value]; if (text.value.trim()) await attempt(command, { [field]: text.value.trim() }); text.value = ''; asking.value = null; };
</script>

<template>
  <div v-if="picked.size" class="bl-ui flex flex-wrap items-center gap-1.5 px-2 py-1">
    <b class="mr-1 text-text-hi">{{ picked.size }} selected</b>
    <Thumbs :rating="0" title="Rate every selected clip" @rate="(r) => attempt('motions.rate', { rating: r })" />
    <Button v-for="[action, label, title] in ACTIONS" :key="action" size="xs" variant="secondary" class="h-row" :title="title" @click="attempt('data.decide', { action })">{{ label }}</Button>
    <Button size="xs" variant="secondary" class="h-row" title="Their problems are the intended style: no longer flagged, not repaired" @click="attempt('data.accept', {})">Accept Style</Button>
    <template v-if="asking">
      <Input v-model="text" autofocus class="h-row w-56 text-ui" :placeholder="ASK[asking][2]" @keydown.enter="send" @keydown.esc="asking = null" />
      <Button size="xs" class="h-row" :disabled="!text.trim()" @click="send">{{ asking === 'tag' ? 'Tag' : 'Send' }}</Button>
    </template>
    <template v-else>
      <Button size="xs" variant="secondary" class="h-row" @click="asking = 'tag'">Tag...</Button>
      <Button size="xs" variant="secondary" class="h-row" @click="asking = 'thread'">Thread...</Button>
    </template>
    <span class="flex-1"></span>
    <Button size="xs" variant="ghost" class="h-row" @click="attempt('data.select_all', { action: 'deselect' })">Clear</Button>
  </div>
</template>
