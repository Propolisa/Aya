// A static Aya's files handed over to an Aya you run yourself: this browser's Aya folder written out as one .zip of its
// data/ (every file and a manifest of their hashes, streamed to disk where the browser can), for a dev server to import
// (server/import.js). Its receipt is kept, and the browser's copy is cleared only when nothing changed since it and the
// receipt the import gave back is typed in. A folder on disk needs no export: the dev server imports it where it is.
import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { ayaFolder, ayaRoot } from './aya-folder.js';
import { recall, update } from './kv.js';
import { LEFT_OUT, MANIFEST, bytesToHex, hasher, receiptOf } from './transfer.js';

const KEY = 'aya-export';
// the last export: { receipt, at, files, bytes, name }
export const lastExport = () => recall(KEY).catch(() => null);

async function* filesIn(dir, prefix = '') {
  for await (const [name, handle] of dir.entries()) {
    const path = `${prefix}${name}`;
    if (LEFT_OUT.test(path)) continue;
    if (handle.kind === 'directory') yield* filesIn(handle, `${path}/`);
    else yield { path, file: await handle.getFile() };
  }
}
const dataDir = async () => (await ayaRoot()).getDirectoryHandle('data', { create: true });

// each file's { path, size, sha1 }, read in chunks
async function hashed(file, each = () => {}) {
  const h = hasher(), reader = file.stream().getReader();
  for (let r = await reader.read(); !r.done; r = await reader.read()) { h.update(r.value); await each(r.value); }
  return bytesToHex(h.digest());
}
export async function manifest() {
  const files = [];
  for await (const { path, file } of filesIn(await dataDir())) files.push({ path, size: file.size, sha1: await hashed(file) });
  return files;
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
// where the .zip goes: a file the person picks (written as it is made), else a download once it is made
async function sink(name) {
  if (globalThis.showSaveFilePicker) {
    let handle;
    try { handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: 'Aya folder', accept: { 'application/zip': ['.zip'] } }] }); } catch (e) { if (e.name === 'AbortError') return null; throw e; }
    const w = await handle.createWritable();
    return { write: (chunk) => w.write(chunk), close: () => w.close() };
  }
  const parts = [];
  return { write: (chunk) => parts.push(chunk), close() { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob(parts, { type: 'application/zip' })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); } };
}

// the export: null if the person cancelled; tell(done, total) as files are written
export async function exportAyaFolder(tell = () => {}) {
  if (ayaFolder.state !== 'browser') return { folder: ayaFolder.name };
  const name = `aya-folder-${stamp()}.zip`, out = await sink(name);
  if (!out) return null;
  const list = [];
  for await (const f of filesIn(await dataDir())) list.push(f);
  let pending = Promise.resolve(), failed = null;
  const zip = new Zip((err, chunk) => { if (err) failed = err; else pending = pending.then(() => out.write(chunk)); });
  const files = [];
  for (const [i, { path, file }] of list.entries()) {
    const entry = path.endsWith('.json') ? new ZipDeflate(`data/${path}`, { level: 6 }) : new ZipPassThrough(`data/${path}`);
    zip.add(entry);
    const sha = await hashed(file, (chunk) => entry.push(chunk));
    entry.push(new Uint8Array(0), true);
    files.push({ path, size: file.size, sha1: sha });
    tell(i + 1, list.length);
    await pending;
  }
  const receipt = receiptOf(files), info = { aya: 'aya-folder', receipt, made: new Date().toISOString(), files };
  const m = new ZipDeflate(MANIFEST); zip.add(m); m.push(new TextEncoder().encode(JSON.stringify(info, null, 1)), true);
  zip.end();
  await pending;
  if (failed) throw failed;
  await out.close();
  const record = { receipt, at: info.made, files: files.length, bytes: files.reduce((n, f) => n + f.size, 0), name };
  await update(KEY, () => record);
  return record;
}

// this browser's Aya folder emptied, once its files are known to be held elsewhere: nothing changed since the last
// export, and `receipt` is the one the import gave back for it
export async function clearBrowserData(receipt) {
  if (ayaFolder.state !== 'browser') throw new Error('Aya keeps its files in a folder on disk here: this browser holds none of them');
  const last = await lastExport();
  if (!last) throw new Error('export the Aya folder and import it first: nothing is cleared before that');
  if (receipt.trim().toLowerCase() !== last.receipt) throw new Error(`that is not the receipt of the last export (${last.at.slice(0, 16).replace('T', ' ')}): the import shows it once done`);
  if (receiptOf(await manifest()) !== last.receipt) throw new Error('the Aya folder changed since the last export: export it again and import that');
  const root = await ayaRoot();
  await root.removeEntry('data', { recursive: true });
  await update(KEY, () => undefined);
  location.reload();
}
