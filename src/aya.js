// The app's one document and context; every feature's *.commands.js registers itself on load.
import { shallowRef, triggerRef } from 'vue';
import { createDoc } from '@/core/doc.js';
import { NeedsLocalCopy } from '@/core/library.js';
import { call, commands, tools } from '@/core/commands.js';
import '@/core/builtins.js';
import '@/core/help.js';
import { picked } from '@/motions/selection.js';
import { ui } from '@/ui/registry.js';
import { prefs } from '@/ui/preferences/preferences.js';
import { recall, update } from '@/store/kv.js';
import { PROJECT, copyProject, openProject, projectRevisions, publish, recoveryArea, save } from '@/store/storage.js';
import { createSaving } from '@/store/saving.js';
import { globalWritten, loadGlobal } from '@/store/global.js';
import { EXAMPLE_OPEN, onGlobalEdited, revertGlobal, saveGlobal, setGlobal, unsavedGlobal } from '@/core/global.js';
import { loadLinks } from '@/store/revisions.js';
import { cycleText, cyclesIn } from '@/core/cycles.js';
import { missingScripts } from '@/motion/uses.js';
import '@/store/project-library.js';

import.meta.glob('./**/*.commands.js', { eager: true });

export const doc = createDoc();
export const state = shallowRef(doc.data);
doc.subscribe((d) => { state.value = d; triggerRef(state); });
export const ctx = { doc, ui, get selection() { return [...picked.value]; } };
export const failure = shallowRef('');
// Every command run, for the Info editor: name, input, outcome, time, and the id of the undo step it made itself.
export const reports = shallowRef([]);
const LOG_SIZE = 1000;
let reported = 0;
const report = (entry) => { reports.value.push({ id: ++reported, ...entry }); reports.value.splice(0, reports.value.length - LOG_SIZE); triggerRef(reports); };
// a command an event asked for that could not run there, passing the event on: logged quietly, as a view step
export const passedOn = (name, input, error) => report({ name, input, time: Date.now(), effect: 'view', ok: true, passed: error });
// what the interface does when an edit needs a local copy: ui/local-copy.js asks for one
export const asks = { localCopy: null };
// `area`: where it was asked, which shows its Adjust Last Operation panel; null for one no area asked (play's actions)
export const run = async (name, input = {}, { area = ui.area } = {}) => {
  failure.value = '';
  const entry = { name, input, time: Date.now(), effect: commands.get(name)?.effect, area }, before = doc.current?.id ?? 0;
  try {
    const out = call(ctx, name, input), top = doc.current, step = top?.id > before && top.label.startsWith(`${name} `) ? top.id : 0;
    const result = await out;
    report({ ...entry, ok: true, step });
    return result;
  } catch (e) {
    failure.value = e.message; report({ ...entry, ok: false, error: e.message });
    if (e instanceof NeedsLocalCopy) asks.localCopy?.(e, name, input);
    throw e;
  }
};
export const available = () => tools(ctx);

// The project in its stores (src/store/storage.js) through the save layer (src/store/saving.js): loaded from the first
// store that opens (repaired by the schemas, given a default Character when it has none), each edit written by Save
// or as Auto Save says, and each datablock saved elsewhere (another window, a script, a synced folder) shown
// here at once unless it has unsaved edits here; unsaved edits are kept as recovery snapshots beside the project. What is
// saved is the stored form (doc.stored): a linked datablock's link and override. Global (core/global.js), which its links
// may name, is read after the project's files, so what the dev server moved into it on reading them is there.
export { PROJECT };
// a conflict, an unreadable file or a failed write, in the Info log
const warn = (error) => report({ name: 'storage.sync', input: {}, time: Date.now(), effect: 'edit', ok: false, error });
const hooks = { warn, received: (path, block) => saving.received(path, block), held: () => saving.state.conflicts, resolve: (path, keep) => saving.resolve(path, keep) };
// (the libraries its links name opened and the revisions they lock read before it loads, so they resolve at once)
const author = () => doc.data.settings?.project?.author ?? '';
const open = async () => { const file = await openProject(hooks); if (file) { await loadGlobal({ hot: import.meta.hot, warn, author }); await loadLinks(file); } return file; };
export const saving = createSaving(doc, { open, write: save, prefs: prefs.saving, area: recoveryArea, revisions: projectRevisions, copy: copyProject, kv: { recall, update },
  key: `recovery:${PROJECT ?? ''}`, warn, changed: publish, readOnly: !!EXAMPLE_OPEN,
  shared: { name: 'global', unsaved: unsavedGlobal, save: (path) => { saveGlobal(path); return globalWritten(); }, set: setGlobal, revert: revertGlobal, listen: onGlobalEdited } });
// settled once loading ends: true when the project loaded, Global and its links with it
let loaded;
export const projectLoaded = new Promise((done) => { loaded = done; });
export const loadProject = async () => {
  let ok = false;
  try { ok = await loadOnce(); } finally { loaded(ok); }
};
const loadOnce = async () => {
  if (!await saving.load()) return false;
  for (const cycle of cyclesIn(doc.data)) warn(`${cycleText(cycle)}: where it uses itself it plays its inputs' defaults`);
  for (const missing of missingScripts(doc.data)) warn(`${missing}: link it (data.link) or remove what plays it`);
  // a project without Characters gets one from a preset: the template it was made from (File > New), else Default
  const url = new URL(location.href), template = url.searchParams.get('template');
  if (template) { url.searchParams.delete('template'); history.replaceState(history.state, '', url); }
  if (!Object.keys(doc.data.characters ?? {}).length) await saving.setup(() => run('character.from_preset', { preset: template ?? 'default' }).catch(() => run('character.from_preset', { preset: 'default' })).catch(() => {}));
  return true;
};
