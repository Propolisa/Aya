<script setup>
import { computed, ref } from 'vue';
import { Button } from '@/components/ui/button';
import { threads } from '@/motions/review.js';
import ReviewThread from './ReviewThread.vue';

const done = ref(false);
const shown = computed(() => threads.value.filter((t) => t.resolved === done.value).reverse());
</script>

<template>
  <div class="flex flex-col gap-2">
    <div class="flex gap-px">
      <Button size="xs" :class="['flex-1 rounded-r-none', done ? 'bg-widget' : 'bg-select text-text-hi']" @click="done = false">Open {{ threads.filter((t) => !t.resolved).length }}</Button>
      <Button size="xs" :class="['flex-1 rounded-l-none', done ? 'bg-select text-text-hi' : 'bg-widget']" @click="done = true">Resolved {{ threads.filter((t) => t.resolved).length }}</Button>
    </div>
    <p v-if="!shown.length" class="m-0 text-muted-foreground">{{ done ? 'Nothing resolved yet.' : 'No open threads. Select clips and choose Comment.' }}</p>
    <ReviewThread v-for="t in shown" :key="t.id" :thread="t" />
  </div>
</template>
