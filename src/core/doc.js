// The project: datablocks by type collection ({ actions: { mantle: {...} } }), each validated by its type's schema.
// Edits replace values immutably and are kept as before/after pairs at data paths, so any command undoes as one step.
// What is stored and what is read differ only for linked datablocks (library.js): readers see them resolved, and an
// edit of one is kept as its override, or made in its library itself when the library is writable (Global).
import { z } from 'zod';
import { getAt, setAt, parsePath } from './paths.js';
import { Link, checkLink, libraries, onLibraries, resolve, store } from './library.js';
import { lazyIn, metaOf, unwrap } from './lazy.js';

export { metaOf, unwrap };

export const types = new Map();

// `settle(block)`: the block with the defaults its schema cannot fill (a method's settings), for comparing what it gives;
// `layout`: its keys that hold interface data, which a linked one may change freely; `history`: false for a kind whose
// saves keep no revisions (a Recording, kept whole as made)
export const ForkedFrom = z.object({ id: z.string(), version: z.number().int().positive().optional() })
  .meta({ description: 'The datablock it was forked from (collection/id) and its revision, to compare with' });
// sent: written as it is made, as a message is sent (a review, a Recording), not held for Save
export const defineType = ({ name, collection, schema, describe, doc, settle, layout, history = true, sent = false }) => {
  const block = schema.extend({ id: z.string(), name: z.string(), link: Link.optional(), forkedFrom: ForkedFrom.optional() });
  const type = { name, collection, schema: block, describe, doc, settle, layout, history, sent };
  types.set(collection, type);
  return type;
};

// An object's fields as changes to it: each optional, with no default (zod's partial() fills in the defaults, so a
// change to one field would set every other back)
export const changesTo = (object) => z.object(Object.fromEntries(Object.entries(object.shape).map(([key, s]) => [key, (s.def.type === 'default' ? s.unwrap() : s).optional().meta(metaOf(s))])));
// each collection's lazy fields (lazy.js), those with any
export const lazyPaths = () => Object.fromEntries([...types.values()].map((t) => [t.collection, lazyIn(t.schema)]).filter(([, paths]) => paths.length));
const child = (schema, key) => {
  const s = unwrap(schema), { type } = s?.def ?? {};
  if (type === 'object') return s.shape[key] ?? s.def.catchall;
  if (type === 'record') return s.def.valueType;
  if (type === 'array') return s.def.element;
  if (type === 'tuple') return s.def.items[key] ?? s.def.rest;
  if (type === 'union') return s.def.options.map((o) => child(o, key)).find(Boolean);
};
// The schema of the value at a data path: object shapes, records, arrays and tuples walked; wrappers kept at the end.
export const schemaAt = (path) => {
  const [collection, id, ...rest] = parsePath(path), block = types.get(collection)?.schema;
  return id === undefined ? undefined : rest.reduce((s, k) => s && child(s, k), block);
};

// a project's datablocks as readers see them: each linked one resolved, so one its library cannot give is left out
const resolveCollection = (collection, blocks) => (!blocks || !Object.values(blocks).some((b) => b?.link) ? blocks
  : Object.fromEntries(Object.entries(blocks).flatMap(([id, b]) => { const r = resolve(types.get(collection), b); return r ? [[id, r]] : []; })));
export const resolveData = (stored) => {
  const entries = Object.entries(stored).map(([c, blocks]) => [c, resolveCollection(c, blocks)]);
  return entries.every(([c, blocks]) => blocks === stored[c]) ? stored : Object.fromEntries(entries);
};
// a stored datablock repaired by its type's schema, or a linked one's link checked, with the problem it has
const repaired = (type, id, block) => {
  if (block.link) return checkLink(type, id, block);
  const parsed = type.schema.safeParse({ id, name: id, ...block });
  return parsed.success ? { block: parsed.data } : { problem: parsed.error.issues[0].message };
};

export function createDoc() {
  let stored = {}, view = null, history = [], future = [], txn = null, made = 0;
  const listeners = new Set(), data = () => (view ??= resolveData(stored)), notify = () => listeners.forEach((f) => f(data()));
  const keep = (next) => { stored = next; view = null; };
  // (an edit in a library writes the library, which resolves its links again)
  // (an edit outside the document, such as a revision's tag in a store, sets itself)
  const apply = (e, value) => (e.outside ? e.outside(value) : e.library ? libraries.get(e.library).write(...e.keys, value ?? null) : keep(setAt(stored, e.keys, value)));
  const back = (e) => apply(e, e.before);
  const forth = (e) => apply(e, e.after);
  const writableLink = (at) => { const link = getAt(stored, at)?.link; return link && libraries.get(link.library)?.write && link; };
  const valuesOf = ({ id, link, ...values }) => values;
  onLibraries(() => { view = null; notify(); });
  const storeCollection = (collection, blocks) => blocks && Object.fromEntries(Object.entries(blocks)
    .map(([id, b]) => [id, b === data()[collection]?.[id] ? stored[collection]?.[id] : store(types.get(collection), b, stored[collection]?.[id])]));
  const storedAt = ([collection, id], value) => (id !== undefined ? store(types.get(collection), value, getAt(stored, [collection, id])) : collection !== undefined ? storeCollection(collection, value)
    : value && Object.fromEntries(Object.entries(value).map(([c, blocks]) => [c, storeCollection(c, blocks)])));
  // an edit of what readers see as one of what is stored: within a linked datablock, the datablock with its new override;
  // its override itself is set as it is; within one linked to a writable library, its library's datablock
  const storedEdit = (keys, value) => {
    const at = keys.slice(0, 2), link = keys.length > 2 && !['override', 'link'].includes(keys[2]) && writableLink(at);
    if (link) return libraryEdit(link.library, [keys[0], link.id], valuesOf(setAt(getAt(data(), at), keys.slice(2), value)));
    if (keys.length > 2 && (getAt(stored, at)?.link ? ['override', 'link'].includes(keys[2]) : keys[2] !== 'link')) return { keys, before: getAt(stored, keys), after: value };
    return { keys: at, before: getAt(stored, at), after: storedAt(at, setAt(getAt(data(), at), keys.slice(2), value)) };
  };
  const libraryEdit = (library, keys, after) => ({ library, keys, before: libraries.get(library).block(...keys), after });
  const edit = (e) => { apply(e, e.after); (txn ?? (txn = [])).push(e); notify(); };
  const doc = {
    get data() { return data(); },
    // the datablocks as they are kept: what a storage saves and loads
    get stored() { return stored; },
    get: (keys) => getAt(data(), keys),
    set: (keys, value) => edit(storedEdit(keys, value)),
    // a writable library's datablock (its values; undefined removes it) set as an edit, so undo covers it
    setIn: (library, [collection, id], value) => edit(libraryEdit(library, [collection, id], value)),
    // a value kept outside the document (a revision's tag, a suggestion merged) changed from before to after as an edit,
    // so undo and redo set it again with the rest: set(value) keeps it
    setOutside: (before, after, set) => edit({ keys: [], before, after, outside: set }),
    commit(label) { const edits = txn; txn = null; if (edits?.length) { history.push({ id: ++made, label, edits }); future = []; notify(); } },
    cancel() { if (!txn) return; for (const e of txn.reverse()) back(e); txn = null; notify(); },
    undo() { const step = history.pop(); if (!step) return null; for (const e of [...step.edits].reverse()) back(e); future.push(step); notify(); return step.label; },
    redo() { const step = future.pop(); if (!step) return null; for (const e of step.edits) forth(e); history.push(step); notify(); return step.label; },
    get history() { return history.map((h) => h.label); },
    // the step the document is at, { id, label }: ids grow with each commit, so a step is known again after undo and redo
    get current() { const top = history.at(-1); return top ? { id: top.id, label: top.label } : null; },
    // the undone steps, the next one to redo first
    get future() { return future.map((h) => h.label).reverse(); },
    // true while edits are previewed, before commit or cancel
    get editing() { return !!txn; },
    subscribe: (f) => (listeners.add(f), () => listeners.delete(f)),
    // one datablock as saved elsewhere (another window, a script), repaired as a loaded one and kept out of the undo
    // history; null removes it. Returns the problem when it cannot be repaired.
    receive(collection, id, block) {
      const type = types.get(collection), { block: kept, problem } = block && type ? repaired(type, id, block) : { problem: block && 'unknown collection' };
      if (block && !kept) return `${collection}["${id}"]: ${problem}`;
      keep(setAt(stored, [collection, id], kept)); notify(); return null;
    },
    // a file's datablocks, each repaired by its schema's defaults; ones that cannot be repaired are reported
    load(file) {
      const problems = []; let next = {};
      for (const [collection, blocks] of Object.entries(file)) {
        const type = types.get(collection); if (!type) { problems.push(`unknown collection ${collection}`); continue; }
        for (const [id, block] of Object.entries(blocks)) {
          const { block: kept, problem } = repaired(type, id, block);
          if (kept) next = setAt(next, [collection, id], kept);
          if (problem) problems.push(`${collection}["${id}"]: ${problem}`);
        }
      }
      keep(next); history = []; future = []; notify(); return problems;
    },
  };
  return doc;
}
