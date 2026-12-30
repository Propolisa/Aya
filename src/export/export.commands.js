// Exporting the project for a game engine, as commands: File > Export once, and Export Targets kept up to date, for a
// person, a script and the assistant alike.
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { defineTopic } from '@/core/help.js';
import { defineMenu } from '@/ui/registry.js';
import { Trash2, Radio } from '@lucide/vue';
import { ENGINES, ENGINE_IDS, Settings } from './engines.js';
import { addTarget, allowTarget, exporting, exportOnce, removeTarget, runTarget, setLive, targetName, targetOf } from './targets.js';

defineTopic({ name: 'export', describe: 'Exporting the project into a game made in Godot, Unity or Babylon.js: its Characters\' packages, the runtime and Aya\'s code for the engine',
  doc: 'An export writes into the game\'s project folder: the runtime (for Godot and Unity generated as C# with the project\'s scripts, in the browser with no server), Aya\'s code for the engine, each Character\'s package and AYA-EXPORT.md saying how to use them and what is left to set up. Only changed files are written, and files an earlier export wrote that are gone are removed; nothing else of the game is touched. export.engine exports once, to a folder or a .zip. An Export Target is a game\'s folder kept for the project in this browser: a folder picked in Chrome or Edge, built here, or on the dev server a folder of its machine, built there by scripts/export.mjs, which runs the same module. A live target is exported again after each edit to what the Characters play. export.status lists the targets and their last run.' });

const attempt = async (step) => { try { return await step(); } catch (e) { throw new CommandError(e.message); } };
const Target = z.string().meta({ description: 'An Export Target by id or name, as export.status lists them' });
const summary = (run) => (run ? `${run.written} written, ${run.removed} removed of ${run.total} files${run.warnings?.length ? `; ${run.warnings.join('; ')}` : ''}` : 'cancelled');

defineCommand({ name: 'export.engine', label: 'Export', describe: 'Export the project for a game engine once, into the game\'s project folder or as a .zip', effect: 'view', dialog: true,
  doc: 'to folder asks for the game\'s project folder (Chrome and Edge) and writes only what changed; zip downloads every file, to unpack into it.',
  input: Settings.extend({ to: z.enum(['folder', 'zip']).default(globalThis.showDirectoryPicker ? 'folder' : 'zip').meta({ description: 'Write into the game\'s folder, or download a .zip' }) }),
  run: (_, { to, ...settings }) => attempt(async () => summary(await exportOnce(settings, to))) });

defineCommand({ name: 'export.target_new', label: 'New Export Target', describe: 'Keep a game\'s project folder up to date with the project: exported now, and again on demand or after each edit', effect: 'edit', dialog: true,
  doc: 'where folder asks for the game\'s folder now (Chrome and Edge) and builds in this browser; server names a folder on the dev server\'s machine, absolute or from its checkout, built there. live exports again after each edit to what the Characters play.',
  input: Settings.extend({
    name: z.string().default('').meta({ description: 'What the target is called; the folder\'s name when empty' }),
    where: z.enum(['folder', 'server']).default('folder').meta({ description: 'A folder this browser writes, or a folder on the dev server\'s machine' }),
    path: z.string().default('').meta({ description: 'For server: the folder on the dev server\'s machine' }),
    live: z.boolean().default(false).meta({ description: 'Export again after each edit' }),
  }),
  run: (_, input) => attempt(async () => { const t = await addTarget(input); return t ? `${targetName(t)} added` : 'cancelled'; }) });

defineCommand({ name: 'export.target_run', label: 'Export to Target', describe: 'Export the project to an Export Target now', effect: 'view',
  input: z.object({ target: Target }), run: (_, { target }) => attempt(async () => summary(await runTarget(target))) });
defineCommand({ name: 'export.target_all', label: 'Export All', describe: 'Export the project to every Export Target now', effect: 'view',
  input: z.object({}), poll: () => exporting.targets.length > 0,
  run: () => attempt(async () => (await Promise.all(exporting.targets.map((t) => runTarget(t.id)))).map((r, k) => `${targetName(exporting.targets[k])}: ${summary(r)}`).join('\n')) });
defineCommand({ name: 'export.target_live', label: 'Live Export', describe: 'Export to an Export Target again after each edit, or stop', effect: 'edit',
  input: z.object({ target: Target, live: z.boolean().default(true) }), run: (_, { target, live }) => attempt(() => setLive(targetOf(target).id, live)) });
defineCommand({ name: 'export.target_allow', label: 'Allow Export Folder', describe: 'Let Aya write an Export Target\'s folder again, as the browser asks in each new session', effect: 'view',
  input: z.object({ target: Target }), run: (_, { target }) => attempt(async () => summary(await allowTarget(target))) });
defineCommand({ name: 'export.target_remove', label: 'Remove Export Target', describe: 'Stop keeping a game\'s folder up to date; its files stay', effect: 'edit',
  input: z.object({ target: Target }), run: (_, { target }) => attempt(() => removeTarget(target)) });

defineCommand({ name: 'export.status', label: 'Exports', describe: 'List the Export Targets and each one\'s last export', effect: 'read', input: z.object({}),
  run: () => [['once', null], ...exporting.targets.map((t) => [t.id, t])].filter(([id, t]) => t || exporting.runs[id]).map(([id, t]) => {
    const { state = 'not run', stage, done, total, error, written, removed, warnings, at } = exporting.runs[id] ?? {};
    return { target: t ? targetName(t) : 'File > Export', id, ...(t && { where: t.where === 'folder' ? `folder ${t.folder}` : `dev server ${t.path}`, live: t.live }),
      state, ...(state === 'running' && { stage, done, total }), error, written, removed, warnings, at: at && new Date(at).toISOString() };
  }) });

// File > Export: each engine once, then the targets
defineMenu({ id: 'TOPBAR_MT_file_export', label: 'Export', items: () => [
  ...ENGINE_IDS.map((engine) => ({ command: 'export.engine', input: { engine }, label: `${ENGINES[engine].label} (${ENGINES[engine].language})...` })), '-',
  { menu: 'TOPBAR_MT_file_export_targets' },
] });
defineMenu({ id: 'TOPBAR_MT_file_export_targets', label: 'Export Targets', items: () => [
  ...ENGINE_IDS.map((engine) => ({ command: 'export.target_new', input: { engine }, label: `New ${ENGINES[engine].label} Target...` })),
  ...(exporting.targets.length ? ['-', ...exporting.targets.map((t) => ({ command: 'export.target_run', input: { target: t.id }, label: targetName(t), checked: t.live,
    variants: [{ icon: Radio, label: t.live ? 'Stop Live Export' : 'Live Export', command: 'export.target_live', input: { target: t.id, live: !t.live } },
      { icon: Trash2, label: 'Remove', command: 'export.target_remove', input: { target: t.id } }] })), '-', 'export.target_all'] : []),
] });
