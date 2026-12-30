// node exports/godot/types.mjs: Aya's data model in C#, generated from the zod schemas the game runtime registers, so a
// Godot user reads typed settings with their defaults and descriptions: each datablock type (Character, Clip, Input Map
// ...), each layer kind's settings and each pipeline method's settings, as records in addons/aya/types
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { metaOf } from '../../src/core/lazy.js';
import '../runtime/index.js';
import { types } from '../../src/core/doc.js';
import { stages, layerKinds } from '../../src/motion/stages.js';

const OUT = fileURLToPath(new URL('./addons/aya/types/', import.meta.url));
const words = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);
const pascal = (s) => words(s).map((w) => w[0].toUpperCase() + w.slice(1)).join('').replace(/^(\d)/, '_$1');
const singular = (s) => (/(ases|sses|uses|xes)$/.test(s) ? s.slice(0, -2) : s.endsWith('ies') ? `${s.slice(0, -3)}y` : s.endsWith('sses') || !s.endsWith('s') || s.endsWith('ss') ? s : s.slice(0, -1));
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const doc = (text, pad) => (text ? `${pad}/// <summary>${xml(text)}</summary>\n` : '');
const KEYWORDS = new Set(['base', 'event', 'object', 'string', 'params', 'in', 'out', 'ref', 'default', 'class', 'operator', 'checked', 'fixed', 'lock', 'override']);

// the C# types written, by name, and each schema's name once given (a schema shared by many fields is one type)
const written = new Map(), named = new Map();
const inner = (s) => s.def.innerType ?? (s.def.type === 'lazy' ? s.def.getter() : null);
const core = (s) => (inner(s) ? core(inner(s)) : s);
const NUMBER = (s) => (s.def.checks ?? []).some((c) => c._zod?.def.check === 'number_format' && /int/.test(c._zod.def.format)) || s.format === 'safeint' ? 'int' : 'double';

function nameFor(schema, wanted) {
  if (named.has(schema)) return named.get(schema);
  let name = wanted, n = 2;
  while (written.has(name)) name = `${wanted}${n++}`;
  named.set(schema, name);
  written.set(name, null);
  return name;
}

// the C# type of a schema met as field `key` of type `owner`
function typeOf(s, owner, key) {
  const c = core(s), t = c.def.type;
  owner = owner.replace(/Settings$/, '');
  if (t === 'string') return 'string';
  if (t === 'number') return NUMBER(c);
  if (t === 'boolean') return 'bool';
  if (t === 'literal') return typeof c.def.values[0] === 'number' ? 'double' : typeof c.def.values[0] === 'boolean' ? 'bool' : 'string';
  if (t === 'enum') return enumOf(c, `${owner}${pascal(key)}`);
  if (t === 'object') return recordOf(c, pascal(singular(key)), owner);
  if (t === 'array') return `List<${typeOf(c.def.element, owner, singular(key))}>`;
  if (t === 'tuple') {
    const items = c.def.items.map((x) => typeOf(x, owner, key));
    return items.every((x) => x === items[0]) && ['double', 'int', 'string'].includes(items[0]) ? `${items[0]}[]` : 'JsonElement';
  }
  if (t === 'record') return `Dictionary<string, ${typeOf(c.def.valueType, owner, singular(key))}>`;
  return 'JsonElement';
}

function enumOf(s, wanted) {
  if (named.has(s)) return named.get(s);
  const name = nameFor(s, wanted);
  const members = s.options.map((v) => `    [Named("${v}")] ${pascal(v) || 'None'},\n`).join('');
  written.set(name, `${doc(metaOf(s).description, '')}[JsonConverter(typeof(NamedEnum<${name}>))]\npublic enum ${name}\n{\n${members}}\n`);
  return name;
}

// a value as a C# initializer for a field of `type`, or null when the type's own default is it
function literal(value, type, s) {
  if (value === undefined) return null;
  if (value === null) return 'null';
  if (type === 'string') return JSON.stringify(value);
  if (type === 'double' || type === 'int') return Number.isFinite(value) ? String(value) : value > 0 ? 'double.PositiveInfinity' : 'double.NegativeInfinity';
  if (type === 'bool') return String(value);
  if (/^(double|int|string)\[\]$/.test(type)) return `[${value.map((v) => literal(v, type.slice(0, -2))).join(', ')}]`;
  if (written.has(type) && core(s).def.type === 'enum') return `${type}.${pascal(value) || 'None'}`;
  if (type.startsWith('List<') && Array.isArray(value) && !value.length) return '[]';
  if (type.startsWith('Dictionary<') && value && !Object.keys(value).length) return '[]';
  if (written.has(type) && value && !Object.keys(value).length) return 'new()';
  return `AyaJson.Read<${type}>(${JSON.stringify(JSON.stringify(value))})`;
}

// a record for an object schema: its fields as init properties with zod's defaults
function recordOf(s, wanted, owner = '') {
  if (named.has(s)) return named.get(s);
  // (a type is never named as one of its own fields, which C# forbids)
  const own = Object.keys(s.shape).map(pascal), base = written.has(wanted) && owner ? `${owner}${wanted}` : wanted;
  const name = nameFor(s, own.includes(base) ? `${base}Entry` : base);
  const fields = Object.entries(s.shape).map(([key, field]) => {
    let type = typeOf(field, name, key), wrappers = [], w = field;
    for (; inner(w); w = inner(w)) wrappers.push(w.def);
    const fallback = wrappers.find((d) => d.type === 'default' || d.type === 'prefault' || d.type === 'catch');
    const value = fallback && (fallback.type === 'catch' ? fallback.catchValue : fallback.defaultValue);
    const given = typeof value === 'function' ? value() : value;
    const optional = !fallback && wrappers.some((d) => d.type === 'optional' || d.type === 'nullable') || given === null;
    if (optional && !type.endsWith('?')) type += '?';
    const init = literal(given, type.replace(/\?$/, ''), field) ?? (optional || ['double', 'int', 'bool'].includes(type) || written.get(type)?.startsWith('[JsonConverter') ? null : type === 'string' ? '""' : type === 'JsonElement' ? null : type.endsWith('[]') ? '[]' : 'new()');
    const prop = pascal(key), json = prop[0].toLowerCase() + prop.slice(1) === key ? '' : `[JsonPropertyName("${key}")] `;
    return `${doc(metaOf(field).description, '    ')}    ${json}public ${type} ${KEYWORDS.has(prop) ? `@${prop}` : prop} { get; init; }${init ? ` = ${init};` : ''}\n`;
  });
  written.set(name, `${doc(metaOf(s).description, '')}public sealed record ${name}\n{\n${fields.join('\n')}}\n`);
  return name;
}

const groups = {
  Blocks: [...types].map(([collection, t]) => [collection, t.schema, pascal(t.name), t.describe]),
  Layers: [...layerKinds].map(([kind, k]) => [kind, k.settings, `${pascal(kind)}Settings`, k.describe]),
  Methods: [...stages].flatMap(([stage, s]) => [...s.methods].map(([method, m]) => [`${stage}/${method}`, m.settings, `${pascal(stage)}${pascal(method)}Settings`, m.describe])),
};
mkdirSync(OUT, { recursive: true });
const HEAD = '// Generated by exports/godot/types.mjs from the zod schemas: edit the schemas, not this file.\n#nullable enable\nusing System.Collections.Generic;\nusing System.Text.Json;\nusing System.Text.Json.Serialization;\n\nnamespace Aya.Data;\n\n';
const registry = {};
for (const [file, list] of Object.entries(groups)) {
  const before = new Set(written.keys());
  for (const [key, schema, name, describe] of list) {
    const made = recordOf(core(schema), name);
    (registry[file] ??= []).push([key, made]);
    if (describe && !metaOf(schema).description) written.set(made, written.get(made).replace(/^(?!\/\/\/)/, doc(describe, '')));
  }
  const mine = [...written].filter(([n, text]) => !before.has(n) && text);
  writeFileSync(`${OUT}${file}.g.cs`, HEAD + mine.map(([, text]) => text).join('\n'));
  console.log(`${file}.g.cs: ${mine.length} types`);
}
// each type by what Aya calls it: a collection, a layer kind, a stage/method
const entries = (list) => list.map(([key, type]) => `        ["${key}"] = typeof(${type}),\n`).join('');
writeFileSync(`${OUT}Registry.g.cs`, `${HEAD.replace('using System.Text.Json;\nusing System.Text.Json.Serialization;\n', 'using System;\n')}/// <summary>Each generated type by what Aya calls it: a datablock collection, a layer kind, a pipeline stage/method</summary>
public static class Registry
{
${Object.entries(registry).map(([file, list]) => `    public static readonly Dictionary<string, Type> ${file} = new()\n    {\n${entries(list)}    };\n`).join('\n')}}
`);
