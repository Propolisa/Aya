<script setup>
// A phone on the network that doesn't run Aya trusted yet is shown its one next step (download the certificate,
// install it and restart the browser, switch to HTTPS), without blocking the page.
import { computed } from 'vue';
import { Button } from '@/components/ui/button';
import { httpsHere, markDownloaded, neverAsk, nextStep, phone, phoneOpen, platform, snooze } from './phone.js';

const step = computed(nextStep);
const file = platform === 'ios' ? 'aya-ca.mobileconfig' : 'aya-ca.crt';
const details = () => { phone.prompt = false; phoneOpen.value = true; };
</script>

<template>
  <div v-if="phone.prompt && step" role="status" class="bl-ui fixed inset-x-2 top-2 z-50 mx-auto flex max-w-md flex-col gap-1.5 rounded-md bg-tooltip px-3 py-2 text-xs text-tooltip-foreground shadow-lg" data-phone-prompt>
    <span class="font-semibold">{{ step.title }}</span>
    <span class="text-tooltip-muted">{{ step.text }}</span>
    <div class="flex flex-wrap justify-end gap-2">
      <Button size="xs" variant="ghost" @click="neverAsk">Don't Ask Again</Button>
      <Button size="xs" variant="ghost" @click="snooze">Not Now</Button>
      <Button size="xs" variant="ghost" @click="details">Details</Button>
      <Button v-if="step.download" size="xs" as="a" :href="`/ca/${file}`" :download="file" @click="markDownloaded">Download</Button>
      <Button v-else-if="step.open" size="xs" as="a" :href="httpsHere()">Open over HTTPS</Button>
    </div>
  </div>
</template>
