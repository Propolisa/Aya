// What datablocks use, and the cycles in it (docs/revisions.md): a datablock that uses itself, directly or through
// others, is found with its path (A uses B uses A), so what resolves it plays its defaults instead of looping. Uses are
// the fields that name a datablock (refs.js), and what a collection adds by defineUses (a layer's settings by its kind).
import { types, metaOf, unwrap } from './doc.js';
import { walkRefs } from './refs.js';
import { setAt } from './paths.js';
import { BUILTIN, builtInCollections, defineRenaming, libraries, resolve, stubOf } from './library.js';
import { defineIndirect } from './doc.js';

const extra = new Map();
// more that a collection's datablocks use: uses(block) gives [collection, id, keys] lists, keys the field's path in the
// block where it has one
export const defineUses = (collection, uses) => extra.set(collection, uses);

// the datablocks a datablock of a collection names, as [collection, id] pairs, whether the data has them or not: what a
// link brings with it, as Blender's does
export const needsOf = (collection, block) => refsOf(collection, block).map(([kind, id]) => [kind, id]);
// each as [collection, id, keys], keys the path of the field that names it
export function refsOf(collection, block) {
  const found = [];
  if (block && types.get(collection)) walkRefs(types.get(collection).schema, block, (kind, id, keys) => found.push([kind, id, keys]));
  if (block) found.push(...(extra.get(collection)?.(block) ?? []));
  return found;
}
// a datablock with the ids it names renamed as `names` maps them ("collection/id" to the id it reads instead), as a link
// to another library reads what it brought with it under the ids the project gave them
export const renamedRefs = (collection, block, names) => (!names ? block : refsOf(collection, block)
  .reduce((b, [kind, id, keys]) => (keys && names[`${kind}/${id}`] ? setAt(b, keys, names[`${kind}/${id}`]) : b), block));
defineRenaming(renamedRefs);

// (whether a collection's datablocks may name a built-in one: a field of its schema, or what defineUses adds)
const naming = new Map();
const namesAny = (schema, kinds, seen = new Set()) => {
  const s = unwrap(schema), d = s?.def;
  if (!d || seen.has(s)) return false;
  seen.add(s);
  return kinds.has(metaOf(schema).ref) || [...Object.values(d.type === 'object' ? s.shape : {}), d.valueType, d.element, ...(d.options ?? []), ...(d.items ?? [])].some((c) => c && namesAny(c, kinds, seen));
};
function namesBuiltIns(collection, kinds) {
  const key = `${collection}:${[...kinds].join()}`;
  if (!naming.has(key)) naming.set(key, extra.has(collection) || namesAny(types.get(collection)?.schema, kinds));
  return naming.get(key);
}
// The datablocks with those added that linked ones name, directly or through others, where the project has none and
// their library does, and the built-in ones its datablocks name that it has none of by their id, each read from its library as a link with no
// edits, marked indirect: what a library's datablock gains since it was linked plays with it, as Blender loads a linked
// datablock's own links with it. Each, and each collection it joins, stays the same object while nothing changed.
const named = new WeakMap();
const namedBy = (collection, block) => named.get(block) ?? named.set(block, needsOf(collection, block)).get(block);
const marked = new WeakMap(), joined = new Map(), NONE = {};
const indirect = (made) => marked.get(made) ?? marked.set(made, { ...made, indirect: true }).get(made);
// (a collection with its indirect datablocks, the one made before while they and its own are the same)
function joinedTo(collection, own, adds) {
  const by = joined.get(collection) ?? joined.set(collection, new WeakMap()).get(collection), was = by.get(own ?? NONE), ids = Object.keys(adds);
  if (was && ids.length === Object.keys(was.adds).length && ids.every((i) => was.adds[i] === adds[i])) return was.out;
  const out = { ...own, ...adds };
  by.set(own ?? NONE, { adds, out });
  return out;
}
export function withIndirect(data) {
  const adds = {};
  const has = (c, i) => !!(adds[c]?.[i] ?? data[c]?.[i]);
  const queue = Object.entries(data).flatMap(([c, blocks]) => Object.values(blocks ?? {}).filter((b) => b?.link).map((b) => [c, b, b.link.library]));
  const add = (k, i, library) => {
    const made = resolve(types.get(k), stubOf(library, i));
    if (!made) return;
    (adds[k] ??= {})[i] = indirect(made);
    queue.push([k, made, library]);
  };
  const builtIns = new Set(builtInCollections().filter((k) => types.get(k)));
  for (const [c, blocks] of Object.entries(data)) if (builtIns.size && namesBuiltIns(c, builtIns)) {
    for (const block of Object.values(blocks ?? {})) for (const [k, i] of namedBy(c, block)) if (builtIns.has(k) && !has(k, i) && libraries.get(BUILTIN).block(k, i)) add(k, i, BUILTIN);
  }
  while (queue.length) {
    const [c, block, library] = queue.pop(), lib = libraries.get(library);
    if (!lib) continue;
    for (const [k, i] of namedBy(c, block)) if (!has(k, i) && types.get(k) && lib.block(k, i)) add(k, i, library);
  }
  const collections = Object.keys(adds);
  return collections.length ? { ...data, ...Object.fromEntries(collections.map((k) => [k, joinedTo(k, data[k], adds[k])])) } : data;
}
defineIndirect(withIndirect);

// the datablocks one uses, as collection/id paths, among those the data has
export function usesOf(data, path) {
  const at = path.indexOf('/'), collection = path.slice(0, at), block = data[collection]?.[path.slice(at + 1)];
  return [...new Set(needsOf(collection, block).filter(([kind, id]) => data[kind]?.[id]).map(([kind, id]) => `${kind}/${id}`))];
}

// the first cycle through `start` (its path, start to start), or null; uses(path) gives what a path uses
export function cycleThrough(start, uses) {
  const seen = new Set();
  const walk = (path, trail) => {
    for (const next of uses(path)) {
      if (next === start) return [...trail, next];
      if (seen.has(next)) continue;
      seen.add(next);
      const found = walk(next, [...trail, next]);
      if (found) return found;
    }
    return null;
  };
  return walk(start, [start]);
}

// every cycle among a project's datablocks, each once, as its path (A uses B uses A)
export function cyclesIn(data) {
  const memo = new Map(), uses = (path) => memo.get(path) ?? memo.set(path, usesOf(data, path)).get(path), found = [], inCycle = new Set();
  for (const [collection, blocks] of Object.entries(data)) for (const id of Object.keys(blocks ?? {})) {
    const path = `${collection}/${id}`, cycle = !inCycle.has(path) && cycleThrough(path, uses);
    if (cycle) { cycle.forEach((p) => inCycle.add(p)); found.push(cycle); }
  }
  return found;
}
export const cycleText = (cycle) => cycle.join(' uses ');

// whether `from` may use `to` without closing a cycle: false when `to` uses `from`, directly or through others, so the
// use plays its inputs' defaults instead (what group expansion calls before it inlines a graph)
export const usable = (data, from, to) => from !== to && !reaches(data, to, from);
function reaches(data, from, target) {
  const seen = new Set([from]), queue = [from];
  while (queue.length) for (const next of usesOf(data, queue.shift())) { if (next === target) return true; if (!seen.has(next)) { seen.add(next); queue.push(next); } }
  return false;
}
