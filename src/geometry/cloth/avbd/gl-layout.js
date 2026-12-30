// The store's fields as lanes of RGBA texture pages for the WebGL 2 backend: a group per table and lane type, each
// three-wide field on a page of its own with a scalar in its fourth lane, then the other fields packed, a field wider
// than a page on whole pages. A table's row is a texel of each of its group's pages.
import { FIELDS } from "./layout.js";

// texels a texture row
export const TEXELS = 256;

/** { fields: [name, { group, lane, width }][], groups: { [group]: { pages, type, table } } } of a layout's fields */
export function glLayout(list = FIELDS) {
  const groups = {};
  const fields = [];
  const byGroup = new Map();
  for (const [name, array, table, width] of list) {
    const group = `${table}${array === "F" ? "F" : "I"}`;
    if (!byGroup.has(group)) byGroup.set(group, []);
    byGroup.get(group).push({ name, width });
    groups[group] = { table, type: array === "F" ? "f32" : "i32", pages: 0 };
  }
  for (const [group, list] of byGroup) {
    const singles = list.filter((f) => f.width === 1);
    let pages = 0;
    const place = (f, lane) =>
      fields.push([f.name, { group, lane, width: f.width }]);
    for (const f of list.filter((f) => f.width === 3)) {
      place(f, 4 * pages);
      const filler = singles.shift();
      if (filler) place(filler, 4 * pages + 3);
      pages++;
    }
    for (const f of list.filter((f) => f.width !== 1 && f.width !== 3)) {
      place(f, 4 * pages);
      pages += Math.ceil(f.width / 4);
    }
    for (let k = 0; k < singles.length; k++) {
      place(singles[k], 4 * pages + (k % 4));
      if (k % 4 === 3 || k === singles.length - 1) pages++;
    }
    groups[group].pages = pages;
  }
  return { fields, groups };
}
