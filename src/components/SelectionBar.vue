<script setup>
import { ref } from 'vue';
import { run } from '@/aya.js';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { picked } from '@/motions/selection.js';
import Thumbs from './Thumbs.vue';

// The Library's footer while clips are selected: rate, comment on or clear them.
const writing = ref(false), text = ref('');
const attempt = (name, input) => run(name, input).catch(() => {});
const send = async () => { if (!text.value.trim()) return; await attempt('review.comment', { text: text.value.trim() }); text.value = ''; writing.value = false; };
</script>

<template>
  <div v-if="picked.size" class="px-2 py-1">
    <Textarea v-if="writing" v-model="text" autofocus rows="3" class="mb-1 min-h-0 rounded-widget bg-field text-ui" :placeholder="`A comment or question on ${picked.size === 1 ? 'this clip' : `these ${picked.size} clips`} (Ctrl+Enter sends)`"
      @keydown.ctrl.enter="send" @keydown.meta.enter="send" @keydown.esc="writing = false" />
    <div class="flex items-center gap-1.5">
      <b class="mr-1 text-text-hi">{{ picked.size }} selected</b>
      <Button v-if="!writing" size="xs" class="h-row" @click="writing = true">Comment</Button>
      <template v-else><Button size="xs" class="h-row" :disabled="!text.trim()" @click="send">Send</Button><Button size="xs" variant="ghost" class="h-row" @click="writing = false">Cancel</Button></template>
      <Thumbs :rating="0" title="Rate every selected clip" @rate="(r) => attempt('motions.rate', { rating: r })" />
      <span class="flex-1"></span>
      <Button size="xs" variant="ghost" class="h-row" @click="attempt('motions.select_all', { action: 'select' })">Select all</Button>
      <Button size="xs" variant="ghost" class="h-row" @click="attempt('motions.select_all', { action: 'deselect' })">Clear</Button>
    </div>
  </div>
</template>
