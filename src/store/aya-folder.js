// Where a static Aya keeps its files: laid out as a checkout of Aya (data/project, data/projects, data/global,
// data/exports, data/mocap, data/cache), in this browser's storage (OPFS) or in one folder the user chooses for large
// or loss-sensitive files. The folder is remembered (IndexedDB) with its one permission; on a later visit the browser
// asks again once (allowAyaFolder, from a click) and the page loads again.
import { reactive } from 'vue';
import { recall, update } from './kv.js';
import { DEV_SERVER } from '../core/dev-server.js';
import { toast } from '../ui/toast.js';

// Served below a path, as a github.io project site is, other apps may share this origin and its storage
const SHARED = globalThis.location && new URL('./', location.href).pathname !== '/';
const SHARED_NOTE = ' Other apps on this site share that storage, so clearing the site\'s data in the browser deletes your work with theirs: keep it in a folder on disk, or in an Aya you run yourself.';

const KEY = 'aya-folder';
// state: 'browser' (OPFS), 'folder' (chosen and allowed), 'ask' (chosen, the browser asks again); name: the folder's
export const ayaFolder = reactive({ state: 'browser', name: '' });

let root = null;
async function opened() {
  const handle = await recall(KEY).catch(() => null);
  if (!handle) {
    if (SHARED) toast('Your work is kept in storage other apps on this site share', 'Clearing the site\'s data deletes it. Preferences > Storage keeps it in a folder on disk', 15000);
    return (await navigator.storage.getDirectory()).getDirectoryHandle('aya', { create: true });
  }
  ayaFolder.name = handle.name;
  if (await handle.queryPermission({ mode: 'readwrite' }) === 'granted') { ayaFolder.state = 'folder'; return handle; }
  ayaFolder.state = 'ask';
  // (until allowed, nothing is read or written elsewhere: the page waits for allowAyaFolder)
  return new Promise(() => {});
}
// the Aya folder's root: the chosen folder, else this browser's storage
export const ayaRoot = () => (root ??= opened().then(moveOldLayout));
// its data/ folder, where projects, Global and exports live
export const dataRoot = async () => (await ayaRoot()).getDirectoryHandle('data', { create: true });

export async function chooseAyaFolder() {
  if (!globalThis.showDirectoryPicker) throw new Error('this browser cannot open folders: use Chrome or Edge');
  let handle;
  try { handle = await showDirectoryPicker({ id: KEY, mode: 'readwrite' }); } catch (e) { if (e.name === 'AbortError') return false; throw e; }
  await update(KEY, () => handle);
  location.reload();
  return true;
}
export async function allowAyaFolder() {
  const handle = await recall(KEY);
  if (handle && await handle.requestPermission({ mode: 'readwrite' }) === 'granted') location.reload();
}
// back to this browser's storage; the folder's files stay where they are
export async function forgetAyaFolder() { await update(KEY, () => undefined); location.reload(); }

// (this browser's storage once kept project/, projects/, global/ and aya-media/ at its root: moved under data/ once)
const OLD = { project: 'project', projects: 'projects', global: 'global', 'aya-media': 'media' };
async function moveOldLayout(dir) {
  if (ayaFolder.state !== 'browser') return dir;
  const data = await dir.getDirectoryHandle('data', { create: true });
  for (const [name, now] of Object.entries(OLD)) {
    const old = await dir.getDirectoryHandle(name).catch(() => null);
    if (old && !(await data.getDirectoryHandle(now).catch(() => null))) await old.move(data, now).catch(() => {});
  }
  return dir;
}

// where Aya keeps your work in this window, in words: { kind: 'server' | 'browser' | 'folder', label, describe }
export const keptBy = (dataPath = '') => (DEV_SERVER
  ? { kind: 'server', label: 'Dev Server', describe: `Projects, Global and media are kept by the dev server in ${dataPath || 'its checkout\'s data folder'}.` }
  : ayaFolder.state === 'browser' ? { kind: 'browser', label: 'This Browser', describe: 'Your work is kept in this browser\'s own storage (OPFS). Preferences > Storage chooses a folder on disk, or exports it for an Aya you run yourself.' + (SHARED ? SHARED_NOTE : '') }
    : { kind: 'folder', label: ayaFolder.name, describe: `Your work is kept in the folder "${ayaFolder.name}" on your disk${ayaFolder.state === 'ask' ? ', once you allow it again' : ''}.` });
