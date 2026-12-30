// Fields that name other things, as Blender's ID pointers and registered enums: ref(kind) names a datablock of a
// collection or an entry of a registry, newId(collection) is a new datablock's id, and settingsOf(field) is the
// settings object of the entry another field names. Forms draw them as pickers and prefill them; call() checks them.
import { z } from 'zod';
import { metaOf, unwrap, withBuiltIns } from './doc.js';
import { freeName } from './paths.js';

const registries = new Map();
/** A registry's entries as references name them: (data) => [{ id, name, describe?, settings?: ZodObject, origin?: 'project' | 'global' | 'built-in' }] */
// (has(id): whether an id its entries do not list is one all the same, as a Clip of a motion library is)
const unlisted = new Map();
export const defineRefs = (kind, entries, has) => { registries.set(kind, entries); if (has) unlisted.set(kind, has); return kind; };

export const ref = (kind, description) => z.string().meta({ ref: kind, description });
export const ID = /^[\w.-]+$/;
export const newId = (collection, base, description = 'Its id, unique in the project: letters, digits, _, - and .') =>
  z.string().regex(ID, 'Use letters, digits, _, - and .').meta({ newId: collection, base, description });
export const settingsOf = (field, description = 'Its settings; those left out take their defaults') =>
  z.record(z.string(), z.unknown()).default({}).meta({ settingsOf: field, description });

const blocksOf = (data, kind) => Object.values(withBuiltIns(kind, data?.[kind])).map((b) => ({ id: b.id, name: b.name ?? b.id, block: b }));
// null when a registry is not known yet (still loading)
export const entriesOf = (kind, data) => (registries.has(kind) ? registries.get(kind)(data) : blocksOf(data, kind));
export const entryOf = (kind, id, data) => entriesOf(kind, data)?.find((e) => e.id === id);

// Blender's naming of a new datablock: the base if free, else base.001, base.002 and on
export const freeId = (data, collection, base) => freeName(Object.keys(data?.[collection] ?? {}), base);

const elementOf = (schema) => { const s = unwrap(schema); return s?.def.type === 'array' ? s.def.element : null; };
export const refOf = (schema) => metaOf(schema).ref ?? metaOf(elementOf(schema)).ref;

// what is wrong with a field's value beyond its schema: a reference to nothing, or a new id already taken
export function refIssue(schema, value, data) {
  const meta = metaOf(schema), kind = refOf(schema);
  if (meta.newId && value && data?.[meta.newId]?.[value]) return `${meta.newId}["${value}"] exists`;
  if (!kind || value === undefined || value === '') return '';
  const entries = entriesOf(kind, data), missing = entries && [value].flat().find((v) => v && !entries.some((e) => e.id === v) && !unlisted.get(kind)?.(v));
  return missing ? `no ${kind} "${missing}"` : '';
}

const shapeOf = (input) => Object.entries(unwrap(input).shape ?? {});

// the schema of a settingsOf field: the settings of the entry its sibling field names
export function settingsSchema(input, key, values, data) {
  const shape = unwrap(input).shape, field = metaOf(shape[key]).settingsOf;
  return field && entryOf(refOf(shape[field]), values[field], data)?.settings;
}
const defaultsOf = (schema) => (schema?.safeParse({}).data ?? {});

// what is wrong with each field of an input, by key: missing, refused by its schema, a reference to nothing, a taken id
export function inputIssues(input, values, data) {
  const issueOf = (key, s) => {
    const parsed = s.safeParse(values[key]);
    if (!parsed.success) return values[key] === undefined ? 'Required' : parsed.error.issues[0].message;
    const settings = settingsSchema(input, key, values, data)?.safeParse(values[key]);
    return settings?.success === false ? settings.error.issues[0].message : refIssue(s, values[key], data);
  };
  return Object.fromEntries(shapeOf(input).map(([key, s]) => [key, issueOf(key, s)]).filter(([, issue]) => issue));
}

// An input's values as a form first shows them: those given, a free id for a new datablock, a value suggested from the
// project (meta({ suggest: (data) => value })), the schema's defaults, and the defaults of the settings of the entry chosen
export function prefill(input, given, data) {
  const values = { ...given };
  for (const [key, s] of shapeOf(input)) {
    const meta = metaOf(s), parsed = s.safeParse(undefined);
    if (values[key] !== undefined) continue;
    if (meta.newId && !parsed.success) values[key] = freeId(data, meta.newId, meta.base ?? meta.newId);
    else if (meta.suggest) values[key] = meta.suggest(data);
    else if (parsed.data !== undefined) values[key] = parsed.data;
  }
  for (const [key] of shapeOf(input)) { const schema = settingsSchema(input, key, values, data); if (schema) values[key] = { ...defaultsOf(schema), ...values[key] }; }
  return values;
}

// An input's values with one field changed; the settings that follow it start again from the new entry's defaults
export function choose(input, values, key, value, data) {
  const next = { ...values, [key]: value };
  for (const [k, s] of shapeOf(input)) if (metaOf(s).settingsOf === key) next[k] = defaultsOf(settingsSchema(input, k, next, data));
  return next;
}

// each field of a value that names something, as visit(kind, name, keys): object fields, records, lists
export function walkRefs(schema, value, visit, keys = []) {
  const s = unwrap(schema), type = s?.def.type, kind = metaOf(schema).ref;
  if (kind && typeof value === 'string') visit(kind, value, keys);
  else if (type === 'object' && value && typeof value === 'object') Object.entries(s.shape).forEach(([k, c]) => walkRefs(c, value[k], visit, [...keys, k]));
  else if (type === 'record' && value && typeof value === 'object') Object.entries(value).forEach(([k, v]) => walkRefs(s.def.valueType, v, visit, [...keys, k]));
  else if (type === 'array' && Array.isArray(value)) value.forEach((v, i) => walkRefs(s.def.element, v, visit, [...keys, i]));
}

// the data paths (as keys) of every field that names a datablock, as Blender's ID users: object fields, records, lists
export function usersOf(data, types, collection, id) {
  const found = [];
  for (const [c, blocks] of Object.entries(data)) for (const [b, block] of Object.entries(blocks ?? {})) {
    if (types.get(c)) walkRefs(types.get(c).schema, block, (kind, name, keys) => { if (kind === collection && name === id) found.push(keys); }, [c, b]);
  }
  return found;
}
