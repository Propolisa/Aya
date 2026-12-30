<script setup>
import HotChip from '@/ui/hot/HotChip.vue';
import { LoaderCircle, X } from '@lucide/vue';
import { failure } from '@/aya.js';
import { picked } from '@/motions/selection.js';
import StatusHints from '@/ui/StatusHints.vue';
import SyncStatus from '@/store/SyncStatus.vue';
import ExportStatus from '@/export/ExportStatus.vue';
import SaveStatus from '@/store/SaveStatus.vue';
import { jobs } from './jobs.js';
import TrainingDrift from '@/training/TrainingDrift.vue';
</script>

<template>
  <footer class="flex h-status min-w-0 items-center gap-3 bg-topbar px-2 text-ui-sm text-muted-foreground">
    <StatusHints />
    <span class="flex-1"></span>
    <span v-if="failure" class="min-w-0 truncate text-fail" :title="failure">{{ failure }}</span>
    <TrainingDrift />
    <span v-for="j in jobs" :key="j.id" class="flex shrink-0 items-center gap-1"><LoaderCircle class="size-3 animate-spin" />{{ j.label }}<span v-if="j.progress != null" class="h-1.5 w-24 overflow-hidden rounded-full bg-widget" data-job-progress><span class="block h-full bg-select" :style="{ width: `${Math.round(j.progress * 100)}%` }" /></span><button v-if="j.cancel" class="rounded-sm hover:text-foreground" title="Cancel" @click="j.cancel()"><X class="size-3" /></button></span>
    <span v-if="picked.size" class="shrink-0">{{ picked.size }} {{ picked.size === 1 ? 'clip' : 'clips' }} selected</span>
    <SaveStatus />
    <SyncStatus />
    <ExportStatus />
    <HotChip />
  </footer>
</template>
