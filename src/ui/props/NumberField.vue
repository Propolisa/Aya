<script setup>
// A number as Blender draws it: drag to scrub (Ctrl snaps, Shift is precise, Esc or a right click cancels), click the
// arrows at its ends to step, click elsewhere or press Enter to type an expression, Ctrl wheel steps. A number bounded
// on both sides is a slider: its fill shows where it sits and a drag across its width covers its range. A unit from
// meta({ unit }) follows the value, as Blender's do. One of meta({ scale: 'log' }) spans decades: shown and typed with an SI
// prefix (units.js), scrubbed a decade every 200 pixels and stepped by a tenth of one.
import { computed, ref } from 'vue';
import { clampTo, numberSpec } from './schema.js';
import { evaluate } from './expression.js';
import { prefixed, unprefixed, scrubbed, significant } from './units.js';
import { useButton } from './button.js';
import { useTextEdit } from './text-edit.js';

const props = defineProps({ schema: { type: Object, required: true }, modelValue: Number, label: String, path: String, inline: String });
const emit = defineEmits(['preview', 'commit', 'cancel']);

const DRAG_THRESHOLD = 3, PIXELS_PER_STEP = { int: 4, float: 10 };
const spec = computed(() => numberSpec(props.schema));
const value = computed(() => props.modelValue ?? 0);
const root = ref(null), mode = ref('idle'), hovered = ref(false);
let press = null;

const shown = (v) => (spec.value.log ? prefixed(v, spec.value.unit) : `${spec.value.int ? v : v.toFixed(spec.value.precision)}${spec.value.unit ? ` ${spec.value.unit}` : ''}`);
const fraction = computed(() => { const { min, max } = spec.value; return Math.min(1, Math.max(0, (value.value - min) / (max - min))); });
const clamp = (v) => clampTo(spec.value, v);
// a dragged value keeps the digits the field shows, so the project and the Info log stay readable
const rounded = (v) => (spec.value.log ? significant(v) : +v.toFixed(spec.value.precision));
const commit = (v) => emit('commit', clamp(v));
const step = (by) => commit(spec.value.log ? scrubbed(value.value, by * 20) : value.value + by * spec.value.step);

const typed = () => (spec.value.log ? shown(value.value) : spec.value.int ? String(value.value) : String(+value.value.toFixed(spec.value.precision)));
const edit = useTextEdit(root, typed, (text) => commit(spec.value.log ? unprefixed(text, spec.value.unit) : evaluate(text)));
const { editing, draft, error, input } = edit;
const handlers = useButton({ get path() { return props.path; }, get schema() { return props.schema; }, get label() { return props.label; },
  get value() { return value.value; }, commit, edit: edit.start });

// Ctrl snaps to ten steps, Ctrl Shift to one; Shift scales each motion, so it can be pressed or released mid drag.
const snap = (v, e) => { if (!e.ctrlKey || spec.value.int) return v; const unit = spec.value.step * (e.shiftKey ? 1 : 10); return Math.round(v / unit) * unit; };
function dragged(e) {
  const { slider, int, min, max, step: unit } = spec.value;
  if (slider) return snap(press.value + (press.dx / root.value.clientWidth) * (max - min), e);
  if (int) return press.value + Math.round(press.dx / PIXELS_PER_STEP.int) * unit;
  return snap(press.value + (press.dx / PIXELS_PER_STEP.float) * unit, e);
}

function onPointerDown(e) {
  if (editing.value) return;
  if (e.button === 2 && mode.value === 'drag') { e.preventDefault(); cancel(); return; }
  if (e.button !== 0) return;
  e.preventDefault();
  root.value.setPointerCapture(e.pointerId);
  press = { x: e.clientX, last: e.clientX, value: value.value, dx: 0, offset: e.clientX - root.value.getBoundingClientRect().left };
  mode.value = 'press';
  addEventListener('keydown', onDragKey, true);
}
function onPointerMove(e) {
  if (!press) return;
  if (mode.value === 'press' && Math.abs(e.clientX - press.x) < DRAG_THRESHOLD) return;
  if (mode.value === 'press') { mode.value = 'drag'; press.last = press.x; }
  press.dx += (e.clientX - press.last) * (e.shiftKey ? 0.1 : 1);
  press.last = e.clientX;
  press.current = clamp(rounded(dragged(e)));
  emit('preview', press.current);
}
function onPointerUp() {
  if (!press) return;
  const wasDrag = mode.value === 'drag', { offset, current } = press;
  if (wasDrag) commit(current);
  release();
  if (wasDrag) return;
  const width = root.value.clientWidth, arrow = Math.min(width / 3, root.value.clientHeight);
  if (!spec.value.slider && offset < arrow) step(-1);
  else if (!spec.value.slider && offset > width - arrow) step(1);
  else edit.start();
}
function cancel() { if (mode.value === 'drag') emit('cancel'); release(); }
function release() { press = null; mode.value = 'idle'; removeEventListener('keydown', onDragKey, true); }
function onDragKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); } }
function onContextMenu(e) { if (mode.value === 'drag') { e.preventDefault(); cancel(); } else handlers.onContextmenu(e); }
function onWheel(e) { if (!e.ctrlKey || mode.value !== 'idle' || editing.value) return; e.preventDefault(); step(e.deltaY < 0 ? 1 : -1); }

const arrows = computed(() => !spec.value.slider && hovered.value && mode.value === 'idle');
</script>

<template>
  <div ref="root" data-editable role="spinbutton" :aria-label="label" :aria-valuenow="value" :aria-invalid="!!error"
    class="relative flex h-(--row) min-w-0 flex-1 cursor-ew-resize touch-pan-y select-none items-center overflow-hidden rounded-field text-xs text-field-foreground shadow-field"
    :class="editing ? 'cursor-text bg-field-edit' : mode !== 'idle' ? 'bg-field-active' : hovered ? 'bg-field-hover' : 'bg-field'"
    @pointerdown="onPointerDown" @pointermove="onPointerMove" @pointerup="onPointerUp"
    :data-keymap="handlers['data-keymap']" @pointerenter="hovered = true; handlers.onPointerenter()" @pointerleave="hovered = false"
    @contextmenu="onContextMenu" @wheel="onWheel" @field-edit="edit.start">
    <input v-if="editing" ref="input" v-model="draft" class="h-full w-full min-w-0 bg-transparent px-2 text-xs text-field-foreground outline-none"
      :class="error && 'text-fail'" :title="error" @keydown="edit.onKey" @blur="edit.onBlur">
    <template v-else>
      <span v-if="spec.slider" class="absolute inset-y-0 left-0 bg-selection" :style="{ width: `${fraction * 100}%` }" />
      <span v-if="arrows" class="absolute left-1 size-0 border-y-4 border-r-4 border-y-transparent border-r-current opacity-70" />
      <span v-if="arrows" class="absolute right-1 size-0 border-y-4 border-l-4 border-y-transparent border-l-current opacity-70" />
      <span v-if="inline" class="relative min-w-0 flex-1 truncate pl-2.5 pr-1">{{ inline }}</span>
      <span class="relative truncate tabular-nums" :class="inline ? 'pr-2.5' : 'w-full px-2.5 text-center'">{{ shown(value) }}</span>
    </template>
  </div>
</template>
