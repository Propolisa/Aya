// narrowing: TypeScript's narrowing on a literal discriminant. The members of the union are the records whose key k is
// always one string: every literal of the shape gives k that string and no write anywhere names k. Under a test
// `x.k === 'lit'` (an if's test, the left of &&, a conditional's test, or a conjunct of one), a name x of no known type
// whose possible records are known is the one member with that string, and its reads are that record's fields:
// `if (op.op === 'sample') sample(op, ...)` is `if (...) { EmitSampleOp emitSampleOp = (EmitSampleOp)op.O; sample(emitSampleOp, ...); }`.
// A name's possible records are followed (possible): a literal or a value of a record; a name given once from one; an
// item of an array (an index, a for-of, an iterating method's callback) made in the code, each item it is made with or
// given (a push, an item set) followed, a local function's returned array, a record's field of arrays, or a parameter of
// a function only ever called by its name, in any module, or of a class's method only ever called
// as this.method(...) in its class, each argument followed; a value of a class's own field of maps, made empty, by
// what is set into it. A literal whose record is not kept is still none of the others. Anything else (data a package holds)
// may be any object, so a layer of kind 'style' is not the kind defined as 'style'.
// Gives up on a name written or at a module's top, on a string two shapes share, and on a name whose records are not
// known or do not hold that one.
import { walk } from '../ast.mjs';

const isMember = (n) => n?.type === 'MemberExpression' && !n.computed;

// each `k=string` a discriminant takes, with the shapes that hold it
function members(mods, shapes) {
  const written = new Set();
  for (const m of mods) if (m.an) walk(m.ast.program, (n) => {
    const target = n.type === 'AssignmentExpression' ? n.left : n.type === 'UpdateExpression' || (n.type === 'UnaryExpression' && n.operator === 'delete') ? n.argument : null;
    if (isMember(target)) written.add(target.property.name);
  });
  const by = new Map();
  for (const s of shapes) if (!s.classNode && !s.demoted) for (const k of s.keys) {
    if (written.has(k)) continue;
    const values = new Set(s.sites.map((site) => site.properties.find((p) => p.type !== 'SpreadElement' && (p.key.name ?? p.key.value) === k)?.value).map((v) => (v?.type === 'StringLiteral' ? v.value : null)));
    const [value] = values;
    if (values.size === 1 && value !== null) by.set(`${k}=${value}`, [...(by.get(`${k}=${value}`) ?? []), s]);
  }
  return by;
}

// The records a value may be, by `possible(mods, resolve)(typer)` (resolve: an import's binding to the one it names): a
// set of their types, or null when it may be any object. What is walked once is kept across rounds; what is found is not.
const ITERATES = new Set(['filter', 'map', 'forEach', 'some', 'every', 'find', 'findLast', 'flatMap']);
const indexed = new WeakMap();
export function possible(mods, resolve) {
  const key = mods[0];
  if (!indexed.has(key)) {
    const parentOf = new Map(), pushes = [], callsOf = new Map(), fileOf = new Map(), passed = new Set(), starred = new Set(), named = new Map();
    for (const m of mods) if (m.an) {
      walk(m.ast.program, (n, p) => {
        parentOf.set(n, p);
        if (n.type === 'CallExpression' && isMember(n.callee) && n.callee.property.name === 'push') pushes.push(n);
        if (isMember(n)) named.set(n.property.name, [...(named.get(n.property.name) ?? []), n]);
      });
      for (const sc of m.an.scopes) for (const b of sc.bindings.values()) if (b.kind === 'import') {
        const to = resolve(b);
        if (to) callsOf.set(to, [...(callsOf.get(to) ?? []), ...b.refs]);
      }
      for (const b of m.an.root.bindings.values()) fileOf.set(b, m.file);
      for (const e of m.exports.values()) if (e.from) passed.add(`${e.from}#${e.name}`);
      for (const from of m.stars) starred.add(from);
    }
    indexed.set(key, { parentOf, pushes, callsOf, fileOf, passed, starred, named });
  }
  const { parentOf, pushes, callsOf, fileOf, passed, starred, named } = indexed.get(key);
  // (a function another module passes on, by name or all its exports, may be called from outside)
  const passedOn = (b) => starred.has(fileOf.get(b)) || passed.has(`${fileOf.get(b)}#${b.name}`);
  return (typer) => recordsOf(typer, parentOf, pushes, callsOf, passedOn, named);
}
function recordsOf(typer, parentOf, pushes, callsOf, passedOn, named) {
  const memo = new Map();
  const union = (sets) => (sets.some((x) => !x) ? null : new Set(sets.flatMap((x) => [...x])));
  const ofValue = (n) => {
    const t = typer.typeOf(n);
    if (typer.shapeOf(t)) return new Set([t]);
    // (a literal whose record is not kept is still none of the others)
    if (n.type === 'ObjectExpression') return new Set([n]);
    if (n.type === 'Identifier' && n._b) return ofBinding(n._b);
    if (n.type === 'MemberExpression' && n.computed) return itemsOf(n.object);
    if (n.type === 'CallExpression' && isMember(n.callee) && n.callee.property.name === 'get' && isMember(n.callee.object)) return mapValues(n.callee.object);
    return null;
  };
  const ofBinding = (b) => {
    if (memo.has(b)) return memo.get(b);
    memo.set(b, null);
    const out = b.writes.length ? null : b.of ? itemsOf(b.of) : b.init ? ofValue(b.init) : b.kind === 'param' ? callbackItems(b) ?? givenArgs(b) ?? methodArgs(b) : null;
    memo.set(b, out);
    return out;
  };
  // (the first parameter of a callback an array's iterating method is given: its items)
  const callbackItems = (b) => {
    const fn = parentOf.get(b.node), call = parentOf.get(fn);
    return fn?.params?.[0] === b.node && call?.type === 'CallExpression' && call.arguments[0] === fn && isMember(call.callee) && ITERATES.has(call.callee.property.name) && call.callee.property.name !== 'map' && call.callee.property.name !== 'flatMap' ? itemsOf(call.callee.object) : null;
  };
  // (a plain parameter of a function declared by name, or a const's arrow, and only ever called by it: what each call gives)
  const givenArgs = (b) => {
    const fn = parentOf.get(b.node), at = fn?.params?.indexOf(b.node) ?? -1, own = namedFn(fn);
    if (at < 0 || !own || own.writes.length || passedOn(own)) return null;
    const refs = [...own.refs, ...(callsOf.get(own) ?? [])], calls = refs.map((r) => parentOf.get(r));
    if (!refs.length || calls.some((c, k) => c?.type !== 'CallExpression' || c.callee !== refs[k] || !c.arguments[at] || c.arguments.some((a) => a.type === 'SpreadElement'))) return null;
    return union(calls.map((c) => ofValue(c.arguments[at])));
  };
  // (a plain parameter of a class's method that every call by its name makes as this.method(...) in that class, and that
  // is not otherwise taken from this: what each call gives)
  const methodArgs = (b) => {
    const fn = parentOf.get(b.node), at = fn?.params?.indexOf(b.node) ?? -1;
    if (at < 0 || fn.type !== 'ClassMethod' || fn.kind !== 'method' || fn.static || fn.computed) return null;
    const body = parentOf.get(fn), calledAs = (r) => parentOf.get(r)?.type === 'CallExpression' && parentOf.get(r).callee === r;
    const inClass = (r) => { let f = parentOf.get(r); while (f && (f.type === 'ArrowFunctionExpression' || !/Function|ClassMethod/.test(f.type))) f = parentOf.get(f); return parentOf.get(f) === body; };
    const refs = (named.get(fn.key.name) ?? []).filter((r) => calledAs(r) || r.object.type === 'ThisExpression');
    if (!refs.length || refs.some((r) => !calledAs(r) || r.object.type !== 'ThisExpression' || !inClass(r))) return null;
    const calls = refs.map((r) => parentOf.get(r));
    if (calls.some((c) => !c.arguments[at] || c.arguments.some((a) => a.type === 'SpreadElement'))) return null;
    return union(calls.map((c) => ofValue(c.arguments[at])));
  };
  // (the values of a class's field of maps, this.key, made empty and only used through its methods there, and given
  // values by no one else: what each .set gives)
  const mapValues = (field) => {
    const key = field.property.name, refs = named.get(key) ?? [], body = classOf(field);
    if (field.object.type !== 'ThisExpression' || !body) return null;
    const own = refs.filter((r) => r.object.type === 'ThisExpression' && classOf(r) === body), up = (r) => parentOf.get(r);
    const fresh = (v) => v.type === 'NewExpression' && v.callee.name === 'Map' && !v.arguments.length;
    const isSet = (r) => isMember(up(r)) && up(r).object === r && up(r).property.name === 'set' && up(up(r))?.type === 'CallExpression' && up(up(r)).callee === up(r);
    const used = (r) => (up(r)?.type === 'AssignmentExpression' && up(r).left === r ? fresh(up(r).right) : (isMember(up(r)) && up(r).object === r) || (up(r)?.type === 'ForOfStatement' && up(r).right === r));
    if (!own.every(used) || refs.some((r) => !own.includes(r) && isSet(r))) return null;
    const sets = own.filter(isSet).map((r) => up(up(r)));
    return sets.some((c) => c.arguments.length !== 2) ? null : union(sets.map((c) => ofValue(c.arguments[1])));
  };
  const classOf = (n) => { let f = parentOf.get(n); while (f && f.type !== 'ClassBody') f = parentOf.get(f); return f; };
  const namedFn = (fn) => {
    if (fn?.type === 'FunctionDeclaration') return fn.id?._b;
    const d = parentOf.get(fn);
    return fn?.type === 'ArrowFunctionExpression' && d?.type === 'VariableDeclarator' && d.init === fn ? d.id._b : null;
  };
  // each value put into an array a name holds: its pushes and the items it sets
  const putsInto = (b) => [...pushes.filter((c) => c.callee.object._b === b).flatMap((c) => c.arguments),
    ...b.refs.map((r) => parentOf.get(r)).filter((m) => m?.type === 'MemberExpression' && m.computed && parentOf.get(m)?.type === 'AssignmentExpression' && parentOf.get(m).left === m).map((m) => parentOf.get(m).right)];
  const itemsOf = (a) => {
    if (a.type === 'CallExpression' && isMember(a.callee) && a.callee.property.name === 'filter') return itemsOf(a.callee.object);
    if (a.type === 'CallExpression' && a.callee.type === 'Identifier') return returnedItems(a.callee._b);
    if (isMember(a) && !a.computed) return fieldItems(typer.typeOf(a.object), a.property.name);
    if (a.type !== 'Identifier' || !a._b || a._b.writes.length) return null;
    const b = a._b;
    if (b.picked) return fieldItems(typer.typeOf(b.picked.from), b.picked.key);
    if (b.kind === 'param') return pickedParam(b);
    if (b.init?.type !== 'ArrayExpression') return b.init ? itemsOf(b.init) : null;
    if (b.init.elements.some((e) => e?.type === 'SpreadElement')) return null;
    return union([...b.init.elements, ...putsInto(b)].map(ofValue));
  };
  // (a field a local function's parameter picks, `function weigh({ ops })`, from the record every call gives it)
  const pickedParam = (b) => {
    const p = parentOf.get(b.node), pattern = parentOf.get(p), fn = parentOf.get(pattern), at = fn?.params?.indexOf(pattern) ?? -1;
    if (p?.type !== 'ObjectProperty' || p.computed || pattern?.type !== 'ObjectPattern' || at < 0 || fn.type !== 'FunctionDeclaration' || !fn.id?._b) return null;
    const uses = fn.id._b.refs.map((r) => parentOf.get(r));
    if (!uses.length || uses.some((c, k) => c?.type !== 'CallExpression' || c.callee !== fn.id._b.refs[k])) return null;
    return union(uses.map((c) => (c.arguments[at] ? fieldItems(typer.typeOf(c.arguments[at]), p.key.name ?? p.key.value) : null)));
  };
  // (a local function's returned arrays)
  const returnedItems = (b) => {
    const fn = b?.kind === 'function' ? b.node : b?.init?.type === 'ArrowFunctionExpression' || b?.init?.type === 'FunctionExpression' ? b.init : null;
    if (!fn || b.writes.length) return null;
    if (fn.body.type !== 'BlockStatement') return itemsOf(fn.body);
    const returned = [];
    walk(fn.body, (n) => { if (n !== fn.body && /Function/.test(n.type)) return false; if (n.type === 'ReturnStatement') returned.push(n.argument); });
    return returned.length && returned.every(Boolean) ? union(returned.map(itemsOf)) : null;
  };
  // (a record's field of arrays: what its literals hold and what is pushed through a value of the record)
  const fieldItems = (type, key) => {
    const shape = typer.shapeOf(type);
    if (!shape) return null;
    const given = shape.sites.map((site) => site.properties.find((p) => p.type !== 'SpreadElement' && (p.key.name ?? p.key.value) === key)?.value);
    if (given.some((v) => v?.type !== 'ArrayExpression' || v.elements.some((e) => e?.type === 'SpreadElement'))) return null;
    // (a push through a value whose record is not known may be into this one)
    const mayBe = (o) => typer.typeOf(o) === type || !typer.shapeOf(typer.typeOf(o));
    const into = (o) => (isMember(o) && !o.computed ? o.property.name === key && mayBe(o.object) : o._b?.picked?.key === key && mayBe(o._b.picked.from));
    const pushed = pushes.filter((c) => into(c.callee.object)).flatMap((c) => c.arguments);
    return union([...given.flatMap((v) => v.elements), ...pushed].map(ofValue));
  };
  return (n) => (n._b ? ofBinding(n._b) : null);
}

// the keys a value may hold: a literal's own, or those of every record it may be; null when not known
function keysOf(n, typer, records) {
  if (n.type === 'ObjectExpression') return n.properties.every((p) => p.type !== 'SpreadElement' && !p.computed) ? n.properties.map((p) => p.key.name ?? p.key.value) : null;
  const own = typer.shapeOf(typer.typeOf(n)), types = own ? new Set([own.type]) : records(n);
  return types && [...types].flatMap((t) => typer.shapeOf(t)?.keys ?? [null]).filter((k, i, all) => all.indexOf(k) === i);
}
const isAssign = (n) => n.type === 'CallExpression' && isMember(n.callee) && n.callee.object.type === 'Identifier' && n.callee.object.name === 'Object' && !n.callee.object._b && n.callee.property.name === 'assign';
// Object.assign(o, ...) onto a record o whose sources' keys are all known and none of them its fields: the call is o's
// record (n._assigns), the sources' keys properties it is given
function assignsOnto(n, typer, records) {
  const [target, ...sources] = n.arguments, s = target && typer.shapeOf(typer.typeOf(target));
  if (!s || s.demoted || sources.some((a) => a.type === 'SpreadElement')) return false;
  return sources.every((a) => keysOf(a, typer, records)?.every((k) => k !== null && !s.fields.has(k)));
}

// the name and shape a test `x.k === 'lit'` narrows, or null
function narrowed(test, by, typer, records) {
  if (test?.type !== 'BinaryExpression' || test.operator !== '===') return null;
  const [m, lit] = test.right.type === 'StringLiteral' ? [test.left, test.right] : [test.right, test.left];
  if (lit.type !== 'StringLiteral' || !isMember(m) || m.object.type !== 'Identifier') return null;
  const b = m.object._b, shapes = by.get(`${m.property.name}=${lit.value}`);
  if (!b || b.scope.kind === 'module' || b.writes.length || shapes?.length !== 1 || typer.bindingType(b) !== 'V' || !records(m.object)?.has(shapes[0].type)) return null;
  return { b, type: shapes[0].type };
}
// the conjuncts of a test, left to right
const conjuncts = (t) => (t.type === 'LogicalExpression' && t.operator === '&&' ? [...conjuncts(t.left), ...conjuncts(t.right)] : [t]);

// marks each narrowed read (n._narrow, the shape's type) and each if that narrows its consequent (s._narrows); whether
// any read was newly marked
export function narrowings(mods, shapes, typer, resolve) {
  const by = members(mods, shapes), records = possible(mods, resolve)(typer);
  let marked = false;
  const mark = (node, { b, type }) => walk(node, (n) => {
    if (n.type === 'Identifier' && n._b === b && !n._narrow) { n._narrow = type; marked = true; }
  });
  for (const m of mods) if (m.an) walk(m.ast.program, (n) => {
    if (isAssign(n) && !n._assigns && assignsOnto(n, typer, records)) marked = n._assigns = true;
    const tested = n.type === 'IfStatement' || n.type === 'ConditionalExpression' ? [n.test, n.consequent] : n.type === 'LogicalExpression' && n.operator === '&&' ? [n.left, n.right] : null;
    if (!tested) return;
    const parts = conjuncts(tested[0]);
    parts.forEach((c, i) => {
      const x = narrowed(c, by, typer, records);
      if (!x) return;
      for (const later of parts.slice(i + 1)) mark(later, x);
      mark(tested[1], x);
      if (n.type === 'IfStatement' && !(n._narrows ??= []).some((y) => y.b === x.b)) n._narrows.push(x);
    });
  });
  return marked;
}
