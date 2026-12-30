// Styles, Rules, Skillsets and Characters in the Outliner and the Properties editor. A Character's tab holds its Body,
// the graph outputs its Body's inputs read, its pipeline and level of detail, its layer stack, its rules and, once the project has a Skillset, its Skillsets; a
// Skillset's what it is made for, its rules, Input Maps and the layers it plays in each Slot; a Rule's its situation, input and the layers it adds; a Style's
// where its direction comes from, its amount and its mask.
import { h, markRaw, shallowRef } from 'vue';
import { Boxes, Palette, PersonStanding, Signpost, Swords } from '@lucide/vue';
import { definePanel, defineTypeUI } from '@/ui/registry.js';
import { activePath } from '@/ui/props/active.js';
import { listMenu } from '@/ui/props/props.commands.js';
import { getAt, parsePath } from '@/core/paths.js';
import { run, state } from '@/aya.js';
import { showEditor } from '@/ui/screen/screen.js';
import Prop from '@/ui/props/Prop.vue';
import LayerStack from './LayerStack.vue';
import SkillsetOverview from './SkillsetOverview.vue';
import BoneMask from './BoneMask.vue';
import StyleDirection from './StyleDirection.vue';
import ActionField from './ActionField.vue';
import { widgets } from '@/ui/props/schema.js';
import { situations } from './rules.js';
import { models } from '@/motions/player.js';

widgets.set('action', markRaw(ActionField));
const portraits = shallowRef({});
models().then((m) => { portraits.value = Object.fromEntries(Object.keys(m.MODELS).map((k) => [k, m.thumbOf(k, 64)])); });
defineTypeUI('characters', { context: 'object', icon: PersonStanding, detail: (c) => `${c.layers.length} layers, ${c.rules.length} rules`, image: (c) => portraits.value[state.value.bodies?.[c.body.id]?.model] });
defineTypeUI('styles', { context: 'material', icon: Palette, detail: (s) => (s.from === 'clips' ? `${s.clips.length} clips` : s.action) });
defineTypeUI('groups', { context: 'modifier', icon: Boxes, open: (id) => { showEditor('nodes'); run('node.group_edit', { group: id }).catch(() => {}); }, detail: (g) => `${g.layers.length} ${g.part === 'pose' ? 'pose' : 'coefficient'} layers` });
defineTypeUI('skillsets', { context: 'modifier', icon: Swords, detail: (s) => s.fills.map((f) => f.slot).join(', ') || 'no Slots' });
defineTypeUI('rules', { context: 'constraint', icon: Signpost, detail: (r) => `${situations.get(r.situation)?.label ?? r.situation}: ${r.action}` });

const active = (collection) => getAt(state.value, parsePath(activePath(collection)));
const column = (children) => h('div', { class: 'flex flex-col gap-1' }, children);
const props = (collection, fields) => () => column(fields.filter((f) => typeof f === 'string' || f.when(active(collection))).map((f) => h(Prop, { path: `${activePath(collection)}.${f.field ?? f}` })));
const panel = (collection, id, label, render, closed, menu) => definePanel({ id, label, closed, menu, editor: 'properties', region: 'main', category: collection, poll: () => !!activePath(collection), component: { render } });
const layers = (collection, id) => panel(collection, id, 'Layers', () => h(LayerStack, { path: `${activePath(collection)}.layers` }), false, (ctx) => listMenu(ctx, `${activePath(collection)}.layers`));

// (its outfit once its Body has outfits)
const bodyOf = (c) => state.value.bodies?.[c.body.id];
panel('characters', 'CHARACTER_PT_character', 'Character', props('characters', ['body.id', { field: 'body.outfit', when: (c) => !!bodyOf(c)?.outfits.length }, 'pipeline', 'stands', 'parkour', 'detail']));
// (each input of its Body, wired to an output of its layers, once its Body has inputs)
definePanel({ id: 'CHARACTER_PT_body_inputs', label: 'Body Inputs', editor: 'properties', region: 'main', category: 'characters', poll: () => !!activePath('characters') && !!bodyOf(active('characters'))?.inputs.length,
  component: { render: () => column(bodyOf(active('characters')).inputs.map((i) => h(Prop, { path: `${activePath('characters')}.body.inputs["${i.name}"]`, text: i.name }))) } });
layers('characters', 'CHARACTER_PT_layers');
panel('characters', 'CHARACTER_PT_rules', 'Rules', props('characters', ['rules']));
panel('characters', 'CHARACTER_PT_game_clips', 'Game Clips', () => column([h(Prop, { path: `${activePath('characters')}.clips` }), h('p', { class: 'm-0 text-xs text-label' }, active('characters').clips?.length ? `A game plays each by name: character.playClip('${active('characters').clips[0].split('/').pop()}')` : 'None yet. Add one here, or with Clip ▸ Play in Games in the Clip editor.')]), true);
// (only once the project has a Skillset, so a project of one file never shows it)
definePanel({ id: 'CHARACTER_PT_skillsets', label: 'Skillsets', editor: 'properties', region: 'main', category: 'characters', component: { render: props('characters', ['skillsets']) },
  poll: () => !!activePath('characters') && (Object.keys(state.value.skillsets ?? {}).length > 0 || active('characters').skillsets?.length > 0) });
definePanel({ id: 'SKILLSET_PT_overview', label: 'Overview', order: -1, editor: 'properties', region: 'main', category: 'skillsets', poll: () => !!activePath('skillsets'),
  component: { render: () => h(SkillsetOverview, { id: parsePath(activePath('skillsets'))[1] }) } });
panel('skillsets', 'SKILLSET_PT_skillset', 'Skillset', props('skillsets', ['for', 'rules', 'inputmaps']));
panel('skillsets', 'SKILLSET_PT_fills', 'Slots', () => column(active('skillsets').fills.map((f, i) => column([h('div', { class: 'text-xs opacity-70 pt-1' }, f.slot),
  h(LayerStack, { path: `${activePath('skillsets')}.fills[${i}].layers` })]))));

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
