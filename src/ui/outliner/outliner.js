// Blender's Outliner as data: its state (display mode, filter, open rows, selection) and the rows it shows, built from
// the document and the type registry, so every collection a feature registers appears without more code.
// Project mode lists each collection's datablocks; Data API mode walks every value by its data path.
import { reactive } from 'vue';
import { types } from '../../core/doc.js';
import { formatPath, parsePath } from '../../core/paths.js';
import { humanize, kindOf, labelOf, shapeOf, elementOf, valueSchemaOf } from '../props/schema.js';

export const MODES = { project: 'Project', data_api: 'Data API' };

// toggled: rows whose open state differs from the default (collections open, the rest closed). hovered: the row under the
// pointer, which commands act on as Blender's act on the element under the mouse. renaming: the row being renamed.
// scrollTo: a row the editor is asked to scroll into view.
export const outliner = reactive({ mode: 'project', filter: '', toggled: new Set(), selected: new Set(), active: null, hovered: null, renaming: null, scrollTo: null });

const isOpen = (state, path, depth) => (depth === 0) !== state.toggled.has(path);
const nameOf = (block) => block.name ?? block.id;
const byName = (a, b) => nameOf(a).localeCompare(nameOf(b));

// a value's children as [key, label, schema]: an object's fields in its schema's order (its name first, as Blender
// lists an ID's), a record's entries, a list's items
const nameFirst = ([a], [b]) => (b === 'name') - (a === 'name');
function childrenOf(schema, value) {
  if (value == null || typeof value !== 'object') return [];
  const kind = kindOf(schema);
  if (kind === 'object') return shapeOf(schema).filter(([k]) => k !== 'id' && value[k] !== undefined).sort(nameFirst).map(([k, s]) => [k, labelOf(k, s), s]);
  if (kind === 'record') return Object.keys(value).map((k) => [k, k, valueSchemaOf(schema)]);
  if (kind === 'list') return value.map((item, i) => [i, String(item?.name ?? item?.id ?? i), elementOf(schema, i)]);
  return [];
}
const EXPANDS = new Set(['object', 'record', 'list']);

// the rows under a value in Data API mode, open ones walked
function fieldRows(state, keys, schema, value, depth, out) {
  for (const [key, label, s] of childrenOf(schema, value)) {
    const at = [...keys, key], path = formatPath(at), v = value[key], expandable = !!s && EXPANDS.has(kindOf(s)) && childrenOf(s, v).length > 0;
    const open = expandable && isOpen(state, path, depth);
    out.push({ path, depth, label, kind: 'field', collection: keys[0], id: keys[1], expandable, open, schema: s, count: expandable ? childrenOf(s, v).length : undefined });
    if (open) fieldRows(state, at, s, v, depth + 1, out);
  }
}

// keeps the rows that match and the rows above them, as Blender's filter shows a match with its parents
function keepMatching(rows, filter) {
  const text = filter.toLowerCase(), kept = [];
  let need = -1;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i], hit = row.kind !== 'collection' && row.label.toLowerCase().includes(text);
    if (hit || row.depth < need) { kept.push(row); need = row.depth; }
  }
  return kept.reverse();
}

// The rows shown, top to bottom: { path, depth, label, kind: collection|block|field, collection, id, link, expandable, open, count }
export function outlinerRows(data, state = outliner) {
  const rows = [], filtering = !!state.filter.trim();
  for (const type of [...types.values()].sort((a, b) => a.collection.localeCompare(b.collection))) {
    const { collection } = type, blocks = Object.values(data[collection] ?? {}).sort(byName);
    const open = blocks.length > 0 && (filtering || isOpen(state, collection, 0));
    rows.push({ path: collection, depth: 0, label: humanize(collection), kind: 'collection', collection, expandable: blocks.length > 0, open, count: blocks.length });
    if (!open) continue;
    for (const block of blocks) {
      const path = formatPath([collection, block.id]), deep = state.mode === 'data_api', blockOpen = deep && isOpen(state, path, 1);
      rows.push({ path, depth: 1, label: nameOf(block), kind: 'block', collection, id: block.id, link: block.link, expandable: deep, open: blockOpen });
      if (blockOpen) fieldRows(state, [collection, block.id], type.schema, block, 2, rows);
    }
  }
  return filtering ? keepMatching(rows, state.filter.trim()) : rows;
}

// the datablock a row's data path is in, as [collection, id]
export const blockOf = (path) => parsePath(path).slice(0, 2);
// the paths of the rows that lead to a data path, so it can be shown
export const ancestorsOf = (path) => { const keys = parsePath(path); return keys.slice(0, -1).map((_, i) => formatPath(keys.slice(0, i + 1))); };
