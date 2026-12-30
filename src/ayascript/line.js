// One command line read into its parts: `[$name =] name value... key=value...`. A value is a number with an optional
// unit, a quoted string, a list ([a, b] or a,b), { an expression } (with an optional unit), a $variable, an @id, true,
// false, null or a bare word (a string). A key may be dotted (view.around=90) for a field inside another.
import { isUnit } from './units.js';

export class LineError extends Error {
  constructor(message, col) { super(message); this.col = col; }
}

const NUMBER = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i;
const VARIABLE = /^\$[A-Za-z_][\w$]*(?:\.[A-Za-z_$][\w$]*|\[\d+\])*$/;
const KEY = /^([A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)*)=/;
const CLOSE = { '{': '}', '[': ']', '(': ')' };

// the end of the bracketed text starting at `from` (its opener), strings in it skipped
function closing(text, from) {
  const stack = [];
  for (let k = from; k < text.length; k++) {
    const c = text[k];
    if (c === '"' || c === "'" || c === '`') { k = quoteEnd(text, k); continue; }
    if (CLOSE[c]) stack.push(CLOSE[c]);
    else if (c === stack.at(-1)) { stack.pop(); if (!stack.length) return k; }
  }
  throw new LineError(`${text[from]} is not closed`, from);
}
function quoteEnd(text, from) {
  for (let k = from + 1; k < text.length; k++) {
    if (text[k] === '\\') k++;
    else if (text[k] === text[from]) return k;
  }
  throw new LineError(`${text[from]} is not closed`, from);
}

// one value starting at `from`: [value, its end]
function valueAt(text, from) {
  const c = text[from];
  if (c === '"' || c === "'" || c === '`') { const end = quoteEnd(text, from); return [{ kind: 'string', code: text.slice(from, end + 1), col: from }, end + 1]; }
  if (c === '{') {
    const end = closing(text, from), unit = text.slice(end + 1).match(/^[a-z%]+/i)?.[0] ?? '';
    if (unit && !isUnit(unit)) throw new LineError(`no unit ${unit}`, end + 1);
    return [{ kind: 'expr', code: text.slice(from + 1, end).trim(), unit, col: from }, end + 1 + unit.length];
  }
  if (c === '[') { const end = closing(text, from); return [{ kind: 'list', items: listOf(text.slice(from + 1, end), from + 1), col: from }, end + 1]; }
  let end = from;
  while (end < text.length && !/\s/.test(text[end])) end++;
  const word = text.slice(from, end);
  return [word.includes(',') && !word.startsWith('$') ? { kind: 'list', items: listOf(word, from), col: from } : wordValue(word, from), end];
}
function listOf(text, at) {
  const items = [];
  for (let k = 0; k < text.length;) {
    while (k < text.length && /[\s,]/.test(text[k])) k++;
    if (k >= text.length) break;
    const c = text[k];
    if (c === '"' || c === "'" || c === '{' || c === '[') { const [v, end] = valueAt(text, k); items.push({ ...v, col: at + k }); k = end; continue; }
    let end = k;
    while (end < text.length && !/[\s,]/.test(text[end])) end++;
    items.push(wordValue(text.slice(k, end), at + k)); k = end;
  }
  return items;
}
function wordValue(word, col) {
  const number = word.match(NUMBER);
  if (number) {
    if (number[2] && !isUnit(number[2])) throw new LineError(`no unit ${number[2]} (units: m, cm, mm, s, ms, min, deg, rad, f, px, %)`, col);
    return { kind: 'number', value: +number[1], unit: number[2], col };
  }
  if (VARIABLE.test(word)) return { kind: 'variable', code: word, col };
  if (word.startsWith('@') && word.length > 1) return { kind: 'ref', value: word.slice(1), col };
  if (word === 'true' || word === 'false') return { kind: 'literal', value: word === 'true', col };
  if (word === 'null') return { kind: 'literal', value: null, col };
  // (brackets in a bare word mean a value worked out, not text)
  if (/[()]/.test(word)) throw new LineError(`${word} reads as text: write {${word}} for its value, or quote it`, col);
  return { kind: 'word', value: word, col };
}

// { assign, name, args: [{ key?, value }], col } of a line (its indent kept for columns)
export function readLine(text) {
  const head = text.match(/^(\s*)(?:(\$[A-Za-z_][\w$]*)\s*=\s*)?([A-Za-z_][\w.]*)/);
  const args = [];
  for (let k = head[0].length; k < text.length;) {
    while (k < text.length && /\s/.test(text[k])) k++;
    if (k >= text.length || text.startsWith('//', k)) break;
    const key = text.slice(k).match(KEY);
    const [value, end] = valueAt(text, key ? k + key[0].length : k);
    args.push({ key: key?.[1], value, col: k });
    k = end;
  }
  return { assign: head[2] ?? null, name: head[3], args, col: head[0].length - head[3].length };
}
