<script setup>
// A layer stack as Blender's modifier stack: Add Layer lists the registered kinds, and the layers show in the order they
// apply, split where the runtime splits them: coefficient layers before synthesis, pose layers after it. A layer drags
// by its grip to another place in its own part; the others slide aside as it passes. A linked stack lists the library's
// layers it removed, each to restore.
import { computed, reactive, ref } from 'vue';
import { ChevronDown, Plus, Undo2 } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { removedAt } from '@/core/library.js';
import { getAt, parsePath } from '@/core/paths.js';
import { openMenu } from '@/ui/menu.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { layerKinds } from './stages.js';
import { STAGES, kindLabel, partOf } from './stack.js';
import LayerPanel from './LayerPanel.vue';
import { flashing } from '@/nodes/resets.js';

const props = defineProps({ path: { type: String, required: true } });
const ABOUT = { coefficients: 'Before synthesis: on the coefficients at the latent point', pose: 'After synthesis: on the pose' };
const layers = computed(() => getAt(state.value, parsePath(props.path)) ?? []);
const parts = computed(() => Object.keys(STAGES).map((stage) => ({ stage, indices: partOf(layers.value, stage) })));
// (a Character's layer whose state reset just now flashes, by the runtime's key for it)
const character = computed(() => props.path.match(/^characters\["(.+)"\]\.layers$/)?.[1]);
const reset = (l) => character.value && flashing(character.value, `/${l.name ?? l.kind}`);
const order = computed(() => new Map(parts.value.flatMap((p) => p.indices).map((i, k) => [i, k + 1])));

const adder = ref(null);
const kindsOf = (stage) => [...layerKinds.values()].filter((k) => k.stage === stage)
  .map((k) => ({ command: 'layer.add', input: { path: props.path, kind: k.kind }, label: kindLabel(k.kind), describe: k.describe }));
const add = () => openMenu([...kindsOf('coefficients'), '-', ...kindsOf('pose')], adder.value, { title: 'Add Layer' });
const remove = (index) => run('layer.remove', { path: props.path, index }).catch(() => {});
const removed = computed(() => removedAt(state.value, parsePath(props.path)));
const restore = (name) => run('data.override_restore', { path: `${props.path}["${name}"]` }).catch(() => {});

const root = ref(null), offsets = reactive({}), lifted = ref(null);
function drag(index, indices, e) {
  const rects = indices.map((i) => root.value.querySelector(`[data-index="${i}"]`).getBoundingClientRect());
  const from = indices.indexOf(index), gap = rects.length > 1 ? rects[1].top - rects[0].bottom : 0, span = rects[from].height + gap, startY = e.clientY;
  let to = from;
  lifted.value = index;
  const move = (ev) => {
    const dy = ev.clientY - startY, centre = rects[from].top + rects[from].height / 2 + dy;
    to = rects.filter((r, k) => k !== from && r.top + r.height / 2 < centre).length;
    indices.forEach((i, k) => { offsets[i] = k === from ? dy : k > from && k <= to ? -span : k < from && k >= to ? span : 0; });
  };
  const drop = () => {
    removeEventListener('pointermove', move);
    lifted.value = null;
    indices.forEach((i) => delete offsets[i]);
    if (to !== from) run('layer.move', { path: props.path, from: index, to: indices[to] }).catch(() => {});
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', drop, { once: true });
}
const placed = (i) => ({ transform: offsets[i] ? `translateY(${offsets[i]}px)` : undefined });
</script>

<template>
  <div ref="root" class="flex flex-col gap-1">
    <button ref="adder" v-tip="{ label: 'Add Layer', description: 'Add a layer of a registered kind at the end of its part of the stack' }" type="button"
      class="flex h-(--row) items-center justify-center gap-1 rounded-field bg-field text-xs text-field-foreground hover:bg-field-hover" @click="add">
      <Plus class="size-3.5" />Add Layer<ChevronDown class="size-3 opacity-70" />
    </button>
    <p v-if="!layers.length" class="m-0 text-xs text-label">No layers: the pipeline's motion plays as it is.</p>
    <template v-for="part in parts" :key="part.stage">
      <div v-if="part.indices.length" v-tip="{ label: STAGES[part.stage], description: ABOUT[part.stage] }" class="mt-1 flex items-center gap-1.5 text-xs text-label">
        <span>{{ STAGES[part.stage] }}</span><span class="h-px flex-1 bg-border"></span><span>{{ part.stage === 'coefficients' ? 'before synthesis' : 'after synthesis' }}</span>
      </div>
      <div v-for="i in part.indices" :key="layers[i].name" :data-index="i" :style="placed(i)"
        class="relative" :class="lifted !== null && (lifted === i ? 'z-10' : 'transition-transform duration-150 ease-out')">
        <div v-if="reset(layers[i])" data-reset-flash class="pointer-events-none absolute -inset-0.5 z-10 rounded-field border-2 border-node-reset bg-node-reset/10"></div>
        <LayerPanel :path="`${path}[${i}]`" :layer="layers[i]" :order="order.get(i)" :lifted="lifted === i" @grip="drag(i, part.indices, $event)" @remove="remove(i)" />
      </div>
    </template>
    <section v-if="removed.length" aria-label="Removed from Library" class="mt-1 flex flex-col gap-px">
      <div class="flex items-center gap-1.5 text-xs text-label"><span>Removed from Library</span><span class="h-px flex-1 bg-border"></span></div>
      <div v-for="name in removed" :key="name" :data-removed="name" class="flex h-(--row) items-center gap-1 rounded-field bg-panel pl-1.5 text-xs text-label">
        <span class="min-w-0 flex-1 truncate line-through">{{ name }}</span>
        <button v-tip="{ command: 'data.override_restore', label: `Restore ${name}` }" type="button"
          class="flex h-full items-center gap-1 rounded-field bg-field px-1.5 text-field-foreground hover:bg-field-hover" @click="restore(name)">
          <Undo2 class="size-3.5" />Restore
        </button>
      </div>
    </section>
  </div>
</template>
