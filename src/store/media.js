// Media kept as Blender links an image or movie by its path: each file once by the hash of its bytes, named by that
// hash in what refers to it, in data/media of the Aya folder (aya-folder.js) or, on the dev server, of its checkout
// (server/media.js). A project opened where its media is not kept finds none there and says so.
import { DEV_SERVER } from '../core/dev-server.js';
import { dataRoot } from './aya-folder.js';

const urls = new Map();
const folder = () => dataRoot().then((root) => root.getDirectoryHandle('media', { create: true }));
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const extOf = (name) => (/\.(\w+)$/.exec(name)?.[1] ?? 'bin').toLowerCase();
const browserFile = (name) => folder().then((d) => d.getFileHandle(name)).then((h) => h.getFile(), () => null);
const put = async (name, bytes) => {
  if (DEV_SERVER) { const r = await fetch(`/api/media/${name}`, { method: 'PUT', body: bytes }); if (!r.ok) throw new Error(`the dev server did not keep ${name}`); return; }
  const out = await (await (await folder()).getFileHandle(name, { create: true })).createWritable();
  await out.write(bytes); await out.close();
};

// a file kept: its name (<hash>.<ext>)
export async function keepMedia(file) {
  const bytes = await file.arrayBuffer(), name = `${hex(await crypto.subtle.digest('SHA-256', bytes)).slice(0, 32)}.${extOf(file.name)}`;
  await put(name, bytes);
  urls.set(name, URL.createObjectURL(file));
  return name;
}
// a kept file gone for good, wherever it is kept
export async function forgetMedia(name) {
  urls.delete(name);
  if (DEV_SERVER) { const r = await fetch(`/api/media/${name}`, { method: 'DELETE' }); if (!r.ok) throw new Error(`the dev server did not delete ${name}`); }
  await folder().then((d) => d.removeEntry(name)).catch(() => {});
}
// a kept file's URL, null when it is not kept here
export async function mediaUrl(name) {
  if (urls.has(name)) return urls.get(name);
  let file = null;
  if (DEV_SERVER) {
    const r = await fetch(`/api/media/${name}`);
    if (r.ok) file = await r.blob();
    // (kept in this browser before the dev server kept media: copied to it, the browser's copy left as it is)
    else if ((file = await browserFile(name))) await put(name, await file.arrayBuffer()).catch(() => {});
  } else file = await browserFile(name);
  return file ? urls.set(name, URL.createObjectURL(file)).get(name) : null;
}
