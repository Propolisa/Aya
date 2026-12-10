// shapes-seed: the object literals whose keys are known where they are made, each a shape: its keys in order, one
// shape per key list in a module, named from the source (the variable or property holding it, the function returning
// it, the call it is passed to). A literal { ...a, k: v } that starts with a spread is a copy, whose shape shapes-flow
// finds from `a`; one with a spread further on is a record once the spread is (spreadShapes). Gives up on a computed or
// numeric key, a repeated key, __proto__, a getter or setter. A method is a field holding its function value.
// A module's top class is a shape too: the keys its constructor gives `this` by `this.k = v` and
// Object.assign(this, { ... }) before anything reads `this` but a key already given (`this.joint = views(this.at, 3)`),
// a subclass's added to its base's. `this` in its methods
// is one, and each method is known by what it returns. Gives up on a class whose base is not a known class, and on
// every class of a family one of whose classes gives up; each is listed.
import { parents, walk } from '../ast.mjs';
import { sanitize } from '../emit.mjs';

const keyOf = (p) => (p.key.type === 'Identifier' ? p.key.name : p.key.type === 'StringLiteral' ? p.key.value : null);
const isIndexLike = (k) => /^(0|[1-9]\d*)$/.test(k);
const isPlain = (p) => (p.type === 'ObjectProperty' || (p.type === 'ObjectMethod' && p.kind === 'method')) && !p.computed && keyOf(p) !== null && !isIndexLike(keyOf(p)) && keyOf(p) !== '__proto__';

// the keys of a literal made with known keys, or null
function keysOf(n) {
  if (!n.properties.every(isPlain)) return null;
  const keys = n.properties.map(keyOf);
  return new Set(keys).size === keys.length ? keys : null;
}

// a literal that copies a value first: { ...a, k: v, ...b }
const isCopy = (n) => n.properties[0]?.type === 'SpreadElement' && n.properties.slice(1).every((p) => p.type === 'SpreadElement' || isPlain(p));

// ---- names, as C# reads them

const words = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);
// (a word in capitals, as a constant's name has, reads as a word: FEET is Feet)
const capital = (w) => (/^[A-Z0-9]+$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w[0].toUpperCase() + w.slice(1));
export const pascal = (s) => words(s).map(capital).join('').replace(/^(\d)/, '_$1') || 'Item';
// JsObject's and JsRecord's members, which a field may not hide
export const MEMBERS = new Set('Proto P Frozen Sealed Class Get Set Define DefineHidden DefineAccessor HasOwn Has Delete OwnKeys IsEnumerable EnumKeys GetOwnProperty DefineOwn IsCallable GetIndex SetIndex GetOwn Layout Fields Read Write Spread Num Bool Obj ObjectPrototype Equals GetHashCode ToString GetType MemberwiseClone Finalize ReferenceEquals'.split(' '));

const isFunction = (n) => /Function|Method/.test(n.type);
const enclosingFunction = (n, parent) => { let f = parent.get(n); while (f && !isFunction(f)) f = parent.get(f); return f ?? null; };

// a function's name: its own, or what holds it; null for an anonymous one
function functionName(fn, parent) {
  if (fn.id) return fn.id.name;
  if (fn.kind === 'constructor') return parent.get(parent.get(fn))?.id?.name ?? null;
  if (fn.key) return keyOf(fn);
  const p = parent.get(fn);
  if (p?.type === 'VariableDeclarator' && p.id.type === 'Identifier') return p.id.name;
  if (p?.type === 'ObjectProperty') return keyOf(p);
  if (p?.type === 'AssignmentExpression' && p.left.type === 'MemberExpression' && !p.left.computed) return p.left.property.name;
  return null;
}
// the nearest named function around a node, or the module's name
function ownerName(n, parent, mod) {
  for (let f = enclosingFunction(n, parent); f; f = enclosingFunction(f, parent)) { const name = functionName(f, parent); if (name) return name; }
  return mod.rel.replace(/^.*\//, '').replace(/\.[^.]*$/, '');
}

// the variable or property a value is given to, by name
function holderName(n, parent) {
  const p = parent.get(n);
  if (p?.type === 'VariableDeclarator' && p.init === n && p.id.type === 'Identifier') return p.id.name;
  if (p?.type === 'ObjectProperty' && p.value === n) return keyOf(p);
  if (p?.type === 'AssignmentExpression' && p.right === n) return p.left.type === 'Identifier' ? p.left.name : !p.left.computed ? p.left.property?.name ?? null : null;
  if (p && /Parenthesized|Logical|Conditional|Sequence/.test(p.type)) return holderName(p, parent);
  return null;
}

// the function a literal is the result of, or null
function resultOf(n, parent) {
  const p = parent.get(n);
  if (p?.type === 'ArrowFunctionExpression' && p.body === n) return p;
  if (p?.type === 'ReturnStatement') return enclosingFunction(p, parent);
  if (p && /Parenthesized|Logical|Conditional|Sequence/.test(p.type)) return resultOf(p, parent);
  return null;
}
// a variable that holds a call of the function: `let s = fresh()`
function callHolder(fn, parent) {
  const p = parent.get(fn), b = fn.id?._b ?? (p?.type === 'VariableDeclarator' && p.id.type === 'Identifier' ? p.id._b : null);
  for (const r of b?.refs ?? []) { const call = parent.get(r); if (call?.type === 'CallExpression' && call.callee === r && holderName(call, parent)) return { name: holderName(call, parent), at: call }; }
  return null;
}

// a call argument's name: what holds the call (through a chain of calls), with the callee's name: `moves: z.meta({...})`
function argumentName(n, parent) {
  const call = parent.get(n);
  if (!/CallExpression/.test(call?.type ?? '') || !call.arguments.includes(n)) return null;
  const callee = call.callee.type === 'Identifier' ? call.callee.name : !call.callee.computed ? call.callee.property?.name : null;
  let top = call;
  while (/CallExpression|MemberExpression/.test(parent.get(top)?.type ?? '')) top = parent.get(top);
  const held = holderName(top, parent);
  return held && callee ? pascal(held) + pascal(callee) : null;
}

// a variable's name as a type: a name of one or two letters says nothing, so its owner's state stands for it
const asTypeName = (name, at, parent, mod) => (name.length > 2 ? pascal(name) : pascal(ownerName(at, parent, mod)) + 'State');

// names for a literal's record, best first: the variable or property it is given to (or that holds the call of the
// function it is the result of), the function it is the result of, the function it is made in with its first keys
function candidateNames(n, keys, parent, mod) {
  const out = [], held = holderName(n, parent), fn = resultOf(n, parent);
  if (held) out.push(asTypeName(held, n, parent, mod));
  const call = fn && callHolder(fn, parent);
  if (call) out.push(asTypeName(call.name, call.at, parent, mod));
  if (fn && functionName(fn, parent)) out.push(pascal(functionName(fn, parent)) + 'Result');
  if (argumentName(n, parent)) out.push(argumentName(n, parent));
  const owner = pascal(ownerName(n, parent, mod));
  for (let i = 1; i <= keys.length; i++) out.push(owner + keys.slice(0, i).map(pascal).join(''));
  return out;
}

// a field name for each key: PascalCase, unique, not a member of the base class nor the class's own name
export function fieldNames(keys, cls) {
  const taken = new Set([cls]), names = new Map();
  for (const k of keys) {
    let base = pascal(k), name = base, i = 2;
    if (MEMBERS.has(base) || sanitize(base) !== base) name = base = base + '_';
    while (taken.has(name)) name = `${base}${i++}`;
    taken.add(name);
    names.set(k, name);
  }
  return names;
}

// each module's shapes, with every literal of one marked by n._shape, and every copy by n._copy
export function seedShapes(mods, resolve) {
  const shapes = [], takens = new Map();
  const takenOf = (m) => takens.get(m) ?? takens.set(m, new Set(['Init', 'Exports', ...m.an.root.bindings.keys()])).get(m);
  seedClasses(mods, resolve, shapes, takenOf);
  for (const m of mods) {
    if (!m.an) continue;
    m.shapeOfKeys = (keys, n) => {
      const k = JSON.stringify(keys), byKeys = (m.byKeys ??= new Map());
      if (!byKeys.has(k)) byKeys.set(k, newShape(m, keys, shapes.length, takenOf(m), candidateNames(n, keys, m.parent, m)));
      const s = byKeys.get(k);
      if (!shapes.includes(s)) shapes.push(s);
      s.sites.push(n);
      n._shape = s;
    };
    walk(m.ast.program, (n) => {
      if (n.type !== 'ObjectExpression') return;
      if (isCopy(n)) { n._copy = true; (m.spreadLiterals ??= []).push(n); return; }
      if (isSpreadRecord(n)) { (m.spreadLiterals ??= []).push(n); return; }
      const keys = keysOf(n);
      if (keys?.length) m.shapeOfKeys(keys, n);
    });
  }
  return shapes;
}

// ---- a literal with a spread past its first key: { a, ...rec, b }, or a copy adding keys: { ...rec, b }
// (a copy of a record that gives a key the record lacks)
const extendsRecord = (n, s) => s && n.properties.slice(1).some((p) => p.type !== 'SpreadElement' && !s.fields.has(keyOf(p)));
const isSpreadRecord = (n) => n.properties.slice(1).some((p) => p.type === 'SpreadElement') && n.properties.every((p) => p.type === 'SpreadElement' || isPlain(p));

// A literal spreading records in the middle, or a copy giving a key its record lacks, is a record too, once each spread is known to be a record of a shape with no
// keys added later: its keys are the literal's and the spread records' in JS's order. Gives up (a plain object) on a
// spread of anything else and on a key given twice. Answers whether a literal became a record.
export function spreadShapes(mods, typer, addsKeys) {
  let made = false;
  for (const m of mods) for (const n of m.spreadLiterals ?? []) {
    if (n._shape || n._spreadsGiveUp) continue;
    const parts = n.properties.map((p) => (p.type === 'SpreadElement' ? typer.typeOf(p.argument) : keyOf(p)));
    const spreads = n.properties.flatMap((p, i) => (p.type === 'SpreadElement' ? [parts[i]] : []));
    if (spreads.includes('?')) continue;
    const records = spreads.map(typer.shapeOf);
    if (n._copy && !extendsRecord(n, records[0])) continue;
    if (records.some((s) => !s || s.demoted || s.family || addsKeys(s))) { n._spreadsGiveUp = true; continue; }
    const keys = n.properties.flatMap((p, i) => (p.type === 'SpreadElement' ? typer.shapeOf(parts[i]).keys : [parts[i]]));
    if (new Set(keys).size !== keys.length) { n._spreadsGiveUp = true; continue; }
    n._spreads = n.properties.map((p, i) => (p.type === 'SpreadElement' ? parts[i] : null));
    n._copy = false;
    m.shapeOfKeys(keys, n);
    made = true;
  }
  return made;
}

// the first free name of the candidates (one the support library or a field holds is not free), else the last numbered
function newShape(mod, keys, id, taken, candidates) {
  const free = (x) => !taken.has(x) && !MEMBERS.has(x) && sanitize(x) === x && !keys.some((k) => pascal(k) === x);
  let name = candidates.find(free);
  for (let i = 2; !name; i++) if (free(candidates.at(-1) + i)) name = candidates.at(-1) + i;
  taken.add(name);
  const names = fieldNames(keys, name);
  const fields = new Map(keys.map((k) => [k, { key: k, cs: names.get(k), type: '?' }]));
  const cs = `${mod.cls}.${name}`;
  return { id, type: cs, mod, keys, name, cs, fields, sites: [], demoted: null };
}

// ---- classes

const isThisMember = (n) => n?.type === 'MemberExpression' && n.object.type === 'ThisExpression' && !n.computed;
const isObjectAssign = (callee) => callee.type === 'MemberExpression' && !callee.computed && callee.object.type === 'Identifier' && callee.object.name === 'Object' && !callee.object._b && callee.property.name === 'assign';
// Object.assign(this, { ... })
const isAssignThis = (call) => call?.type === 'CallExpression' && isObjectAssign(call.callee) && call.arguments.length === 2 && call.arguments[0].type === 'ThisExpression' && call.arguments[1].type === 'ObjectExpression';
// whether a node reads `this`, itself or in an arrow, other than a read of a key already given (`this.k`, not called
// and not written)
function readsThis(n, given = []) {
  const up = parents(n);
  let found = false;
  walk(n, (x) => {
    if (/Function/.test(x.type) && x.type !== 'ArrowFunctionExpression') return false;
    if (x.type === 'ThisExpression' && !readsGiven(x, up, given)) found = true;
    return !found;
  });
  return found;
}
function readsGiven(self, up, given) {
  const m = up.get(self), use = up.get(m);
  if (!isThisMember(m) || !given.includes(m.property.name)) return false;
  return !(use?.type === 'CallExpression' && use.callee === m) && !(/Assignment|Update/.test(use?.type) && (use.left === m || use.argument === m));
}

// the keys one constructor statement gives this, or null where it is another statement
function keysGiven(s, given) {
  const e = s.type === 'ExpressionStatement' ? s.expression : null;
  if (e?.type === 'AssignmentExpression' && e.operator === '=' && isThisMember(e.left) && !readsThis(e.right, given)) return [e.left.property.name];
  if (isAssignThis(e) && !readsThis(e.arguments[1], given)) return keysOf(e.arguments[1]);
  return null;
}

const isSuperCall = (s) => s?.type === 'ExpressionStatement' && s.expression.type === 'CallExpression' && s.expression.callee.type === 'Super';

// the keys a constructor gives this before anything reads it (after super(...), first in a subclass's)
function constructorKeys(ctor, sub) {
  const body = ctor?.body.body ?? [], keys = [];
  if (sub && !isSuperCall(body[0])) return keys;
  for (const s of body.slice(sub ? 1 : 0)) {
    const given = keysGiven(s, keys);
    if (!given && readsThis(s, keys)) break;
    for (const k of given ?? []) if (!keys.includes(k)) keys.push(k);
  }
  return keys;
}

// The top classes of every module as shapes, a subclass's record extending its base's: a class is one when it extends
// none and gives keys first, or extends a class that is one. A class extended by one that cannot be (its base is
// another expression, or a statement other than super(...) comes first) is not. Their bindings hold the JS class as
// `<Name>Class`, their records take the name.
function seedClasses(mods, resolve, shapes, takenOf) {
  const topClasses = (m) => [...m.an.root.bindings.values()].filter((b) => b.kind === 'class').map((b) => ({ m, b, node: b.node }));
  const classes = mods.filter((m) => m.an).flatMap(topClasses);
  const byBinding = new Map(classes.map((c) => [c.b, c]));
  const classOf = (e) => byBinding.get(e.type === 'Identifier' && e._b ? resolve(e._b) : null);
  // (a class's base: null for none, 'unknown' for one that is not a top class)
  const baseOf = (c) => (c.node.superClass ? classOf(c.node.superClass) ?? 'unknown' : null);
  // (whether a class may be a record: its base may, and no class extends it but ones that may)
  const may = new Map();
  const mayBe = (c) => {
    if (!may.has(c)) { may.set(c, false); const base = baseOf(c); may.set(c, base === null || (base !== 'unknown' && mayBe(base))); }
    return may.get(c);
  };
  const cannot = (c) => { for (let b = c; b && b !== 'unknown'; b = baseOf(b)) may.set(b, false); };
  for (const c of classes) if (!mayBe(c)) cannot(baseOf(c));
  // (a class made elsewhere, in a function or as a value, extending one)
  const top = new Set(classes.map((c) => c.node));
  for (const m of mods.filter((x) => x.an)) {
    walk(m.ast.program, (n) => { if (/^Class(Declaration|Expression)$/.test(n.type) && n.superClass && !top.has(n)) cannot(classOf(n.superClass)); });
  }
  const made = new Map();
  const make = (c) => {
    if (made.has(c)) return made.get(c);
    const base = baseOf(c), parent = base && base !== 'unknown' ? make(base) : null;
    const ctor = c.node.body.body.find((x) => x.kind === 'constructor'), own = constructorKeys(ctor, Boolean(base));
    const s = may.get(c) && (base ? parent : own.length) ? classShape(c, parent, own, ctor, shapes.length, takenOf(c.m)) : null;
    if (s) shapes.push(s);
    else if (own.length || base) (c.m.shapeNotes ??= []).push({ node: c.node, reason: `class instances stay V: ${whyNot(base, may.get(c))}` });
    made.set(c, s);
    return s;
  };
  for (const c of classes) make(c);
}

const whyNot = (base, may) => (base === 'unknown' ? 'its base is not a known class' : may ? 'its base is not a record' : 'a class extends it that cannot be a record');

function classShape({ m, b, node }, parent, own, ctor, id, taken) {
  taken.delete(b.name);
  taken.add(b.name + 'Class');
  const keys = [...(parent?.keys ?? []), ...own.filter((k) => !parent?.fields.has(k))];
  const s = newShape(m, keys, id, taken, [pascal(b.name)]);
  // (a base's fields are the subclass's, the same field)
  for (const [k, field] of parent?.fields ?? []) s.fields.set(k, field);
  s.keys = keys;
  Object.assign(s, { classNode: node, parent, children: [], own: keys.filter((k) => !parent?.fields.has(k)), methods: new Map() });
  parent?.children.push(s);
  s.family = parent?.family ?? [];
  s.family.push(s);
  s.assigned = (ctor?.body.body ?? []).filter((st) => isAssignThis(st.expression)).map((st) => st.expression.arguments[1]);
  for (const x of node.body.body) if (x.type === 'ClassMethod' && !x.static && !x.computed && x.kind === 'method') s.methods.set(x.key.name ?? x.key.value, { known: true, node: x, ret: '?' });
  m.knownFns.push(...s.methods.values());
  markThis(node, s);
  b.cs = b.cs + 'Class';
  b.shape = s;
  return s;
}

// `this` in a class's own methods and constructor, and the arrows in them
function markThis(cls, s) {
  for (const x of cls.body.body) {
    if (x.type !== 'ClassMethod' || x.static) continue;
    walk(x.body, (n) => {
      if (/Function|Method/.test(n.type) && n.type !== 'ArrowFunctionExpression') return false;
      if (n.type === 'ThisExpression') n._class = s;
    });
  }
}
