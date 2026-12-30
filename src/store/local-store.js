// A project in this browser, a ProjectStore (store.js) in a directory handle: the browser's own storage (OPFS) or a
// folder on disk (File System Access), which share the interface. Files are read again only when their lastModified or
// size changed; work runs one step at a time.
import { SOURCE_FILES, entryOf, hashText, sourceExtOf, splitPath, splitSources, textOf, validPath } from './store.js';

const missing = (e) => { if (e?.name !== 'NotFoundError') throw e; };
export function localStore(root) {
  const cache = new Map();
  let queue = Promise.resolve();
  const serial = (step) => (queue = queue.then(step, step));
  const located = (path) => {
    if (!validPath(...splitPath(path))) throw new Error(`${path} is no datablock path: a collection is letters, digits, _ and -; an id the same, with dots and slashes between`);
    const parts = path.split('/'); return [parts.slice(0, -1), `${parts.at(-1)}.json`];
  };
  const dirOf = async (names, create) => { let dir = root; for (const n of names) dir = await dir.getDirectoryHandle(n, { create }); return dir; };
  async function* files(dir, prefix) {
    for await (const [name, handle] of dir.entries()) {
      if (handle.kind === 'directory' && name.startsWith('.')) continue;
      if (handle.kind === 'directory') yield* files(handle, `${prefix}${name}/`);
      else if (prefix && name.endsWith('.json')) yield [`${prefix}${name.slice(0, -'.json'.length)}`, handle, null];
      else if (prefix && sourceExtOf(name)) yield [`${prefix}${name.slice(0, name.lastIndexOf('.'))}`, handle, sourceExtOf(name)];
    }
  }
  async function read(handle, was, ext) {
    const file = await handle.getFile(), stamp = { modified: file.lastModified, size: file.size };
    if (was?.modified === stamp.modified && was.size === stamp.size) return was;
    const text = await file.text();
    if (ext) return { text, ...stamp };
    try { return { ...entryOf(JSON.parse(text)), ...stamp }; } catch (e) { return { problem: e.message, hash: hashText(text), ...stamp }; }
  }
  // (a datablock's JSON and its sources as one entry)
  const joined = (json, sources) => (!sources ? json : json?.problem ? json : entryOf({ ...json?.block, sources: Object.fromEntries(Object.entries(sources).map(([ext, e]) => [ext, e.text])) }));
  const handles = async (dirs, name) => { const dir = await dirOf(dirs, true); return dir.getFileHandle(name, { create: true }); };
  const put = async (handle, text) => { const out = await handle.createWritable(); await out.write(text); await out.close(); };
  const removeIn = async (dirs, name) => { try { await (await dirOf(dirs, false)).removeEntry(name); } catch (e) { missing(e); } };
  return {
    polled: true,
    times: (collection) => serial(async () => Object.fromEntries([...cache].filter(([p]) => p.startsWith(`${collection}/`) && !sourceExtOf(p)).map(([p, e]) => [p.slice(collection.length + 1), e.modified]))),
    scan: () => serial(async () => {
      const now = new Map(), sources = new Map(), out = new Map();
      for await (const [path, handle, ext] of files(root, '')) {
        const key = ext ? `${path}.${ext}` : path, entry = await read(handle, cache.get(key), ext);
        now.set(key, entry);
        if (ext) (sources.get(path) ?? sources.set(path, {}).get(path))[ext] = entry;
      }
      cache.clear(); now.forEach((e, p) => cache.set(p, e));
      for (const [path, e] of now) if (!sourceExtOf(path)) out.set(path, joined(e, sources.get(path)));
      for (const [path, s] of sources) if (!now.has(path)) out.set(path, joined(null, s));
      return out;
    }),
    write: (path, block) => serial(async () => {
      const [dirs, name] = located(path), [json, sources] = splitSources(block), base = name.slice(0, -'.json'.length);
      await put(await handles(dirs, name), textOf(json));
      if (sources) for (const ext of SOURCE_FILES) if (typeof sources[ext] === 'string') await put(await handles(dirs, `${base}.${ext}`), sources[ext]); else await removeIn(dirs, `${base}.${ext}`);
    }),
    remove: (path) => serial(async () => { const [dirs, name] = located(path), base = name.slice(0, -'.json'.length); for (const n of [name, ...SOURCE_FILES.map((ext) => `${base}.${ext}`)]) await removeIn(dirs, n); }),
    recovery: areaIn(() => dirOf(['.recovery'], true), serial),
    revisions: areaIn(() => dirOf(['.revisions'], true), serial),
    derived: areaIn(() => dirOf(['.derived'], true), serial),
    watch(changed) {
      if (!globalThis.FileSystemObserver) return () => {};
      const observer = new FileSystemObserver(() => changed());
      observer.observe(root, { recursive: true }).catch(() => {});
      return () => observer.disconnect();
    },
  };
}

// A directory's area (.recovery, .revisions): files by name (snapshots/x.json, blobs/<hash>.gz) as bytes, each with its size
function areaIn(rootOf, serial) {
  const split = (name) => { const parts = name.split('/'); return [parts.slice(0, -1), parts.at(-1)]; };
  const dirOf = async (names, create) => { let dir = await rootOf(); for (const n of names) dir = await dir.getDirectoryHandle(n, { create }); return dir; };
  async function* all(dir, prefix) {
    for await (const [name, handle] of dir.entries()) {
      if (handle.kind === 'directory') yield* all(handle, `${prefix}${name}/`);
      else yield { name: `${prefix}${name}`, size: (await handle.getFile()).size };
    }
  }
  return {
    list: () => serial(async () => { const out = []; for await (const f of all(await rootOf(), '')) out.push(f); return out; }),
    read: (name) => serial(async () => {
      const [dirs, file] = split(name);
      try { return new Uint8Array(await (await (await (await dirOf(dirs, false)).getFileHandle(file)).getFile()).arrayBuffer()); } catch (e) { missing(e); return null; }
    }),
    write: (name, bytes) => serial(async () => {
      const [dirs, file] = split(name), out = await (await (await dirOf(dirs, true)).getFileHandle(file, { create: true })).createWritable();
      await out.write(bytes); await out.close();
    }),
    remove: (name) => serial(async () => { const [dirs, file] = split(name); await (await dirOf(dirs, false)).removeEntry(file); }).catch(missing),
  };
}
