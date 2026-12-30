// Where a project is kept (a ProjectStore): one JSON file per datablock, <collection>/<id>.json, as data/project. Three
// kinds, by where the files are: devServerStore (dev-server-store.js, the dev server's folders), localStore
// (local-store.js, this browser's storage or a folder on disk) and staticStore (static-store.js, read only: the
// examples shipped with a static Aya). A store:
//   scan()             every datablock by path (collection/id) as { block, hash }, as cheaply as it can
//   whole(path)        optional: one datablock with the fields a lazy scan left out (devServerStore's lazy)
//   write(path, block) one datablock saved
//   remove(path)       one deleted (none there is no error)
//   watch(changed)     optional: calls changed() when something may have changed outside; returns its stop
//   times(collection)  when each of a collection's datablocks was last written, as files keep it: { id: ms } ({} unknown)
//   polled             true when changes from outside are only found by scanning again
//   recovery           its recovery area (recovery.js): files kept beside the project in .recovery, never datablocks
//   revisions          its revisions area (revisions.js), .revisions, as the recovery area: { list, read, write, remove }
//   derived            its derived area, .derived, as the recovery area: what is made from the project and kept to skip
//                      making it again (a Wearable fitted to a Body), each file named by the hash of what it is made from
// A file that cannot be read scans as { problem, hash }, never left out, so it is not taken for deleted.

const NAME = /^[\w-]+$/, SEGMENT = /^[\w-][\w.-]*$/;
// a collection is letters, digits, _ and -; an id the same, with dots and slashes between (a review's clip key)
export const validPath = (collection, id) => NAME.test(collection) && id.split('/').every((s) => SEGMENT.test(s));
export const pathOf = (collection, id) => `${collection}/${id}`;
export const splitPath = (path) => { const at = path.indexOf('/'); return [path.slice(0, at), path.slice(at + 1)]; };
export const textOf = (block) => `${JSON.stringify(block, null, 2)}\n`;

// a datablock's sources (a Script's code, by language) kept as files beside its JSON, <id>.js, so editors outside open them
export const SOURCE_FILES = ['js', 'ts', 'cs', 'cpp', 'luau', 'gd'];
export const sourceExtOf = (name) => { const at = name.lastIndexOf('.'), ext = name.slice(at + 1); return at > 0 && SOURCE_FILES.includes(ext) ? ext : null; };
// its JSON without its sources, and its sources
export const splitSources = (block) => { const { sources, ...rest } = block ?? {}; return [sources ? rest : block, sources ?? null]; };

// cyrb53, a fast 53-bit string hash
export const hashText = (text) => {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
};
// a datablock's content hash, the same whichever store holds it and however its file is laid out
export const hashOf = (block) => hashText(JSON.stringify(block));
export const entryOf = (block) => ({ block, hash: hashOf(block) });

// a scan as the project file Aya loads, { collection: { id: block } }; unreadable files left out
export const projectOf = (scan) => {
  const project = {};
  for (const [path, { block }] of scan) if (block) { const [c, id] = splitPath(path); (project[c] ??= {})[id] = block; }
  return project;
};
export const scanOf = (project) => new Map(Object.entries(project).flatMap(([c, blocks]) => Object.entries(blocks).map(([id, b]) => [pathOf(c, id), entryOf(b)])));
