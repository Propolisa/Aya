// The project as Blender's file operators: New from a template, Open, Save As, and what the project is (its title,
// author, licence...: settings["project"]). The project open now is never changed by New, Open or Save As: its unsaved
// edits stay in File > Recover.
import { changesTo } from '../core/doc.js';
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { doc, saving } from '@/aya.js';
import { EXAMPLE_OPEN } from '@/core/global.js';
import { copyProject, forkExample } from './storage.js';
import { splitPath } from './store.js';
import { Settings } from './saving.js';
import { newFromProject, newProject, openProject, refreshProjects } from './projects.js';

const attempt = async (step) => { try { return await step(); } catch (e) { throw new CommandError(e.message); } };
// a title as a folder's name: letters, digits, _ and -
const folderOf = (title) => title.trim().toLowerCase().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'untitled';
export const Simulation = Settings.schema.pick({ device: true });
export const About = Settings.schema.pick({ title: true, author: true, version: true, licence: true, copyright: true, website: true, description: true });

defineCommand({ name: 'wm.read_homefile', label: 'New', describe: 'Start a new project from a template: a Character from a preset, in a fresh project', effect: 'view',
  doc: 'As Blender\'s File > New: the new project opens in this window, untitled; its first Save asks for a name. The project open now stays as it is.',
  input: z.object({ template: z.string().default('default').meta({ description: 'The Character preset it starts from: default, runner or walker' }),
    project: z.string().regex(/^[\w-]+$/).optional().meta({ description: 'Else a template project it starts as a copy of, as File > New lists them' }),
    example: z.boolean().default(false).meta({ description: 'The template is the example of that name, not a project of yours named the same' }),
    clone: z.boolean().default(false).meta({ description: 'A full copy of the template project, else extending it: its datablocks linked to those of the template, so its updates reach the new project' }) }),
  run: (_, { template, project, example, clone }) => attempt(() => project ? newFromProject(project, example, clone) : newProject(template)) });

defineCommand({ name: 'wm.open_mainfile', label: 'Open', describe: 'Open another project in this window: one of yours, or an example', effect: 'view',
  doc: 'An example opens as it is, read-only: Save makes its edits a project of your own (wm.save_example_as).',
  input: z.object({ project: z.string().regex(/^(example:)?[\w-]+$/).meta({ description: 'A project by its folder name, or example:<name> for an example, as File > Open lists them' }) }), run: (_, { project }) => openProject(project) });

defineCommand({ name: 'wm.save_as_mainfile', label: 'Save As', describe: 'Save the project, unsaved edits and all, as a new project with this title, and open it', effect: 'edit', dialog: true,
  doc: 'As Blender\'s Save As: the project open now stays as it was last saved, its unsaved edits in File > Recover. Its folder is named from the title (a name taken gets -2, -3...).',
  input: z.object({ name: z.string().trim().min(1).meta({ title: 'Title', description: 'The new project\'s title' }) }),
  run: (_, { name }) => attempt(async () => {
    const project = structuredClone(doc.stored);
    (project.settings ??= {}).project = { ...project.settings.project, id: 'project', name: 'project', title: name };
    openProject(await copyProject(project, folderOf(name)));
  }) });

// (an example's edits saved as {example}-mine-{date}, a name taken getting -2, -3...)
export const ownName = () => `${EXAMPLE_OPEN}-mine-${new Date().toLocaleDateString('sv')}`;
defineCommand({ name: 'wm.save_example_as', label: 'Save as Your Own', describe: 'Save the example open, with its edits, as a project of your own, and open it', effect: 'edit', dialog: true,
  doc: 'An example is read-only. Extending it keeps every datablock you have not edited linked to the example, so its updates reach you; a clone is a full copy of its own.',
  poll: () => !!EXAMPLE_OPEN,
  input: z.object({ name: z.string().trim().min(1).default(ownName).meta({ title: 'Name', description: "The new project's name" }),
    linked: z.boolean().default(true).meta({ title: 'Extend', description: 'Keep the datablocks you have not edited linked to the example (else a clone, a full copy)' }) }),
  run: (_, { name, linked }) => attempt(async () => {
    await saving.save();
    const settings = { ...doc.stored.settings?.project, id: 'project', name: 'project', title: name };
    if (!linked) return openProject(await copyProject({ ...structuredClone(doc.stored), settings: { ...doc.stored.settings, project: settings } }, folderOf(name)));
    const edits = saving.unsavedPaths().filter((path) => !path.includes(':')).map((path) => { const [c, id] = splitPath(path); return [path, doc.stored[c]?.[id] ?? null]; });
    openProject(await forkExample(EXAMPLE_OPEN, folderOf(name), edits, settings));
  }) });

defineCommand({ name: 'wm.project_set', label: 'Project Properties', describe: 'Set what the project is: its title, author, version, licence, copyright, website or description', effect: 'edit',
  doc: 'Kept with the project in settings["project"], as Blender\'s extension manifest keeps an extension\'s name, maintainer, version and licence. The title is the name the top bar shows; its folder stays as it is.',
  // (each field optional and without its default, so setting one leaves the others as they are)
  input: z.object({ values: changesTo(About).meta({ description: 'The fields to set, e.g. { "title": "Parkour Tests", "licence": "CC-BY-4.0" }' }) }),
  run: (ctx, { values }) => { ctx.doc.set(['settings', 'project'], Settings.schema.parse({ id: 'project', name: 'project', ...ctx.doc.get(['settings', 'project']), ...values })); } });

defineCommand({ name: 'scene.simulation_set', label: 'Simulation', describe: 'Set what cloth and hair are simulated on: Auto, GPU or CPU', effect: 'edit',
  doc: 'Kept with the project in settings["project"]. A switch carries on from the state the simulation is in.',
  input: z.object({ values: changesTo(Simulation).meta({ description: 'e.g. { "device": "cpu" }' }) }),
  run: (ctx, { values }) => { ctx.doc.set(['settings', 'project'], Settings.schema.parse({ id: 'project', name: 'project', ...ctx.doc.get(['settings', 'project']), ...values })); } });

refreshProjects();
