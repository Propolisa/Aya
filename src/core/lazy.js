// Lazy fields: bulk a type marks .meta({ lazy: true }) (a Recording's frames, a Clip's data), which a store may leave out
// until it is needed (store/global.js), the rest of a datablock read at once. A datablock read without them is checked
// against its type with those fields optional; read whole, against its type as it is.
const WRAPPERS = new Set(['optional', 'default', 'nullable', 'prefault', 'catch', 'readonly']);
export const unwrap = (schema) => (WRAPPERS.has(schema?.def.type) ? unwrap(schema.def.innerType) : schema);
// metadata set on a schema or on any wrapper around it, the outermost first
export const metaOf = (schema) => (schema ? { ...metaOf(schema.def.innerType), ...schema.meta?.() } : {});
const objectOf = (schema) => (unwrap(schema)?.def.type === 'object' ? unwrap(schema) : null);

// a schema's lazy fields as paths ('frames.poses')
export const lazyIn = (schema, at = '') => Object.entries(objectOf(schema)?.shape ?? {})
  .flatMap(([key, s]) => (metaOf(s).lazy ? [`${at}${key}`] : lazyIn(s, `${at}${key}.`)));

// a schema with its lazy fields optional, for a datablock read without them ($lazy)
const heads = new WeakMap();
export function headSchema(schema) {
  if (!heads.has(schema)) heads.set(schema, loosened(schema));
  return heads.get(schema);
}
function loosened(schema) {
  const object = objectOf(schema);
  if (!object || !lazyIn(object).length) return schema;
  const out = object.extend(Object.fromEntries(Object.entries(object.shape).map(([key, s]) => [key, metaOf(s).lazy ? s.optional() : loosened(s)])));
  return object === schema ? out : out.optional();
}
// the schema a datablock's values are checked against
export const schemaFor = (schema, values) => (values?.$lazy ? headSchema(schema) : schema);
