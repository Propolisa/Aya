// Properties > Time: the project's Time, its preset and how it steps motion, and how Play paces its frames. Each panel
// shows the settings its mode reads.
import { h } from 'vue';
import { Timer } from '@lucide/vue';
import { definePanel, defineTypeUI } from '@/ui/registry.js';
import { activePath } from '@/ui/props/active.js';
import { getAt, parsePath } from '@/core/paths.js';
import { state } from '@/aya.js';
import Prop from '@/ui/props/Prop.vue';
import TimePreset from './TimePreset.vue';

defineTypeUI('times', { context: 'output', icon: Timer, detail: (t) => (t.mode === 'fixed' ? `fixed ${t.rate} Hz` : t.mode) });

const active = () => getAt(state.value, parsePath(activePath('times')));
const when = (field, ok) => ({ field, ok });
// the fields of the active Time a panel shows, each where `ok` holds for it
const fields = (list) => () => (activePath('times') ? list.filter((f) => typeof f === 'string' || f.ok(active())).map((f) => h(Prop, { path: `${activePath('times')}.${f.field ?? f}` })) : []);
const column = (...parts) => ({ render: () => h('div', { class: 'flex flex-col gap-1' }, parts.flatMap((p) => p())) });
const panel = (id, label, component, poll) => definePanel({ id, label, editor: 'properties', region: 'main', category: 'times', poll, component });

const fixed = (t) => t.mode === 'fixed', stepped = (t) => t.mode !== 'fixed', adaptive = (t) => t.pacing.mode === 'adaptive';
panel('TIME_PT_time', 'Time', column(() => [h(TimePreset)], fields(['mode', when('step', stepped), when('rate', fixed), when('substeps', (t) => t.mode !== 'variable'), 'behind', 'longest', 'scale', 'press', 'interpolate'])));
panel('TIME_PT_pacing', 'Frame Pacing', column(fields(['pacing.mode', when('pacing.cap', (t) => t.pacing.mode === 'cap'),
  ...['least', 'window', 'late', 'calm', 'room'].map((k) => when(`pacing.${k}`, adaptive))])), () => !!activePath('times'));
