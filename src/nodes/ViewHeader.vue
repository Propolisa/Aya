<script setup>
// The 3D Viewport's header while the Node Editor views or isolates a node (view.js): which, and a button back
import { computed } from 'vue';
import { Focus, MonitorPlay, X } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { nodeView } from './view.js';

const labels = computed(() => nodeView.isolated.map((n) => n.node.replace(/^\w+:/, '')).join(', '));
const unisolate = () => run('node.isolate_toggle', { character: nodeView.character, nodes: nodeView.isolated.map((n) => n.node) }).catch(() => {});
const CHIP = 'flex h-row shrink-0 items-center gap-1 rounded-field bg-node-live/20 px-1.5 text-text-hi';
const CLOSE = 'grid size-4 shrink-0 place-items-center rounded-field hover:bg-black/25';
</script>

<template>
  <div v-if="nodeView.viewer" data-viewer :class="CHIP">
    <MonitorPlay class="size-3.5 shrink-0" />
    <span class="max-w-48 truncate">Viewer: {{ nodeView.viewer.label }}</span>
    <button v-tip="{ command: 'node.viewer_clear', label: 'Return to Output', description: 'Show the output again (Esc)' }" type="button" :class="CLOSE" @click="run('node.viewer_clear')"><X class="size-3" /></button>
  </div>
  <div v-if="nodeView.isolated.length" data-isolated :class="CHIP">
    <Focus class="size-3.5 shrink-0" />
    <span class="max-w-48 truncate">Isolated: {{ labels }}</span>
    <button v-tip="{ command: 'node.isolate_toggle', label: 'End Isolate', description: 'Every node acts on the motion again' }" type="button" :class="CLOSE" @click="unisolate"><X class="size-3" /></button>
  </div>
</template>
