// Scripts: the user's own code meeting one of Aya's contracts (a node kind, a layer kind, a stage method, a quality check
// or a rule situation), or a plain module the others import. A Script datablock holds its contract and its interface,
// the IR Groups and Clips use (src/motion/interface.js); its sources, one per language (js now), are kept as files beside
// it (scripts/<id>.js). A source may declare the interface itself (`export const node = { inputs, outputs, state }`),
// read statically, never by running it: then the source's is used and the datablock's ignored.
import { z } from 'zod';
import { defineType } from '../core/doc.js';
import { Interface, defaultOf, schemaOf } from '../motion/interface.js';
import { CATEGORIES } from '../motion/stages.js';
import { defineUses } from '../core/cycles.js';

export const CONTRACTS = {
  node: 'A node kind: step(ctx, inputs, state) gives its outputs each frame, as the built-in nodes do',
  layer: 'A layer kind for a layer stack, on the coefficients or the pose',
  method: 'A method for a stage of the motion pipeline',
  check: 'A quality check: a value over time for the Gym and the graphs',
  situation: 'A rule situation: what calls for an action and how well a move fits it',
  module: 'A plain module: helpers other scripts import',
  type: 'A socket type: what its sockets carry, made of a base type or named fields, with its own label, icon and colour; no source',
};

// (inputs as scripts declared them before the interface: their types as sockets)
const Legacy = z.object({ name: z.string(), type: z.string().default('number'), default: z.unknown().optional(), min: z.number().default(0), max: z.number().default(0), options: z.array(z.string()).default([]), description: z.string().default('') });
const LEGACY = { integer: 'number', boolean: 'bool', choice: 'enum' };
const fromLegacy = ({ name, type, default: value, min, max, options, description }) => ({ name, type: LEGACY[type] ?? type, description,
  ...(value !== undefined && { default: value }), ...(max > min && { min, max }), ...(type === 'choice' && { values: options.length ? options : [''] }) });

export const Script = defineType({
  name: 'Script', collection: 'scripts',
  describe: 'Your own code: a node kind, a layer kind, a stage method, a quality check, a rule situation, or a module the others import',
  doc: `Contracts: ${Object.entries(CONTRACTS).map(([k, d]) => `${k} (${d})`).join('; ')}. Its sources are files beside it, scripts/<id>.js; an id with slashes is a path of folders, and scripts import each other by relative path ('./util.js') and Aya's helpers as 'aya'. Editing a source reloads it at once, keeping the last version that worked when the new one fails. It registers under its id.`,
  schema: z.object({
    contract: z.enum(Object.keys(CONTRACTS)).optional().meta({ description: 'What it implements; when left out, a node if its source has step or declares a node, else a module', descriptions: CONTRACTS }),
    stage: z.string().default('pose').meta({ description: 'A layer\'s stage (coefficients or pose), or the pipeline stage a method does' }),
    interface: z.object({ ...Interface, label: z.string().optional().meta({ description: 'Its name in menus and on its node' }),
      category: z.enum(Object.keys(CATEGORIES)).optional().meta({ description: 'What it does, its Add menu submenu and header colour', descriptions: Object.fromEntries(Object.entries(CATEGORIES).map(([k, c]) => [k, c.describe])) }), state: z.unknown().default({}).meta({ description: 'The plain data a new instance starts from' }) }).default({ inputs: [], outputs: [], state: {} })
      .meta({ description: 'Its inputs, outputs and state: inputs are the settings of what it registers, set by drivers and links' }),
    socketType: z.object({
      label: z.string().optional().meta({ description: 'Its name in words, as tooltips read it; its id when empty' }),
      icon: z.string().default('shapes').meta({ description: "A lucide icon's name (crosshair, swords), drawn on its sockets zoomed in" }),
      colour: z.string().optional().meta({ description: "Its sockets' and wires' colour, a CSS colour; its base's when empty" }),
      base: z.string().optional().meta({ description: 'The type it is one of (a Trajectory a curve): it takes its values and is wired where that is' }),
      fields: z.array(z.object({ name: z.string(), type: z.string().default('number') }).catchall(z.unknown())).default([]).meta({ description: 'What it is made of when it has no base, each field a type of its own' }),
    }).optional().meta({ description: 'A socket type\'s: what it is and what it is made of' }),
    sources: z.record(z.string(), z.string()).default({}).meta({ description: 'Its source in each language, by file extension (js), kept as files beside it' }),
    inputs: z.array(Legacy).optional().meta({ description: 'Inputs as declared before the interface, read into it' }),
    source: z.string().optional().meta({ description: 'Its JavaScript as kept before sources, read as sources.js' }),
  }),
});

// a script's JavaScript
export const sourceOf = (script) => script?.sources?.js ?? script?.source ?? '';

// ---- the interface a source declares: `export const node = { ... }`, a plain literal read without running it
const DECLARED = /^\s*export\s+const\s+node\s*=\s*/m;
export function declaredOf(source) {
  const at = source.match(DECLARED); if (!at) return null;
  try { return literal(source, at.index + at[0].length).value; } catch { return null; }
}
// what a declared interface's sockets are: a type's name, or a socket's options
const socketsOf = (named = {}) => Object.entries(named).map(([name, s]) => ({ name, ...(typeof s === 'string' ? { type: s } : s) }));
const parsed = (d) => Interface.inputs.parse(socketsOf(d));
const canonical = (i) => JSON.stringify([Interface.inputs.parse(i.inputs), Interface.outputs.parse(i.outputs), i.state]);
// the interface used: the source's when it declares one, else the datablock's; `differs`: both declare one and they differ
export function interfaceOf(script) {
  const own = script.interface ?? { inputs: [], outputs: [], state: {} }, inputs = own.inputs?.length ? own.inputs : (script.inputs ?? []).map((i) => fromLegacy(Legacy.parse(i)));
  const block = { inputs, outputs: own.outputs ?? [], state: own.state ?? {} }, named = { label: own.label, category: own.category }, d = declaredOf(sourceOf(script));
  if (!d) return { ...block, ...named, declared: false, differs: false };
  const declared = { inputs: parsed(d.inputs), outputs: parsed(d.outputs), state: d.state ?? {} };
  const given = block.inputs.length || block.outputs.length, same = canonical(declared) === canonical(block);
  return { ...declared, label: d.label ?? named.label, category: d.category ?? named.category, describe: d.describe, declared: true, differs: !!given && !same };
}
// the contract it meets: its own, else a node when its source has step or declares one, else a module
export const contractOf = (script) => script.contract ?? (DECLARED.test(sourceOf(script)) || /^\s*export\s+function\s+step\b/m.test(sourceOf(script)) ? 'node' : 'module');

// the settings of its inputs: each field its type with its range and default, a bad value repaired to its default
export const settingsOf = (inputs) => z.object(Object.fromEntries(inputs.filter((s) => !['pose', 'tracks', 'curve', 'event', 'props', 'unknown'].includes(s.type))
  .map((s) => { const d = defaultOf(s); return [s.name, schemaOf(s).default(d).catch(d).meta({ description: s.description || s.name })]; })));

// ---- what a source imports: relative paths among the scripts, and 'aya'
const IMPORT = /^([ \t]*)import\s+([\s\S]*?)\s+from\s+(['"])([^'"]+)\3\s*;?/gm;
export const importsOf = (source) => [...source.matchAll(IMPORT)].map((m) => m[4]);
// a relative specifier from script `id` as the id it names ('tools/rope' importing '../util.js' names 'util')
export function resolveImport(id, spec) {
  if (!spec.startsWith('.')) return null;
  const parts = id.split('/').slice(0, -1);
  for (const p of spec.replace(/\.js$/, '').split('/')) { if (p === '..') parts.pop(); else if (p !== '.') parts.push(p); }
  return parts.join('/');
}
defineUses('scripts', (block) => importsOf(sourceOf(block)).flatMap((spec) => { const id = resolveImport(block.id ?? '', spec); return id ? [['scripts', id]] : []; }));
// the source with its imports as calls of `require` on the same lines: `import { a, b as c } from './x.js'` reads
// `const { a, b: c } = require('./x.js')`, so a line of an error is the line in its file
export const requiring = (source) => source.replace(IMPORT, (whole, space, what, _, spec) => {
  const lines = '\n'.repeat(whole.split('\n').length - 1), q = JSON.stringify(spec), bound = what.trim();
  if (bound.startsWith('* as ')) return `${space}const ${bound.slice(5).trim()} = require(${q});${lines}`;
  const [main, named] = bound.startsWith('{') ? [null, bound] : bound.split(/\s*,\s*(?=\{)/);
  const names = named ? named.replace(/[{}]/g, '').split(',').map((n) => n.trim()).filter(Boolean).map((n) => n.replace(/\s+as\s+/, ': ')) : [];
  return `${space}const { ${[...(main ? [`default: ${main}`] : []), ...names].join(', ')} } = require(${q});${lines}`;
});

// ---- a plain literal: objects, arrays, strings, numbers, true, false, null; keys bare or quoted, commas trailing
function literal(text, at) {
  const space = () => { while (/\s/.test(text[at]) || text.startsWith('//', at)) { if (text[at] === '/') at = text.indexOf('\n', at) + 1 || text.length; else at++; } };
  const value = () => {
    space();
    const c = text[at];
    if (c === '{' || c === '[') {
      const list = c === '[', out = list ? [] : {}; at++;
      for (space(); text[at] !== (list ? ']' : '}'); space()) {
        if (list) out.push(value());
        else {
          const quoted = text[at] === '"' || text[at] === "'", key = quoted ? value() : text.slice(at).match(/^[\w$]+/)[0];
          if (!quoted) at += key.length;
          space(); if (text[at++] !== ':') throw new Error('a key without a value');
          out[key] = value();
        }
        space(); if (text[at] === ',') at++;
      }
      at++; return out;
    }
    if (c === '"' || c === "'") { const end = text.indexOf(c, at + 1); const s = text.slice(at + 1, end); at = end + 1; return s; }
    const word = text.slice(at).match(/^(-?[\d.]+(e[-+]?\d+)?|true|false|null)/i)?.[0];
    if (!word) throw new Error(`not a plain value at ${at}`);
    at += word.length; return JSON.parse(word);
  };
  return { value: value(), end: at };
}
