// Scripts in the interface: the Text Editor, New Script by contract, the Scripting workspace, and a Script's contract,
// status and inputs in the Properties editor. Its layers show in a layer stack as any kind does, its inputs as fields.
import { h } from 'vue';
import { z } from 'zod';
import { FileCode } from '@lucide/vue';
import { defineEditor, defineMenu, definePanel, defineTypeUI, defineWorkspace } from '@/ui/registry.js';
import { activePath } from '@/ui/props/active.js';
import { getAt, parsePath } from '@/core/paths.js';
import { run, state } from '@/aya.js';
import { showEditor } from '@/ui/screen/screen.js';
import Prop from '@/ui/props/Prop.vue';
import Row from '@/ui/props/Row.vue';
import { CONTRACTS, contractOf } from './script.js';
import { contracts } from './contracts.js';
import { statuses, registeredAs, statusText, scriptId } from './scripts.view.js';
import TextEditor from './TextEditor.vue';
import TextHeader from './TextHeader.vue';
import ScriptInterface from './ScriptInterface.vue';
import ScriptTree from './ScriptTree.vue';

defineTypeUI('scripts', { icon: FileCode, open: () => showEditor('text'), detail: (s) => `${registeredAs(s)}${statuses.value[s.id]?.error ? ', error' : ''}` });

const NEW = Object.keys(CONTRACTS).map((contract) => ({ command: 'script.new', input: { contract }, label: contracts[contract].label, describe: CONTRACTS[contract] }));
defineMenu({ id: 'TEXT_MT_new', label: 'New Script', items: () => NEW });
defineMenu({ id: 'TEXT_MT_text', label: 'Text', items: () => [{ menu: 'TEXT_MT_new' }] });
defineEditor({ id: 'text', name: 'Text Editor', icon: FileCode, group: 'Scripting', main: TextEditor, header: TextHeader, menus: ['TEXT_MT_text'], sidebar: { shown: true, size: 220 } });
definePanel({ id: 'TEXT_PT_files', editor: 'text', region: 'sidebar', category: 'Text', label: 'Scripts', component: ScriptTree });
definePanel({ id: 'TEXT_PT_interface', editor: 'text', region: 'sidebar', category: 'Text', label: 'Interface', poll: () => !!scriptId.value, component: { render: () => h(ScriptInterface, { path: `scripts["${scriptId.value}"]` }) } });
defineWorkspace({ id: 'scripting', name: 'Scripting', icon: FileCode, layout: { dir: 'row', size: 70, children: [
  { dir: 'column', size: 55, children: [{ editor: 'view3d' }, { editor: 'text' }, { editor: 'console' }] },
  { dir: 'column', size: 40, children: [{ editor: 'outliner' }, { editor: 'properties' }] },
] } });

const path = () => activePath('scripts'), active = () => getAt(state.value, parsePath(path()));
// the stage as a choice of the stages its contract has
const stageRow = (script) => {
  const choices = contracts[contractOf(script)].stages?.(); if (!choices) return null;
  const at = `${path()}.stage`;
  return h(Row, { name: 'stage', path: at, modelValue: script.stage, schema: z.enum(choices).meta({ description: 'The stage it works at' }), onCommit: (value) => run('data.set', { path: at, value }).catch(() => {}) });
};
const panel = (id, label, render) => definePanel({ id, label, editor: 'properties', region: 'main', category: 'scripts', poll: () => !!path(), component: { render } });
panel('SCRIPT_PT_script', 'Script', () => {
  const script = active(), status = statuses.value[script.id];
  return h('div', { class: 'flex flex-col gap-1' }, [h(Prop, { path: `${path()}.contract` }), stageRow(script),
    h('p', { class: ['m-0 text-xs', status?.error ? 'text-fail' : 'text-label'] }, statusText(script, status))]);
});
