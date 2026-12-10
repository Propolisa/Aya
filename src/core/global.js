// Global: the datablocks every project shares (on the dev server data/global). Its edits are unsaved edits of the project
// open, as the project's own are: Save writes them, recovery snapshots keep them, Revert lets them go (store/saving.js).
// It is the library global, linked to as the presets are but writable: an edit within a
// datablock linked to it is made in Global itself (doc.js). What should outlive a project's save state lives here, the
// project keeping only its link.
import { defineLibrary, libraries, linked } from './library.js';
import { types } from './doc.js';

export const GLOBAL = 'global';
// ?project=<name> opens a named project (projects/<name>), else the working one
export const PROJECT = new URLSearchParams(globalThis.location?.search).get('project');
// an example opened as it is (?project=example:<name>): read-only, its edits saved as a project of your own
export const EXAMPLE_OPEN = PROJECT?.startsWith('example:') ? PROJECT.slice('example:'.length) : null;
// the open project as a name in keys and file paths
export const PROJECT_KEY = EXAMPLE_OPEN ? `example-${EXAMPLE_OPEN}` : PROJECT;

let blocks = {}, saved = {}, persist = () => {}, own = {}, edited = () => {}, readWhole = null;
// A datablock may come without its lazy fields (doc.js lazyPaths), named in its $lazy; asking for it whole reads them
export const unreadGlobal = (collection, id) => !!blocks[collection]?.[id]?.$lazy;
const reading = new Map();
export function wholeGlobal(collection, id) {
  const block = blocks[collection]?.[id], key = `${collection}/${id}`;
  if (!block?.$lazy || !readWhole) return Promise.resolve(block);
  if (!reading.has(key)) reading.set(key, readWhole(collection, id).then((whole) => { reading.delete(key); if (blocks[collection]?.[id] === block) receivedGlobal(collection, id, whole); return blocks[collection]?.[id]; }));
  return reading.get(key);
}
const define = () => defineLibrary({ name: GLOBAL, label: 'Global', block: (c, id) => blocks[c]?.[id], ids: (c) => Object.keys(blocks[c] ?? {}), write, ...own });
function put(collection, id, block) {
  const own = { ...blocks[collection] };
  if (block) own[id] = block; else delete own[id];
  blocks = { ...blocks, [collection]: own };
  define();
}
// one datablock edited (null: removed), unsaved until saveGlobal; a type that is sent is written at once
function write(collection, id, block) { put(collection, id, block); if (types.get(collection)?.sent) saveGlobal(`${collection}/${id}`); else edited(); }
const savedAs = (collection, id, block) => { saved = { ...saved, [collection]: { ...saved[collection] } }; if (block) saved[collection][id] = block; else delete saved[collection][id]; };

// Global's datablocks ({ collection: { id: values } }) as the library, a save kept by persist(collection, id, block);
// extra: what else the library has, its revisions (library.js); whole(collection, id): a datablock read whole
export function openGlobal(data, keep = () => {}, { whole = null, ...extra } = {}) { blocks = data; saved = data; persist = keep; own = extra; readWhole = whole; reading.clear(); define(); }
// called on each edit, so the project's saving counts it
export const onGlobalEdited = (fn) => { edited = fn; };
// the datablocks edited and not saved, by `collection/id` (null: removed)
export function unsavedGlobal() {
  const out = new Map();
  for (const c of new Set([...Object.keys(blocks), ...Object.keys(saved)])) for (const id of new Set([...Object.keys(blocks[c] ?? {}), ...Object.keys(saved[c] ?? {})])) if (blocks[c]?.[id] !== saved[c]?.[id]) out.set(`${c}/${id}`, blocks[c]?.[id] ?? null);
  return out;
}
// one datablock's edit saved (kept by persist), or put back as saved, or set (a recovery snapshot's)
const at = (path) => { const i = path.indexOf('/'); return [path.slice(0, i), path.slice(i + 1)]; };
export function saveGlobal(path) { const [c, id] = at(path), block = blocks[c]?.[id] ?? null; savedAs(c, id, block); persist(c, id, block); }
export function setGlobal(path, block) { const [c, id] = at(path); put(c, id, block); edited(); }
export const revertGlobal = () => { blocks = saved; define(); edited(); };
// the library defined again: what it resolves to changed (a revision was read)
export const refreshGlobal = () => define();
// one datablock as another window or script saved it (null: removed): taken, unless it has unsaved edits here, which a
// save then writes over it
export function receivedGlobal(collection, id, block) {
  const mine = blocks[collection]?.[id] !== saved[collection]?.[id];
  savedAs(collection, id, block); if (!mine) put(collection, id, block);
}
export const globalBlock = (collection, id) => blocks[collection]?.[id];
// a datablock as last saved
export const savedGlobalBlock = (collection, id) => saved[collection]?.[id];
// a collection's datablocks by id, a new object whenever one changes
export const globalCollection = (collection) => blocks[collection] ?? {};
// a datablock's values as Global keeps them: without its id and link
export const valuesOf = ({ id, link, ...values } = {}) => values;

// The project's datablock collection/id kept in Global from now on, the project holding only a link to Global's `as`:
// its values go to Global (merged by merge(global, own) when Global has one already), else make()'s when Global has
// none. One undoable edit; nothing when it is linked already or there is nothing to keep.
export function keepInGlobal(doc, collection, id, { as = id, make, merge = (theirs, own) => own } = {}) {
  if (doc.stored[collection]?.[id]?.link || !libraries.has(GLOBAL)) return;
  // (one Global has without its lazy fields is linked as it is: merged, it would write over what it left out)
  const own = valuesOf(doc.get([collection, id])), theirs = globalBlock(collection, as), head = unreadGlobal(collection, as);
  const values = head ? null : !Object.keys(own).length ? theirs ?? make?.() : theirs ? merge(theirs, own) : own;
  if (!values && !head) return;
  if (values && values !== theirs) doc.setIn(GLOBAL, [collection, as], values);
  doc.set([collection, id], linked(types.get(collection), id, { library: GLOBAL, id: as }));
}
