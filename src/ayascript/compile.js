// An Ayascript into the JavaScript its runtime runs, checked whole before anything runs. A line that starts with a name
// and no operator is a command line; any other line is JavaScript, and a file mixes the two freely. Each command line
// becomes one line calling the command it names, its values checked against the command's schema; then every call is
// awaited in order and every loop counted against the budget. Lines stay where they were, so errors point at the source.
import { parser } from '@lezer/javascript';
import { z } from 'zod';
import { commands } from '../core/commands.js';
import { metaOf, unwrap } from '../core/lazy.js';
import { readLine, LineError } from './line.js';
import { resolve, nearest } from './names.js';
import { builtins } from './builtins.js';
import { shorthands } from './shorthands.js';
import { factor, kindOf } from './units.js';
import { schemaOf, typeOf } from './vocabulary.js';

const KEYWORDS = new Set('let const var if else for while do return function class await async new delete typeof void throw try catch finally switch case break continue yield import export this super in of instanceof true false null undefined default with debugger'.split(' '));
const COMMAND = /^(\s*)(?:\$[A-Za-z_][\w$]*\s*=\s*)?([A-Za-z_][\w.]*)(?=\s|$)(.*)$/;
const JS_AFTER = /^\s*(?:[=(.;:?,]|\+\+|--|[-+*/%&|^]=|=>|$)/;
const REPEAT = /^(\s*)repeat\s+(.+?)(?:\s+as\s+(\$[A-Za-z_][\w$]*))?\s*\{\s*$/;
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunction', 'MethodDeclaration']);
const LOOPS = new Set(['ForStatement', 'WhileStatement', 'DoStatement']);

// the namespaces of the commands, as the JavaScript form calls them (view3d.view_lock({ ... }))
export const namespaces = () => {
  const out = {};
  for (const name of commands.keys()) { const [ns, ...rest] = name.split('.'); if (!KEYWORDS.has(ns)) (out[ns] ??= new Set()).add(rest.join('.')); }
  return out;
};
// the names a script calls as functions: shorthands and the words of the language
export const words = () => [...builtins.keys(), ...shorthands.keys()];

// ---- schemas: the field at a path, its fields, the ones a command cannot do without
const shapeOf = (schema) => { const s = unwrap(schema); return s?.def.type === 'object' ? s.shape : null; };
function fieldAt(schema, path) {
  let s = schema;
  for (const key of path) { const shape = shapeOf(s); if (!shape) return z.unknown(); s = shape[key]; if (!s) return null; }
  return s;
}
const required = (schema) => Object.entries(shapeOf(schema) ?? {}).filter(([, s]) => !s.safeParse(undefined).success).map(([k]) => k);
const elementOf = (schema, k) => { const s = unwrap(schema); return s?.def.type === 'array' ? s.def.element : s?.def.type === 'tuple' ? s.def.items[k] ?? s.def.rest : z.unknown(); };

// ---- a command line's target: the command (or word) it runs and how its values read
function targetOf(found) {
  if (found.kind === 'shorthand') {
    const c = commands.get(found.def.to);
    return { run: ['command', c.name], label: found.name, schema: c.input, positional: found.def.positional, under: found.def.under ? found.def.under.split('.') : [], fixed: found.def.fixed };
  }
  const { def } = found;
  return { run: [found.kind, found.name], label: found.name, schema: def.input, positional: def.positional ?? required(def.input), under: [], fixed: {}, rest: def.rest };
}

// a value's JavaScript, checked against its field when it is known as it is written
function valueCode(v, field, where, fail) {
  const meta = metaOf(field), check = (value) => {
    const r = field?.safeParse(value);
    if (r && !r.success) {
      const issue = r.error.issues[0];
      fail(`${where}: ${issue.message === 'Invalid input' ? `takes ${typeOf(schemaOf(field))}` : issue.message.replace(/^Invalid input: /, '')}`, v.col);
    }
    return JSON.stringify(value);
  };
  switch (v.kind) {
    case 'number': {
      if (!v.unit) return check(v.value);
      const f = factor(v.unit, meta.unit);
      if (f.error) { fail(`${where} ${f.error}`, v.col); return 'null'; }
      return check(+(v.value * f.factor).toPrecision(15));
    }
    case 'string': {
      if (v.code.startsWith('"') && /\$[A-Za-z_{]/.test(v.code)) return `\`${v.code.slice(1, -1).replace(/`/g, '\\`').replace(/\$(\{[^}]*\}|[A-Za-z_][\w$]*)/g, (_, name) => (name.startsWith('{') ? `\${${name.slice(1, -1)}}` : `\${$${name}}`))}\``;
      return v.code.startsWith('`') ? v.code : check(Function(`"use strict"; return ${v.code}`)());
    }
    case 'word': case 'ref': return check(v.value);
    case 'literal': return check(v.value);
    case 'variable': return v.code;
    case 'list': return `[${v.items.map((item, k) => valueCode(item, elementOf(field, k), where, fail)).join(', ')}]`;
    case 'expr': {
      if (meta.thunk) return `() => (${v.code})`;
      if (!v.unit) return `(${v.code})`;
      const f = factor(v.unit, meta.unit);
      if (f.error) fail(`${where} ${f.error}`, v.col);
      return `((${v.code}) * ${f.factor ?? 1})`;
    }
  }
}

// a command line's input as JavaScript: its values by position, by key, and by a word naming a field
function inputCode(target, args, failed) {
  let wrong = 0;
  const fail = (...a) => { wrong++; failed(...a); };
  const values = new Map(), rest = [], own = fieldAt(target.schema, target.under), fields = Object.keys(shapeOf(own) ?? {}), open = [...target.positional];
  const put = (path, v) => {
    const key = path.join('.');
    if (values.has(key)) fail(`${target.label} has ${key} twice`, v.col);
    values.set(key, { path, v });
  };
  for (let k = 0; k < args.length; k++) {
    const { key, value } = args[k];
    if (key) { put([...target.under, ...key.split('.')], value); continue; }
    if (value.kind === 'word' && fields.includes(value.value) && args[k + 1] && !args[k + 1].key) { put([...target.under, value.value], args[++k].value); open.splice(open.indexOf(value.value) >>> 0, open.includes(value.value) ? 1 : 0); continue; }
    if (target.rest) { rest.push(value); continue; }
    const unitKind = value.kind === 'number' && value.unit ? kindOf(value.unit) : null;
    const slot = open.find((f) => !values.has([...target.under, f].join('.')) && (!unitKind || kindOf(metaOf(fieldAt(own, [f])).unit) === unitKind || !metaOf(fieldAt(own, [f])).unit));
    if (!slot) { fail(`${target.label} takes ${target.positional.length ? `${target.positional.join(', ')} by position` : 'its values by name (key=value)'}`, value.col); continue; }
    open.splice(open.indexOf(slot), 1);
    put([...target.under, slot], value);
  }
  if (target.rest) values.set(target.rest, { path: [target.rest], v: { kind: 'list', items: rest, col: 0 } });
  // (each value at its place in the input, checked against its field)
  const tree = {};
  for (const { path, v } of values.values()) {
    const field = fieldAt(target.schema, path);
    if (!field) {
      const known = Object.keys(shapeOf(fieldAt(target.schema, path.slice(0, -1))) ?? {}), near = nearest(path.at(-1), known);
      fail(`${target.label} has no ${path.at(-1)}${near.length ? `: did you mean ${near.join(', ')}?` : known.length ? ` (it has ${known.join(', ')})` : ''}`, v.col);
      continue;
    }
    let at = tree;
    for (const key of path.slice(0, -1)) at = at[key] ??= {};
    at[path.at(-1)] = valueCode(v, field, path.join('.'), fail);
  }
  if (!wrong) for (const key of required(own)) if (!values.has([...target.under, key].join('.')) && !(key in target.fixed)) fail(`${target.label} needs ${key}`, 0);
  const code = (node) => `{ ${Object.entries(node).map(([k, v]) => `${JSON.stringify(k)}: ${typeof v === 'string' ? v : code(v)}`).join(', ')} }`;
  const fixed = Object.keys(target.fixed).length ? `...${JSON.stringify(target.fixed)}, ` : '';
  return fixed ? `{ ${fixed}${code(tree).slice(2)}` : code(tree);
}

// ---- statement positions: where a line may start a statement (no open bracket, or inside a block's braces)
function scanner() {
  const stack = [];
  let quote = null, comment = false, last = '';
  return {
    get atStatement() { return !quote && !comment && (!stack.length || stack.at(-1) === 'block'); },
    feed(line) {
      for (let k = 0; k < line.length; k++) {
        const c = line[k];
        if (comment) { if (c === '*' && line[k + 1] === '/') { comment = false; k++; } continue; }
        if (quote) { if (c === '\\') k++; else if (c === quote) quote = null; continue; }
        if (c === '/' && line[k + 1] === '/') break;
        if (c === '/' && line[k + 1] === '*') { comment = true; k++; continue; }
        if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
        if (c === '{') stack.push(/[)};{]$|=>$|^$|\b(else|try|finally|do)$/.test(last) ? 'block' : 'expr');
        else if (c === '(' || c === '[') stack.push('expr');
        else if (c === '}' || c === ')' || c === ']') stack.pop();
        if (!/\s/.test(c)) last = (/\w/.test(c) && /\w$/.test(last) ? last : last.slice(-1)) + c;
      }
      if (quote !== '`') quote = null;
      last = last ? last.slice(-8) : '';
    },
  };
}

/** A command line's head, [line, indent, name, rest], or null for a line of JavaScript. */
export const headOf = (text) => { const h = text.match(COMMAND); return h && !KEYWORDS.has(h[2]) && !(h[3].trim() && JS_AFTER.test(h[3])) ? h : null; };
export const isKeyword = (word) => KEYWORDS.has(word);

const looksLikeJs = (line) => !parser.parse(line).topNode.toString().includes('⚠');

// one line: as it was (JavaScript), a command line's call, or a repeat
function lineCode(text, n, fail) {
  const repeat = text.match(REPEAT);
  if (repeat) {
    const count = readLine(`repeat ${repeat[2]}`).args;
    if (count.length !== 1) { fail('repeat takes a count: repeat 4 { }, repeat 4 as $k { }', 0); return text; }
    const k = repeat[3] ?? `__k${n}`;
    return `${repeat[1]}for (let ${k} = 0, __n${n} = ${valueCode(count[0].value, z.number().int().min(0), 'repeat', fail)}; ${k} < __n${n}; ${k}++) {`;
  }
  const head = headOf(text);
  if (!head) return text;
  const found = resolve(head[2]);
  if (found.error) { if (!looksLikeJs(text)) fail(found.error, head[1].length); return text; }
  try {
    const line = readLine(text), target = targetOf(found);
    const call = `await __run(${JSON.stringify(target.run[0])}, ${JSON.stringify(target.run[1])}, ${inputCode(target, line.args, fail)}, ${n});`;
    return `${head[1]}${line.assign ? `${line.assign} = ` : ''}${call}`;
  } catch (e) {
    if (!(e instanceof LineError)) throw e;
    fail(e.message, e.col);
    return text;
  }
}

// ---- the JavaScript form: every call awaited in order, every loop and function counted, commands only where they run in order
// what an unreadable line needs: a command line after `if (...)` or `else` on the same line is the usual slip
const HEAD = /^(.*(?:\)|\belse))\s+([A-Za-z_][\w.]*)\b/;
function unreadable(code, pos) {
  const line = code.slice(code.lastIndexOf('\n', pos - 1) + 1, (code.indexOf('\n', pos) + 1 || code.length + 1) - 1), m = line.match(HEAD);
  return m && !resolve(m[2]).error ? `${m[2]} is a command line: put it on its own line inside { }, or call it, ${m[2]}(...)` : 'this does not read as a command line or JavaScript';
}

function finish(code, fail, at) {
  const tree = parser.parse(code), edits = [], spaces = namespaces(), called = new Set(words());
  const insideSync = (node) => {
    for (let p = node.parent; p; p = p.parent) if (FUNCTIONS.has(p.name)) return !p.node.getChild('async');
    return false;
  };
  const text = (node) => code.slice(node.from, node.to);
  const depth = (node) => { let d = 1; for (let p = node.parent; p; p = p.parent) d++; return d; };
  // the statement a call starts, if it starts one
  const statementOf = (node) => { for (let p = node.parent; p && p.from === node.from; p = p.parent) if (p.name === 'ExpressionStatement') return p; return null; };
  // `await f()` alone needs nothing; `(await f()).x` starting a statement in a list needs a `;` so the line above does not call it
  const awaited = (node) => {
    const statement = statementOf(node);
    if (statement && statement.from === node.from && statement.to === node.to + (text(statement).endsWith(';') ? 1 : 0)) return ['await ', ''];
    // (only the outermost call there opens the statement; one inside it, at the same place, follows its await)
    let outermost = true;
    for (let p = node.parent; p && p.from === node.from; p = p.parent) if (p.name === 'CallExpression') outermost = false;
    return [`${outermost && statement && /^(Script|Block)$/.test(statement.parent?.name) ? ';' : ''}(await `, ')'];
  };
  const runsCommand = (call) => {
    const callee = call.firstChild;
    if (callee?.name === 'VariableName') return called.has(text(callee)) || text(callee) === '__run';
    if (callee?.name !== 'MemberExpression') return false;
    const ns = callee.firstChild;
    return ns?.name === 'VariableName' && !!spaces[text(ns)];
  };
  const defined = new Set();
  tree.iterate({ enter: (ref) => { if (ref.name === 'VariableDefinition') defined.add(text(ref.node)); } });
  const declared = new Set([...called, '__run', '__tick', 'aya', 'native', 'run', ...defined]);
  tree.iterate({
    enter: (ref) => {
      const node = ref.node;
      if (node.type.isError) { fail(unreadable(code, node.from), 0, at(node.from)); return false; }
      if (node.name === 'MemberExpression' && node.parent?.name === 'CallExpression' && node.parent.firstChild.from === node.from && node.parent.firstChild.to === node.to) {
        const ns = node.firstChild, prop = node.lastChild;
        if (ns?.name === 'VariableName' && spaces[text(ns)] && prop?.name === 'PropertyName' && !spaces[text(ns)].has(text(prop))) {
          const near = nearest(text(prop), [...spaces[text(ns)]]);
          fail(`no command ${text(ns)}.${text(prop)}${near.length ? `: did you mean ${near.map((n) => `${text(ns)}.${n}`).join(', ')}?` : ''}`, 0, at(prop.from));
        }
      }
      // (a name no one declared that reads like a command group: the group meant)
      // (a command named and not called, as in return stop, is never meant)
      if (node.name === 'VariableName' && called.has(text(node)) && !defined.has(text(node)) && !(node.parent?.name === 'CallExpression' && node.parent.firstChild.from === node.from) && !(node.parent?.name === 'MemberExpression' && node.parent.firstChild.from === node.from)) {
        fail(`${text(node)} is a command: call it, ${text(node)}(), or give it a line of its own`, 0, at(node.from));
      }
      if (node.name === 'VariableName' && node.parent?.name === 'MemberExpression' && node.parent.firstChild.from === node.from && !text(node).startsWith('$') && !declared.has(text(node)) && !spaces[text(node)] && !(text(node) in globalThis)) {
        const near = nearest(text(node), Object.keys(spaces), 1);
        if (near.length) fail(`no ${text(node)}: did you mean ${near[0]}?`, 0, at(node.from));
      }
      if (node.name === 'AwaitExpression' && insideSync(node)) fail('a command runs in order only at the script\'s level and in its blocks and async functions: use for…of in place of forEach and map', 0, at(node.from));
      if (node.name === 'CallExpression') {
        const sync = insideSync(node);
        if (sync && runsCommand(node)) fail('a command runs in order only at the script\'s level and in its blocks and async functions: use for…of in place of forEach and map', 0, at(node.from));
        if (!sync && node.parent?.name !== 'AwaitExpression') { const [open, close] = awaited(node); edits.push([node.from, open, depth(node)], ...(close ? [[node.to, close, 0]] : [])); }
      }
      if (LOOPS.has(node.name) || FUNCTIONS.has(node.name)) {
        const body = node.lastChild;
        if (body?.name === 'Block') edits.push([body.from + 1, '__tick();', 0]);
        else if (LOOPS.has(node.name) && body) edits.push([body.from, '{__tick();', 0], [body.to, '}', 1]);
      }
    },
  });
  // (at one place, the deeper opened first, so the outer one reads first)
  edits.sort((a, b) => b[0] - a[0] || b[2] - a[2]);
  let out = code;
  for (const [pos, add] of edits) out = out.slice(0, pos) + add + out.slice(pos);
  return out;
}

/** An Ayascript's source as the JavaScript its runtime runs: { code, variables, errors: [{ line, col, message }] }. */
export function compile(source) {
  const errors = [], lines = source.replace(/\r\n?/g, '\n').split('\n'), scan = scanner(), out = [];
  lines.forEach((text, k) => {
    const fail = (message, col) => errors.push({ line: k + 1, col: col + 1, message });
    const code = scan.atStatement && text.trim() ? lineCode(text, k + 1, fail) : text;
    scan.feed(code); out.push(code);
  });
  const joined = out.join('\n'), starts = [0];
  for (let k = 0; k < joined.length; k++) if (joined[k] === '\n') starts.push(k + 1);
  const at = (pos) => { let line = starts.findLastIndex((s) => s <= pos); return { line: line + 1, col: pos - starts[line] + 1 }; };
  let code = '';
  if (!errors.length) code = finish(joined, (message, _, where) => errors.push({ ...where, message }), at);
  const variables = [...new Set(joined.match(/(?<![\w$.])\$[A-Za-z_][\w$]*/g) ?? [])];
  errors.sort((a, b) => a.line - b.line || a.col - b.col);
  return { code, variables, errors: errors.filter((e, k) => !k || e.line !== errors[k - 1].line) };
}
