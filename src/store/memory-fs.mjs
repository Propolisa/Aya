// An in-memory directory handle, for tests in Node, which has neither OPFS nor the File System Access API: the part of
// FileSystemDirectoryHandle the stores use, with a permission state as a folder on disk has.
let clock = 0;
const fail = (name, message) => { throw new DOMException(message, name); };

// (text or bytes, as written)
const bytesOf = (data) => (typeof data === 'string' ? new TextEncoder().encode(data) : data);
class FileHandle {
  kind = 'file';
  constructor(name) { this.name = name; this.bytes = new Uint8Array(); this.modified = ++clock; }
  get text() { return new TextDecoder().decode(this.bytes); }
  async getFile() { const { bytes, modified } = this; return { lastModified: modified, size: bytes.length, text: async () => new TextDecoder().decode(bytes), arrayBuffer: async () => bytes.slice().buffer }; }
  async createWritable() {
    const chunks = [];
    return { write: async (data) => { chunks.push(bytesOf(data)); }, close: async () => { this.bytes = new Uint8Array(await new Blob(chunks).arrayBuffer()); this.modified = ++clock; } };
  }
}

export class MemoryDirectory {
  kind = 'directory';
  constructor(name = 'memory', permission = 'granted') { this.name = name; this.children = new Map(); this.permission = permission; }
  #child(name, Kind, create) {
    const found = this.children.get(name);
    if (found) return found instanceof Kind ? found : fail('TypeMismatchError', `${name} is not a ${Kind.name}`);
    if (!create) fail('NotFoundError', `${name} not found`);
    const made = new Kind(name); this.children.set(name, made); return made;
  }
  async getDirectoryHandle(name, { create = false } = {}) { return this.#child(name, MemoryDirectory, create); }
  async getFileHandle(name, { create = false } = {}) { return this.#child(name, FileHandle, create); }
  async removeEntry(name) { if (!this.children.delete(name)) fail('NotFoundError', `${name} not found`); }
  async* entries() { yield* [...this.children]; }
  async isSameEntry(other) { return other === this; }
  async queryPermission() { return this.permission; }
  async requestPermission() { return (this.permission = 'granted'); }
}

// a file written as another program would: path is collection/id, text the file's content
export async function writeOutside(root, path, text) {
  const parts = path.split('/'); let dir = root;
  for (const n of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(n, { create: true });
  const out = await (await dir.getFileHandle(`${parts.at(-1)}.json`, { create: true })).createWritable();
  await out.write(text); await out.close();
}
