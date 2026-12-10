<script setup>
// One layer as Blender draws a modifier: a header (open, its name, its kind's icon and place in the apply order, which
// drag it, the enable toggle and delete) over its weight, blend, the range marker of its Clip it applies
// during (when it has one), its kind's own settings and its bone mask.
// A layer the project added to a linked stack is marked local, and one it took from the library and changed, changed.
import { computed } from 'vue';
import { ChevronRight, Eye, EyeOff, HousePlus, Locate, X } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { localItemAt, overridesWithin, sourceAt } from '@/core/library.js';
import { getAt, parsePath } from '@/core/paths.js';
import { vTip } from '@/ui/panels/tooltip.js';
import Prop from '@/ui/props/Prop.vue';
import ObjectField from '@/ui/props/ObjectField.vue';
import { useProperty } from '@/ui/props/edit.js';
import { shapeOf } from '@/ui/props/schema.js';
import { layerKinds } from './stages.js';
import { kindLabel, layerName, namedByDefault, uniqueName } from './stack.js';
import { layerIcon, layerOpen } from './layer-ui.js';
import BoneMask from './BoneMask.vue';

const props = defineProps({ path: { type: String, required: true }, layer: { type: Object, required: true }, order: { type: Number, required: true }, lifted: Boolean });
const emit = defineEmits(['grip', 'remove']);
const kind = computed(() => layerKinds.get(props.layer.kind));
const settings = computed(() => kind.value?.settings.safeParse(props.layer.settings).data ?? props.layer.settings);
const { on } = useProperty(() => `${props.path}.settings`);
// (a setting its default name follows, a Clip layer's Clip, renames it too while it keeps that name, as one step)
const settingsOn = computed(() => ({ ...on.value, onCommit: (value, keys = []) => {
  const next = { ...props.layer.settings, [keys[0]]: keys.length === 1 ? value : props.layer.settings[keys[0]] }, renamed = keys.length === 1 && namedByDefault(props.layer.name, props.layer.kind, props.layer.settings) && layerName(props.layer.kind, next);
  if (!renamed || renamed === layerName(props.layer.kind, props.layer.settings)) return on.value.onCommit(value, keys);
  const others = (getAt(state.value, parsePath(props.path.replace(/\[\d+\]$/, ''))) ?? []).filter((l) => l !== props.layer);
  run('data.set_many', { edits: [{ path: `${props.path}.settings.${keys[0]}`, value }, { path: `${props.path}.name`, value: uniqueName(others, renamed) }] }).catch(() => {});
} }));
const open = layerOpen(() => props.path, () => props.layer.name);
const local = computed(() => !!localItemAt(state.value, parsePath(props.path)));
const changed = computed(() => !local.value && overridesWithin(state.value, parsePath(props.path)).length);
const from = computed(() => sourceAt(state.value, parsePath(props.path))?.from);
const ordinal = (n) => `${n}${['st', 'nd', 'rd'][((n + 90) % 100 - 10) % 10 - 1] ?? 'th'}`;
const enable = () => run('data.set', { path: `${props.path}.enabled`, value: !props.layer.enabled }).catch(() => {});
// (the range marker it applies during, in the Clip it is a node of)
const range = computed(() => props.layer.during && getAt(state.value, parsePath(props.path.replace(/\.layers\[\d+\]$/, '')))?.markers?.find((m) => m.id === props.layer.during.marker));
const viewRange = () => run('marker.view', { id: props.layer.during.marker }).catch(() => {});
</script>

<template>
  <section class="flex flex-col rounded-panel bg-panel" :class="lifted && 'shadow-lg'" :data-layer="layer.name" :data-local="local || undefined">
    <header class="flex h-(--panel-header-height) items-center gap-1 rounded-panel bg-panel-header pr-1 text-xs text-panel-title" :class="open && 'rounded-b-none'">
      <button type="button" :aria-label="open ? 'Close' : 'Open'" class="grid h-full w-5 shrink-0 place-items-center" @click="open = !open">
        <ChevronRight class="size-3.5 opacity-80 transition-transform" :class="open && 'rotate-90'" />
      </button>
      <Prop :path="`${path}.name`" text="" class="min-w-0 flex-1" :class="!layer.enabled && 'opacity-60'" />
      <span v-tip="{ label: `${kindLabel(layer.kind)}, applied ${ordinal(order)}`, description: `${kind?.describe ?? ''}. Coefficient layers apply before synthesis, then pose layers, each part top to bottom; drag to move it within its part` }"
        class="flex h-full shrink-0 cursor-grab items-center gap-0.5" :class="!layer.enabled && 'opacity-40'" data-order @pointerdown.stop.prevent="emit('grip', $event)">
        <component :is="layerIcon(layer.kind)" class="size-3.5" /><span class="text-label tabular-nums">{{ order }}</span>
      </span>
      <HousePlus v-if="local" v-tip="{ label: 'Local', description: `Added in this project; ${from} has no such layer. Reset to Library on any of its fields removes it` }"
        class="size-3.5 shrink-0 text-overridden" />
      <span v-else-if="changed" v-tip="{ label: 'Changed', description: `From ${from}, ${changed} ${changed === 1 ? 'value' : 'values'} changed here, shown in the override colour. Reset to Library on one takes the library's back` }"
        data-changed class="grid size-3.5 shrink-0 place-items-center"><span class="size-1.5 rounded-full bg-overridden"></span></span>
      <button v-tip="{ label: layer.enabled ? 'Disable' : 'Enable', description: 'Whether the layer applies; it blends in and out over its blend time', path: `${path}.enabled` }" type="button"
        :aria-pressed="layer.enabled" class="grid size-(--row) shrink-0 place-items-center rounded-field hover:bg-field-hover" :class="layer.enabled ? 'text-panel-title' : 'text-label'" @click="enable">
        <component :is="layer.enabled ? Eye : EyeOff" class="size-3.5" />
      </button>
      <button v-tip="{ command: 'layer.remove', label: 'Remove Layer' }" type="button" aria-label="Remove Layer" class="grid size-(--row) shrink-0 place-items-center rounded-field text-label hover:bg-field-hover hover:text-foreground" @click="emit('remove')">
        <X class="size-3.5" />
      </button>
    </header>
    <div v-if="open" class="flex flex-col gap-1 p-(--panel-pad)" :class="!layer.enabled && 'opacity-60'">
      <Prop :path="`${path}.weight`" />
      <div class="text-xs text-label">Blend</div>
      <div class="flex min-w-0 flex-col gap-px">
        <Prop :path="`${path}.blend.time`" text="" inline="Time" />
        <Prop :path="`${path}.blend.curve`" text="" />
      </div>
      <template v-if="layer.during">
        <div class="text-xs text-label">During</div>
        <div class="flex min-w-0 flex-col gap-px" data-during>
          <div class="flex min-w-0 gap-px">
            <span v-tip="{ label: range?.name || 'Range', description: range ? `The range marker it applies during, ${range.at.toFixed(2)} to ${range.end.toFixed(2)} s: retimed or warped, it goes along` : 'Its range marker is gone: it applies nowhere' }"
              class="flex h-(--row) min-w-0 flex-1 items-center truncate rounded-l-field bg-field px-1.5 text-xs" :class="range ? 'text-field-foreground' : 'text-label line-through'">{{ range?.name || 'missing' }}</span>
            <button v-tip="{ command: 'marker.view', label: 'View Range', description: 'Select its range marker, move the playhead to it and frame it' }" type="button" aria-label="View Range" :disabled="!range"
              class="grid h-(--row) w-(--row) place-items-center rounded-r-field bg-field text-field-foreground hover:bg-field-hover disabled:opacity-40" @click="viewRange"><Locate class="size-3.5" /></button>
          </div>
          <Prop :path="`${path}.during.ease`" text="" inline="Ease" />
        </div>
      </template>
      <ObjectField v-if="kind && shapeOf(kind.settings).length" :schema="kind.settings" :model-value="settings" :path="`${path}.settings`" v-bind="settingsOn" />
      <div class="mt-1 text-xs text-label">Mask</div>
      <BoneMask :path="`${path}.mask`" :mask="layer.mask" />
    </div>
  </section>
</template>
