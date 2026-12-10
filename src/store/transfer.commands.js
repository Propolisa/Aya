// Moving an Aya folder between a static Aya and one you run yourself, as commands: Export Aya Folder and Clear Browser
// Data where Aya runs in the browser alone, Import Aya Folder on the dev server (its dialog: ImportAyaFolder.vue).
import { reactive } from 'vue';
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { defineTopic } from '@/core/help.js';
import { DEV_SERVER } from '@/core/dev-server.js';
import { clearBrowserData, exportAyaFolder, lastExport } from './aya-export.js';

defineTopic({ name: 'moving', describe: 'Moving your work from Aya in a browser (such as GitHub Pages) into an Aya you run yourself',
  doc: 'In the browser-only Aya, storage.export_aya_folder writes its Aya folder (projects, Global, media, exports, clip sets) as one .zip; a folder chosen on disk needs none. On the dev server, storage.import_aya_folder plans the import of that .zip or folder: each item new, the same, adding files, or different. storage.import_apply brings in what is chosen; nothing that differs is written over unless replaced, and what is replaced is kept in data/imports/<id>/replaced. The import gives a receipt; storage.clear_browser_data in the browser it came from takes it and empties that browser\'s copy, only if nothing changed since the export.' });

// the dialog's state: open, the import planned or done (as /api/import gives it), busy, the last error
export const moving = reactive({ open: false, staged: null, busy: '', error: '', exported: null });
const attempt = async (step) => { try { return await step(); } catch (e) { throw new CommandError(e.message); } };

if (!DEV_SERVER) lastExport().then((r) => (moving.exported = r));
defineCommand({ name: 'storage.export_aya_folder', label: 'Export Aya Folder', describe: 'Write this browser\'s Aya folder as one .zip, to import into an Aya you run yourself', effect: 'view',
  doc: 'Every file under data/ but the cache, with a manifest of their hashes and a receipt. Chrome and Edge write it as it is made to a file you pick; other browsers download it once made. A folder chosen on disk is not exported: the dev server imports it where it is.',
  input: z.object({}), poll: () => !DEV_SERVER,
  run: () => attempt(async () => {
    moving.busy = 'Exporting';
    try {
      const r = await exportAyaFolder((done, total) => (moving.busy = `Exporting ${done} of ${total} files`));
      if (r?.folder) return `Aya's files are already in the folder "${r.folder}" on your disk: import that folder on the dev server`;
      if (r) moving.exported = r;
      return r ? `${r.files} files in ${r.name}, receipt ${r.receipt}` : 'cancelled';
    } finally { moving.busy = ''; }
  }) });

defineCommand({ name: 'storage.clear_browser_data', label: 'Clear Browser Data', describe: 'Empty this browser\'s Aya folder once its export is imported, given the receipt the import showed', effect: 'destructive',
  doc: 'Refused unless the receipt is the last export\'s and nothing changed since that export. Aya loads again with nothing kept in this browser.',
  input: z.object({ receipt: z.string().meta({ description: 'The receipt the dev server\'s import showed' }) }), poll: () => !DEV_SERVER,
  run: (_, { receipt }) => attempt(() => clearBrowserData(receipt)) });

const api = async (path, init) => {
  const r = await fetch(`/api/import${path}`, init), body = await r.json();
  if (body.error) throw new Error(body.error);
  return body;
};
const staged = async (body, type) => {
  moving.busy = 'Reading'; moving.error = '';
  try { moving.staged = await api('', { method: 'POST', headers: { 'content-type': type }, body }); return moving.staged; } catch (e) { moving.error = e.message; throw e; } finally { moving.busy = ''; }
};
// an exported .zip read into the import (the dialog's file picker)
export const stageZip = (file) => staged(file, 'application/zip');
const summary = (r) => ({ id: r.id, receipt: r.receipt, items: r.items.map(({ id, label, status, choices, choice, as }) => ({ id, label, status, choices, choice, as })) });

defineCommand({ name: 'storage.import_aya_folder', label: 'Import Aya Folder', describe: 'Plan bringing an Aya folder (a folder on this machine, or a .zip exported from a browser) into this checkout', effect: 'view',
  doc: 'With a path, reads that folder (or its data/) and shows the plan; with none, opens the Import dialog, which also takes a .zip. Nothing is written until storage.import_apply.',
  input: z.object({ path: z.string().optional().meta({ description: 'A folder on this machine laid out as Aya\'s' }) }), poll: () => DEV_SERVER,
  run: (_, { path }) => attempt(async () => { moving.open = true; if (!path) return 'opened'; return summary(await staged(JSON.stringify({ path }), 'application/json')); }) });

defineCommand({ name: 'storage.import_apply', label: 'Import', describe: 'Bring in a planned import, each item as chosen; nothing that differs is written over unless replaced', effect: 'edit',
  doc: 'choices maps an item\'s id to one of its choices: import, skip, copy (keep both, as a new project), add (only the files missing here), replace (what is here moved into data/imports/<id>/replaced first). Items left out take their default.',
  input: z.object({ id: z.string(), choices: z.record(z.string(), z.enum(['import', 'skip', 'copy', 'add', 'replace'])).default({}) }), poll: () => DEV_SERVER,
  run: (_, { id, choices }) => attempt(async () => {
    moving.busy = 'Importing'; moving.error = '';
    try { moving.staged = await api(`/${id}/apply`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ choices }) }); return { receipt: moving.staged.receipt, ...moving.staged.done }; }
    catch (e) { moving.error = e.message; throw e; } finally { moving.busy = ''; }
  }) });
