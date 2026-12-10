// zod for a game: a package's data is parsed when it is exported, so in a game a schema only fills defaults where the
// runtime builds data of its own. Nothing is validated. Schemas keep zod's shape (def.type, def.innerType, shape,
// meta()) for the modules that walk them.
const make = (def, extra = {}) => Object.assign(Object.create(Schema), { def }, extra);
const wrap = (type, inner, extra = {}) => make({ type, innerType: inner, ...extra });
const absent = (v) => v === undefined;
const copy = (v) => (v && typeof v === 'object' ? structuredClone(v) : v);

const fill = {
  default: (d, v) => (absent(v) ? copy(typeof d.defaultValue === 'function' ? d.defaultValue() : d.defaultValue) : fillOf(d.innerType, v)),
  prefault: (d, v) => fillOf(d.innerType, absent(v) ? copy(d.defaultValue) : v),
  catch: (d, v) => (absent(v) ? copy(typeof d.catchValue === 'function' ? d.catchValue() : d.catchValue) : fillOf(d.innerType, v)),
  optional: (d, v) => (absent(v) ? v : fillOf(d.innerType, v)),
  nullable: (d, v) => (v === null ? v : fillOf(d.innerType, v)),
  lazy: (d, v) => fillOf(d.getter(), v),
  array: (d, v) => (Array.isArray(v) ? v.map((x) => fillOf(d.element, x)) : v),
  tuple: (d, v) => (Array.isArray(v) ? v.map((x, i) => fillOf(d.items[i] ?? d.rest, x)) : v),
  record: (d, v) => (v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillOf(d.valueType, x)])) : v),
  // (a union fills as its first member of the value's own type)
  union: (d, v) => fillOf(d.options.find((o) => sameType(o, v)), v),
  object: (d, v, s) => {
    if (!v || typeof v !== 'object') return v;
    const out = d.loose ? { ...v } : {};
    for (const [k, child] of Object.entries(s.shape)) { const x = fillOf(child, v[k]); if (!absent(x)) out[k] = x; }
    return out;
  },
};
// (then each overwrite in order, as zod 4 runs them after parsing, the type kept)
const fillOf = (s, v) => {
  const out = s && fill[s.def.type] ? fill[s.def.type](s.def, v, s) : v;
  return s?.def.overwrites ? s.def.overwrites.reduce((x, f) => f(x), out) : out;
};
const PLAIN = { string: 'string', number: 'number', boolean: 'boolean' };
const unwrapped = (s) => (s.def.innerType ? unwrapped(s.def.innerType) : s);
function sameType(s, v) {
  const t = unwrapped(s).def.type;
  return PLAIN[t] ? typeof v === PLAIN[t] : t === 'array' || t === 'tuple' ? Array.isArray(v) : t === 'object' || t === 'record' ? !!v && typeof v === 'object' && !Array.isArray(v) : true;
}

const Schema = {
  parse(v) { return fillOf(this, v); },
  safeParse(v) { return { success: true, data: fillOf(this, v) }; },
  default(value) { return wrap('default', this, { defaultValue: value }); },
  prefault(value) { return wrap('prefault', this, { defaultValue: value }); },
  catch(value) { return wrap('catch', this, { catchValue: value }); },
  catchall(rest) { return make({ ...this.def, loose: true, catchall: rest }, { shape: this.shape }); },
  optional() { return wrap('optional', this); },
  nullable() { return wrap('nullable', this); },
  array() { return make({ type: 'array', element: this }); },
  or(other) { return z.union([this, other]); },
  meta(m) { if (m === undefined) return this._meta; return Object.assign(Object.create(Object.getPrototypeOf(this)), this, { _meta: { ...this._meta, ...m } }); },
  describe(description) { return this.meta({ description }); },
  extend(shape) { return z.object({ ...this.shape, ...shape }); },
  partial() { return z.object(Object.fromEntries(Object.entries(this.shape).map(([k, s]) => [k, s.optional()]))); },
  unwrap() { return this.def.innerType; },
  overwrite(f) { return Object.assign(Object.create(Object.getPrototypeOf(this)), this, { def: { ...this.def, overwrites: [...(this.def.overwrites ?? []), f] } }); },
};
for (const check of ['min', 'max', 'int', 'positive', 'nonnegative', 'length', 'refine', 'superRefine', 'regex', 'finite']) Schema[check] = function () { return this; };

const leaf = (type) => () => make({ type });
// (an object's shape keeps its getters, so a schema may name itself, as zod's recursive objects do)
const object = (shape, loose = false) => make({ type: 'object', loose }, { shape });
export const z = {
  string: leaf('string'), number: leaf('number'), boolean: leaf('boolean'), unknown: leaf('unknown'), any: leaf('any'),
  literal: (value) => make({ type: 'literal', values: [value] }),
  enum: (values) => make({ type: 'enum', entries: Object.fromEntries(values.map((v) => [v, v])) }, { options: values }),
  object, looseObject: (shape) => object(shape, true),
  array: (element) => make({ type: 'array', element }),
  tuple: (items, rest) => make({ type: 'tuple', items, rest }),
  record: (keyType, valueType) => make({ type: 'record', keyType, valueType }),
  partialRecord: (keyType, valueType) => make({ type: 'record', keyType, valueType }),
  map: (keyType, valueType) => make({ type: 'map', keyType, valueType }),
  union: (options) => make({ type: 'union', options }),
  lazy: (getter) => make({ type: 'lazy', getter }),
  instanceof: (cls) => make({ type: 'custom', cls }),
  globalRegistry: { add() {}, get() {} },
};
export default z;
export const ZodType = Object;
