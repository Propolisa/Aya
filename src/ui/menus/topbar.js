// The top bar's menus, by Blender's ids.
import { defineMenu, ui, workspaces } from '../registry.js';
import { commands } from '@/core/commands.js';
import { unwrap } from '@/core/doc.js';
import { Copy, GitFork } from '@lucide/vue';
import { humanize } from '@/ui/props/schema.js';
import { projectName, projects } from '@/store/projects.js';

// File, as Blender's: one project open in the window, made from a template, opened, saved, saved as another, reverted or
// recovered, and exported for a game engine (export.commands.js). Where it is kept (browser storage, a folder kept in sync) is Preferences > Storage.
defineMenu({ id: 'TOPBAR_MT_file', label: 'File', items: () => [
  { menu: 'TOPBAR_MT_file_new' }, { menu: 'TOPBAR_MT_file_open' },
  { command: 'wm.revert_mainfile', label: 'Revert' }, { menu: 'TOPBAR_MT_file_recover' }, '-',
  'wm.save_mainfile', { command: 'wm.save_as_mainfile', label: 'Save As...' }, '-',
  { menu: 'TOPBAR_MT_file_export' },
] });
// File > New: a new project from a template: a Character from a preset, Default (General) first, or a copy of a template project
const presets = () => (unwrap(commands.get('character.from_preset')?.input.shape.preset)?.options ?? []).toSorted((a, b) => (b === 'default') - (a === 'default'));
// (a template extended, its datablocks linked to it, or cloned)
const templates = () => projects.list.filter((p) => p.template).map((p) => { const name = p.title || humanize(p.name), input = { project: p.name, example: p.example };
  return { command: 'wm.read_homefile', input, label: name, variants: [{ icon: GitFork, label: `Extend ${name}`, input }, { icon: Copy, label: `Clone ${name}`, input: { ...input, clone: true } }] }; });
defineMenu({ id: 'TOPBAR_MT_file_new', label: 'New', items: () => [...presets().map((template) => ({ command: 'wm.read_homefile', input: { template }, label: template === 'default' ? 'General' : humanize(template) })),
  ...(templates().length ? ['-', ...templates()] : [])] });
// File > Open: your projects, the examples, and a folder on disk
const opener = (p) => ({ command: 'wm.open_mainfile', input: { project: p.name }, label: p.title || p.name, checked: p.name === projectName() });
defineMenu({ id: 'TOPBAR_MT_file_open', label: 'Open', items: () => [...projects.list.filter((p) => !p.example).map(opener), '-',
  { label: 'Examples', items: () => projects.list.filter((p) => p.example).map((p) => opener({ ...p, name: `example:${p.name}` })) }, '-', { command: 'storage.open_folder', label: 'Folder...' }] });

defineMenu({ id: 'TOPBAR_MT_edit', label: 'Edit', items: () => [
  'ed.undo', 'ed.redo', '-',
  { menu: 'TOPBAR_MT_undo_history' }, '-',
  { command: 'screen.redo_last', label: 'Adjust Last Operation...' }, '-',
  { command: 'wm.search_menu', label: 'Menu Search...' }, '-',
  { command: 'screen.userpref_show', label: 'Preferences...' },
] });

defineMenu({ id: 'TOPBAR_MT_window', label: 'Window', items: () => [
  { command: 'wm.window_fullscreen_toggle', label: 'Toggle Window Fullscreen' }, '-',
  { command: 'screen.workspace_cycle', input: { direction: 'next' }, label: 'Next Workspace' },
  { command: 'screen.workspace_cycle', input: { direction: 'prev' }, label: 'Previous Workspace' },
  'screen.workspace_reset', '-',
  ...[...workspaces.values()].map((w) => ({ command: 'screen.workspace_set', label: w.name, input: { workspace: w.id }, checked: w.id === ui.workspace })), '-',
  { menu: 'USERPREF_MT_theme' },
] });

defineMenu({ id: 'TOPBAR_MT_help', label: 'Help', items: () => [
  'wm.doc_view_manual', { command: 'aya.help', label: 'Command Reference...' }, '-',
  { command: 'wm.search_menu', label: 'Menu Search...' }, '-',
  { command: 'aya.use_on_phone', label: 'Use on Phone...' }, '-',
  'app.reset_preferences',
] });

// On a narrow screen the top bar folds its menus into one button and its workspace tabs into another, as Blender's
// Collapse Menus
defineMenu({ id: 'TOPBAR_MT_collapsed', label: 'Menus', items: () => ['TOPBAR_MT_file', 'TOPBAR_MT_edit', 'TOPBAR_MT_window', 'TOPBAR_MT_help'].map((menu) => ({ menu })) });
defineMenu({ id: 'TOPBAR_MT_workspaces', label: 'Workspaces', items: () => [...workspaces.values()].map((w) => ({ command: 'screen.workspace_set', label: w.name, input: { workspace: w.id }, checked: w.id === ui.workspace })) });
