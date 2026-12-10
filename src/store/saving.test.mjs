// node src/store/saving.test.mjs: the save layer on fake timers: each Auto Save mode's write timing, Save with Auto
// Save off, Revert, the leave prompt's state, recovery snapshots (content-addressed, deduplicated, pruned, offered again
// on open only when newer than the last save), sync targets following saves only, and a change saved elsewhere against
// unsaved edits (a conflict, never overwritten).
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { z } from 'zod';
import { createDoc, defineType } from '../core/doc.js';
import { call } from '../core/commands.js';
import '../core/builtins.js';
import { hashOf, projectOf } from './store.js';
import { localStore } from './local-store.js';
import { createSync } from './sync.js';
import { MemoryDirectory, writeOutside } from './memory-fs.mjs';
import { SaveSettings, createSaving } from './saving.js';
import { createRecovery, pending } from './recovery.js';

mock.timers.enable({ apis: ['setTimeout', 'Date'] });
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done)); };
// (a snapshot compresses off the fake clock, so a tick waits for the one under way)
let active = null;
const tick = async (ms) => { mock.timers.tick(ms); await settle(); await active?.saving.idle(); await settle(); };
const SECOND = 1000, MINUTE = 60 * SECOND;

defineType({ name: 'Note', collection: 'notes', describe: 'A test datablock', schema: z.object({ text: z.string().default('') }) });
const memoryKv = () => { const kept = new Map(); return { recall: async (k) => kept.get(k), update: async (k, change) => { kept.set(k, change(kept.get(k))); } }; };
const read = async (store) => projectOf(await store.scan());

// a project of one note in browser storage, opened through the save layer in a mode
async function open(mode, { dir = new MemoryDirectory('project'), kv = memoryKv(), copied = [], reopen = 'ask', shared = null } = {}) {
  const store = localStore(dir);
  if (!(await store.scan()).size) await store.write('notes/a', { text: 'a' });
  const doc = createDoc(), warned = [], writes = [];
  const sync = createSync(store, { received: (path, block) => saving.received(path, block) });
  const prefs = { ...SaveSettings.parse({}), autosave: mode, reopen };
  const saving = createSaving(doc, { open: async () => projectOf(await sync.load()), write: (path, block) => { writes.push(path); return sync.save(path, block); },
    prefs, area: () => store.recovery, kv, key: 'recovery:test', copy: async (project) => { copied.push(project); return 'copy'; }, warn: (m) => warned.push(m), shared });
  await saving.load();
  active = { saving };
  const edit = (text, id = 'a') => call({ doc, selection: [] }, 'data.set', { path: `notes["${id}"].text`, value: text });
  const stored = async () => (await read(store)).notes.a.text;
  return { doc, saving, store, dir, sync, prefs, kv, warned, writes, edit, stored };
}

// ---- each mode's write timing
let p = await open('immediately');
p.edit('b'); await settle();
assert.equal(await p.stored(), 'b', 'Immediately writes each edit as it is made');
assert.equal(p.saving.state.unsaved, 0);

p = await open('after_pause');
assert.equal(p.saving.state.unsaved, 0, 'a project as loaded is saved');
p.edit('b'); await tick(1 * SECOND);
assert.equal(p.saving.state.unsaved, 1, 'an edit is unsaved until it is written');
p.edit('c'); await tick(2 * SECOND - 1);
assert.equal(await p.stored(), 'a', 'After Pause waits while edits go on');
await tick(1);
assert.equal(await p.stored(), 'c', 'and writes them once they stop for the pause');
assert.equal(p.saving.state.unsaved, 0);
assert.deepEqual(p.writes, ['notes/a'], 'in one write');
const win = new EventTarget(), page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
p.saving.listen(win, page);
p.edit('d'); await settle(); win.dispatchEvent(new Event('blur')); await settle();
assert.equal(await p.stored(), 'd', 'and at once when the window loses focus');
p.edit('e'); await settle(); page.visibilityState = 'hidden'; page.dispatchEvent(new Event('visibilitychange')); await settle();
assert.equal(await p.stored(), 'e', 'or hides');

p = await open('periodically');
p.edit('b'); await tick(1 * MINUTE);
p.edit('c'); await tick(4 * MINUTE - 1);
assert.equal(await p.stored(), 'a', 'Periodically waits its interval from the first unsaved edit');
await tick(1);
assert.equal(await p.stored(), 'c', 'and writes every unsaved edit then, however edits go on');

// ---- Off, and Save
p = await open('off');
p.edit('b'); await tick(30 * MINUTE);
assert.equal(await p.stored(), 'a', 'Off writes nothing by itself');
assert.equal(p.saving.state.unsaved, 1);
assert.deepEqual(await p.saving.save(), [], 'Save writes whatever the mode');
assert.equal(await p.stored(), 'b');
assert.equal(p.saving.state.unsaved, 0);
p.prefs.autosave = 'immediately'; p.edit('c'); await settle();
assert.equal(await p.stored(), 'c', 'a mode set again applies at once');
p.prefs.autosave = 'off'; p.edit('d'); await settle();
p.prefs.autosave = 'after_pause'; p.saving.reschedule(); await tick(2 * SECOND);
assert.equal(await p.stored(), 'd', 'unsaved edits are written by the mode switched to');
p.prefs.autosave = 'off';
p.edit('e'); await settle();
p.doc.undo(); await settle();
assert.equal(p.saving.state.unsaved, 0, 'undoing back to what is saved leaves nothing unsaved');

// a project's own mode wins over the device's
p = await open('immediately');
call({ doc: p.doc, selection: [] }, 'data.new', { collection: 'settings', id: 'project', values: { autosave: 'off' } }); await settle();
p.edit('b'); await tick(10 * MINUTE);
assert.equal(await p.stored(), 'a', 'a project kept Off is not written by the device\'s Immediately');

// ---- Revert
p = await open('off');
p.edit('b'); p.edit('c');
await p.saving.load();
assert.equal(p.doc.get(['notes', 'a', 'text']), 'a', 'Revert loads the project as it is saved');
assert.equal(p.saving.state.unsaved, 0, 'its unsaved edits gone');
assert.deepEqual(p.doc.history, [], 'with the undo history');
assert.equal(await p.stored(), 'a');

// ---- the leave prompt
p = await open('off');
const leaving = new EventTarget(), leave = () => { const e = new Event('beforeunload', { cancelable: true }); leaving.dispatchEvent(e); return e.defaultPrevented; };
p.saving.listen(leaving, new EventTarget());
assert.equal(leave(), false, 'leaving with nothing unsaved asks nothing');
p.edit('b'); await settle();
assert.equal(p.saving.guarded(), true);
assert.equal(leave(), true, 'leaving with unsaved edits asks first');
await p.saving.save();
assert.equal(p.saving.guarded(), false);
assert.equal(leave(), false, 'and no longer once they are saved');
p.prefs.autosave = 'after_pause'; p.edit('c'); await settle();
assert.equal(leave(), true, 'After Pause writes on leaving, and asks while the write is under way');
await settle();
assert.equal(await p.stored(), 'c');
assert.equal(leave(), false);

// ---- Auto Save is off by default, and a device's mode from before (after_pause) is let go
assert.equal(SaveSettings.parse({ mode: 'after_pause' }).autosave, 'off');
assert.equal(SaveSettings.parse({}).recovery, true, 'Recovery Snapshots are on');

// ---- recovery snapshots: in the project store's .recovery folder, never over the project files
const kv = memoryKv(), dir = new MemoryDirectory('project'), recoveryFiles = async () => (await localStore(dir).recovery.list()).map((f) => f.name);
await kv.update('recovery:test', () => [{ time: 5, window: 'oldwindow', changes: [['notes/a', { id: 'a', name: 'a', text: 'from before' }]] }]);
p = await open('off', { dir, kv });
assert.deepEqual(p.saving.state.snapshots.map((s) => s.time), [5], "first run: this browser's snapshots from before move in");
assert.equal(await kv.recall('recovery:test'), undefined);
assert.equal(p.saving.state.pending, null, 'and the project files as they are are the saved state, so nothing is offered');
assert.equal((await read(p.store)).notes.a.text, 'a', 'the project scans no recovery file as a datablock');
p.edit('b'); await tick(2 * SECOND - 1);
assert.equal(p.saving.state.snapshots.length, 1, 'no snapshot while edits go on');
await tick(1);
assert.equal(p.saving.state.snapshots.length, 2, 'one once they stop for the pause');
assert.deepEqual(p.saving.state.snapshots[1].files, { 'notes/a': hashOf(p.doc.stored.notes.a) }, 'a manifest of what differs from the saved project, by hash');
assert.equal(await p.stored(), 'a', 'the project files stay as saved');
console.log(`a snapshot after a small edit adds ${p.saving.state.added} bytes`);
assert.ok(p.saving.state.added < 400, 'a small edit adds a few hundred bytes at most');
const files = await recoveryFiles();
await tick(MINUTE);
assert.deepEqual(await recoveryFiles(), files, 'nothing is written while nothing changed');
p.edit('c'); await tick(2 * SECOND);
assert.equal(p.saving.state.snapshots.length, 2, 'a snapshot is updated in place for its timer minutes');
await tick(5 * MINUTE); p.edit('d'); await tick(2 * SECOND); p.edit('c'); await tick(2 * SECOND);
assert.equal(p.saving.state.snapshots.length, 3, 'then the next one starts');
console.log(`a snapshot of a datablock kept before adds ${p.saving.state.added} bytes`); assert.ok(p.saving.state.added < 200, 'a datablock kept before costs only the manifest');
p.prefs.keep = 3;
for (const text of ['e', 'f', 'g', 'h']) { p.edit(text); await tick(2 * SECOND); await tick(6 * MINUTE); }
assert.equal(p.saving.state.snapshots.length, 3, 'the last Keep snapshots stay');
const named = new Set(p.saving.state.snapshots.flatMap((s) => Object.values(s.files)).map((h) => `blobs/${h}.gz`));
assert.deepEqual((await recoveryFiles()).filter((f) => f.startsWith('blobs/')).sort(), [...named].sort(), 'blobs no snapshot names go with them');
p.prefs.ceiling = 0.0001; p.edit('i'); await tick(2 * SECOND);
assert.equal(p.saving.state.snapshots.length, 1, 'past the storage ceiling, the oldest go, the newest always stays');
p.prefs.keep = 20; p.prefs.ceiling = 200;
const lastTime = p.saving.state.snapshots.at(-1).time;

// (the window closes unsaved; the project opens again: the newer work is offered)
let q = await open('off', { dir, kv });
assert.equal(q.doc.get(['notes', 'a', 'text']), 'a', 'the next session opens what was saved');
assert.equal(q.saving.state.pending?.time, lastTime, 'and offers the newest snapshot');
assert.equal(await q.saving.restore(lastTime), 1); await settle();
assert.equal(q.doc.get(['notes', 'a', 'text']), 'i', 'Restore brings the edits back');
assert.deepEqual([q.saving.state.unsaved, q.saving.state.pending], [1, null], 'unsaved, and no longer offered');
q.doc.undo(); await settle();
assert.equal(q.doc.get(['notes', 'a', 'text']), 'a', 'as one undoable change');
q = await open('off', { dir, kv });
assert.equal(q.saving.state.pending, null, 'a restored snapshot is not offered again');

q.edit('j'); await tick(2 * SECOND);
const copied = [];
q = await open('off', { dir, kv, copied });
assert.equal(await q.saving.restoreAsCopy(q.saving.state.pending.time), 'copy');
assert.equal(copied[0].notes.a.text, 'j', 'Keep Both restores it as a new project');
assert.deepEqual([q.doc.get(['notes', 'a', 'text']), q.saving.state.pending], ['a', null], 'this one stays as saved');

q.edit('k'); await tick(2 * SECOND);
q = await open('off', { dir, kv });
const setAside = q.saving.state.pending.time;
await q.saving.dismiss();
q = await open('off', { dir, kv });
assert.equal(q.saving.state.pending, null, 'Last Manual Save sets it aside');
assert.ok(q.saving.state.snapshots.some((s) => s.time === setAside), 'it stays in File > Recover');

q.edit('l'); await tick(2 * SECOND); await q.saving.save();
q = await open('off', { dir, kv });
assert.equal(q.saving.state.pending, null, 'a snapshot older than the last save is not offered');
assert.equal(q.doc.get(['notes', 'a', 'text']), 'l');

// (by default the newer work opens at once, unsaved, and Save writes it to the project files)
assert.equal(SaveSettings.parse({}).reopen, 'restore', 'reopening restores by default');
q.edit('m'); await tick(2 * SECOND);
q = await open('off', { dir, kv, reopen: 'restore' });
assert.deepEqual([q.doc.get(['notes', 'a', 'text']), q.saving.state.unsaved, q.saving.state.pending], ['m', 1, null], 'the newer work is back, unsaved, with nothing to ask');
assert.ok(q.saving.state.restored, 'and it says so');
await q.saving.save();
assert.deepEqual([await q.stored(), q.saving.state.unsaved], ['m', 0], 'Save writes it to the project files, never to a snapshot');

// (a reset to factory defaults opens the saved files next, the unsaved work kept as snapshots)
q.edit('n'); await tick(2 * SECOND);
await q.saving.openSavedNext();
q = await open('off', { dir, kv, reopen: 'restore' });
assert.deepEqual([q.doc.get(['notes', 'a', 'text']), q.saving.state.restored, q.saving.state.pending], ['m', null, null], 'after a reset the project opens as last saved');
assert.ok(q.saving.state.snapshots.length, 'the unsaved work stays in File > Recover');

// (the offer's rule: the newest snapshot newer than the last save or set-aside whose datablocks still differ)
const snap = (time, text) => ({ time, files: { 'notes/a': hashOf({ text }) } }), loaded = new Map([['notes/a', hashOf({ text: 'saved' })]]);
assert.equal(pending([snap(1, 'x'), snap(3, 'y')], { saved: 2 }, loaded)?.time, 3);
assert.equal(pending([snap(1, 'x')], { saved: 2 }, loaded), null, 'older than the save');
assert.equal(pending([snap(3, 'saved')], { saved: 2 }, loaded), null, 'the same as the files');
assert.equal(pending([snap(3, 'x')], { saved: 2, dismissed: 3 }, loaded), null, 'set aside');
assert.equal(pending([{ time: 3, files: { 'notes/b': null } }], { saved: 2 }, loaded), null, 'a deletion of what is gone already');
assert.equal(pending([{ time: 3, files: { 'notes/a': null } }], { saved: 2 }, loaded)?.time, 3, 'a deletion of what is there');
assert.equal(typeof createRecovery, 'function');

// ---- sync targets follow the project store's saves
p = await open('off');
const folder = new MemoryDirectory('folder'), target = localStore(folder);
await p.sync.add('folder', target);
p.edit('b'); await tick(5 * SECOND); await p.sync.sync(); await settle();
assert.equal((await read(target)).notes.a.text, 'a', 'an unsaved edit does not reach a sync target');
await p.saving.save(); await tick(SECOND); await p.sync.sync(); await settle();
assert.equal((await read(target)).notes.a.text, 'b', 'a saved one does');

// ---- a change saved elsewhere against unsaved edits
p = await open('off');
await p.store.write('notes/z', { text: 'z' });
p.edit('mine'); await settle();
await writeOutside(p.dir, 'notes/a', JSON.stringify({ text: 'theirs' }));
await writeOutside(p.dir, 'notes/other', JSON.stringify({ text: 'other' }));
await p.sync.sync(); await settle();
assert.equal(p.doc.get(['notes', 'a', 'text']), 'mine', 'a change saved elsewhere does not overwrite unsaved edits');
assert.equal(p.doc.get(['notes', 'other', 'text']), 'other', 'one to a datablock without unsaved edits arrives at once');
assert.deepEqual(p.saving.state.conflicts, ['notes/a'], 'it is a conflict');
assert.equal(p.warned.length, 1, 'reported');
await p.sync.sync(); await settle();
assert.equal(p.warned.length, 1, 'once');
assert.deepEqual(await p.saving.save(), []);
assert.equal(await p.stored(), 'theirs', 'Save writes no side of a conflict');
assert.equal(p.saving.state.unsaved, 1, 'which stays unsaved');
await p.saving.resolve('notes/a', 'project');
assert.equal(await p.stored(), 'mine', 'keeping the project\'s version writes the edits');
assert.deepEqual([p.saving.state.conflicts, p.saving.state.unsaved], [[], 0]);
p.edit('mine again'); await settle();
await writeOutside(p.dir, 'notes/a', JSON.stringify({ text: 'theirs again' }));
await p.sync.sync(); await settle();
await p.saving.resolve('notes/a', 'target');
assert.equal(p.doc.get(['notes', 'a', 'text']), 'theirs again', 'keeping the store\'s version takes it');
assert.deepEqual([p.saving.state.conflicts, p.saving.state.unsaved], [[], 0]);

// ---- a shared library's edits (Global) are the project's unsaved edits: Save writes them, a snapshot keeps them, a
// restore brings them back, Revert lets them go
{
  let saved = new Map([['clips/x', { v: 1 }]]), now = new Map(saved), edited = () => {};
  const sent = [], shared = { name: 'global', listen: (fn) => { edited = fn; }, unsaved: () => new Map([...now].filter(([k, b]) => saved.get(k) !== b)),
    save: async (path) => { sent.push(path); saved.set(path, now.get(path)); }, set: (path, block) => { now.set(path, block); edited(); }, revert: () => { now = new Map(saved); } };
  const g = await open('off', { shared });
  now.set('clips/x', { v: 2 }); edited(); await settle();
  assert.equal(g.saving.state.unsaved, 1, 'a Global edit is unsaved');
  await tick(10 * SECOND);
  const snap = g.saving.state.snapshots.at(-1); assert.ok(snap && Object.keys(snap.files).includes('global:clips/x'), 'a snapshot keeps it');
  assert.deepEqual(sent, [], 'not written before Save');
  await g.saving.save();
  assert.deepEqual([sent, g.saving.state.unsaved], [['clips/x'], 0], 'Save writes it');
  now.set('clips/x', { v: 3 }); edited(); await settle();
  await g.saving.load();
  assert.deepEqual([now.get('clips/x'), g.saving.state.unsaved], [{ v: 2 }, 0], 'Revert lets it go');
  await g.saving.restore(snap.time);
  assert.deepEqual(now.get('clips/x'), { v: 2 }, 'a restore sets it again');
}

mock.timers.reset();
console.log('saving: ok');
