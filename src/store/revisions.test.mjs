// node src/store/revisions.test.mjs: revisions kept through the store contract (each save a revision, content stored once),
// links that follow or lock a revision, lockfiles resolved back, and cycles in what datablocks use.
import assert from 'node:assert/strict';
import { z } from 'zod';
import { hashOf, projectOf } from './store.js';
import { localStore } from './local-store.js';
import { createSync } from './sync.js';
import { createSaving, SaveSettings } from './saving.js';
import { createRevisions, libraryRevisions, revisionAt, loadLinks, mergeLogs, syncRevisions } from './revisions.js';
import { lockOf, resolveThrough } from './locks.js';
import { MemoryDirectory } from './memory-fs.mjs';
import { createDoc, defineType } from '../core/doc.js';
import { call } from '../core/commands.js';
import { applyChanges, changesOf, conflictsAt, defineLibrary, libraries, linkRevisions } from '../core/library.js';
import { cycleThrough, cyclesIn, defineUses, usable, usesOf } from '../core/cycles.js';
import { ref } from '../core/refs.js';
import '../core/builtins.js';

defineType({ name: 'Rig', collection: 'rigs', describe: 'A test datablock', schema: z.object({ reach: z.number().default(1), parts: z.array(z.object({ name: z.string(), w: z.number() })).default([]) }) });
defineType({ name: 'Recipe', collection: 'recipes', describe: 'A test datablock that uses others', schema: z.object({ uses: z.array(ref('recipes', 'One it uses')).default([]) }) });
defineType({ name: 'Log', collection: 'logs', describe: 'A test datablock with no history', schema: z.object({ text: z.string().default('') }), history: false });
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done)); };

// ---- a revision log in a store's revisions area
const dir = new MemoryDirectory('project'), store = localStore(dir), revisions = createRevisions(store.revisions);
const r1 = await revisions.append('rigs/arm', { reach: 1 }, { time: 1, author: 'ann' });
assert.deepEqual(r1.revision, { n: 1, time: 1, author: 'ann', hash: hashOf({ reach: 1 }) });
assert.equal(await revisions.append('rigs/arm', { reach: 1 }, { time: 2 }), null, 'the same content adds no revision');
const r2 = await revisions.append('rigs/arm', { reach: 2 }, { time: 3, author: 'ann' });
const r3 = await revisions.append('rigs/arm', { reach: 1 }, { time: 4, author: 'bo', from: 1 });
assert.equal(r3.added, 0, 'content kept before costs nothing again');
assert.equal(r3.revision.from, 1, 'a restore names the revision it restores');
assert.deepEqual((await revisions.at('rigs/arm', 2)).block, { reach: 2 });
assert.deepEqual((await revisions.at('rigs/arm')).revision.n, 3, 'no version: the latest');
await revisions.tag('rigs/arm', 'v1', 2);
assert.equal(revisionAt(await revisions.log('rigs/arm'), 'v1').n, 2, 'a tag names one revision');
await revisions.tag('rigs/arm', 'v1', null);
assert.equal(revisionAt(await revisions.log('rigs/arm'), 'v1'), undefined, 'and lets it go');
assert.equal((await revisions.append('rigs/gone', null, { time: 5 })), null, 'a datablock never saved has no deletion');
assert.equal((await projectOf(await store.scan())).rigs, undefined, 'the project scans no revision as a datablock');
assert.ok(r2.added > 0 && r2.added < 200, `a small revision's blob is ${r2.added} bytes`);
console.log(`a revision of a small datablock adds ${r2.added} bytes of blob and a log entry`);

// ---- each save a revision, with the project's author; a kind with history off keeps none
{
  const dir = new MemoryDirectory('saved'), store = localStore(dir), doc = createDoc(), sync = createSync(store, {});
  await store.write('rigs/leg', { reach: 1 }); await store.write('settings/project', { author: 'cy' }); await store.write('logs/l', { text: 'a' });
  defineType({ name: 'Settings', collection: 'settings', describe: 'its author', schema: z.object({ author: z.string().default('') }) });
  const history = createRevisions(store.revisions);
  const saving = createSaving(doc, { open: async () => projectOf(await sync.load()), write: (p, b) => sync.save(p, b), prefs: SaveSettings.parse({}), revisions: () => history });
  await saving.load();
  const edit = (path, value) => call({ doc, selection: [] }, 'data.set', { path, value });
  edit('rigs["leg"].reach', 2); edit('logs["l"].text', 'b');
  const started = performance.now(); await saving.save(); const ms = performance.now() - started;
  const log = await history.log('rigs/leg');
  assert.equal(log.revisions.length, 1, 'a save adds a revision');
  assert.equal(log.revisions[0].author, 'cy', 'by the project\'s author');
  assert.equal((await history.log('logs/l')).revisions.length, 0, 'history: false keeps none');
  assert.equal(saving.state.revised.n, 1);
  console.log(`a save of 2 datablocks with its revision took ${ms.toFixed(1)} ms (revision ${saving.state.revised.ms.toFixed(1)} ms, ${saving.state.revised.bytes} bytes)`);
  edit('rigs["leg"].reach', 3); await saving.saveOnly(['rigs/leg'], { 'rigs/leg': 1 });
  assert.equal((await history.log('rigs/leg')).revisions.at(-1).from, 1, 'saveOnly keeps what a restore restores');
}

// ---- links follow or lock a revision of a library that keeps them
const shelfArea = new MemoryDirectory('shelf'), shelf = createRevisions(localStore(shelfArea).revisions);
let latest = { reach: 1, parts: [{ name: 'hand', w: 1 }, { name: 'wrist', w: 1 }] };
await shelf.append('rigs/arm', latest, { time: 1, author: 'friend' });
const library = { name: 'shelf', label: 'Shelf', author: 'friend', block: (c, id) => (c === 'rigs' && id === 'arm' ? latest : undefined), ids: () => ['arm'] };
library.revisions = libraryRevisions(shelf, () => defineLibrary(library));
defineLibrary(library);
latest = { reach: 2, parts: [{ name: 'hand', w: 1 }] };
await shelf.append('rigs/arm', latest, { time: 2, author: 'friend' });
defineLibrary(library);
const doc = createDoc(), stored = { rigs: { locked: { link: { library: 'shelf', id: 'arm', version: 1 }, override: { 'parts["wrist"].w': 0.5 } }, follows: { link: { library: 'shelf', id: 'arm' } } } };
await loadLinks(stored);
doc.load(stored);
assert.equal(doc.data.rigs.locked.reach, 1, 'a locked link reads its revision');
assert.equal(doc.data.rigs.locked.parts[1].w, 0.5, 'its overrides on top');
assert.equal(doc.data.rigs.follows.reach, 2, 'a following link reads the latest');
await settle();
assert.deepEqual(linkRevisions('rigs', stored.rigs.locked.link).newer, true, 'a locked link reports a newer revision');
assert.equal(linkRevisions('rigs', stored.rigs.follows.link).newer, false);
// (a locked link's newer revision is offered as any link's upstream change: the lock is its base)
const offer = call({ doc, selection: [] }, 'data.upstream', { path: 'rigs["locked"]' });
assert.deepEqual([offer.changes.map((c) => c.path).includes('reach'), offer.conflicts.map((c) => c.kind)], [true, ['gone']], 'offered, its override on an item the library removed a conflict');
// (the update as data.link_update makes it: the lock moved, the override kept and reported)
doc.set(['rigs', 'locked'], { id: 'locked', link: { library: 'shelf', id: 'arm', version: 2 }, override: stored.rigs.locked.override }); doc.commit('update');
await loadLinks(doc.stored); await settle();
assert.equal(doc.data.rigs.locked.reach, 2, 'moving the lock reads the newer revision');
assert.deepEqual(doc.stored.rigs.locked.override, { 'parts["wrist"].w': 0.5 }, 'overrides stay with the instance');
assert.equal(Object.keys((await import('../core/library.js')).unusedAt(doc.data, ['rigs', 'locked'])).length, 1, 'one that no longer applies is kept unused, a conflict');
doc.undo(); assert.equal(doc.data.rigs.locked.reach, 1, 'in one undoable step');
assert.deepEqual(changesOf({ reach: 1 }, { reach: 2 }), [{ path: 'reach', before: 1, after: 2 }]);
assert.equal(conflictsAt(doc.data, ['rigs', 'follows']).length, 0);

// ---- a lockfile: what a process resolved, resolved back after its library moved on
const { lock, values } = lockOf(doc.stored);
assert.deepEqual(Object.keys(lock), ['shelf:rigs/arm'], 'each linked datablock once');
assert.equal(lock['shelf:rigs/arm'].version, 1, 'with the revision it read');
const kept = new Map([...values].map(([h, v]) => [h, structuredClone(v)]));
latest = { reach: 9, parts: [] }; library.revisions = null; defineLibrary({ ...library, revisions: undefined });
const missing = await resolveThrough(lock, async (h) => kept.get(h) ?? null);
assert.deepEqual(missing, []);
assert.equal(libraries.get('shelf').block('rigs', 'arm').reach, 1, 'resolving through the lock reads what it locked');

// ---- cycles in what datablocks use
const data = { recipes: { a: { id: 'a', name: 'a', uses: ['b'] }, b: { id: 'b', name: 'b', uses: ['c'] }, c: { id: 'c', name: 'c', uses: ['a'] }, d: { id: 'd', name: 'd', uses: ['a'] } } };
assert.deepEqual(usesOf(data, 'recipes/a'), ['recipes/b']);
assert.deepEqual(cycleThrough('recipes/a', (p) => usesOf(data, p)), ['recipes/a', 'recipes/b', 'recipes/c', 'recipes/a'], 'a cycle with its path');
assert.equal(cycleThrough('recipes/d', (p) => usesOf(data, p)), null, 'using a cycle is not one');
assert.equal(cyclesIn(data).length, 1, 'each cycle found once');
assert.equal(usable(data, 'recipes/d', 'recipes/a'), true);
assert.equal(usable(data, 'recipes/c', 'recipes/a'), false, 'a use that closes a cycle plays its defaults');
defineUses('rigs', (b) => (b.reach > 5 ? [['recipes', 'a']] : []));
assert.deepEqual(usesOf({ ...data, rigs: { r: { reach: 9 } } }, 'rigs/r'), ['recipes/a'], 'a kind adds what else it uses');

// ---- a tag as an edit outside the document, undone and redone with the rest
{
  const d = createDoc(), tags = [];
  const set = (n) => revisions.tag('rigs/arm', 'shipped', n).then(() => tags.push(n));
  d.setOutside(null, 2, set); d.commit('tag'); await settle();
  assert.equal(revisionAt(await revisions.log('rigs/arm'), 'shipped').n, 2);
  d.undo(); await settle();
  assert.equal(revisionAt(await revisions.log('rigs/arm'), 'shipped'), undefined, 'undo lets the tag go');
  d.redo(); await settle();
  assert.equal(revisionAt(await revisions.log('rigs/arm'), 'shipped').n, 2, 'redo names it again');
}

// ---- suggestions merged whole or change by change, a change made here too kept out
{
  const base = { reach: 1, parts: [{ name: 'hand', w: 1 }, { name: 'wrist', w: 1 }] }, fork = { reach: 2, parts: [{ name: 'hand', w: 0.5 }, { name: 'thumb', w: 1 }] };
  const changes = changesOf(base, fork), report = [];
  assert.deepEqual(changes.map((c) => c.path).sort(), ['parts', 'parts["hand"].w', 'reach']);
  assert.deepEqual(applyChanges(base, changes, (c) => report.push(c)), fork, 'all of them make the fork');
  const here = { ...base, reach: 3 }, out = applyChanges(here, changes.filter((c) => c.path === 'reach' || c.path === 'parts["hand"].w'), (c) => report.push(c));
  assert.equal(out.reach, 3, 'a value changed here too is kept');
  assert.equal(out.parts[0].w, 0.5, 'the rest applies');
  assert.match(report[0], /reach changed here too/);
  const area = createRevisions(localStore(new MemoryDirectory('s')).revisions);
  await area.suggest('rigs/arm', 'one', () => ({ id: 'one', time: 1, changes, merged: [] }));
  await area.suggest('rigs/arm', 'one', (was) => ({ ...was, merged: ['reach'] }));
  assert.deepEqual((await area.suggestions('rigs/arm'))[0].merged, ['reach'], 'what was merged is kept with it');
}

// ---- revisions copied between sync targets, logs merged by revision
{
  const a = localStore(new MemoryDirectory('a')), b = localStore(new MemoryDirectory('b')), ra = createRevisions(a.revisions), rb = createRevisions(b.revisions);
  await ra.append('rigs/x', { reach: 1 }, { time: 1 }); await ra.append('rigs/x', { reach: 2 }, { time: 3 });
  await rb.append('rigs/x', { reach: 1 }, { time: 1 }); await rb.append('rigs/x', { reach: 5 }, { time: 2 });
  await ra.tag('rigs/x', 'mine', 2);
  await rb.append('rigs/y', { reach: 7 }, { time: 4 });
  await syncRevisions(a.revisions, b.revisions);
  const la = await ra.log('rigs/x'), lb = await rb.log('rigs/x');
  assert.deepEqual(la, lb, 'both sides keep one log');
  assert.deepEqual(la.revisions.map((r) => [r.n, r.time]), [[1, 1], [2, 2], [3, 3]], 'every revision once, in time order');
  assert.equal(revisionAt(la, 'mine').time, 3, 'a tag follows its revision');
  assert.deepEqual((await ra.at('rigs/y')).block, { reach: 7 }, 'a log and its blobs copied where they were missing');
  assert.equal(await syncRevisions(a.revisions, b.revisions), 0, 'alike, nothing is written');
  assert.deepEqual(mergeLogs(la, { revisions: [], tags: {} }), la, 'a log one side only added to keeps its numbers');
  // (the sync engine carries them with the datablocks)
  const p = localStore(new MemoryDirectory('p')), t = localStore(new MemoryDirectory('t')), engine = createSync(p, {});
  await engine.load(); await engine.save('rigs/z', { reach: 1 }); await createRevisions(p.revisions).append('rigs/z', { reach: 1 }, { time: 9 });
  await engine.add('t', t); await engine.sync();
  assert.equal((await createRevisions(t.revisions).log('rigs/z')).revisions.length, 1, 'a sync target gets the revisions');
  engine.stop();
}

console.log('revisions: all passed');
