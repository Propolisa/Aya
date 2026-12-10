// Styles, Rules and Characters in the Outliner and the Properties editor. A Character's tab holds its model, pipeline
// and level of detail, its layer stack and its rules; a Rule's its situation, input and the layers it adds; a Style's
// where its direction comes from, its amount and its mask.
import { h, markRaw, shallowRef } from 'vue';
import { Boxes, Palette, PersonStanding, Signpost } from '@lucide/vue';
import { definePanel, defineTypeUI } from '@/ui/registry.js';
import { activePath } from '@/ui/props/active.js';
import { listMenu } from '@/ui/props/props.commands.js';
import { getAt, parsePath } from '@/core/paths.js';
import { run, state } from '@/aya.js';
import { showEditor } from '@/ui/screen/screen.js';
import Prop from '@/ui/props/Prop.vue';
import GeometryStack from '../geometry/GeometryStack.vue';
import LayerStack from './LayerStack.vue';
import BoneMask from './BoneMask.vue';
import StyleDirection from './StyleDirection.vue';
import ModelField from './ModelField.vue';
import ActionField from './ActionField.vue';
import { widgets } from '@/ui/props/schema.js';
import { situations } from './rules.js';
import { models } from '@/motions/player.js';

widgets.set('action', markRaw(ActionField));
const portraits = shallowRef({});
models().then((m) => { portraits.value = Object.fromEntries(Object.keys(m.MODELS).map((k) => [k, m.thumbOf(k, 64)])); });
defineTypeUI('characters', { context: 'object', icon: PersonStanding, detail: (c) => `${c.layers.length} layers, ${c.rules.length} rules`, image: (c) => portraits.value[c.model] });
defineTypeUI('styles', { context: 'material', icon: Palette, detail: (s) => (s.from === 'clips' ? `${s.clips.length} clips` : s.action) });
defineTypeUI('groups', { context: 'modifier', icon: Boxes, open: (id) => { showEditor('nodes'); run('node.group_edit', { group: id }).catch(() => {}); }, detail: (g) => `${g.layers.length} ${g.part === 'pose' ? 'pose' : 'coefficient'} layers` });
defineTypeUI('rules', { context: 'constraint', icon: Signpost, detail: (r) => `${situations.get(r.situation)?.label ?? r.situation}: ${r.action}` });

const active = (collection) => getAt(state.value, parsePath(activePath(collection)));
const column = (children) => h('div', { class: 'flex flex-col gap-1' }, children);
const props = (collection, fields) => () => column(fields.filter((f) => typeof f === 'string' || f.when(active(collection))).map((f) => h(Prop, { path: `${activePath(collection)}.${f.field ?? f}` })));
const panel = (collection, id, label, render, closed, menu) => definePanel({ id, label, closed, menu, editor: 'properties', region: 'main', category: collection, poll: () => !!activePath(collection), component: { render } });
const layers = (collection, id) => panel(collection, id, 'Layers', () => h(LayerStack, { path: `${activePath(collection)}.layers` }), false, (ctx) => listMenu(ctx, `${activePath(collection)}.layers`));

panel('characters', 'CHARACTER_PT_character', 'Character', () => column([h(ModelField, { path: `${activePath('characters')}.model`, value: active('characters').model }), props('characters', ['skeleton', 'pipeline', 'parkour', 'detail'])()]));
layers('characters', 'CHARACTER_PT_layers');
panel('characters', 'CHARACTER_PT_geometry', 'Geometry', () => h(GeometryStack, { character: parsePath(activePath('characters'))[1] }), true);
panel('characters', 'CHARACTER_PT_rules', 'Rules', props('characters', ['rules']));

panel('styles', 'STYLE_PT_direction', 'Direction', () => h(StyleDirection, { path: activePath('styles') }));
panel('styles', 'STYLE_PT_amount', 'Amount', props('styles', ['amount']));
panel('styles', 'STYLE_PT_mask', 'Mask', () => h(BoneMask, { path: `${activePath('styles')}.mask`, mask: active('styles').mask }));

// (a script's situation may read any of the rule's ranges)
const is = (...kinds) => (r) => kinds.includes(r.situation) || !!situations.get(r.situation)?.script;
panel('rules', 'RULE_PT_situation', 'Situation', props('rules', ['action', { field: 'hold', when: (r) => r.action !== 'none' }, 'situation',
  { field: 'height', when: is('ledge', 'seat', 'gap', 'obstacle', 'drop', 'step', 'item', 'touch', 'water') }, { field: 'width', when: is('gap', 'obstacle', 'step') }, { field: 'distance', when: is('gap', 'seat', 'drop', 'item', 'touch') }, { field: 'tag', when: is('touch') }]));
panel('rules', 'RULE_PT_input', 'Input', props('rules', ['input', { field: 'button', when: (r) => ['button', 'held'].includes(r.input) || r.keep }, { field: 'label', when: (r) => r.input === 'button' }, 'style', 'commit']));
layers('rules', 'RULE_PT_layers');
layers('groups', 'GROUP_PT_layers');
