// The save layer between Aya's document and its project store, as Blender's file and VS Code's editor: an edit is
// unsaved until Save (Ctrl S) writes it to the project files, or Auto Save does (Preferences > Save & Load, or the
// project's own; off by default); Revert loads the saved project again. Unsaved edits are kept meanwhile as recovery
// snapshots in the project store (recovery.js), and a project opened with newer unsaved work than its files offers to
// pick it up again. A datablock saved elsewhere while it has unsaved edits here is a conflict: neither side is lost until
// storage.resolve keeps one.
import { markRaw, reactive } from 'vue';
import { z } from 'zod';
import { defineType, types } from '../core/doc.js';
import { hashOf, pathOf, splitPath } from './store.js';
import { createRecovery, pending } from './recovery.js';
import { uid } from '../core/uid.js';

const MODES = {
  off: 'The project files are written only by File > Save (Ctrl S)',
  after_pause: 'Edits are written once they stop for a pause, and when the window loses focus, hides or closes',
  immediately: 'Each edit is written as it is made',
  periodically: 'Unsaved edits are written every few minutes',
};
export const Mode = z.enum(Object.keys(MODES)).meta({ title: 'Auto Save', description: 'When edits are written to the project files, as VS Code\'s Auto Save; off, only Save writes them', descriptions: MODES });
export const Pause = z.number().min(0.5).max(60).meta({ title: 'Pause (Seconds)', description: 'How long edits stop before a recovery snapshot, or After Pause, keeps them', step: 0.5, precision: 1 });
export const Interval = z.number().int().min(1).max(60).meta({ title: 'Interval (Minutes)', description: 'How often Periodically writes unsaved edits' });
export const Live = z.boolean().meta({ title: 'Play Unsaved Edits', description: 'Characters on the stage play each Clip with its unsaved edits; off, as last saved. The Clip being edited always shows its edits' });
export const Recovery = z.boolean().meta({ title: 'Recovery Snapshots', description: 'Keep unsaved edits as snapshots in the project store\'s .recovery folder, never over the project files: File > Recover lists them, and a project opened with newer unsaved work offers it' });
export const Timer = z.number().int().min(1).max(60).meta({ title: 'New Snapshot (Minutes)', description: 'How long a snapshot is updated in place before the next one starts' });
export const Keep = z.number().int().min(1).max(500).meta({ title: 'Keep', description: 'How many recovery snapshots are kept, the oldest let go first' });
export const Ceiling = z.number().int().min(1).max(10000).meta({ title: 'Storage Ceiling (MB)', description: 'The most the recovery snapshots may take, the oldest let go first' });
const REOPEN = { restore: 'The newer unsaved work comes back as unsaved edits; the title says (Unsaved) until it is saved', ask: 'A prompt offers to restore it, keep both or open the last manual save' };
export const Reopen = z.enum(Object.keys(REOPEN)).meta({ title: 'On Reload', description: 'When a project opens with unsaved work newer than its files', descriptions: REOPEN });
export const SaveSettings = z.object({ autosave: Mode.default('off'), pause: Pause.default(2), interval: Interval.default(5), live: Live.default(true),
  recovery: Recovery.default(true), reopen: Reopen.default('restore'), timer: Timer.default(5), keep: Keep.default(20), ceiling: Ceiling.default(200) });

export const OwnMode = z.enum(['preferences', ...Object.keys(MODES)]).meta({ title: 'This Project',
  description: 'The project\'s own Auto Save, kept with it and used on every device', descriptions: { preferences: 'As Preferences sets it on each device', ...MODES } });
// a project's licence, by SPDX id: what others may do with what it makes (a Character's game package credits it)
export const LICENCES = { '': 'None given', 'CC0-1.0': 'CC0: no rights reserved', 'CC-BY-4.0': 'CC BY 4.0: credit the author', 'CC-BY-SA-4.0': 'CC BY-SA 4.0: credit, share alike',
  'CC-BY-NC-4.0': 'CC BY-NC 4.0: credit, not for sale', MIT: 'MIT', 'Apache-2.0': 'Apache 2.0', proprietary: 'All rights reserved' };
export const Settings = defineType({ name: 'Settings', collection: 'settings', describe: 'Settings kept with the project: settings["project"] holds what it is (title, author, licence, description), its own Auto Save and default view Body',
  // (the view's default was a model before Bodies: each model is its built-in Body's id)
  migrate: ({ model, ...values }) => ({ values: model && !values.body ? { ...values, body: model } : values }),
  schema: z.object({
    title: z.string().default('').meta({ description: 'The project\'s name, as the top bar shows it; its folder\'s when empty' }),
    author: z.string().default('').meta({ description: 'Who made it, as Blender\'s extension manifest names its maintainer' }),
    version: z.string().default('').meta({ description: 'Its version, e.g. 1.0.0' }),
    licence: z.enum(Object.keys(LICENCES)).default('').meta({ description: 'What others may do with it', descriptions: LICENCES }),
    copyright: z.string().default('').meta({ description: 'Its copyright line, e.g. 2026 Jane Doe' }),
    website: z.string().default('').meta({ description: 'Where to read more about it' }),
    description: z.string().default('').meta({ description: 'What it is for' }),
    template: z.boolean().default(false).meta({ description: 'Offered in File > New: a new project starts as a copy of it' }),
    autosave: OwnMode.default('preferences'),
    device: z.enum(['auto', 'gpu', 'cpu']).default('auto').meta({ title: 'Simulation Device', description: 'What cloth and hair are simulated on, in this project and its exports',
      descriptions: { auto: 'The GPU where the browser has WebGPU, else the CPU', gpu: 'The GPU (the CPU where there is no WebGPU)', cpu: 'The CPU' } }),
    body: z.string().default('').meta({ ref: 'bodies', description: 'The Body the 3D Viewport draws Characters as until a browser picks another; empty: each Character\'s own' }),
    uid: z.string().default('').meta({ description: 'What the project is, whatever its folder is named: made with it, so its recovery snapshots never reach another project made later under the same name' }) }) });

const SECOND = 1000, MINUTE = 60 * SECOND;
const fail = (message) => { throw new Error(message); };

// open(): the project file from its stores (null: none opened). write(path, block): one datablock written to the project
// files (null: deleted), rejecting when it cannot be. prefs: this device's SaveSettings. area(): the project store's
// recovery area (store.js), null when it has none. revisions(): the project store's revisions (revisions.js), each saved
// change a revision, null when it keeps none. kv ({ recall, update }, kv.js) holds this browser's snapshots from
// before, under key, moved into the area once. copy(project): a new project with these datablocks, its name.
// warn(message): a conflict or a failed write. changed(): the conflicts changed.
// readOnly: the project's own datablocks are never written (an example), Global's still are.
// shared: a library edited with the project (Global), its datablocks' paths prefixed by `${shared.name}:`:
// { name, unsaved() -> Map(path, block), save(path) -> Promise, set(path, block), revert(), listen(edited) }
export function createSaving(doc, { open, write, prefs, area = () => null, revisions = () => null, kv, key, copy, warn = () => {}, changed = () => {}, shared = null, readOnly = false }) {
  // unsaved: datablocks with edits not yet written; snapshots: oldest first, each { name, time, window, files: { path: hash } };
  // pending: the snapshot to offer to pick up again; added: the bytes the last snapshot added; problems: datablocks from
  // the stores that could not be repaired; revised: the last revision a save added, { path, n, bytes, ms }
  const state = reactive({ unsaved: 0, paths: [], writing: false, conflicts: [], snapshots: [], pending: null, restored: null, added: 0, problems: [], revised: null });
  const saved = new Map(), held = new Map(), restoring = new Map(), opening = new Map(), window = uid();
  let loading = false, armed = null, snap = null, snapped = null, current = null, queued = null, work = Promise.resolve(), keeping = Promise.resolve();

  const settings = () => { const own = doc.data.settings?.project?.autosave; return { ...prefs, mode: own && own !== 'preferences' ? own : prefs.autosave }; };
  const recovery = () => { const a = area(); return a && createRecovery(a); };
  // the project's uid (null: one from before projects had one), whose recovery snapshots alone are its
  const identity = () => doc.data.settings?.project?.uid || null;
  const entries = () => Object.entries(doc.stored).flatMap(([c, blocks]) => Object.entries(blocks ?? {}).map(([id, b]) => [pathOf(c, id), b]));
  const storedAt = (path) => { const [c, id] = splitPath(path); return doc.stored[c]?.[id]; };
  const keep = (path, block) => (block ? saved.set(path, block) : saved.delete(path));
  // each datablock that differs from what the project store has (null: deleted)
  const sharedPath = (path) => shared && path.startsWith(`${shared.name}:`) && path.slice(shared.name.length + 1);
  // (a datablock made again with the same content, as a load's repairs make one, is not an edit: it is kept as saved)
  const contents = new WeakMap(), hashed = (b) => (b && typeof b === 'object' ? contents.get(b) ?? contents.set(b, hashOf(b)).get(b) : hashOf(b ?? null));
  const same = (path, block) => { const was = saved.get(path); if (was === block) return true; if (!was || !block || hashed(was) !== hashed(block)) return false; saved.set(path, block); return true; };
  function unsaved() {
    const now = new Map(entries()), changes = new Map();
    for (const [path, block] of now) if (!same(path, block)) changes.set(path, block);
    for (const path of saved.keys()) if (!now.has(path)) changes.set(path, null);
    for (const [path, block] of shared?.unsaved() ?? []) changes.set(`${shared.name}:${path}`, block);
    return changes;
  }
  // (paths: the datablocks with unsaved edits, a new array only when they change)
  // the user's own edits: what a project opened as is its starting point, the whole of it for one with nothing saved
  // yet or an example (its uid, template or load's repairs), and what automatic setup added for any
  const starting = () => !saved.size || readOnly;
  const edits = () => { const all = unsaved(); if (!opening.size) return all; for (const [path, block] of all) if (opening.get(path) === hashed(block)) all.delete(path); return all; };
  const refresh = () => { const now = [...edits().keys()]; state.unsaved = now.length; if (now.join() !== state.paths.join()) state.paths = now; state.conflicts = [...held.keys()]; };
  const guarded = () => state.unsaved > 0 || state.writing;
  const disarm = () => { clearTimeout(armed?.id); armed = null; };

  // a project with nothing saved yet, as it opened with its template: the baseline its edits are counted from
  function baseline() {
    opening.clear(); if (starting()) for (const [path, block] of entries()) opening.set(path, hashed(block));
    refresh(); if (!state.unsaved) { disarm(); clearTimeout(snap); snap = null; }
    changed();
  }
  function schedule(edited) {
    const { mode, pause, interval, recovery: snapshots } = settings();
    if (snapshots && state.unsaved && edited) { clearTimeout(snap); snap = setTimeout(snapshot, pause * SECOND); }
    if (!state.unsaved || mode === 'off' || readOnly) return disarm();
    if (mode === 'immediately') return save();
    if (armed?.mode === mode && !(edited && mode === 'after_pause')) return;
    disarm();
    armed = { mode, id: setTimeout(save, mode === 'after_pause' ? pause * SECOND : interval * MINUTE) };
  }

  // a saved change kept as its datablock's next revision; a type that keeps no history (history: false) has none
  async function revise(path, block) {
    const r = revisions(), from = restoring.get(path), started = performance.now();
    restoring.delete(path);
    if (!r || types.get(splitPath(path)[0])?.history === false) return;
    const out = await r.append(path, block, { time: Date.now(), author: doc.data.settings?.project?.author ?? '', from });
    if (out) state.revised = { path, n: out.revision.n, bytes: out.added, ms: performance.now() - started };
  }
  // every unsaved datablock written but those in conflict (only those of paths, when given); the writes that failed,
  // none when all were written
  async function writeAll(paths) {
    queued = null; disarm();
    const changes = [...unsaved()].filter(([path]) => !held.has(path) && (!readOnly || sharedPath(path)) && (!paths || paths.includes(path)));
    state.writing = true;
    const written = (path, block) => { keep(path, block); return revise(path, block).catch((e) => { warn(`${path} saved, but no revision kept: ${e.message}`); }); };
    // (a shared library's datablock keeps its own revisions as it is written)
    const one = (path, block) => (sharedPath(path) ? shared.save(sharedPath(path)) : write(path, block).then(() => written(path, block)));
    const failed = (await Promise.all(changes.map(([path, block]) => one(path, block).catch((e) => `${path}: ${e.message}`)))).filter(Boolean);
    state.writing = false; refresh();
    if (failed.length) warn(`not saved: ${failed.join('; ')}`);
    else if (!state.unsaved) { clearTimeout(snap); snap = null; snapped = null; current = null; await recovery()?.setState({ saved: Date.now() }).catch((e) => warn(`the save time is not kept: ${e.message}`)); }
    return failed;
  }
  const save = () => (queued ??= (work = work.then(() => writeAll(), () => writeAll())));
  // these datablocks written now, the rest left unsaved; from: the revision each restores, by path
  // (a project with nothing of its own saved yet is written whole: part of it alone would not open)
  const saveOnly = (paths, from = {}) => {
    Object.entries(from).forEach(([path, n]) => restoring.set(path, n));
    const some = [...saved.keys()].some((path) => !sharedPath(path)) ? paths : undefined;
    return (work = work.then(() => writeAll(some), () => writeAll(some)));
  };

  const list = async () => { state.snapshots = ((await recovery()?.snapshots()) ?? []).filter((s) => (s.project ?? null) === identity()).map(markRaw); };
  // the unsaved edits kept, unless nothing changed since the last snapshot; one snapshot is updated in place for timer
  // minutes, then the next starts
  const snapshot = () => (keeping = keeping.then(async () => {
    snap = null;
    const changes = [...edits()], hash = hashOf(changes), r = recovery(), { timer, keep, ceiling } = settings();
    if (!r || !changes.length || hash === snapped) return;
    const time = Date.now();
    if (!current || time - current.started > timer * MINUTE) current = { name: `snapshots/${time}-${window.slice(0, 8)}.json`, started: time };
    try { state.added = await r.take(current.name, { time, window, project: identity() }, changes); snapped = hash; await r.prune({ keep, ceiling, project: identity() }); await list(); } catch (e) { warn(`no recovery snapshot kept: ${e.message}`); }
  }));
  // first run: the project files as they are are the saved state, and this browser's snapshots from before move in
  // (a project with nothing saved and nothing to move keeps no recovery state yet, so opening one writes nothing)
  async function migrate(r) {
    const old = (await kv?.recall(key).catch(() => null)) ?? [];
    if (!saved.size && !old.length) return null;
    const kept = await r.setState({ saved: Date.now() });
    for (const s of old) await r.take(`snapshots/${s.time}-${s.window.slice(0, 8)}.json`, { ...s, project: identity() }, s.changes);
    if (old.length) await kv.update(key, () => undefined);
    return kept;
  }
  async function offer() {
    const r = recovery();
    if (!r) return;
    const kept = (await r.state()) ?? await migrate(r);
    await list();
    const offered = pending(state.snapshots, kept, hashes());
    state.pending = offered && markRaw(offered);
    if (offered && settings().reopen === 'restore') {
      await restore(offered.time); state.restored = offered.time;
      // (what it brought back is that snapshot's already: none taken again until an edit)
      snapped = hashOf([...edits()]);
    }
  }
  // (each datablock open now by its content hash)
  const hashes = () => new Map(entries().map(([path, b]) => [path, hashOf(b)]));
  const snapshotAt = (time) => state.snapshots.find((s) => s.time === time) ?? fail(`no snapshot at ${time}; storage.snapshots lists them`);
  const setAside = async (time) => { state.pending = null; if (!readOnly) await recovery()?.setState({ dismissed: time }); };

  // a snapshot's datablocks applied to the document as unsaved edits, one undoable change; it is no longer offered
  async function restore(time) {
    const blocks = await recovery().blocks(snapshotAt(time), hashes());
    for (const [path, block] of blocks) if (sharedPath(path)) shared.set(sharedPath(path), block); else doc.set(splitPath(path), block ?? undefined);
    doc.commit('wm.recover_auto_save');
    await setAside(time);
    return blocks.length;
  }

  function take(path, block) {
    const [c, id] = splitPath(path);
    loading = true; const problem = doc.receive(c, id, block); loading = false;
    if (problem) state.problems = [...state.problems, problem];
    const ended = held.delete(path);
    keep(path, storedAt(path)); refresh();
    if (ended) changed();
  }

  // (nothing saved while a script runs: it is one step, kept or undone whole when it ends)
  doc.subscribe(() => { if (loading || doc.editing || doc.grouping) return; refresh(); schedule(true); });
  shared?.listen(() => { if (loading) return; refresh(); schedule(true); });

  return {
    state,
    save,
    saveOnly,
    revisions,
    // the project opened again from its stores, as saved: unsaved edits, conflicts and the undo history let go
    async load() {
      const file = await open();
      if (!file) return null;
      loading = true; const problems = doc.load(file); shared?.revert(); loading = false;
      saved.clear(); for (const [path, block] of entries()) if (!doc.migrated.has(path)) saved.set(path, block);
      // (a new project, nothing saved yet, is given its uid)
      if (!saved.size) { doc.set(['settings', 'project'], Settings.schema.parse({ id: 'project', name: 'project', ...doc.data.settings?.project, uid: uid() })); doc.commit('project.new'); }
      baseline();
      held.clear(); disarm(); refresh(); changed();
      snapped = null; current = null; state.restored = null;
      await offer().catch((e) => warn(`recovery snapshots not read: ${e.message}`));
      state.problems = problems;
      return problems;
    },
    baseline,
    // automatic setup (a template's Character, a model's detected Skeleton): what it adds is the project's starting point, not an edit
    async setup(step) {
      const before = new Set(edits().keys());
      try { return await step(); } finally {
        for (const [path, block] of edits()) if (!before.has(path)) opening.set(path, hashed(block));
        refresh(); if (!state.unsaved) { disarm(); clearTimeout(snap); snap = null; }
        changed();
      }
    },
    // a datablock the project store has now (null: deleted), saved elsewhere: taken, unless it has unsaved edits here
    received(path, block) {
      const mine = storedAt(path);
      if (saved.get(path) === mine || hashOf(mine ?? null) === hashOf(block ?? null)) return take(path, block);
      if (!held.has(path)) warn(`${path} was saved elsewhere while it has unsaved edits here: storage.resolve keeps one side`);
      held.set(path, block); refresh(); changed();
    },
    // a conflict ended: 'project' writes the version Aya has open over the store's, 'target' takes the store's
    async resolve(path, side) {
      if (!held.has(path)) fail(`${path} has no conflict with unsaved edits`);
      if (side === 'target') return take(path, held.get(path));
      const mine = storedAt(path) ?? null;
      await write(path, mine); keep(path, mine); held.delete(path); refresh(); changed();
    },
    // the autosave settings changed: their timer set again
    reschedule: () => schedule(false),
    restore,
    // a snapshot's datablocks over the saved project as a new project (copy), not offered again; the new one's name
    async restoreAsCopy(time) {
      const project = structuredClone(doc.stored);
      for (const [path, block] of await recovery().blocks(snapshotAt(time))) { const [c, id] = splitPath(path); if (block) (project[c] ??= {})[id] = block; else delete project[c]?.[id]; }
      const name = await copy(project);
      await setAside(time);
      return name;
    },
    // the offered snapshot set aside: the project stays as saved, the snapshot stays in File > Recover
    dismiss: () => state.pending && setAside(state.pending.time),
    // the next open is the saved files: every snapshot so far set aside, still in File > Recover
    openSavedNext: () => setAside(Date.now()),
    // true while leaving would lose edits, as the browser's leave prompt asks
    guarded,
    // the paths of the datablocks with unsaved edits
    unsavedPaths: () => [...edits().keys()],
    // a datablock as last saved (undefined: never saved)
    savedBlock: (path) => saved.get(path),
    // settles once the snapshot under way is kept
    idle: () => keeping,
    // After Pause writes, and a recovery snapshot keeps, when the window loses focus, hides or closes; leaving with
    // unsaved edits asks first
    listen(win, page) {
      const flush = () => {
        if (state.unsaved && settings().recovery) snapshot();
        if (state.unsaved && settings().mode === 'after_pause' && !readOnly) save();
      };
      win.addEventListener('blur', flush);
      win.addEventListener('pagehide', flush);
      page.addEventListener('visibilitychange', () => { if (page.visibilityState === 'hidden') flush(); });
      win.addEventListener('beforeunload', (e) => {
        flush();
        if (guarded()) e.preventDefault();
      });
    },
  };
}
