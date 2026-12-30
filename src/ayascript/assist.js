// Help while writing an Ayascript, from its text alone: the completions at a place and what a word there means. Aya's
// code view and VS Code's extension both show these, each in its own way.
import { commands } from '../core/commands.js';
import { headOf, isKeyword as isJsKeyword } from './compile.js';
import { resolve } from './names.js';
import { kindOf, unitNames } from './units.js';
import { vocabulary, usage } from './vocabulary.js';

// the vocabulary by name, made again when commands are added
let known = null, size = -1;
export function lookup() {
  if (size !== commands.size) {
    const v = vocabulary(), all = [...v.builtins, ...v.shorthands, ...v.commands];
    known = { all, by: new Map(all.map((e) => [e.name, e])), spaces: new Set(v.commands.map((c) => c.name.split('.')[0])) };
    size = commands.size;
  }
  return known;
}
export const entryFor = (written) => { const found = resolve(written); return found.error ? null : lookup().by.get(found.name) ?? null; };
// the name a command line starts with, or null for a line of JavaScript
export const commandOf = (line) => { const head = headOf(line); return head && !resolve(head[2]).error ? head[2] : null; };
export const isKeyword = (word) => isJsKeyword(word) || word === 'repeat' || word === 'as';

const option = (e) => ({ label: e.name, kind: e.kind === 'builtin' ? 'keyword' : 'function', detail: usage(e), describe: e.describe });

/** What may be written at column `col` of `line` (forced: asked for, not typed): { from (column), options: [{ label,
 *  kind, detail, describe, insert? }] } or null. */
export function completionsAt(line, col, forced = false) {
  const before = line.slice(0, col), member = before.match(/([A-Za-z_]\w*)\.(\w*)$/);
  if (member && lookup().spaces.has(member[1]) && !commandOf(line)) {
    const ns = `${member[1]}.`;
    return { from: col - member[2].length, options: lookup().all.filter((e) => e.kind === 'command' && e.name.startsWith(ns))
      .map((e) => ({ ...option(e), label: e.name.slice(ns.length), insert: `${e.name.slice(ns.length)}({ })` })) };
  }
  const start = before.match(/^\s*(?:\$[A-Za-z_][\w$]*\s*=\s*)?([\w.]*)$/);
  if (start && (start[1] || forced)) return { from: col - start[1].length, options: lookup().all.map(option) };
  const entry = commandOf(line) && entryFor(commandOf(line));
  if (!entry) return null;
  if (/\d$/.test(before)) {
    // the units the field being written takes: by its key, else any field still to come in order
    const key = before.match(/([\w.]+)=[^\s=]*$/)?.[1], fields = key ? entry.fields.filter((f) => f.name === key) : entry.fields.filter((f) => (entry.positional ?? []).includes(f.name));
    const kinds = new Set(fields.map((f) => kindOf(f.unit)).filter(Boolean));
    return { from: col, options: unitNames.filter((u) => kinds.has(kindOf(u))).map((u) => ({ label: u, kind: 'unit', detail: kindOf(u), describe: '' })) };
  }
  const word = before.match(/(?:^|\s)([\w.]*)$/);
  if (!word) return null;
  const given = new Set([...line.matchAll(/(?:^|\s)([\w.]+)=/g)].map((m) => m[1]));
  return { from: col - word[1].length, options: entry.fields.filter((f) => !given.has(f.name))
    .map((f) => ({ label: `${f.name}=`, kind: 'field', detail: `${f.unit ?? f.type}${f.default !== undefined ? ` = ${JSON.stringify(f.default)}` : ''}`, describe: f.describe })) };
}

/** What the word at column `col` of `line` means: { from, to (columns), title, describe } or null. */
export function meaningAt(line, col) {
  let from = col, to = col;
  while (from > 0 && /[\w.$@-]/.test(line[from - 1])) from--;
  while (to < line.length && /[\w.$@=-]/.test(line[to]) && line[to] !== '=') to++;
  const word = line.slice(from, to).replace(/^\.+|\.+$/g, '');
  if (!word) return null;
  const name = commandOf(line), entry = name && entryFor(name);
  const field = entry && name !== word && entry.fields.find((f) => word === f.name);
  if (field) return { from, to, title: `${field.name}: ${field.unit ?? field.type}${field.default !== undefined ? ` = ${JSON.stringify(field.default)}` : ''}`, describe: field.describe };
  const e = entryFor(word);
  return e && { from, to, title: usage(e), describe: `${e.describe}${e.to ? ` (${e.to})` : ''}` };
}
