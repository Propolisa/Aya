// Where this project is kept, as this browser remembers it (IndexedDB, by project): its stores in order, the first that
// opens holding the project and the rest syncing with it both ways (sync.js). By default the backend's (backend.js): the
// dev server, or this browser's storage (OPFS) for a static Aya; browser storage for the session when the dev server
// does not answer; a folder the browser no longer allows waits for storage.allow. A project named in the URL that this
// browser keeps no stores for and the backend does not hold opens nothing, and says where it looked (storage.missing).
import { reactive } from 'vue';
import { pathOf, projectOf } from './store.js';
import { localStore } from './local-store.js';
import { backend, holds } from './backend.js';
import { ayaFolder } from './aya-folder.js';
import { localBackend } from './local-backend.js';
import { ownSettings } from './copies.js';
import { createSync } from './sync.js';
import { createRevisions } from './revisions.js';
import { recall, update } from './kv.js';
import { uid } from '../core/uid.js';
import { PROJECT, PROJECT_KEY } from '../core/global.js';

export { PROJECT };
const KEY = `stores:${PROJECT ?? ''}`, WINDOW = uid(), POLL = 2000;
const SERVER = { id: 'server', kind: 'server', label: 'Dev Server' }, BROWSER = { id: 'browser', kind: 'browser', label: 'Browser Storage' };

// each store as the status bar and Preferences > Storage show it: { id, kind, label, role: 'project'|'sync',
// state: 'synced'|'syncing'|'conflicts'|'permission'|'offline'|'error', error, synced, conflicts, problems }
export const storage = reactive({ stores: [], missing: '' });
let records = [], closed = new Map(), engine = null, primaryId = null, primary = null, hooks = {}, timer = null;
const recordOf = (id) => records.find((r) => r.id === id) ?? (() => { throw new Error(`no store ${id}; storage.status lists them`); })();
const labelOf = (id) => (id === primaryId ? 'the project' : recordOf(id).label);

const failed = (state, message) => Object.assign(new Error(message), { state });
async function storeOf(record) {
  if (record.kind === 'browser') {
    navigator.storage.persist?.().catch(() => {});
    const home = backend();
    return (home.kind === 'local' ? home : localBackend()).store(PROJECT);
  }
  if (record.kind === 'folder') {
    if (await record.handle.queryPermission({ mode: 'readwrite' }) !== 'granted') throw failed('permission', `the browser asks again for ${record.label}: storage.allow`);
    return localStore(record.handle);
  }
  const home = backend();
  if (home.kind !== 'devServer') throw failed('offline', 'this Aya runs without a dev server');
  const store = await home.store(PROJECT, { window: WINDOW });
  await store.scan().catch(() => { throw failed('offline', 'the dev server does not answer'); });
  return store;
}

const stateOf = (record, t, conflicts) => {
  const shut = closed.get(record.id);
  if (shut) return { state: shut.state ?? 'error', error: shut.message };
  const error = t ? t.error : engine?.status().error;
  return { state: error ? 'error' : t?.syncing ? 'syncing' : conflicts.length ? 'conflicts' : 'synced', error };
};
// the stores' state shown again; the project store's conflicts are its changes to datablocks with unsaved edits
export function publish() {
  const targets = new Map(engine?.status().targets.map((t) => [t.id, t]));
  storage.stores = records.map((r) => {
    const t = targets.get(r.id), conflicts = r.id === primaryId ? [...hooks.held?.() ?? []] : t?.conflicts ?? [];
    return { id: r.id, kind: r.kind, label: r.label, role: r.id === primaryId ? 'project' : 'sync', ...stateOf(r, t, conflicts), synced: t?.synced ?? null, conflicts, problems: t?.problems ?? [] };
  });
}
// the stores this browser keeps for the project, changed in one transaction since other windows change them too
let kept = Promise.resolve();
const keep = (change) => (kept = update(KEY, (list) => change(list ?? records.filter((r) => !r.fallback))).catch(() => {}));
const withBases = (list) => list.map((r) => (engine?.has(r.id) ? { ...r, base: engine.base(r.id) } : r));
function changed(moved) {
  if (moved && engine) { records = withBases(records); keep(withBases); }
  publish();
}
// one window's pass at a time in this browser, each from the bases the last one kept
const LOCK = `aya-sync:${KEY}`;
const locked = (step) => (navigator.locks ? navigator.locks.request(LOCK, step) : step());
const rebased = async (own, step) => {
  for (const r of (await recall(KEY).catch(() => null)) ?? []) if (r.base) own.rebase(r.id, r.base);
  await step(); await kept;
};
const warn = (id, path, problem, inProject) => hooks.warn?.(problem
  ? `${path} in ${inProject ? 'the project' : labelOf(id)} cannot be read: ${problem}`
  : `${path} conflicts with ${labelOf(id)}: storage.resolve keeps one side`);

function close() { clearInterval(timer); engine?.stop(); engine = null; primaryId = null; primary = null; }

// The project from the first store that opens, its others syncing with it; null while a folder waits for storage.allow.
// received(path, block) hears of each datablock saved elsewhere, warn(message) of conflicts and unreadable files;
// held() lists the project store's conflicts and resolve(path, keep) ends one (saving.js).
// where the backend keeps projects, in words
const keptIn = () => (backend().kind === 'devServer' ? "the dev server's projects" : ayaFolder.state === 'browser' ? "this browser's storage" : `the Aya folder ${ayaFolder.name}`);
export async function openProject(on) {
  hooks = on; close();
  const known = await recall(KEY).catch(() => null);
  // (a new project asks for a template, so only one named and nowhere is refused)
  if (PROJECT && !known && !new URLSearchParams(location.search).has('template') && !await holds(backend(), PROJECT)) {
    storage.missing = `No project "${PROJECT}" in ${keptIn()}. File > Open lists the projects there.`;
    return null;
  }
  records = known ?? [backend().kind === 'devServer' ? SERVER : BROWSER];
  const tries = await Promise.all(records.map((r) => storeOf(r).then((store) => ({ r, store }), (error) => ({ r, error }))));
  closed = new Map(tries.filter((x) => x.error).map((x) => [x.r.id, x.error]));
  let first = tries.find((x) => x.store);
  if (!first && tries.some((x) => x.error.state === 'permission')) { publish(); return null; }
  if (!first) { first = { r: { ...BROWSER, fallback: true } }; first.store = await storeOf(first.r); records = [first.r, ...records]; }
  primaryId = first.r.id; primary = first.store;
  const own = createSync(first.store, { received: (...a) => hooks.received?.(...a), warn, changed, shared: (step) => locked(() => rebased(own, step)) });
  engine = own;
  const project = projectOf(await engine.load());
  for (const { r, store } of tries) if (store && r !== first.r) engine.add(r.id, store, r.base);
  timer = setInterval(() => { if (!document.hidden && engine.polled()) engine.sync(); }, POLL);
  publish();
  return project;
}

// Aya's change to one datablock (null: deleted), saved to the project's store
export const save = (path, block) => (engine ? engine.save(path, block) : Promise.reject(new Error('no store holds the project')));
export const syncNow = () => engine?.sync();
// the project store's recovery area (store.js), null while no store holds the project
export const recoveryArea = () => primary?.recovery ?? null;
// the project store's derived area (store.js), null while no store holds the project
export const derivedArea = () => primary?.derived ?? null;
// when each of a project collection's datablocks was last written ({ id: ms })
export const projectTimes = async (collection) => (await primary?.times?.(collection)) ?? {};
// the project store's revisions (revisions.js), null while no store holds the project
const histories = new WeakMap();
export const projectRevisions = () => primary && (histories.get(primary) ?? histories.set(primary, createRevisions(primary.revisions)).get(primary));
// a new project of these datablocks beside this one, where the backend keeps projects, named `asked` (or a free name
// like it: -2, -3...), with settings of its own (copies.js): its name
export async function copyProject(project, asked = `${PROJECT_KEY ?? 'project'}-recovered-${new Date().toISOString().slice(0, 16).replace(/\D/g, '')}`) {
  const home = backend(), name = await home.create(asked), store = await home.store(name, { window: WINDOW });
  project = { ...project, settings: { ...project.settings, project: ownSettings(project.settings?.project) } };
  for (const [c, blocks] of Object.entries(project)) for (const [id, block] of Object.entries(blocks)) await store.write(pathOf(c, id), block);
  return name;
}
// a fork of an example: a project of its own whose datablocks link to the example's, these edits (path -> block, null:
// deleted) and its settings its own; its name
export async function forkExample(example, asked, edits, settings) {
  const home = backend(), name = await home.copy({ from: example, name: asked, example: true }), store = await home.store(name, { window: WINDOW });
  for (const [path, block] of [...edits, [pathOf('settings', 'project'), ownSettings(settings)]]) await (block ? store.write(path, block) : store.remove(path));
  return name;
}
export const usingServer = () => primaryId === 'server';
export const resolve = (id, path, keep) => { recordOf(id); return id === primaryId ? hooks.resolve(path, keep) : engine.resolve(id, path, keep); };
export const status = () => storage.stores;

async function pickFolder() {
  if (!globalThis.showDirectoryPicker) throw new Error('this browser cannot open folders: use Chrome or Edge');
  try { return await showDirectoryPicker({ id: 'aya-project', mode: 'readwrite' }); } catch (e) { if (e.name === 'AbortError') return null; throw e; }
}
const folderRecord = (handle) => ({ id: `folder-${uid().slice(0, 8)}`, kind: 'folder', label: `Folder "${handle.name}"`, handle });

async function addTarget(record) {
  records = [...records, record]; keep((list) => [...list.filter((r) => r.id !== record.id), record]);
  try { await engine.add(record.id, await storeOf(record), record.base); } catch (e) { closed.set(record.id, e); }
  publish();
}
// a folder the user picks as the only store: true once picked, then the project is loaded again
export async function openFolder() {
  const handle = await pickFolder();
  if (handle) await keep(() => [folderRecord(handle)]);
  return !!handle;
}
// a folder the user picks, added as a sync target; its label, null when none was picked
export async function saveToFolder() {
  const handle = await pickFolder();
  if (!handle) return null;
  for (const r of records) if (r.handle && await r.handle.isSameEntry(handle)) return r.label;
  const record = folderRecord(handle);
  await addTarget(record);
  return record.label;
}
export const usingBrowser = () => records.some((r) => r.id === 'browser');
export async function useBrowser(use) {
  const was = records.find((r) => r.id === 'browser');
  if (!use) return was && drop('browser');
  if (!was) return addTarget({ ...BROWSER });
  if (was.fallback) { records = [...records.filter((r) => r !== was), { ...BROWSER }]; keep((list) => [...list.filter((r) => r.id !== 'browser'), { ...BROWSER }]); publish(); }
}
export function drop(id) {
  if (id === primaryId) throw new Error(`the project is kept in ${recordOf(id).label}: open another to let it go`);
  recordOf(id); engine?.drop(id); closed.delete(id);
  records = records.filter((r) => r.id !== id); keep((list) => list.filter((r) => r.id !== id)); publish();
}
// a folder allowed again (it takes a click): it opens the project when nothing else did, else it syncs again
export async function allow(id) {
  const r = recordOf(id);
  if (r.kind !== 'folder') throw new Error(`${r.label} needs no permission`);
  if (await r.handle.requestPermission({ mode: 'readwrite' }) !== 'granted') throw new Error(`the browser was not allowed to use ${r.label}`);
  closed.delete(id);
  if (!engine) return 'open';
  await engine.add(id, localStore(r.handle), r.base);
  publish();
}
