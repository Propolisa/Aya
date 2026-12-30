// Bodies, Wearables and Fabrics in the Outliner and the Properties editor. A Body's tab holds its model and Skeleton, its face, its
// geometry stack, its inputs and its outfits; a Wearable's its mesh, fit, holds and cloth; a Fabric's its physical values.
import { builtIn } from '@/core/doc.js';
import { h, shallowRef } from 'vue';
import { simulationRun } from '@/geometry/cloth/solver.js';
import { PersonStanding, Shirt } from '@lucide/vue';
import { prefixed } from '@/ui/props/units.js';
import EnumField from '@/ui/props/EnumField.vue';
import Split from '@/ui/props/Split.vue';
import { FabricPreset } from '@/geometry/fabric.commands.js';
import { KES_FABRICS } from '@/geometry/cloth/fabrics.js';
import { definePanel, defineTypeUI } from '@/ui/registry.js';
import { activePath } from '@/ui/props/active.js';
import { getAt, parsePath } from '@/core/paths.js';
import { state, run } from '@/aya.js';
import Prop from '@/ui/props/Prop.vue';
import ModelField from '@/motion/ModelField.vue';
import GeometryStack from '@/geometry/GeometryStack.vue';
import ProbeView from '@/geometry/cloth/ProbeView.vue';
import { MODELS, thumbOf } from './index.js';
import { WEARABLE_MESHES } from '@/wearables/index.js';
import '@/wearables/wearable.js';

const portrait = (body) => (MODELS[body.model] ? thumbOf(body.model, 64) : undefined);
defineTypeUI('bodies', { context: 'data', icon: PersonStanding, detail: (b) => MODELS[b.model]?.name ?? 'Bones only', image: portrait,
  preview: (data, [[id]]) => portrait(data.bodies?.[id] ?? builtIn('bodies', id) ?? {}) });
defineTypeUI('wearables', { context: 'data', icon: Shirt, detail: (w) => WEARABLE_MESHES[w.mesh]?.name ?? 'No mesh' });
defineTypeUI('fabrics', { context: 'material', icon: Shirt, detail: (f) => `${prefixed(f.stretchModulus, 'N/m')}, ${prefixed(f.bendRigidity, 'N·m')}` });

const column = (children) => h('div', { class: 'flex flex-col gap-1' }, children);
const note = (text) => h('p', { class: 'm-0 text-xs text-label' }, text);
const panelOf = (collection) => (id, label, render, closed) => definePanel({ id, label, closed, editor: 'properties', region: 'main', category: collection, poll: () => !!activePath(collection), component: { render } });
const propsOf = (collection) => (fields) => () => column(fields.map((f) => h(Prop, { path: `${activePath(collection)}.${f}` })));
const path = () => activePath('bodies'), active = () => getAt(state.value, parsePath(path()));
const panel = panelOf('bodies'), props = propsOf('bodies');
const cageLine = (face) => (face.cage.length ? `Cage fitted: ${face.cage.length / 3} points` : 'Cage fitted to the face when a face first plays on it');

panel('BODY_PT_body', 'Body', () => column([h(ModelField, { path: `${path()}.model`, value: active().model }), h(Prop, { path: `${path()}.skeleton` }),
  ...(MODELS[active().model] ? [note(`Model by ${MODELS[active().model].credit}`)] : [])]));
panel('BODY_PT_face', 'Face', () => column([h(Prop, { path: `${path()}.face.intensity` }), h(Prop, { path: `${path()}.face.reach` }), note(cageLine(active().face))]), true);
// (what its cloth and hair run on, read twice a second)
const running = shallowRef(null);
setInterval(() => { running.value = simulationRun()?.text ?? null; }, 500);
panel('BODY_PT_geometry', 'Geometry', () => column([h(GeometryStack, { body: parsePath(path())[1] }), ...(running.value ? [note(`Simulating on the ${running.value}`), h(ProbeView)] : [])]));
panel('BODY_PT_inputs', 'Inputs', props(['inputs']), true);
panel('BODY_PT_outfits', 'Outfits', props(['outfits']), true);

const wearable = propsOf('wearables'), meshOf = () => WEARABLE_MESHES[getAt(state.value, parsePath(activePath('wearables')))?.mesh];
panelOf('wearables')('WEARABLE_PT_wearable', 'Wearable', () => column([wearable(['kind', 'mesh', 'layer', 'hides', 'look'])(), ...(meshOf() ? [note(`Mesh by ${meshOf().credit}`)] : [])]));
panelOf('wearables')('WEARABLE_PT_fit', 'Fit', wearable(['fit', 'trim', 'holds']), true);
panelOf('wearables')('WEARABLE_PT_cloth', 'Cloth', wearable(['cloth']), true);
// a Fabric's values in SI units, the measured fabric they were set from picked from Preset, and where it was published;
// fabricRows(path) for the Fabric at a path (the Cloth Lab's too)
const presetOf = (f) => Object.keys(KES_FABRICS).find((id) => KES_FABRICS[id].source.reference === f?.source?.reference);
const fieldsAt = (path, fields) => fields.map((f) => h(Prop, { path: `${path}.${f}` }));
export function fabricRows(path) {
  const f = getAt(state.value, parsePath(path)), presetRow = h(Split, { label: 'Preset' }, () => h(EnumField, { schema: FabricPreset, label: 'Preset', modelValue: presetOf(f), onCommit: (preset) => run('fabric.preset', { fabric: parsePath(path)[1], preset }) }));
  return column([presetRow, ...fieldsAt(path, ['stretchModulus', 'bendRigidity', 'density', 'friction', 'fabricThickness']), ...(f?.source?.reference ? [note(f.source.reference)] : [])]);
}
const fabric = propsOf('fabrics');
panelOf('fabrics')('FABRIC_PT_fabric', 'Fabric', () => fabricRows(activePath('fabrics')));
panelOf('fabrics')('FABRIC_PT_motion', 'Motion', fabric(['damping', 'drag', 'gravity']));
panelOf('fabrics')('FABRIC_PT_collision', 'Collision', fabric(['thickness']));
