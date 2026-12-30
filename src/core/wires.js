// Wires: the fields of a layer's settings that name another layer's output ("<layer>.<output>") or an input of the graph
// it is in, by their key, and the strings of a map of them by name (a Character's body inputs).
const WIRES = new Set(['input', 'by', 'geometry']), WIRE_MAPS = new Set(['inputs']);

// a value with its wires renamed in one pass, as Blender remaps an ID's users: `renames` maps a layer or an input to
// the name its wires take instead, the longest name a wire starts with winning
export function rewiredAll(value, renames) {
  if (Array.isArray(value)) return value.map((v) => rewiredAll(v, renames));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, WIRES.has(k) && typeof v === 'string' ? renamedWire(v, renames)
    : WIRE_MAPS.has(k) && v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([n, w]) => [n, typeof w === 'string' ? renamedWire(w, renames) : rewiredAll(w, renames)]))
      : rewiredAll(v, renames)]));
}
export const rewired = (value, from, to) => rewiredAll(value, new Map([[from, to]]));
function renamedWire(wire, renames) {
  let best = null;
  for (const from of renames.keys()) if ((wire === from || wire.startsWith(`${from}.`)) && from.length > (best?.length ?? -1)) best = from;
  return best === null ? wire : renames.get(best) + wire.slice(best.length);
}
