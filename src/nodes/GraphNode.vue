<script setup>
// A node as Blender draws one: a header in its kind's colour (a layer's mute toggle in it), then a row each for its
// outputs, its fields, its inputs and its live readout, a socket taken and given on one row; a collapsed node is its
// header, its sockets on its ends. A behaviour's node lists its rules, each turned on or off, with what asks for it and
// the range it takes; Tab enters it. A muted layer is dimmed, its data passing straight through.
import { computed, inject, ref } from 'vue';
import { z } from 'zod';
import { Shapes, Shirt, Rows3, ArrowRight, Asterisk, Box, Clapperboard, CornerLeftUp, Layers, Eye, EyeOff, TriangleAlert, Focus, Footprints, Gamepad2, Hammer, Bone, ListChecks, LogIn, LogOut, MonitorPlay, PersonStanding, ScanEye, Signpost, SlidersHorizontal, SquareFunction, Swords, Tags, Link2, UnfoldHorizontal, Workflow } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { libraries, overridesWithin } from '@/core/library.js';
import { typeUIs } from '@/ui/registry.js';
import { formatPath, parsePath } from '@/core/paths.js';
import { vTip } from '@/ui/panels/tooltip.js';
import CheckField from '@/ui/props/CheckField.vue';
import { layerIcon } from '@/motion/layer-ui.js';
import { layerKinds } from '@/motion/stages.js';
import { HEADER, SUBTITLE, SPREAD, rowsOf, headerSockets, homesOf, nameScale } from './layout.js';
import NodeField from './NodeField.vue';
import NodeSocket from './NodeSocket.vue';
import { socketTip } from './types.js';
import { isolatesOf, seesOf, isIsolated, isViewed, hasEye, nodeView } from './view.js';
import { flashing } from './resets.js';


const props = defineProps({ node: { type: Object, required: true }, box: { type: Object, required: true }, graph: { type: Object, required: true },
  selected: Boolean, active: Boolean, readout: Object, activity: { type: Number, default: 0 }, ghost: Boolean, watched: Boolean, pulses: Map, live: Map });
// (a pulse starting at `t`, ms: its delay from now, so a pulse keyed by its start plays once)
const pulseOf = (id) => props.pulses?.get(id), delay = (t) => ({ animationDelay: `${Math.round(t - performance.now())}ms` });
const ICONS = { lane: Rows3, fold: Workflow, build: Hammer, model: Box, intent: Gamepad2, stage: Workflow, rule: Signpost, behaviour: ListChecks, gait: Footprints, output: LogOut, driver: SquareFunction, groupin: LogIn, groupout: LogOut,
  character: PersonStanding, retarget: Bone, skin: Shapes, geometry: Shirt, action: Gamepad2, parameters: SlidersHorizontal, entry: LogIn, any: Asterisk, alias: Tags, state: Clapperboard, transition: ArrowRight, stategroup: Layers, up: CornerLeftUp, skillset: Swords };
const CHECK = z.boolean();
const vFocus = { mounted: (el) => { el.focus(); el.select(); } };
const iconOf = (node) => node && (node.kind === 'layer' ? layerIcon(node.layerKind) : ICONS[node.icon ?? node.kind]);
const icon = computed(() => iconOf(props.node));
const rows = computed(() => rowsOf(props.node, props.graph));
// (the glossary term its kind's name opens, docs/terms)
const TERMS = { groupin: 'group-input', groupout: 'group-input', rule: 'rule', state: 'state-machine', stategroup: 'state-machine', transition: 'state-machine' };
const termOf = (n) => (n.kind === 'fold' ? (n.slot ? 'slot' : n.value ? 'lane' : 'fold') : n.kind === 'layer' ? (layerKinds.get(n.layerKind)?.script ? 'script' : 'layer') : TERMS[n.kind]);
// (a socket's value changing now, View > Live Values: its words shown only zoomed in far enough to read)
const LIVE_TEXT_AT = 0.9, zoom = inject('nodeZoom', null);
const liveOf = (row, side) => props.live?.get(`${props.node.key}|${side}|${row.socket.id}`);
const liveText = (row) => { const l = (row.side !== 'in' && liveOf(row, 'out')) || (row.side !== 'out' && liveOf(row, 'in')); return l && (zoom?.value ?? 1) >= LIVE_TEXT_AT && !props.readout?.rows?.[row.socket.id]?.text && { ...l, text: l.text ?? `${l.count} live` }; };
const onHeader = computed(() => headerSockets(props.node));
const headerAt = (s) => { const side = onHeader.value.filter((h) => h.side === s.side); return HEADER / 2 + (side.indexOf(s) - (side.length - 1) / 2) * SPREAD; };
const target = () => (props.graph.group ? { group: props.graph.group } : { character: props.graph.id });
const mute = () => run('node.mute_toggle', { ...target(), nodes: [props.node.key] }).catch(() => {});
const watch = () => run('node.pose_watch', { character: props.graph.id, nodes: [props.node.key] }).catch(() => {});
const enter = () => run('node.group_edit', { group: props.node.enter }).catch(() => {});
const unfold = () => run('node.fold_toggle', { character: props.graph.id, fold: props.node.key }).catch(() => {});
// a State Machine's state or alias renamed in place: double click its name
// (a preview of what it names, as its kind draws one: live from its readout, else its first)
const preview = computed(() => { const first = props.node.previews?.find((r) => typeUIs.get(r.kind)?.preview), live = props.readout?.preview; return first && typeUIs.get(first.kind).preview(state.value, live?.refs ?? [[first.id, 1]], live?.at); });
const NAMED = ['state', 'alias', 'stategroup'], naming = ref(false);
// (lit as it contributes now: a crisp ring as strong as it, a little light just past it, the header brighter)
const tint = (share) => `color-mix(in srgb, var(--node-live) ${Math.round(share * 100)}%, transparent)`;
const glow = computed(() => { const a = props.activity; return a > 0.05 ? { boxShadow: `0 0 0 ${1 + 1.5 * a}px ${tint(0.4 + 0.6 * a)}, 0 0 ${3 + 3 * a}px ${1 + a}px ${tint(0.35 * a)}, 0 2px 6px rgb(0 0 0 / 0.45)`, filter: `saturate(${1 + 1.5 * a}) brightness(${1 + 0.2 * a})` } : {}; });
// (where its data lives, when not in the graph's own datablock: a Skillset, a Group, the Pipeline, each linked one's project)
const homes = computed(() => homesOf(props.graph, props.node).map(([c, id]) => {
  const block = state.value[c]?.[id], library = block?.link?.library, name = block?.name ?? id, type = typeUIs.get(c);
  return { key: `${c}/${id}`, icon: type?.icon, name, linked: !!library, describe: `Kept in ${name} (${c})${library ? `, linked from ${libraries.get(library)?.label ?? library}` : ''}: its edits change it there` };
}));
const renameNode = (name) => { naming.value = false; if (name !== props.node.label) run('node.state_rename', { group: props.graph.id, node: props.node.key, name }).catch(() => {}); };
// a fold's socket renamed in place: double click its name
const renaming = ref(null);
const rename = (socket, name) => { renaming.value = null; run('node.socket_rename', { character: (props.graph.full ?? props.graph).id, fold: socket.fold, socket: socket.id, name }).catch(() => {}); };
const follow = (rule, on) => run('node.follow', { ...target(), nodes: [rule.key], on }).catch(() => {});
// (its state reset just now: it flashes, to catch a pop)
const reset = computed(() => !props.ghost && !props.graph.group && (isolatesOf(props.node) ?? []).some((k) => flashing(props.graph.id, k)));
const outline = computed(() => (props.active ? 'outline-node-active' : props.selected ? 'outline-node-selected' : props.readout?.on ? 'outline-node-live' : 'outline-transparent'));
// (the model node shows the Character's pipeline and detail; any other node its own data path)
const overrides = computed(() => (props.node.kind === 'model' ? ['pipeline', 'detail'].map((f) => `${props.node.path}.${f}`) : [props.node.path]).filter(Boolean)
  .flatMap((path) => { const keys = parsePath(path); return overridesWithin(state.value, keys).map((o) => formatPath([...keys.slice(0, 2), ...o])); }));
const ENTER = { group: { label: 'Edit Group', description: 'Enter the group to edit its layers (Tab)' }, behaviour: { label: 'Edit Rules', description: 'Enter it to edit its rules as nodes (Tab)' },
  machine: { label: 'Edit States', description: 'Enter it to see and edit its states and transitions (Tab)' } };
// (a live value on a row: a condition's green while it holds, red while not)
const tone = (r) => (r.off ? 'bg-fail/25 text-fail' : r.on ? 'bg-node-live/25 text-node-live' : 'bg-field text-label');
const BUTTON = 'grid size-4 shrink-0 place-items-center rounded-field hover:bg-black/25';
// Isolate and the Viewer (view.js): isolated, it acts; while others are, a node that changes the motion is left out
const isolated = computed(() => isIsolated(props.graph.id, props.node.key));
const leftOut = computed(() => !isolated.value && nodeView.character === props.graph.id && nodeView.isolated.length > 0 && !!isolatesOf(props.node));
const viewed = computed(() => isViewed(props.graph.id, props.node.key));
// its eye: what it sees drawn in the 3D Viewport while it is not selected (viewport/node-overlays.js)
const eye = computed(() => hasEye(props.graph.id, props.node.key));
const toggleEye = () => run('node.overlay_toggle', { character: props.graph.id, nodes: [props.node.key] }).catch(() => {});
</script>

<template>
  <div :data-key="ghost ? undefined : node.key" :data-node="node.key" :data-activity="activity > 0.05 ? activity.toFixed(2) : undefined" class="node-glow absolute flex flex-col rounded-[5px] bg-node-body text-[11px] text-foreground shadow-[0_2px_6px_rgb(0_0_0/0.45)] outline-2 outline-offset-1"
    :class="[outline, ghost && 'pointer-events-none opacity-70', (node.muted || leftOut) && 'opacity-60', viewed && 'ring-2 ring-node-live']" :style="{ left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px`, ...glow }">
    <div v-if="pulseOf(node.key)" :key="pulseOf(node.key)" data-pulse class="node-pulse pointer-events-none absolute -inset-1 z-10 rounded-[7px]" :style="delay(pulseOf(node.key))"></div>
    <div v-if="node.owner" data-owner class="pointer-events-none absolute inset-y-0 left-0 z-[1] w-1.5 rounded-l-[5px]" :style="{ background: `color-mix(in srgb, ${node.owner}, white 20%)` }"></div>
    <div v-if="reset" data-reset-flash class="pointer-events-none absolute -inset-1 z-10 rounded-[7px] border-2 border-node-reset bg-node-reset/25"></div>
    <header v-tip="{ label: node.label, description: node.describe }" class="relative flex shrink-0 items-center gap-1.5 px-2 text-text-hi" :class="rows.length ? 'rounded-t-[5px]' : 'rounded-[5px]'" :style="{ height: `${HEADER}px`, background: node.colour ?? `var(--node-${node.tint ?? node.kind})` }">
      <component :is="icon" class="size-3.5 shrink-0 opacity-80" />
      <input v-if="naming" v-focus data-region="buttons" class="min-w-0 flex-1 rounded-field bg-black/30 px-1 font-medium text-inherit outline-none" :value="node.label"
        @keydown.enter="renameNode($event.target.value)" @keydown.esc="naming = false" @blur="naming && renameNode($event.target.value)" />
      <span v-else class="min-w-0 flex-1 truncate font-medium" :class="node.kind === 'rule' && !node.linked && 'italic opacity-75'" :style="{ fontSize: `${11 * nameScale(node, graph, box.w)}px` }" @dblclick.stop="naming = NAMED.includes(node.kind)">{{ node.label }}</span>
      <span v-for="h in homes" :key="h.key" v-tip="{ label: h.name, description: h.describe }" data-home
        class="flex shrink-0 items-center gap-0.5 rounded-sm bg-black/35 px-0.5"><component :is="h.icon" v-if="h.icon" class="size-3" /><Link2 v-if="h.linked" class="size-3" /></span>
      <span v-if="isolated" v-tip="{ command: 'node.isolate_toggle', label: 'Isolated', description: 'Only the nodes isolated change the motion; the others are left out, as I or Shift I on it again ends' }" data-isolated
        class="flex shrink-0 items-center gap-0.5 rounded-sm bg-black/30 px-1 text-[10px] text-node-live"><Focus class="size-3" />Isolated</span>
      <span v-if="viewed" v-tip="{ command: 'node.viewer_set', label: 'Viewer', description: 'The 3D Viewport shows what this node gives; Ctrl Shift click the output, or Esc over the 3D Viewport, returns' }" data-viewed
        class="flex shrink-0 items-center gap-0.5 rounded-sm bg-black/30 px-1 text-[10px] text-node-live"><MonitorPlay class="size-3" />Viewer</span>
      <TriangleAlert v-if="readout?.warn || node.broken" v-tip="{ label: 'Warning', description: node.broken || readout.text }" data-node-warning class="size-3.5 shrink-0 text-weak" />
      <span v-if="overrides.length" v-tip="{ label: 'Overridden', description: `Its library's values are overridden here: ${overrides.join(', ')}. Reset to Library on a field, or Reset All Overrides in the header's link menu` }"
        data-overridden-node class="size-2 shrink-0 rounded-full bg-overridden ring-1 ring-black/40"></span>
      <template v-if="node.open">
      <div v-if="node.kind === 'build' && !node.hidden" data-region="buttons" class="flex w-26 shrink-0"><NodeField :node field="method" :graph /></div>
      <button v-if="node.enter" v-tip="{ command: 'node.group_edit', ...ENTER[node.enter.split(':')[0]] ?? ENTER.group }" type="button" data-region="buttons"
        :class="BUTTON" @click="enter"><LogIn class="size-3" /></button>
      <button v-if="seesOf(node) && !graph.group" v-tip="{ command: 'node.overlay_toggle', label: 'Node Overlay', description: 'Draw what it sees in the 3D Viewport while it is not selected: an aim, a probe, what it found, the Body\'s cloth colliders (Node Overlays in the Overlays popover)' }" type="button" data-region="buttons" data-eye
        :class="[BUTTON, eye ? 'bg-black/30 text-node-live' : 'opacity-60']" :aria-pressed="eye" @click="toggleEye"><ScanEye class="size-3" /></button>
      <button v-if="node.watch && !graph.group" v-tip="{ command: 'node.pose_watch', label: 'Pose Watch', description: 'Draw the pose it gives as a ghost skeleton in the 3D Viewport, its joints in the Sidebar' }" type="button" data-region="buttons"
        :class="[BUTTON, watched ? 'bg-black/30 text-node-live' : 'opacity-60']" :aria-pressed="watched" @click="watch"><Bone class="size-3" /></button>
      <button v-if="node.kind === 'layer' || node.mutable" v-tip="{ command: 'node.mute_toggle', label: node.muted ? 'Unmute' : 'Mute', description: node.mutable ? 'Muted, the joints rest at the mean pose of the model while the Character still travels, so the layers after it show on their own' : 'A muted layer is disabled: it blends out over its blend time' }" type="button" data-region="buttons"
        :class="BUTTON" :aria-pressed="!node.muted" @click="mute">
        <component :is="node.muted ? EyeOff : Eye" class="size-3" />
      </button>
      <button v-if="node.kind === 'fold'" v-tip="{ command: 'node.fold_toggle', label: 'Unfold', description: 'Show its nodes in the graph, in their frame' }" type="button" data-region="buttons" data-unfold
        :class="BUTTON" @click="unfold"><UnfoldHorizontal class="size-3" /></button>
      </template>
      <NodeSocket v-for="s in onHeader" :key="`${s.side}${s.socket.id}`" :socket="s.socket" :side="s.side" :node="node.key" :at="headerAt(s)" />
    </header>
    <div v-for="(row, i) in rows" :key="i" class="relative flex items-center px-2" :style="{ height: `${row.h}px` }">
      <template v-if="row.socket">
        <span v-if="pulseOf(`${node.key}|${row.socket.id}`)" :key="pulseOf(`${node.key}|${row.socket.id}`)" data-pulse class="node-pulse pointer-events-none absolute inset-x-1 inset-y-0.5 rounded-field" :style="delay(pulseOf(`${node.key}|${row.socket.id}`))"></span>
        <NodeSocket v-if="row.side !== 'out'" :socket="row.socket" side="in" :node="node.key" :lit="liveOf(row, 'in')?.level" />
        <NodeSocket v-if="row.side !== 'in'" :socket="row.socket" side="out" :node="node.key" :lit="liveOf(row, 'out')?.level" />
        <input v-if="renaming === row.socket.id" v-focus data-region="buttons" class="min-w-0 flex-1 rounded-field bg-black/30 px-1 text-inherit outline-none" :class="row.side === 'out' && 'text-right'" :value="row.socket.label"
          @keydown.enter="rename(row.socket, $event.target.value)" @keydown.esc="renaming = null" @blur="renaming === row.socket.id && rename(row.socket, $event.target.value)" />
        <span v-else v-tip="row.socket.broken ? { label: 'Broken', description: row.socket.broken } : socketTip(row.socket)" class="min-w-0 flex-1 truncate" :class="[row.side === 'out' && 'order-1 text-right', row.socket.broken && 'text-fail line-through', liveText(row) && 'flex-initial']" :data-rename="row.socket.renamable ? row.socket.id : undefined" :data-term="row.socket.relation ? 'relation-socket' : undefined"
          @dblclick.stop="row.socket.renamable && (renaming = row.socket.id)"><component :is="iconOf(graph.nodes.get(row.socket.neighbour))" v-if="row.socket.neighbour" data-neighbour-icon class="mr-0.5 inline size-3 align-[-2px] opacity-75" />{{ row.socket.label }}<span v-if="row.socket.count" data-term="bus" data-socket-count class="ml-1 text-[10px] text-label">{{ row.socket.count }}</span></span>
        <span v-if="liveText(row)" data-live-value :class="['max-w-16 shrink-0 truncate rounded-sm bg-node-live/15 px-1 text-[10px] leading-4 text-node-live tabular-nums', row.side === 'in' ? 'order-2' : 'ml-auto']" :style="{ opacity: liveText(row).level }">{{ liveText(row).text }}</span>
        <span v-if="readout?.rows?.[row.socket.id]?.text" data-row-value :class="['shrink-0 rounded-sm px-1 text-[10px] leading-4 tabular-nums', tone(readout.rows[row.socket.id])]">{{ readout.rows[row.socket.id].text }}</span>
      </template>
      <span v-else-if="row.subtitle" :data-term="termOf(node)" data-subtitle class="-mt-0.5 min-w-0 flex-1 truncate text-[10px] leading-3 text-label">{{ row.subtitle }}</span>
      <div v-else-if="row.field" data-region="buttons" class="flex min-w-0 flex-1 items-center">
        <NodeField :node :field="row.field" :graph />
      </div>
      <div v-else-if="row.rule" v-tip="{ label: row.rule.label, description: row.rule.describe, path: row.rule.path }" data-region="buttons"
        class="-mx-1 flex min-w-0 flex-1 items-center gap-1.5 rounded-field px-1" :class="[readout?.rule === row.rule.id && 'bg-node-live/20', !row.rule.on && 'opacity-55']">
        <CheckField :schema="CHECK" :model-value="row.rule.on" :label="row.rule.label" class="min-w-0 flex-1" @commit="(on) => follow(row.rule, on)" />
        <span v-if="row.rule.input" class="shrink-0 rounded-sm bg-field px-1 text-[10px] leading-4 text-field-foreground">{{ row.rule.input }}</span>
        <span class="max-w-16 shrink-0 truncate text-right text-[10px] tabular-nums text-label">{{ row.rule.value }}</span>
      </div>
      <img v-else-if="row.preview && preview" :src="preview" alt="" data-preview class="mx-auto h-full py-0.5" />
      <div v-else-if="row.item" class="flex min-w-0 flex-1 items-center gap-1.5 text-[10px]" :class="readout?.rows?.[row.item.id]?.on ? 'text-text-hi' : 'text-label'">
        <span class="min-w-0 flex-1 truncate">{{ row.item.label }}</span>
        <span class="shrink-0 tabular-nums">{{ readout?.rows?.[row.item.id]?.text ?? row.item.value }}</span>
        <span v-if="readout?.rows?.[row.item.id]" class="h-1 w-8 shrink-0 overflow-hidden rounded-full bg-field"><span class="block h-full bg-node-live" :style="{ width: `${readout.rows[row.item.id].level * 100}%` }"></span></span>
      </div>
      <div v-else-if="row.readout" class="relative flex min-w-0 flex-1 items-center gap-1.5 text-[10px]" :class="[readout?.warn ? 'text-weak' : readout?.on ? 'text-node-live' : 'text-label', viewed && !nodeView.viewer?.key && '-mx-1 rounded-field bg-node-live/20 px-1 text-[11px] text-text-hi']">
        <template v-if="readout">
          <span class="size-1.5 shrink-0 rounded-full" :class="readout.warn ? 'bg-weak' : readout.on ? 'bg-node-live' : 'bg-label/50'"></span>
          <span class="min-w-0 flex-1 truncate tabular-nums">{{ readout.text }}</span>
          <span v-if="readout.level !== undefined" class="h-1 w-10 shrink-0 overflow-hidden rounded-full bg-field"><span class="block h-full bg-node-live" :style="{ width: `${readout.level * 100}%` }"></span></span>
        </template>
        <span v-else v-tip="{ label: 'Live', description: 'What it does at the frame the Timeline shows, playing or scrubbed' }" class="size-1.5 rounded-full bg-label/30"></span>
      </div>
    </div>
    <span v-if="node.muted" class="pointer-events-none absolute inset-x-0 h-0.5 bg-node-mute" :style="{ top: `${HEADER + (node.subtitle ? SUBTITLE : 0) + 11}px` }"></span>
  </div>
</template>
