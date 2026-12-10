// Items regrouped by hand, as plain data: groups are [{ items: [...], ...their own fields }], an item moved between
// them, into a new group or within its own. A group left empty is dropped.
const dropEmpty = (groups) => groups.filter((g) => g.items.length);
// the group and place an item is at, or null
export function placeOf(groups, item) {
  for (let g = 0; g < groups.length; g++) { const at = groups[g].items.indexOf(item); if (at >= 0) return { group: g, at }; }
  return null;
}
// an item moved to group `to` at `at` (its end where left out); `to` past the last group makes a new one, `made` its
// own fields
export function moveItem(groups, item, to, at = Infinity, made = {}) {
  const from = placeOf(groups, item); if (!from) return groups;
  const next = groups.map((g) => ({ ...g, items: g.items.filter((i) => i !== item) }));
  if (to >= next.length) next.push({ ...made, items: [] });
  const target = next[to], place = Math.min(from.group === to && from.at < at ? at - 1 : at, target.items.length);
  target.items.splice(place, 0, item);
  return dropEmpty(next);
}
// a group split before its item at `at`, the rest a new group after it (`made` its own fields)
export function splitGroup(groups, g, at, made = {}) {
  if (at <= 0 || at >= groups[g].items.length) return groups;
  return [...groups.slice(0, g), { ...groups[g], items: groups[g].items.slice(0, at) }, { ...made, items: groups[g].items.slice(at) }, ...groups.slice(g + 1)];
}
// group `b`'s items added to the end of group `a`'s
export function mergeGroups(groups, a, b) {
  if (a === b) return groups;
  return dropEmpty(groups.map((g, k) => (k === a ? { ...g, items: [...g.items, ...groups[b].items] } : k === b ? { ...g, items: [] } : g)));
}
