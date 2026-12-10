<script setup>
// A bone mask: the body's groups as a figure seen from the front (its right side on the left, as a humanoid mask
// shows it), then the skeleton as a tree where a picked bone takes every bone below it. Nothing picked is the whole body.
import { computed, ref } from 'vue';
import { Check, ChevronRight } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { BONE_GROUPS, GAME_SKELETON, isWholeBody, maskedBones } from './bones.js';

const props = defineProps({ path: { type: String, required: true }, mask: { type: Object, required: true } });
const FIGURE = [[null, 'head', null], ['right_arm', 'torso', 'left_arm'], ['right_leg', null, 'left_leg']];
const open = ref(false);
const set = (key, value) => run('data.set', { path: `${props.path}.${key}`, value }).catch(() => {});
const toggled = (list, item) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

const moved = computed(() => new Set(maskedBones(GAME_SKELETON, props.mask)));
const depth = (b) => (GAME_SKELETON.parents[b] < 0 ? 0 : 1 + depth(GAME_SKELETON.parents[b]));
const bones = GAME_SKELETON.names.map((name, b) => ({ name, depth: depth(b) }));
const summary = computed(() => (isWholeBody(props.mask) ? 'Whole body' : `${moved.value.size} of ${bones.length} bones`));
</script>

<template>
  <div class="flex flex-col gap-1">
    <div class="grid grid-cols-3 gap-px" role="group" aria-label="Bone groups">
      <template v-for="(row, r) in FIGURE" :key="r">
        <span v-for="(g, c) in row" :key="`${r}${c}`" :class="!g && 'h-(--row)'">
          <button v-if="g" v-tip="{ label: BONE_GROUPS[g].label, description: 'Toggle the group in the mask', path: `${path}.groups` }" type="button" :aria-pressed="mask.groups.includes(g)"
            class="h-(--row) w-full truncate rounded-field px-1 text-xs" :class="mask.groups.includes(g) ? 'bg-selection text-selection-foreground' : 'bg-field text-field-foreground hover:bg-field-hover'"
            @click="set('groups', toggled(mask.groups, g))">{{ BONE_GROUPS[g].label }}</button>
        </span>
      </template>
    </div>
    <button type="button" class="flex h-(--row) items-center gap-1 text-xs text-label hover:text-foreground" :aria-expanded="open" @click="open = !open">
      <ChevronRight class="size-3 transition-transform" :class="open && 'rotate-90'" />Bones<span class="ml-auto tabular-nums">{{ summary }}</span>
    </button>
    <div v-if="open" role="tree" aria-label="Bones" class="flex max-h-48 flex-col overflow-y-auto rounded-field bg-field-inset p-0.5">
      <button v-for="b in bones" :key="b.name" type="button" role="treeitem" :aria-checked="mask.bones.includes(b.name)"
        class="flex h-(--row) shrink-0 items-center gap-1.5 rounded-field pr-1 text-left text-xs hover:bg-field-inset-hover" :style="{ paddingLeft: `calc(${b.depth} * var(--indent) * 0.6 + 2px)` }"
        @click="set('bones', toggled(mask.bones, b.name))">
        <span class="grid size-3.5 shrink-0 place-items-center rounded-sm"
          :class="mask.bones.includes(b.name) ? 'bg-selection text-selection-foreground' : moved.has(b.name) && !isWholeBody(mask) ? 'bg-selection-muted' : 'bg-field'">
          <Check v-if="mask.bones.includes(b.name)" class="size-3" :stroke-width="3" />
        </span>
        <span class="truncate" :class="!moved.has(b.name) && !isWholeBody(mask) && 'text-label'">{{ b.name }}</span>
      </button>
    </div>
  </div>
</template>
