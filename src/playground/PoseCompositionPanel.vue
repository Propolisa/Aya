<script setup>
// The 3D Viewport sidebar's Joint tab: the Pose Composition overlay's settings (how a joint's parents count), then the
// composition of the joint kept (Open in Sidebar, or a bone clicked) in full: each step of the pipeline that changed it, largest first, every source clip, what it aims at, and its node's
// controls in place, each step shown in the Motion workspace's graph on request.
import { computed, reactive } from 'vue';
import { ChevronRight, Workflow } from '@lucide/vue';
import { vTip } from '@/ui/panels/tooltip.js';
import NodeControls from '@/nodes/NodeControls.vue';
import CheckField from '@/ui/props/CheckField.vue';
import { liveSetting } from '@/ui/props/live.js';
import NumberField from '@/ui/props/NumberField.vue';
import EnumField from '@/ui/props/EnumField.vue';
import Split from '@/ui/props/Split.vue';
import { run } from '@/aya.js';
import { fixed, joint, nodeOf, revealSource, showInGraph, sourceLabel, unpin } from './composition.js';
import { CompositionChain, overlays, shown } from './overlays.js';

const r = computed(() => joint.result), most = computed(() => Math.max(1e-6, ...(r.value?.rows.map((row) => row.impact) ?? [])));
// the rows whose controls show, by key
const open = reactive({});
const nodes = computed(() => Object.fromEntries((r.value?.rows ?? []).map((row) => [row.key, nodeOf(row)])));
const attempt = (p) => p?.catch?.(() => {});
const CHAIN = CompositionChain.shape, live = liveSetting(overlays, (key, value) => attempt(run('view3d.composition_chain', { [key]: value })));
const sorted = (row) => [...row.sources].sort((a, b) => b.share - a.share);
</script>

<template>
  <div class="flex flex-col gap-2 text-xs" data-joint-panel>
    <section class="flex flex-col gap-1" data-composition-chain>
      <Split><CheckField :schema="CHAIN.compositionChain" :model-value="overlays.compositionChain" label="Chain" v-bind="live('compositionChain')" /></Split>
      <template v-if="overlays.compositionChain">
        <Split label="Reach"><NumberField :schema="CHAIN.compositionReach" :model-value="overlays.compositionReach" label="Reach" v-bind="live('compositionReach')" /></Split>
        <Split label="Falloff"><EnumField :schema="CHAIN.compositionFalloff" :model-value="overlays.compositionFalloff" label="Falloff" v-bind="live('compositionFalloff')" /></Split>
      </template>
    </section>
    <p v-if="!shown('composition')" class="m-0 text-label">Turn on Viewport Overlays > Pose Composition, hover the Character and click a bone to keep it here.</p>
    <p v-else-if="joint.bone < 0 || !r" class="m-0 text-label">{{ joint.note || 'Hover the Character and click a bone to keep it here.' }}</p>
    <template v-else>
      <div class="flex items-baseline gap-1.5">
        <span class="min-w-0 flex-1 truncate text-ui font-medium text-panel-title">{{ r.joint }}</span>
        <span class="text-label tabular-nums">{{ fixed(r.total.deg) }}° from rest{{ joint.paused ? ', paused' : '' }}</span>
      </div>
      <p v-if="joint.via" class="m-0 text-label">{{ joint.via }} has no joint in the motion skeleton: it moves with {{ r.joint }}.</p>
      <section v-for="row in r.rows" :key="row.key" class="flex flex-col gap-1 rounded-widget bg-panel-sub p-1.5" :data-step="row.key">
        <div class="grid grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-1">
          <button v-if="nodes[row.key]" v-tip="{ label: open[row.key] ? 'Hide Controls' : 'Show Controls', description: 'Its node\'s settings, as the Node Editor shows them' }" type="button"
            class="grid size-4 place-items-center rounded-widget hover:bg-widget" @click="open[row.key] = !open[row.key]">
            <ChevronRight :class="['size-3 transition-transform', open[row.key] && 'rotate-90']" />
          </button>
          <span v-else />
          <span class="truncate font-medium">{{ row.label }}</span>
          <button v-tip="{ label: 'Show in Graph', description: row.step.rule ? 'Select its rule' : 'Select its node in the Motion workspace\'s graph' }" type="button"
            class="grid size-4 place-items-center rounded-widget hover:bg-widget" data-show-in-graph @click="attempt(showInGraph(row))"><Workflow class="size-3" /></button>
        </div>
        <div class="flex items-center gap-1.5">
          <span class="h-1.5 flex-1 overflow-hidden rounded-full bg-field-inset"><span class="block h-full rounded-full bg-select" :style="{ width: `${100 * row.impact / most}%` }"></span></span>
          <span class="text-label tabular-nums">{{ fixed(row.impact) }} cm, {{ fixed(row.deg) }}°</span>
        </div>
        <span v-for="t in row.targets" :key="t" class="text-label">{{ t }}</span>
        <div v-if="row.sources.length" class="flex max-h-40 flex-col overflow-y-auto">
          <button v-for="s in sorted(row)" :key="`${s.clip}${s.span}${s.t}`" type="button" class="shrink-0 truncate rounded-widget px-1 text-left text-label hover:bg-widget hover:text-foreground"
            data-source @click="attempt(revealSource())">{{ sourceLabel(s) }}</button>
        </div>
        <NodeControls v-if="open[row.key] && nodes[row.key]" :graph="nodes[row.key].graph" :node="nodes[row.key].node" class="pt-1" />
      </section>
      <button type="button" class="self-start rounded-widget px-1 text-label hover:bg-widget" @click="unpin">Follow the pointer again</button>
    </template>
  </div>
</template>
