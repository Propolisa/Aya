// What datablocks use, and the cycles in it (docs/revisions.md): a datablock that uses itself, directly or through
// others, is found with its path (A uses B uses A), so what resolves it plays its defaults instead of looping. Uses are
// the fields that name a datablock (refs.js), and what a collection adds by defineUses (a layer's settings by its kind).
import { types } from './doc.js';
import { walkRefs } from './refs.js';

const extra = new Map();
// more that a collection's datablocks use: uses(block) gives [collection, id] pairs
export const defineUses = (collection, uses) => extra.set(collection, uses);

// the datablocks a datablock of a collection names, as [collection, id] pairs, whether the data has them or not: what a
// link brings with it, as Blender's does
export function needsOf(collection, block) {
  const found = [];
  if (block && types.get(collection)) walkRefs(types.get(collection).schema, block, (kind, id) => found.push([kind, id]));
  if (block) found.push(...(extra.get(collection)?.(block) ?? []));
  return found;
}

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
