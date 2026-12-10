<script setup>
// The Clip editor's Markers tab: the Clip's markers in time order (a click selects one, a double click moves the playhead
// there), Add, Add Range and Label Motion, then the active marker's settings: name, time, a range's end, colour, note,
// and the event it fires. A computed marker says which labeler made it; any change here makes it manual.
import { computed } from 'vue';
import { Flag, Sparkles } from '@lucide/vue';
import { doc, run } from '@/aya.js';
import { parsePath } from '@/core/paths.js';
import { vTip } from '@/ui/panels/tooltip.js';
import Row from '@/ui/props/Row.vue';
import LayoutPanel from '@/ui/props/LayoutPanel.vue';
import { clock } from '@/timeline/ruler.js';
import { clipEditor } from './editor.js';
import { colourOf, markerEdit, ownMarkers, pickMarker } from './marker-band.js';
import { Marker, MarkerEvent, isRange } from './markers.js';

const FIELDS = ['name', 'at', 'end', 'note'], EVENT = ['kind', 'name', 'value', 'part'];
const sorted = computed(() => [...ownMarkers.value].sort((a, b) => a.at - b.at));
const active = computed(() => ownMarkers.value.find((m) => m.id === markerEdit.active) ?? null);
const index = computed(() => ownMarkers.value.indexOf(active.value));
const attempt = (name, input) => run(name, input).catch((e) => { clipEditor.status = e.message; });
const set = (values) => attempt('clip.marker_set', { path: clipEditor.path, id: active.value.id, values });
// a field drafts while it drags, then one marker_set keeps it
const bind = (field, wrap = (v) => ({ [field]: v })) => ({
  onPreview: (v) => doc.set([...parsePath(clipEditor.path), 'markers', index.value, ...field.split('.')], v),
  onCommit: (v) => { doc.cancel(); set(wrap(v)); },
  onCancel: () => doc.cancel(),
});
const eventBind = (field) => bind(`event.${field}`, (v) => ({ event: { [field]: v } }));
const shown = (f) => f !== 'end' || isRange(active.value);
const BUTTON = 'ui-button flex-1';
</script>

<template>
  <div v-if="clipEditor.path" class="flex flex-col gap-1 p-1 text-xs" data-markers-panel>
    <div class="flex gap-1">
      <button v-tip="{ command: 'marker.add' }" type="button" :class="BUTTON" data-marker-add @click="attempt('marker.add')"><Flag class="size-3.5" />Add</button>
      <button v-tip="{ command: 'marker.add', input: { range: true }, label: 'Add Range' }" type="button" :class="BUTTON" @click="attempt('marker.add', { range: true })">Range</button>
    </div>
    <div class="flex">
      <button v-tip="{ command: 'clip.markers_label' }" type="button" :class="[BUTTON, 'whitespace-nowrap']" data-marker-label @click="attempt('clip.markers_label', { path: clipEditor.path })"><Sparkles class="size-3.5" />Label Motion</button>
    </div>
    <div class="flex max-h-48 flex-col overflow-y-auto rounded-widget bg-field-inset" data-marker-list>
      <button v-for="m in sorted" :key="m.id" v-tip="{ label: m.name || 'Marker', description: `${isRange(m) ? `${clock(m.at)} to ${clock(m.end)}` : clock(m.at)}${m.source === 'computed' ? `, made by the ${m.by} labeler` : ''}. A click selects it, Shift adds it, a double click moves the playhead there` }" type="button" :data-marker="m.id"
        :class="['flex h-row items-center gap-1.5 px-1.5 text-left', markerEdit.selected.includes(m.id) ? 'bg-selection/50 text-foreground' : 'text-muted-foreground hover:bg-widget']"
        @click="(e) => pickMarker(m.id, e.shiftKey)" @dblclick="attempt('clip.change_frame', { time: m.at })">
        <span :class="['size-2.5 shrink-0 rotate-45', m.source === 'computed' && 'border']" :style="m.source === 'computed' ? { borderColor: colourOf(m) } : { background: colourOf(m) }"></span>
        <span class="min-w-0 flex-1 truncate">{{ m.name || 'Marker' }}</span>
        <Sparkles v-if="m.source === 'computed'" class="size-3 shrink-0 opacity-70" />
        <span class="shrink-0 tabular-nums">{{ clock(m.at) }}{{ isRange(m) ? `–${clock(m.end)}` : '' }}</span>
      </button>
      <p v-if="!sorted.length" class="m-0 p-2 text-muted-foreground">No markers. M adds one at the playhead, Shift M a range; Label Motion marks the footfalls and moves.</p>
    </div>
    <template v-if="active">
      <p v-if="active.source === 'computed'" class="m-0 px-1 text-muted-foreground">Computed by the {{ active.by }} labeler. A change makes it manual, kept when it labels again.</p>
      <Row v-for="f in FIELDS.filter(shown)" :key="f" :name="f" :schema="Marker.shape[f]" :model-value="active[f]" v-bind="bind(f)" />
      <button v-if="!isRange(active)" type="button" class="flex h-row items-center justify-between rounded-widget px-1 hover:bg-widget" data-marker-range
        @click="set({ end: +(active.at + 1).toFixed(3) })"><span class="text-label">End</span><span class="text-muted-foreground">A single time; click to make it a range</span></button>
      <label class="flex h-row items-center justify-between gap-2 px-1"><span class="text-label">Colour</span>
        <input type="color" class="h-row w-16 rounded-widget bg-field" :value="colourOf(active)" data-marker-colour @change="(e) => set({ colour: e.target.value })"></label>
      <LayoutPanel id="marker.event" label="Emits Event" :check="active.event.on" data-marker-event @check="(on) => set({ event: { on } })">
        <Row v-for="f in EVENT" :key="f" :name="f" :schema="MarkerEvent.shape[f]" :model-value="active.event[f]" v-bind="eventBind(f)" />
      </LayoutPanel>
    </template>
  </div>
  <p v-else class="m-0 p-2 text-muted-foreground">No Clip shown</p>
</template>
