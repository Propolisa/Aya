// The height of the water's surface over or under a place in a World (contracts.js), or null where there is none
const REACH = 100;
export function waterOver(world, at) {
  const tops = (world?.markup?.(at, REACH) ?? []).filter((m) => m.tags.includes('water')).map((m) => m.at[1]);
  return tops.length ? Math.max(...tops) : null;
}
