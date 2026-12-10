<script setup>
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useChat } from '@tanstack/ai-vue';
import { fetchServerSentEvents } from '@tanstack/ai-client';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import DocText from '@/docs/DocText.vue';
import { assistantTools } from './tools.js';
import { systemPrompt } from '@/core/help.js';
import { app } from '@/app.js';
import { startJob } from '@/ui/screen/jobs.js';
import { uid } from '@/core/uid.js';

const emit = defineEmits(['close']);
const { messages, sendMessage, isLoading, error, stop, clear } = useChat({ threadId: uid(), connection: fetchServerSentEvents('/api/chat', () => ({ body: { system: systemPrompt() } })), tools: assistantTools() });
const text = ref(''), list = ref(null);
const send = () => { const t = text.value.trim(); if (!t || isLoading.value) return; text.value = ''; sendMessage(t); };
watch(messages, async () => { await nextTick(); list.value?.scrollTo({ top: list.value.scrollHeight }); }, { deep: true });
// The top bar and the status bar show while it works.
let done = null;
watch(isLoading, (busy) => { app.thinking = busy; if (busy) done ??= startJob('Assistant'); else { done?.(); done = null; } });
onBeforeUnmount(() => { done?.(); app.thinking = false; });
const call = (p) => `${p.name.replace('_', '.')}(${p.arguments ?? ''})`;
</script>

<template>
  <aside class="bl-ui fixed top-header right-0 bottom-status z-30 flex w-[min(420px,100%)] flex-col border-l bg-card shadow-xl">
    <div class="flex items-center gap-2 border-b px-3 py-2">
      <b class="flex-1">Assistant</b>
      <Button size="xs" variant="ghost" @click="clear">New chat</Button>
      <button type="button" class="px-1 text-2xl leading-none" aria-label="Close" @click="emit('close')">&times;</button>
    </div>
    <div ref="list" class="flex flex-1 flex-col gap-3 overflow-auto p-3 text-sm">
      <p v-if="!messages.length" class="m-0 text-muted-foreground">Ask how anything in Aya works, or ask it to find, select, rate, comment on or label clips. It uses the same commands as the buttons (F3 searches them).</p>
      <div v-for="m in messages" :key="m.id" :class="m.role === 'user' ? 'self-end rounded-lg bg-secondary px-3 py-2' : ''">
        <template v-for="(p, i) in m.parts" :key="i">
          <p v-if="p.type === 'text' && m.role === 'user'" class="m-0 whitespace-pre-wrap">{{ p.content }}</p>
          <DocText v-else-if="p.type === 'text'" :text="p.content" />
          <div v-else-if="p.type === 'tool-call'" class="my-1 truncate rounded bg-secondary px-2 py-1 font-mono text-[11px] text-muted-foreground" :title="p.arguments">{{ call(p) }} <span class="opacity-70">{{ p.state }}</span></div>
        </template>
      </div>
      <p v-if="error" class="m-0 text-xs text-fail">{{ error.message }}</p>
    </div>
    <div class="flex flex-col gap-2 border-t p-3">
      <Textarea v-model="text" rows="2" placeholder="e.g. find the sprint starts and select them (Enter sends)" @keydown.enter.exact.prevent="send" />
      <div class="flex gap-2"><Button size="sm" :disabled="isLoading || !text.trim()" @click="send">Send</Button><Button v-if="isLoading" size="sm" variant="ghost" @click="stop">Stop</Button></div>
    </div>
  </aside>
</template>
