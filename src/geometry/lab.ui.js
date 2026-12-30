// The Cloth Lab: its workspace (the Lab in a 3D Viewport, Properties beside it, the Timeline under both) and Properties >
// Lab, whose panels choose the scene, set its parameters, its Fabric and how it is simulated, and read it against its
// targets.
import { h } from 'vue';
import { z } from 'zod';
import { ChevronDown, FlaskConical } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { definePanel, defineTypeUI, defineWorkspace } from '@/ui/registry.js';
import { activeId, activePath } from '@/ui/props/active.js';
import { openMenu } from '@/ui/menu.js';
import ObjectField from '@/ui/props/ObjectField.vue';
import Prop from '@/ui/props/Prop.vue';
import { fabricRows } from '@/models/body.ui.js';
import { Simulation } from '@/store/projects.commands.js';
import { SCENES, SIMULATION, TIERS, paramsOf, sceneNamed } from './cloth/scenes.js';
import LabReadouts from './LabReadouts.vue';
import { stepsOn } from './lab-view.js';
import './lab.js';
import '@/ui/screen/workspaces.js';

defineTypeUI('labs', { context: 'physics', icon: FlaskConical, label: 'Lab', detail: (b) => sceneNamed(b.scene)?.label ?? b.scene });
defineWorkspace({ id: 'cloth_lab', name: 'Cloth Lab', icon: FlaskConical, layout: { dir: 'column', size: 78, children: [
  { dir: 'row', size: 70, children: [{ editor: 'view3d', settings: { shows: 'lab' } }, { editor: 'properties' }] },
  { editor: 'timeline' },
] } });

const column = (children) => h('div', { class: 'flex flex-col gap-1' }, children);
const note = (text) => h('p', { class: 'm-0 text-xs text-label' }, text);
const block = () => state.value.labs?.[activeId('labs')];
const shown = () => { const b = block(), scene = b && sceneNamed(b.scene); return scene && { b, scene, p: paramsOf(scene, b.params) }; };
const panel = (id, label, render, poll = () => !!shown()) => definePanel({ id, label, editor: 'properties', region: 'main', category: 'labs', poll, component: { render } });

// a scene's parameters as a schema, its sliders' ranges and units theirs
const paramSchema = (scene, keys) => z.object(Object.fromEntries(keys.map((k) => {
  const p = scene.params[k], meta = { title: p.label, unit: p.unit || undefined, step: p.step, scale: p.scale };
  return [k, p.options ? z.enum(Object.keys(p.options)).default(p.value).meta({ title: p.label, names: p.options }) : z.number().min(p.min).max(p.max).default(p.value).meta(meta)];
})));
const paramFields = (keys) => {
  const { scene, p } = shown(), path = `${activePath('labs')}.params`;
  return h(ObjectField, { schema: paramSchema(scene, keys(scene)), modelValue: p, path, onCommit: (value, [key]) => run('data.set', { path: `${path}.${key}`, value }).catch(() => {}) });
};

// the scene picked from a list by tier, each linked into the project as it is first chosen
const pick = (e) => openMenu(Object.entries(TIERS).flatMap(([tier, label], k) => {
  const scenes = SCENES.filter((s) => s.tier === +tier);
  return scenes.length ? [...(k ? ['-'] : []), { label, disabled: true, run: () => {} }, ...scenes.map((s) => ({ label: s.label, describe: s.describe, checked: s.name === block()?.scene, run: () => run('lab.scene_set', { scene: s.name }).catch(() => {}) }))] : [];
}), e.currentTarget, { title: 'Lab Scene' });
panel('LAB_PT_scene', 'Scene', () => {
  const s = shown()?.scene;
  return column([h('button', { type: 'button', class: 'flex h-(--row) items-center justify-between rounded-field bg-field px-1.5 text-field-foreground hover:bg-field-hover', onClick: pick, 'data-lab-scene': s?.name ?? '' },
    [h('span', `${s ? `${TIERS[s.tier]}: ${s.label}` : 'Choose a Scene'}`), h(ChevronDown, { class: 'size-3 opacity-70' })]), ...(s ? [note(s.describe)] : [])]);
}, () => true);
panel('LAB_PT_params', 'Scene Parameters', () => paramFields((scene) => Object.keys(scene.params).filter((k) => !SIMULATION.includes(k))));
panel('LAB_PT_fabric', 'Fabric', () => {
  const id = block().fabric, path = `fabrics["${id}"]`, own = !state.value.fabrics?.[id];
  return column([h(Prop, { path: `${activePath('labs')}.fabric` }), own ? note("The scene's own fabric, tuned to what it tests; choose a Fabric to test it instead") : fabricRows(path), ...(own ? [] : ['damping', 'drag', 'gravity', 'thickness'].map((f) => h(Prop, { path: `${path}.${f}` })))]);
});
const device = () => Simulation.parse(state.value.settings?.project ?? {});
panel('LAB_PT_simulation', 'Simulation', () => {
  const { p } = shown();
  return column([h(ObjectField, { schema: Simulation, modelValue: device(), onCommit: (value, [key]) => run('scene.simulation_set', { values: { [key]: value } }).catch(() => {}) }),
    note(stepsOn()), paramFields(() => SIMULATION), note(`${Math.max(1, Math.round(p.quality / 2))} substeps of ${p.iterations} iterations a sixtieth of a second`)]);
});
panel('LAB_PT_readouts', 'Readouts', () => h(LabReadouts));
