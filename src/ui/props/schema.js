// How a property's schema is drawn: its widget, label, description, default and number range.
import { metaOf, unwrap } from '../../core/doc.js';
import { formatPath, parsePath } from '../../core/paths.js';

const BIG = Number.MAX_SAFE_INTEGER, VECTOR_SIZES = [2, 3, 4];

const lengthOf = (s) => (s.def.type === 'tuple' ? s.def.items.length : s.def.checks?.find((c) => c._zod.def.check === 'length_equals')?._zod.def.length);
const isNumbers = (s) => (s.def.type === 'tuple' ? s.def.items : [s.def.element]).every((e) => unwrap(e).def.type === 'number');


// widgets a module registers for a schema's meta({ widget }), drawn in place of its kind's (the Action picker)
export const widgets = new Map();
export const widgetOf = (schema) => widgets.get(metaOf(schema).widget);

export function kindOf(schema) {
  const s = unwrap(schema), type = s?.def.type;
  const meta = metaOf(schema);
  if (type === 'record' && meta.settingsOf) return 'settings';
  if (type === 'number' || type === 'boolean' || type === 'enum' || type === 'record' || type === 'object') return type;
  if (type === 'string') return meta.options ? 'enum' : meta.ref ? 'ref' : meta.newId ? 'id' : 'text';
  if (type === 'array' || type === 'tuple') return VECTOR_SIZES.includes(lengthOf(s)) && isNumbers(s) ? 'vector' : 'list';
  return 'json';
}

// the datablocks a value names, by its schema's references, through its objects and lists: [{ kind, id }]
export function refsIn(schema, value) {
  const s = unwrap(schema), kind = metaOf(schema).ref;
  if (kind && typeof value === 'string') return value ? [{ kind, id: value }] : [];
  if (s?.def.type === 'object' && value) return Object.entries(s.shape).flatMap(([key, field]) => refsIn(field, value[key]));
  if (s?.def.type === 'array' && Array.isArray(value)) return value.flatMap((v) => refsIn(s.def.element, v));
  return [];
}
export const humanize = (key) => String(key).replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w|\s\w/g, (c) => c.toUpperCase());
export const labelOf = (key, schema) => metaOf(schema).title ?? humanize(key);
export const describe = (schema) => metaOf(schema).description ?? '';
// the names of a vector's fields
export const axesOf = (schema) => metaOf(schema).axes ?? ['X', 'Y', 'Z', 'W'];
// an enum option's description, from meta({ descriptions: { option: text } }) or a function giving them, as Blender's
// enum items carry one
export const describeOption = (schema, option) => { const d = metaOf(schema).descriptions; return (typeof d === 'function' ? d() : d)?.[option]; };
// an enum option's name, from meta({ names: { option: text } }), else its key made readable
export const nameOption = (schema, option) => metaOf(schema).names?.[option] ?? humanize(option);

export function numberSpec(schema) {
  const s = unwrap(schema), meta = metaOf(schema), int = !!s.isInt;
  const min = s.minValue > -BIG ? s.minValue : -Infinity, max = s.maxValue < BIG ? s.maxValue : Infinity;
  const log = meta.scale === 'log', slider = !log && Number.isFinite(min) && Number.isFinite(max);
  const step = meta.step ?? (int ? 1 : slider ? (max - min) / 100 : 0.1);
  return { int, min, max, slider, step, precision: meta.precision ?? (int ? 0 : 3), ...(log && { log }), ...(meta.unit && { unit: meta.unit }) };
}
export const clampTo = ({ int, min, max }, value) => Math.min(max, Math.max(min, int ? Math.round(value) : value));

// an enum's options, or a text field's from meta({ options: () => [...] }) when they change as things register
export const optionsOf = (schema) => metaOf(schema).options?.() ?? unwrap(schema).options;
// an enum's options listed but not yet offered, from meta({ unavailable: [...] })
export const unavailableOf = (schema) => metaOf(schema).unavailable ?? [];
export const shapeOf = (schema) => Object.entries(unwrap(schema).shape);
export const elementOf = (schema, index) => { const s = unwrap(schema); return s.def.type === 'tuple' ? s.def.items[index] ?? s.def.rest : s.def.element; };
export const valueSchemaOf = (schema) => unwrap(schema).def.valueType;
const sizeOf = (schema) => lengthOf(unwrap(schema));
export const childPath = (path, key) => path && formatPath([...parsePath(path), key]);

const FALLBACK = { number: (s) => clampTo(numberSpec(s), 0), boolean: () => false, text: () => '', ref: () => '', id: () => '', settings: () => ({}), enum: (s) => optionsOf(s)[0],
  vector: (s) => Array(sizeOf(s)).fill(0), list: () => [], record: () => ({}), object: () => ({}), json: () => null };
// The value Reset to Default gives: the schema's own default, else undefined where allowed, else a plain empty value.
export function defaultOf(schema) {
  const parsed = schema.safeParse(undefined);
  return parsed.success ? parsed.data : FALLBACK[kindOf(schema)](schema);
}

// A value as a field shows and copies it, and text read back into one (a paste), checked by its schema.
export const textOf = (value) => (typeof value === 'string' ? value : JSON.stringify(value));
export function parseAs(schema, text, evaluate) {
  const kind = kindOf(schema);
  const value = kind === 'number' ? clampTo(numberSpec(schema), evaluate(text)) : kind === 'text' || kind === 'enum' || kind === 'ref' || kind === 'id' ? text : kind === 'boolean' ? /^(true|1|on|yes)$/i.test(text.trim()) : JSON.parse(text);
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  return parsed.data;
}
