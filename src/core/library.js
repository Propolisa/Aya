// Libraries, as Blender's linked files with library overrides: a project links a datablock rather than copying it. A
// linked datablock is stored as { link: { library, id }, override: { path: value } } and reads as the library's current
// datablock with the override's sparse patch applied, so library changes reach it and the project's own edits stay.
// An override path names a list's items by their names where they all have one, as Blender's do (a list of ids names
// each by itself), so names are the items' ids. A named list's items added, removed or reordered are kept as its changes
// at its path, { added: [{ after, item }], removed: [name], order: [name] }, and apply over the library's list as it is
// now; only a list of unnamed items needs a local copy to change its length (NeedsLocalCopy, data.make_local_copy).
// What cannot apply as it was is placed predictably, kept and reported as a conflict.
import { z } from 'zod';
import { freeName, getAt, itemName as nameOf, parsePath, setAt } from './paths.js';
import { schemaFor } from './lazy.js';

export const Version = z.union([z.number().int().positive(), z.string().min(1)])
  .meta({ description: 'The revision it is locked to: a number or a tag; left out, it follows the latest' });
export const Link = z.object({ library: z.string(), id: z.string(), version: Version.optional(),
  base: z.record(z.string(), z.unknown()).optional().meta({ description: "The library's values as the link last took them in: it reads these until a change upstream is taken (data.reconcile)" }),
  names: z.record(z.string(), z.string()).optional().meta({ description: 'What it names under another id in the project, as "collection/id" to that id: one it brought with it whose id the project had for another datablock' }) })
  .meta({ description: 'The library datablock it links to: its values are the library\'s, but for those it overrides' });
export const Linked = z.object({ link: Link, override: z.record(z.string(), z.unknown()).default({}) });

// A library: { name, label, block(collection, id) gives a datablock's values or nothing, ids(collection) its ids }; a
// writable one (Global) has write(collection, id, values), null removing it, and edits within its links write it. One
// that keeps revisions (docs/revisions.md) has author, and revisions: { revision(collection, id, version) the revision a
// version names (the latest when none), at(collection, id, version) its values, each undefined until read, and
// load(collection, id, version), which reads them }. Defining one again (its data changed) resolves every datablock
// linked to it again.
export const libraries = new Map();
let generation = 0;
const listeners = new Set();
export const defineLibrary = (library) => { libraries.set(library.name, library); generation++; listeners.forEach((f) => f()); return library; };
export const onLibraries = (f) => (listeners.add(f), () => listeners.delete(f));
// The built-in library: datablocks every project reads where it has none by their id (core/cycles.js withIndirect), as
// Blender's bundled assets; one edited becomes the project's own link to it. defineBuiltIn gives it a collection's.
export const BUILTIN = 'builtin';
const builtIns = new Map();
export const builtInCollections = () => [...builtIns.keys()];
// a link with no edits to a library's datablock, the same object each time asked, so what it resolves to is kept
const stubs = new Map();
export const stubOf = (library, id) => { const key = `${library}/${id}`; if (!stubs.has(key)) stubs.set(key, { id, link: { library, id }, override: {} }); return stubs.get(key); };
export function defineBuiltIn(collection, blocks) {
  builtIns.set(collection, blocks);
  return defineLibrary({ name: BUILTIN, label: 'Built-in', block: (c, id) => builtIns.get(c)?.[id], ids: (c) => Object.keys(builtIns.get(c) ?? {}) });
}
// libraries opened when first named: open(name) defines the one a name starting with prefix names (another project's)
const sources = new Map();
export const defineLibrarySource = (prefix, open) => sources.set(prefix, open);
export const canOpen = (name) => libraries.has(name) || [...sources.keys()].some((p) => name.startsWith(p));
export async function openLibrary(name) {
  const open = !libraries.has(name) && [...sources].find(([prefix]) => name.startsWith(prefix))?.[1];
  if (open) await open(name);
  return libraries.get(name) ?? (() => { throw new Error(`no library ${name}`); })();
}
// the values a link reads from its library, its base: the revision it is locked to (the library's own values while that
// revision is its latest and not read yet), else the values it took in, else (stored before it took any) the library's
export const valuesOf = (collection, { link }) => {
  const library = libraries.get(link.library);
  if (link.version === undefined) return link.base ?? library?.block(collection, link.id);
  return library?.revisions?.at(collection, link.id, link.version) ?? (library?.revisions?.revision(collection, link.id)?.n === link.version ? library.block(collection, link.id) : undefined);
};
// a link's revisions: { current, latest, newer }, the revision it reads, the library's latest and whether that is newer;
// null when its library keeps none
export function linkRevisions(collection, link) {
  const revisions = libraries.get(link?.library)?.revisions, latest = revisions?.revision(collection, link.id);
  if (!latest) return null;
  const current = link.version === undefined ? latest : revisions.revision(collection, link.id, link.version);
  return { current, latest, newer: !!current && latest.n > current.n };
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => a === b || (!!a && !!b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)
  && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => same(a[k], b[k])));
// (a list's item names, when all have one and no two share it; a list naming only some of its items is an error)
const namesOf = (list) => {
  const names = list.map(nameOf), some = names.filter((n) => typeof n === 'string').length;
  if (some && some < names.length) throw new Error(`a list names only some of its items: ${names.map((n) => n ?? '(none)').join(', ')}`);
  return some === names.length && new Set(names).size === names.length ? names : null;
};
const named = (...lists) => lists.every((l) => Array.isArray(l) && namesOf(l));
// (a named list's override is its changes, an object, where any other list's is the list)
const isChanges = (list, value) => Array.isArray(list) && isObject(value);
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const child = (path, key, inList) => (typeof key === 'number' ? `${path}[${key}]` : inList || !IDENTIFIER.test(key) ? `${path}["${key}"]` : path ? `${path}.${key}` : key);
const within = (outer, keys) => outer.length <= keys.length && outer.every((k, i) => k === keys[i]);

// the keys a value's children are compared by: an object's own, an unnamed list's indices; none when it changed whole
function childKeys(base, value) {
  if (isObject(base) && isObject(value)) return Object.keys(base).every((k) => value[k] !== undefined || base[k] === undefined) ? Object.keys(value) : null;
  return Array.isArray(base) && Array.isArray(value) && base.length === value.length && !namesOf(base) && !namesOf(value) ? value.map((_, i) => i) : null;
}
// a named list's changes from its library's: the items it added, each after its neighbour, removed and reordered
function listChanges(base, value) {
  const names = namesOf(value), theirs = namesOf(base), kept = names.filter((n) => theirs.includes(n));
  const added = value.flatMap((item, i) => (theirs.includes(nameOf(item)) ? [] : [{ after: names[i - 1] ?? null, item }]));
  const removed = theirs.filter((n) => !names.includes(n)), reordered = !same(kept, theirs.filter((n) => names.includes(n)));
  return { ...(added.length && { added }), ...(removed.length && { removed }), ...(reordered && { order: kept }) };
}
// the paths where a value differs from its base, each with its value there; a named list's with its changes
function diff(base, value, path = '', out = {}) {
  if (same(base, value)) return out;
  if (named(base, value)) {
    const changes = listChanges(base, value);
    if (Object.keys(changes).length) out[path] = changes;
    for (const item of value) { const was = base.find((b) => nameOf(b) === nameOf(item)); if (was) diff(was, item, child(path, nameOf(item), true), out); }
    return out;
  }
  const keys = childKeys(base, value), list = Array.isArray(value);
  if (!keys) out[path] = value;
  else keys.forEach((k, i) => diff(base[list ? i : k], value[list ? i : k], child(path, k, list), out));
  return out;
}
// What differs between two values of a datablock, [{ path, before, after }]: a named list's items by name (its added,
// removed and reordered items as after's { added, removed, order }), anything else at the deepest path that changed
export const changesOf = (a, b) => Object.entries(diff(a ?? {}, b ?? {})).map(([path, after]) => {
  const keys = keysIn(a ?? {}, parsePath(path)), before = keys && getAt(a, keys);
  return { path, before: isChanges(before, after) ? undefined : before, after };
});

// A datablock with changes (changesOf's) applied: a named list's as a linked list's override applies, a value only where
// it is still as the change found it. What cannot apply is kept out and reported, as a link's conflicts are.
export function applyChanges(block, changes, report) {
  return [...changes].sort((a, b) => parsePath(a.path).length - parsePath(b.path).length).reduce((b, { path, before, after }) => {
    const keys = keysIn(b, parsePath(path)), at = keys && getAt(b, keys);
    if (!keys) { report(`${path}: what it changes is no longer there`); return b; }
    if (isChanges(at, after)) return setAt(b, keys, merged(at, after, path, report));
    if (!same(at, before) && !same(at, after)) { report(`${path} changed here too: kept as it is`); return b; }
    return setAt(b, keys, after);
  }, block);
}

// A library's list with the project's changes to it. An added item whose name the library now has too is renamed, as
// Blender names a copy (an added id the library now has too is that one); one whose neighbour the library removed goes
// at the end. Each such conflict is reported.
function merged(list, { added = [], removed = [], order }, path, report) {
  const out = list.filter((x) => !removed.includes(nameOf(x)));
  if (order) {
    const slots = out.flatMap((x, i) => (order.includes(nameOf(x)) ? [i] : []));
    const sorted = slots.map((i) => out[i]).sort((a, b) => order.indexOf(nameOf(a)) - order.indexOf(nameOf(b)));
    slots.forEach((slot, k) => { out[slot] = sorted[k]; });
  }
  for (const { after, item } of added) {
    if (typeof item === 'string' && out.includes(item)) continue;
    const own = nameOf(item), name = freeName([...out, ...added.map((a) => a.item).filter((x) => x !== item)].map(nameOf), own);
    if (name !== own) report(`${child(path, own, true)} is local, and its library now has one of that name: the local one is renamed ${name}`);
    const at = after === null ? 0 : out.findIndex((x) => nameOf(x) === after) + 1, lost = !at && after !== null;
    if (lost) report(`${child(path, own, true)} followed ${after}, which its library no longer has: it is placed at the end`);
    out.splice(lost ? out.length : at, 0, name === own ? item : { ...item, name });
  }
  return out;
}
// a path's keys in a block, a list's items found by name; null when what holds it is not there
function keysIn(block, keys) {
  let at = block;
  const found = [];
  for (const k of keys) {
    if (!at || typeof at !== 'object') return null;
    const key = Array.isArray(at) && typeof k === 'string' ? at.findIndex((x) => nameOf(x) === k) : k;
    if (key === -1 || (Array.isArray(at) && key >= at.length)) return null;
    found.push(key); at = at[key];
  }
  return found;
}
// a block's keys with each item of a named list given by its name
const namedKeys = (block, keys) => keys.map((k, i) => { const list = getAt(block, keys.slice(0, i)); return Array.isArray(list) && namesOf(list) ? nameOf(list[k]) ?? k : k; });
const fields = ({ id, link, override, indirect, ...rest }) => rest;
const depth = ([path]) => parsePath(path).length;

// whether two datablocks of a type hold the same values, defaults filled in, whatever their ids, names and links
const bare = (type, v) => { const { id, name, link, override, ...rest } = schemaFor(type.schema, v).safeParse(v).data ?? v; return rest; };
export const sameValues = (type, a, b) => !!type && !!a && !!b && same(bare(type, a), bare(type, b));
// (the ids a datablock names renamed as a link's names map them: core/cycles.js renamedRefs, which knows every type's refs)
let renamed = (collection, values) => values;
export const defineRenaming = (rename) => { renamed = rename; };
const bases = new WeakMap(), migrated = new WeakMap();
// a library's values in their type's current form (core/doc.js migrate)
const current = (type, values) => (!type.migrate ? values : migrated.get(values) ?? migrated.set(values, type.migrate(values, values.id, () => undefined)?.values ?? values).get(values));
// the library's datablock as `id` reads it, its type's defaults filled in; undefined when its type refuses it. It takes
// the library's name when it has the library's id, or when the library is writable (the same datablock, not a copy).
function baseOf(type, block) {
  const values = renamed(type.collection, current(type, valuesOf(type.collection, block) ?? {}), block.link.names), byId = bases.get(values) ?? new Map();
  bases.set(values, byId);
  const name = block.link.id === block.id || libraries.get(block.link.library)?.write ? values.name ?? block.id : block.id;
  if (!byId.has(block.id)) byId.set(block.id, schemaFor(type.schema, values).safeParse({ ...values, id: block.id, name }).data);
  return byId.get(block.id);
}

// what a resolved block's override marks: the values it overrides and the items it added, each as keys in the block
function marksOf(block, override) {
  const overridden = [], local = [];
  for (const [path, value] of Object.entries(override)) {
    const keys = keysIn(block, parsePath(path));
    if (keys && isChanges(getAt(block, keys), value)) local.push(...(value.added ?? []).map(({ item }) => keysIn(block, [...keys, nameOf(item)])).filter(Boolean));
    else if (keys) overridden.push(keys);
  }
  return { overridden, local };
}

// An override without what changes nothing its library gives, defaults filled on both sides, so a default that
// rehydration or a schema change filled in never freezes over the library's later values
export function effective(type, base, override) {
  const settle = type.settle ?? ((b) => b), settled = settle(base);
  return Object.fromEntries(Object.entries(override).filter(([path, value]) => {
    const keys = keysIn(base, parsePath(path));
    return !keys || isChanges(getAt(base, keys), value) || !same(getAt(settle(setAt(base, keys, value)), keys), getAt(settled, keys));
  }));
}

// values with an override applied, shallowest path first: a named list's changes merged over its list (conflicts kept),
// a path the values lack kept in unused
export function overridden(values, override, conflicts = [], unused = {}) {
  return Object.entries(override).sort((a, b) => depth(a) - depth(b)).reduce((b, [path, value]) => {
    const keys = keysIn(b, parsePath(path)), at = keys && getAt(b, keys);
    if (!keys) { unused[path] = value; return b; }
    return setAt(b, keys, isChanges(at, value) ? merged(at, value, path, (c) => conflicts.push(c)) : value);
  }, values);
}
const resolved = new WeakMap(), links = new WeakMap();
// A datablock as readers see it: a linked one its library's values with its override applied, a local one itself.
// Undefined for a link its library cannot give. An override whose item its library no longer has is kept unused.
export function resolve(type, block) {
  if (!block?.link || !type) return block;
  const hit = resolved.get(block);
  if (hit?.generation === generation) return hit.block;
  const base = baseOf(type, block), override = block.override ?? {}, conflicts = [], unused = {};
  const out = base && (schemaFor(type.schema, valuesOf(type.collection, block)).safeParse({ ...overridden(base, override, conflicts, unused), id: block.id, link: block.link }).data ?? { ...base, link: block.link });
  if (out) links.set(out, { base, override, conflicts, unused, ...marksOf(out, override) });
  resolved.set(block, { generation, block: out });
  return out;
}

// Adding, removing or reordering a linked datablock's items, which only its local copy may do
export class NeedsLocalCopy extends Error {
  constructor(collection, id, path) {
    super(`${collection}["${id}"] is linked from its library: adding, removing or reordering ${path || 'its items'} needs a local copy (data.make_local_copy)`);
    this.block = [collection, id];
  }
}
// the first path where a block's own list of unnamed items (a list within an item, a mask's bones, is a value) has items
// added or removed since `was`: with no names, nothing tells which of the library's they are;
// a type's layout keys (interface data) never count
function structural(type, base, paths, block, was) {
  const listAt = (b, keys) => { const at = keysIn(b, keys); return at && getAt(b, at); };
  return paths.find((path) => {
    const keys = parsePath(path), theirs = listAt(base, keys), now = listAt(block, keys), then = listAt(was, keys) ?? theirs;
    if (keys.length > 1 || type.layout?.includes(keys[0]) || !Array.isArray(theirs) || !Array.isArray(now) || !Array.isArray(then)) return false;
    // (a list of ids, as the rules a Character follows, is toggles: its added, removed and reordered ids are overrides)
    if ([...theirs, ...now].every((x) => typeof x === 'string')) return false;
    // (a named list's items added, removed and reordered are kept as its changes by name, which follow the library's own)
    return !(namesOf(now) && namesOf(then)) && now.length !== then.length && [...then, ...now].some(isObject);
  });
}

// A datablock as it is stored: a linked one its link and what differs from its library, a local one itself (as is
// when it is stored already). What `before` kept unused stays while the block has no item at its path again.
export function store(type, block, before) {
  if (!block?.link || !type || block.override) return block;
  const { id } = block, link = taken(type.collection, block.link), { name, ...own } = fields(block), base = baseOf(type, { ...block, link }) ?? {};
  const unused = sameLink(before?.link, link) ? Object.entries(links.get(resolve(type, before))?.unused ?? {}).filter(([path]) => !keysIn(block, parsePath(path))) : [];
  // (a name that is only the id is no override; the id stands in where nothing named it)
  const changed = effective(type, base, diff(fields(base), name === id ? { ...own, name: base.name } : { ...own, name }));
  const path = structural(type, base, Object.keys(changed), block, sameLink(before?.link, link) ? resolve(type, before) : base);
  if (path !== undefined) throw new NeedsLocalCopy(type.collection, id, path);
  return { id, link, override: { ...changed, ...Object.fromEntries(unused) } };
}

// a new link to a library's datablock, as readers see it
export const linked = (type, id, link) => resolve(type, { id, link: taken(type.collection, link), override: {} });

// A link to a library the project only reads takes its values in as its base, so the project plays what it took in
// until it takes a change upstream: locked to the library's latest revision where it keeps revisions (another project, a
// template), else with the values themselves (the presets). One locked already, or linking Global (whose edits are the
// library's own), keeps its link. One stored before it took a base in takes the library's values now.
function taken(collection, link) {
  const library = libraries.get(link.library);
  if (link.base || link.version !== undefined || !library || library.write) return link;
  const latest = library.revisions?.revision(collection, link.id), values = !latest && library.block(collection, link.id);
  return latest ? { ...link, version: latest.n } : values ? { ...link, base: values } : link;
}
const sameLink = (a, b) => !!a && !!b && a.library === b.library && a.id === b.id && a.version === b.version;

// What its library changed since a link took its base in, as a reconciliation to offer: null when nothing did. changes:
// the library's ({ path, before, after }); next: the block as it reads with its edits over the library's values now;
// conflicts: where its edits and the library's meet ({ path, kind, mine, theirs }): a value both changed ('both'), an
// edit whose item the library removed ('gone'), and a list change that could not apply as it was ('list').
export function upstreamOf(type, block) {
  const { link } = block ?? {}, library = link && !libraries.get(link.library)?.write && libraries.get(link.library);
  const base = library && (link.base || link.version !== undefined) && valuesOf(type.collection, block), latest = base && library.block(type.collection, link.id);
  if (!latest || same(latest, base)) return null;
  const override = block.override ?? {}, next = resolve(type, { ...block, link: reconciled(type, block).link }), marks = links.get(next) ?? { conflicts: [], unused: {} };
  const both = Object.entries(override).flatMap(([path, mine]) => {
    const keys = keysIn(base, parsePath(path)), was = keys && getAt(base, keys), there = keysIn(latest, parsePath(path)), now = there && getAt(latest, there);
    return keys && there && !isChanges(was, mine) && !same(was, now) && !same(mine, now) ? [{ path, kind: 'both', mine, theirs: now }] : [];
  });
  const gone = Object.entries(marks.unused).map(([path, mine]) => ({ path, kind: 'gone', mine, theirs: undefined }));
  return { changes: changesOf(base, latest), next, conflicts: [...both, ...gone, ...marks.conflicts.map((c) => ({ path: c, kind: 'list' }))] };
}
// A link that takes its library's values now in as its base, keeping its edits but those at `theirs` (conflicts it
// gives up for the library's), as it is stored
export function reconciled(type, block, theirs = []) {
  const library = libraries.get(block.link.library), { version, base, ...link } = block.link, latest = library?.revisions?.revision(type.collection, link.id);
  const override = Object.fromEntries(Object.entries(block.override ?? {}).filter(([path]) => !theirs.includes(path)));
  return { id: block.id, link: version !== undefined && latest ? { ...link, version: latest.n } : { ...link, base: library?.block(type.collection, link.id) }, override };
}

const marks = (data, [collection, id]) => links.get(data[collection]?.[id]);
// whether the value at a data path is overridden: it, or what holds it, differs from its library
export const overriddenAt = (data, [collection, id, ...keys]) => !!marks(data, [collection, id])?.overridden.some((o) => within(o, keys));
// the values overridden at or within a data path, each as its keys in the block
export const overridesWithin = (data, [collection, id, ...keys]) => (marks(data, [collection, id])?.overridden ?? []).filter((o) => within(keys, o) || within(o, keys));
// the data path of the item the project added to a linked list that holds a data path, if one does
export function localItemAt(data, [collection, id, ...keys]) {
  const item = marks(data, [collection, id])?.local.find((l) => within(l, keys));
  return item && [collection, id, ...item];
}
// what a linked datablock's override cannot apply as it was to a list, as it was resolved
export const conflictsAt = (data, keys) => marks(data, keys)?.conflicts ?? [];
// the library's value at a data path in a linked datablock
export function libraryValueAt(data, [collection, id, ...keys]) {
  const block = data[collection]?.[id], base = links.get(block)?.base, at = base && keysIn(base, namedKeys(block, keys));
  return at ? getAt(base, at) : undefined;
}
// where the value at a data path in a linked datablock comes from: the library and block it links (`from`), and whether
// the project added it (`local`) or changed it (`custom`, the library's value `theirs`); null in a block of its own
export function sourceAt(data, keys) {
  const block = data[keys[0]]?.[keys[1]], link = links.has(block) && block.link;
  if (!link) return null;
  const from = `${libraries.get(link.library)?.label ?? link.library} › ${link.id}${link.version !== undefined ? ` r${link.version}` : ''}`;
  return { from, local: !!localItemAt(data, keys), custom: overriddenAt(data, keys), theirs: libraryValueAt(data, keys) };
}
// what a linked datablock's project made its own: values changed, items added and removed, and whether it reorders any
export function customOf(data, keys) {
  const m = marks(data, keys), lists = m ? Object.entries(m.override).filter(([path, v]) => isChanges(getAt(m.base, keysIn(m.base, parsePath(path)) ?? []), v)).map(([, v]) => v) : [];
  return m && { changed: m.overridden.length, added: m.local.length, removed: lists.reduce((n, c) => n + (c.removed?.length ?? 0), 0), reordered: lists.some((c) => c.order) };
}
// Reset to Library at a data path, as { keys, value } to set: an item the project added leaves its list, anything else
// takes its library's value
export function libraryReset(data, keys) {
  const item = localItemAt(data, keys), list = item?.slice(0, -1);
  return item ? { keys: list, value: getAt(data, list).filter((_, i) => i !== item.at(-1)) } : { keys, value: libraryValueAt(data, keys) };
}

// the items the project added to linked lists at or within a data path, by name
export const localWithin = (data, [collection, id, ...keys]) => (marks(data, [collection, id])?.local ?? [])
  .filter((l) => within(keys, l)).map((l) => nameOf(getAt(data, [collection, id, ...l])));
// a linked datablock's overrides that apply to nothing its library still has, as { path: value }
export const unusedAt = (data, keys) => marks(data, keys)?.unused ?? {};
// a named list's changes in its linked datablock's override
const changesAt = (data, [collection, id, ...keys]) => {
  const list = namedKeys(data[collection]?.[id], keys);
  return Object.entries(marks(data, [collection, id])?.override ?? {}).find(([path, v]) => isObject(v) && same(parsePath(path), list))?.[1];
};
// the library's items a linked list leaves out, by name
export function removedAt(data, keys) {
  const theirs = libraryValueAt(data, keys);
  return (changesAt(data, keys)?.removed ?? []).filter((name) => theirs?.some((x) => nameOf(x) === name));
}

// A linked datablock's override with f(path, value) for each of its values, undefined dropping it, as { keys, value }
// to set; null when nothing changed
function overrideEdit(data, [collection, id], f) {
  const before = marks(data, [collection, id])?.override ?? {};
  const after = Object.fromEntries(Object.entries(before).flatMap(([path, value]) => { const v = f(path, value); return v === undefined ? [] : [[path, v]]; }));
  return same(before, after) ? null : { keys: [collection, id, 'override'], value: after };
}
// Reset to Library of everything at or within a data path: a list's added, removed and reordered items and its items'
// overrides, or a datablock's every override
export function overrideReset(data, [collection, id, ...keys]) {
  const named = namedKeys(data[collection]?.[id], keys);
  return overrideEdit(data, [collection, id], (path, value) => (within(named, parsePath(path)) ? undefined : value));
}
// a linked datablock's override without its unused ones
export const unusedReset = (data, keys) => overrideEdit(data, keys, (path, value) => (path in unusedAt(data, keys) ? undefined : value));
// a library item a linked list removed, named by its data path (a list and the item's name), back in its library place
export function overrideRestore(data, [collection, id, ...keys]) {
  const list = namedKeys(data[collection]?.[id], keys.slice(0, -1)), name = keys.at(-1);
  const restored = ({ removed, ...changes }) => {
    const rest = removed.filter((n) => n !== name);
    return rest.length ? { ...changes, removed: rest } : Object.keys(changes).length ? changes : undefined;
  };
  return overrideEdit(data, [collection, id], (path, value) => (value?.removed?.includes(name) && same(parsePath(path), list) ? restored(value) : value));
}

// An override that holds a named list whole, as projects stored lists of ids before, as that list's changes from its
// library's list now. The library's items it lacks stay: nothing tells a removal from an item the library added later.
export function perItem(base, override) {
  return Object.entries(override).reduce((out, [path, value]) => {
    const keys = Array.isArray(value) && keysIn(base, parsePath(path)), list = keys && getAt(base, keys);
    if (!named(list, value)) return { ...out, [path]: value };
    const { [path]: { removed, ...changes } = {}, ...items } = diff(list, value, path);
    return { ...out, ...items, ...(Object.keys(changes).length && { [path]: changes }) };
  }, {});
}

// a stored linked datablock checked: its link and override, a whole named list in it made per item and what changes
// nothing dropped, whether its
// library has it and what of it conflicts
export function checkLink(type, id, block) {
  const parsed = Linked.safeParse(block);
  if (!parsed.success) return { problem: parsed.error.issues[0].message };
  const { link } = parsed.data, linked = { id, ...parsed.data };
  if (!libraries.has(link.library)) return { block: linked, problem: `the library ${link.library} is not loaded` };
  if (!valuesOf(type.collection, linked)) return { block: linked, problem: `${link.library} has no ${type.collection}["${link.id}"]${link.version === undefined ? '' : ` revision ${link.version}`} to link` };
  const base = baseOf(type, linked) ?? {}, kept = { ...linked, override: effective(type, base, perItem(base, linked.override)) };
  const { conflicts = [], unused = {} } = links.get(resolve(type, kept)) ?? {};
  return { block: kept, problem: [...conflicts, ...Object.keys(unused).map((path) => `${path} is kept unused: its library no longer has what it overrides`)].join('; ') || null };
}
