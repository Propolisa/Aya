// An export's files written into a game's project through a sink, wherever Aya runs: a folder the browser was given, a
// folder on the dev server's disk, or a zip. Only changed files are written. LEDGER lists what the export wrote with each
// file's hash, so a file the export no longer has is removed and nothing else of the project is touched.
//   sink: read(path) -> bytes or null, write(path, bytes), remove(path)
import { zipSync } from 'fflate';
import { hashBytes } from '../motion/game/package.js';

export const LEDGER = '.aya-export.json';
const bytesOf = (data) => (typeof data === 'string' ? new TextEncoder().encode(data) : data);
const textOf = (bytes) => (bytes ? new TextDecoder().decode(bytes) : null);

// { written, removed, total }; progress(done, total, path)
export async function writeExport({ files, setup }, sink, progress = () => {}) {
  const before = JSON.parse(textOf(await sink.read(LEDGER)) ?? '{}').files ?? {}, now = {}, paths = Object.keys(files);
  let written = 0, removed = 0;
  for (const [k, path] of paths.entries()) {
    const bytes = bytesOf(files[path]), hash = hashBytes(bytes);
    now[path] = hash;
    if (before[path] !== hash || !(await sink.read(path, true))) { await sink.write(path, bytes); written++; }
    progress(k + 1, paths.length, path);
  }
  for (const path of Object.keys(before)) if (!(path in now)) { await sink.remove(path); removed++; }
  for (const { path, make } of setup) { const text = make(textOf(await sink.read(path))); if (text !== null) { await sink.write(path, bytesOf(text)); written++; } }
  await sink.write(LEDGER, bytesOf(JSON.stringify({ written: new Date().toISOString(), files: now }, null, 1)));
  return { written, removed, total: paths.length };
}

// a folder through the File System Access API (a FileSystemDirectoryHandle): read(path, exists) only asks whether it is there
export function folderSink(root) {
  const dirOf = async (parts, create) => { let d = root; for (const p of parts) d = await d.getDirectoryHandle(p, { create }); return d; };
  const split = (path) => { const parts = path.split('/'); return [parts.slice(0, -1), parts.at(-1)]; };
  return {
    async read(path, exists = false) {
      const [dirs, name] = split(path);
      try { const file = await (await (await dirOf(dirs, false)).getFileHandle(name)).getFile(); return exists ? true : new Uint8Array(await file.arrayBuffer()); } catch { return null; }
    },
    async write(path, bytes) {
      const [dirs, name] = split(path), out = await (await (await dirOf(dirs, true)).getFileHandle(name, { create: true })).createWritable();
      await out.write(bytes); await out.close();
    },
    async remove(path) { const [dirs, name] = split(path); try { await (await dirOf(dirs, false)).removeEntry(name); } catch {} },
  };
}

// a zip of the files: nothing read, so it holds every file and Directory.Build.props-like setup files made new
export function zipSink() {
  const files = {};
  return { files, read: async () => null, write: async (path, bytes) => { files[path] = bytes; }, remove: async () => {}, zip: () => zipSync(files, { level: 6 }) };
}
