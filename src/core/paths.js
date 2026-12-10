// Data paths, as Blender writes them: actions["mantle"].axes.height, layers[2].weight
export const parsePath = (path) => [...path.matchAll(/\["([^"]+)"\]|\[(\d+)\]|\.?([A-Za-z_$][\w$]*)/g)].map(([, quoted, index, name]) => quoted ?? (index !== undefined ? +index : name));

export const formatPath = (keys) => keys.map((k, i) => (typeof k === 'number' ? `[${k}]` : i === 0 ? k : /^[A-Za-z_$][\w$]*$/.test(k) && i > 1 ? `.${k}` : `["${k}"]`)).join('');

// A list item's identity: itself if a string, else its name, else its stable id (a transition's)
export const itemName = (x) => (typeof x === 'string' ? x : x?.name ?? x?.id);
// (a list item named in quotes, as Blender finds one in a collection by its name: layers["Look At"])
const indexOf = (root, k) => (Array.isArray(root) && typeof k === 'string' ? root.findIndex((x) => itemName(x) === k) : k);
export const getAt = (root, keys) => keys.reduce((v, k) => (v == null ? undefined : v[indexOf(v, k)]), root);

// A copy of `root` with the value at `keys` replaced, sharing everything off the path; undefined removes a key.
export const setAt = (root, keys, value) => {
  if (!keys.length) return value;
  const [named, ...rest] = keys, k = indexOf(root, named), copy = Array.isArray(root) ? [...root] : { ...root };
  if (k === -1) throw new Error(`no item named "${named}"`);
  const next = setAt(root?.[k] ?? (typeof rest[0] === 'number' ? [] : {}), rest, value);
  if (next === undefined && !Array.isArray(copy)) delete copy[k]; else copy[k] = next;
  return copy;
};

// a name none of `taken` has, as Blender names a copy name.001, name.002 and on
export function freeName(taken, base) {
  if (!taken.includes(base)) return base;
  for (let n = 1; ; n++) { const name = `${base}.${String(n).padStart(3, '0')}`; if (!taken.includes(name)) return name; }
}
