// Where the project is kept, as commands: File > Open Folder, Save to Folder and Use Browser Storage, syncing, conflicts
// and Preferences > Storage alike, for a person, a script and the assistant.
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { defineTopic } from '@/core/help.js';
import { loadProject } from '@/aya.js';
import { allow, drop, openFolder, resolve, saveToFolder, status, syncNow, useBrowser } from './storage.js';
import { allowAyaFolder, chooseAyaFolder, forgetAyaFolder } from './aya-folder.js';

defineTopic({ name: 'storage', describe: 'Where the project is kept: the dev server, this browser\'s storage or a folder on disk, the first holding it and the others synced both ways',
  doc: 'Every store keeps one JSON file per datablock, <collection>/<id>.json, as data/project does. The project opens from the first store that opens and is saved there as autosave or Save writes it (the saving topic); the others are sync targets, mirrored both ways every few seconds by content hash. A datablock changed on both sides since they last agreed is a conflict: both versions stay as they are, Info reports it and storage.resolve keeps one. So is one saved to the project store elsewhere while it has unsaved edits here. storage.status lists the stores, their state and conflicts. Which stores a project has is kept in this browser.' });

const Store = z.string().meta({ description: 'A store by id, as storage.status lists them: server, browser or folder-<id>' });
const attempt = async (step) => { try { return await step(); } catch (e) { throw new CommandError(e.message); } };

defineCommand({ name: 'storage.open_folder', label: 'Open Folder', describe: 'Open the project kept in a folder on disk, and save it there from now on', effect: 'destructive',
  doc: 'Asks for a folder (the File System Access API, Chrome and Edge). An empty folder starts an empty project. The undo history starts again, and the stores the project had are let go; their files stay.',
  input: z.object({}), run: () => attempt(async () => { if (await openFolder()) await loadProject(); }) });

defineCommand({ name: 'storage.save_to_folder', label: 'Save to Folder', describe: 'Keep the project in a folder on disk too, synced both ways', effect: 'edit',
  doc: 'Asks for a folder and adds it as a sync target: the project is copied there and kept in sync both ways, so the files can be edited, versioned or shared. A folder already holding other versions of datablocks keeps them as conflicts.',
  input: z.object({}), run: () => attempt(saveToFolder) });

defineCommand({ name: 'storage.use_browser', label: 'Use Browser Storage', describe: 'Keep the project in this browser\'s storage too, synced both ways, so Aya opens it without the dev server', effect: 'edit',
  doc: 'Browser storage is the Origin Private File System: it stays with this browser profile and site. Without the dev server Aya opens the project from it. use false stops syncing; what it holds stays.',
  input: z.object({ use: z.boolean().default(true).meta({ description: 'false stops keeping the project there' }) }), run: (_, { use }) => attempt(() => useBrowser(use)) });

defineCommand({ name: 'storage.sync', label: 'Sync', describe: 'Sync the project with its sync targets now, as it does every few seconds', effect: 'edit',
  input: z.object({}), run: () => attempt(syncNow) });

defineCommand({ name: 'storage.status', label: 'Storage', describe: 'List where the project is kept: each store, its role, its state and its conflicts', effect: 'read',
  doc: 'role is project (the store the project opens from and saves to) or sync. state is synced, syncing, conflicts, permission (storage.allow asks the browser again), offline or error.',
  input: z.object({}), run: () => status().map(({ id, label, role, state, error, synced, conflicts, problems }) => ({ id, label, role, state, error, synced: synced && new Date(synced).toISOString(), conflicts, problems })) });

defineCommand({ name: 'storage.resolve', label: 'Resolve Conflict', describe: 'End a conflict by keeping the project\'s version of a datablock or the sync target\'s', effect: 'destructive',
  doc: 'The version kept is copied over the other side. Undo does not bring the other back; open both first (storage.status lists the conflicts) when unsure. A conflict on the project store itself is a datablock saved there elsewhere while it has unsaved edits here: project writes the edits over it, target takes it and drops them.',
  input: z.object({ store: Store, path: z.string().meta({ description: 'The datablock as <collection>/<id>, e.g. actions/mantle' }),
    keep: z.enum(['project', 'target']).meta({ description: 'project keeps the version Aya has open; target the sync target\'s' }) }),
  run: (_, { store, path, keep }) => attempt(() => resolve(store, path, keep)) });

defineCommand({ name: 'storage.allow', label: 'Allow Access', describe: 'Ask the browser again for a folder it no longer allows, as it asks after Aya is opened again', effect: 'edit',
  doc: 'Browsers ask again for a folder in each new session; it takes a click. A folder that holds the project opens it; a sync target syncs again.',
  input: z.object({ store: Store }), run: (_, { store }) => attempt(async () => { if (await allow(store) === 'open') await loadProject(); }) });

defineCommand({ name: 'storage.remove', label: 'Stop Syncing', describe: 'Stop syncing the project with a sync target; its files stay', effect: 'edit',
  input: z.object({ store: Store }), run: (_, { store }) => attempt(() => drop(store)) });

defineCommand({ name: 'storage.choose_aya_folder', label: 'Choose Aya Folder', describe: 'Keep Aya\'s files in one folder on disk, laid out as a checkout of Aya (data/projects, data/global, data/exports, data/mocap), instead of this browser\'s storage', effect: 'destructive',
  doc: 'For large or loss-sensitive files: projects, Global, media, training\'s datasets and its exports. The folder can be a checkout of Aya itself, shared with its dev server. The browser remembers it and asks once in a new session (storage.allow_aya_folder). Aya loads again; what this browser\'s storage holds stays there.',
  input: z.object({}), run: () => attempt(chooseAyaFolder) });
defineCommand({ name: 'storage.allow_aya_folder', label: 'Allow Aya Folder', describe: 'Let Aya use its folder again, as the browser asks once in each new session', effect: 'edit',
  input: z.object({}), run: () => attempt(allowAyaFolder) });
defineCommand({ name: 'storage.forget_aya_folder', label: 'Use Browser Storage for Aya', describe: 'Keep Aya\'s files in this browser\'s storage again; the folder\'s files stay where they are', effect: 'destructive',
  input: z.object({}), run: () => attempt(forgetAyaFolder) });
