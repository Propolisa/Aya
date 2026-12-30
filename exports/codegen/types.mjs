// Type inference the emitter relies on: which locals hold only numbers, booleans or one typed array kind, and which
// functions always return a number. Optimistic ('?' unknown) then narrowed to a fixpoint; anything unsure is 'V'.
import { N_KINDS, sizeOf, fits } from './values.mjs';
import { listItems } from './passes/record-lists.mjs';
export const TYPED = { Float64Array: 'F64', Float32Array: 'F32', Int32Array: 'I32' };
export const TYPED_KINDS = new Set(['F64', 'F32', 'I32']);
// arrays of vectors held as values (passes/vector-arrays.mjs), and the kind of their items
export const VECTORS = new Set(['N3[]', 'N4[]']);
export const itemOf = (t) => t.slice(0, -2);
const NUMERIC_OPS = new Set(['-', '*', '/', '%', '**', '|', '&', '^', '<<', '>>', '>>>']);
const BOOL_OPS = new Set(['<', '>', '<=', '>=', '==', '!=', '===', '!==', 'in', 'instanceof']);
const NUM_GLOBALS = new Set(['NaN', 'Infinity']);
const MATH_CONSTS = new Set(['PI', 'E', 'LN2', 'LN10', 'LOG2E', 'LOG10E', 'SQRT2', 'SQRT1_2']);
const NUM_FNS = { Number: 'd', parseFloat: 'd', parseInt: 'd', isFinite: 'b', isNaN: 'b', Boolean: 'b' };
const NUMBER_CONSTS = new Set(['EPSILON', 'MAX_SAFE_INTEGER', 'MIN_SAFE_INTEGER', 'MAX_VALUE', 'POSITIVE_INFINITY', 'NEGATIVE_INFINITY']);
// typed array methods that answer an array of the same kind
const TYPED_SAME_KIND = new Set(['subarray', 'slice', 'fill', 'map', 'sort', 'reverse', 'copyWithin']);
const STATIC_FNS = { 'Number.isFinite': 'b', 'Number.isInteger': 'b', 'Number.isNaN': 'b', 'Array.isArray': 'b', 'Object.hasOwn': 'b', 'Object.isFrozen': 'b', 'Number.parseFloat': 'd' };

// an arrow with an expression body over its item and index, plain names: one a vector can be mapped with
export const isNumberArrow = (fn) => fn?.type === 'ArrowFunctionExpression' && !fn.async && fn.body.type !== 'BlockStatement' && fn.params.length <= 2 && fn.params.every((p) => p.type === 'Identifier');
// a literal whose items are numbers or names: reading them has no effect, so they may be read one by one
export const isPlainItems = (n) => n.type === 'ArrayExpression' && n.elements.every((e) => e?.type === 'NumericLiteral' || e?.type === 'Identifier');

// a record or null, R?: held as R, C# null being JS null (R alone is null only where a Map had none, for undefined)
export const nullable = (t) => typeof t === 'string' && t.length > 1 && t.endsWith('?');
export const present = (t) => (nullable(t) ? t.slice(0, -1) : t);

export const meet = (a, b) => (a === '?' ? b : b === '?' ? a : a === b ? a : 'V');

// a global's name when an identifier is one (not shadowed)
export const globalName = (n) => (n?.type === 'Identifier' && !n._b ? n.name : null);

export function makeTyper(resolveImported) {
  let paramType = () => 'V';
  // (shapes by their type, which is their C# class name: shapes-seed)
  let shapes = new Map(), maps = new Map();
  const shapeOf = (t) => shapes.get(t) ?? null;
  // (a Map holding one record shape: passes/map-values.mjs)
  const mapOf = (t) => maps.get(t) ?? null;
  const objectType = (t) => Boolean(shapeOf(t) || mapOf(t));
  const nullableRecord = (t) => nullable(t) && Boolean(shapeOf(present(t))) && !shapeOf(present(t)).demoted;
  // (a read a literal discriminant narrows to a record: passes/narrowing.mjs)
  const narrowTo = (n) => (n._narrow && !shapeOf(n._narrow)?.demoted ? n._narrow : null);
  const bindingType = (b) => {
    if (!b) return 'V';
    if (b.kind === 'import') return resolveImported(b)?.type ?? 'V';
    return b.type ?? 'V';
  };
  const fnOf = (b) => (b?.kind === 'import' ? resolveImported(b)?.fn : b?.fn);

  const numberOrBool = (t) => t === 'd' || t === 'b' || t === '?';
  // two records of one class family meet at the nearest class both are
  const commonClass = (a, b) => {
    const sa = shapeOf(a), sb = shapeOf(b);
    if (!sa?.family || sa.family !== sb?.family) return 'V';
    for (let x = sa; x; x = x.parent) for (let y = sb; y; y = y.parent) if (x === y && !x.demoted) return x.type;
    return 'V';
  };
  const meetTypes = (a, b) => {
    const t = meet(a, b);
    if (t !== 'V') return t;
    if (a !== 'null' && b !== 'null' && !nullable(a) && !nullable(b)) return commonClass(a, b);
    // (a record met with null, or two records one of which may be null, is the record or null)
    const one = a === 'null' ? b : b === 'null' ? a : null, c = one ? present(one) : meetTypes(present(a), present(b));
    return shapeOf(c) && !shapeOf(c).demoted ? c + '?' : 'V';
  };
  // the type of the field a name is taken by from a record
  const pickedType = ({ from, key }) => { const t = typeOf(from); return t === '?' ? '?' : shapeOf(t)?.fields.get(key)?.type ?? 'V'; };

  function typeOfPlus(n) {
    const a = typeOf(n.left), b = typeOf(n.right);
    if (a === 'd' && b === 'd') return 'd';
    // (still unknown while an unknown side may turn out a number)
    if ((a === '?' && b !== 'V') || (b === '?' && a !== 'V')) return '?';
    return 'V';
  }
  function typeOfBinary(n) {
    if (NUMERIC_OPS.has(n.operator)) return 'd';
    if (BOOL_OPS.has(n.operator)) return 'b';
    return n.operator === '+' ? typeOfPlus(n) : 'V';
  }
  function typeOfUnary(n) {
    if (n.operator === '-' || n.operator === '+' || n.operator === '~') return 'd';
    return n.operator === '!' || n.operator === 'delete' ? 'b' : 'V';
  }
  const isTypedItem = (n) => n.type === 'MemberExpression' && n.computed && TYPED_KINDS.has(typeOf(n.object));
  function typeOfLogical(n) {
    const a = typeOf(n.left), b = typeOf(n.right);
    if (n.operator === '??' && nullableRecord(a)) return meetTypes(present(a), b) === present(a) ? present(a) : 'V';
    // (a typed array's item past its end is undefined, so `??` may give the right side)
    if (n.operator === '??' && isTypedItem(n.left)) return meet(a, b) === 'd' ? 'd' : 'V';
    if (n.operator === '??') return a === 'd' || a === 'b' ? a : shapeOf(a) && meetTypes(a, typeOf(n.right)) === a ? a : a === '?' ? '?' : 'V';
    return numberOrBool(a) && numberOrBool(b) ? meet(a, b) : 'V';
  }
  function typeOfConditional(n) {
    const t = meetTypes(typeOf(n.consequent), typeOf(n.alternate));
    return numberOrBool(t) || TYPED_KINDS.has(t) || objectType(t) || nullableRecord(t) ? t : 'V';
  }
  function typeOfAssignment(n) {
    if (n.operator === '=') return typeOf(n.right);
    if (n.operator === '+=') return meet(n.left.type === 'Identifier' ? typeOf(n.left) : 'V', typeOf(n.right)) === 'd' ? 'd' : 'V';
    if (n.operator === '??=') { const l = typeOf(n.left); if (nullableRecord(l) && meetTypes(present(l), typeOf(n.right)) === present(l)) return present(l); }
    const logical = n.operator === '??=' || n.operator === '||=' || n.operator === '&&=';
    return logical ? 'V' : 'd';
  }
  // the type of the items of an array a value is, a record's array field or a local (array-items.mjs), or a write of
  // such a local, else undefined
  const itemsOf = (m) => {
    if (m.type === 'MemberExpression' && !m.computed) return shapeOf(typeOf(m.object))?.fields.get(m.property.name)?.items;
    const local = m.type === 'AssignmentExpression' ? m.left : m;
    return local.type === 'Identifier' ? local._b?.items : undefined;
  };
  function typeOfMember(n) {
    const g = globalName(n.object), name = n.computed ? null : n.property.name;
    if (g === 'Math' && MATH_CONSTS.has(name)) return 'd';
    if (g === 'Number' && NUMBER_CONSTS.has(name)) return 'd';
    const listed = n.computed && listItems(n.object, { shapeOf, typeOf, fnOf });
    if (listed) return listed;
    const items = n.computed && itemsOf(n.object);
    if (items) return items;
    const o = typeOf(n.object);
    if (shapeOf(o)) return name && shapeOf(o).fields.has(name) ? shapeOf(o).fields.get(name).type : 'V';
    if (N_KINDS.has(o)) return n.computed && (n.property.type !== 'NumericLiteral' || n.property.value < sizeOf(o)) ? 'd' : 'V';
    if (TYPED_KINDS.has(o)) return n.computed || name === 'length' ? 'd' : 'V';
    if (VECTORS.has(o)) return n.computed ? itemOf(o) : name === 'length' ? 'd' : 'V';
    if (o === 'Sub') return n.computed ? 'd' : 'V';
    return 'V';
  }
  // xs.map(callback) over a local's vector or a literal of plain items, 3 or 4 long, with an arrow answering a number:
  // a vector of its kind
  function typeOfVectorMap(n) {
    const r = n.callee.object, cb = n.arguments[0];
    if (n.arguments.length !== 1 || !isNumberArrow(cb)) return null;
    const local = r.type === 'Identifier' && r._b && r._b.kind !== 'param' && N_KINDS.has(typeOf(r));
    const size = local ? sizeOf(typeOf(r)) : isPlainItems(r) ? r.elements.length : 0;
    const t = size === 3 || size === 4 ? typeOf(cb.body) : 'V';
    return t === 'd' ? 'N' + size : t === '?' ? '?' : null;
  }
  function typeOfMethodCall(n) {
    const c = n.callee, g = globalName(c.object), m = c.property.name;
    const vector = m === 'map' ? typeOfVectorMap(n) : null;
    if (vector) return vector;
    if (g === 'Math') return 'd';
    if (g && STATIC_FNS[`${g}.${m}`]) return STATIC_FNS[`${g}.${m}`];
    // (onto a record whose fields no source writes: passes/narrowing.mjs)
    if (g === 'Object' && m === 'assign' && n._assigns) return typeOf(n.arguments[0]);
    if (g && TYPED[g] && (m === 'from' || m === 'of')) return TYPED[g];
    const o = typeOf(c.object);
    if (mapOf(o)) return m === 'get' ? mapOf(o).value : m === 'set' ? o : m === 'has' ? 'b' : 'V';
    if (methodOf(o, m)) return methodOf(o, m).ret;
    if (o === 'N4' && m === 'slice' && n.arguments.length === 1 && n.arguments[0].value === 1) return 'N3';
    if (TYPED_KINDS.has(o) && TYPED_SAME_KIND.has(m)) return o;
    return 'V';
  }
  function typeOfFunctionCall(n) {
    const c = n.callee;
    if (!c._b && NUM_FNS[c.name]) return NUM_FNS[c.name];
    const f = fnOf(c._b) ?? c._b?.known;
    const fitsArity = f && n.arguments.every((a) => a.type !== 'SpreadElement') && (f.rest || n.arguments.length <= f.arity);
    if (!fitsArity) return 'V';
    return formFor(f, n.arguments)?.ret ?? f.ret ?? 'V';
  }
  // the first of a function's typed overloads whose types a call's arguments have (passes/call-site-types.mjs)
  const formFor = (f, args) => f.forms?.find((form) => form.types.every((t, i) => t === f.paramTypes[i] || (args[i] && args[i].type !== 'SpreadElement' && typeOf(args[i]) === t))) ?? null;
  function typeOfCall(n) {
    if (n.callee.type === 'MemberExpression' && !n.callee.computed) return typeOfMethodCall(n);
    return n.callee.type === 'Identifier' ? typeOfFunctionCall(n) : 'V';
  }
  // [a, b, c] or [a, b, c, d] of numbers: a vector
  function typeOfArray(n) {
    const plain = (n.elements.length === 3 || n.elements.length === 4) && n.elements.every((e) => e && e.type !== 'SpreadElement');
    if (!plain) return 'V';
    const ts = n.elements.map(typeOf);
    if (ts.every((x) => x === 'd')) return 'N' + n.elements.length;
    return ts.every((x) => x === 'd' || x === '?') ? '?' : 'V';
  }

  // a class's record made by new, and a method a class's record has
  const classShapeOf = (b) => (b?.kind === 'import' ? resolveImported(b)?.shape : b?.shape);
  const instanceOf = (n) => { const s = n.callee.type === 'Identifier' ? classShapeOf(n.callee._b) : null; return s && !s.demoted ? s.type : 'V'; };
  const methodOf = (t, m) => {
    for (let s = shapeOf(t); s?.methods && !s.fields.has(m); s = s.parent) if (s.methods.has(m)) return s.methods.get(m);
    return null;
  };

  // a literal of a shape, or a copy { ...a, k: v } of a value of a shape that has every key the copy writes
  function typeOfObject(n) {
    if (n._shape) return n._shape.demoted ? 'V' : n._shape.type;
    if (!n._copy) return 'V';
    const t = typeOf(n.properties[0].argument), s = shapeOf(t);
    if (t === '?') return '?';
    const writesOwn = (p) => p.type === 'SpreadElement' || s.fields.has(p.key.name ?? p.key.value);
    return s && !s.demoted && n.properties.every(writesOwn) ? t : 'V';
  }

  function typeOf(n) {
    if (!n) return 'V';
    switch (n.type) {
      case 'NumericLiteral': return 'd';
      case 'BooleanLiteral': return 'b';
      case 'NullLiteral': return 'null';
      case 'ParenthesizedExpression': return typeOf(n.expression);
      case 'Identifier': return n._b ? (narrowTo(n) ?? bindingType(n._b)) : NUM_GLOBALS.has(n.name) ? 'd' : 'V';
      case 'BinaryExpression': return typeOfBinary(n);
      case 'UnaryExpression': return typeOfUnary(n);
      case 'UpdateExpression': return 'd';
      case 'LogicalExpression': return typeOfLogical(n);
      case 'ConditionalExpression': return typeOfConditional(n);
      case 'AssignmentExpression': return typeOfAssignment(n);
      case 'SequenceExpression': return typeOf(n.expressions.at(-1));
      case 'MemberExpression': return typeOfMember(n);
      case 'CallExpression': return typeOfCall(n);
      case 'ArrayExpression': return typeOfArray(n);
      case 'ObjectExpression': return typeOfObject(n);
      case 'ThisExpression': return n._class && !n._class.demoted ? n._class.type : 'V';
      case 'NewExpression': { const g = globalName(n.callee); return g && TYPED[g] ? TYPED[g] : n._map ? (n._map.value === 'V' ? 'V' : n._map.type) : instanceOf(n); }
      default: return 'V';
    }
  }
  return { nullableRecord, typeOf, narrowTo, formFor, meet: meetTypes, pickedType, bindingType, fnOf, shapeOf, mapOf, objectType, methodOf, shapes: () => [...shapes.values()], itemsOf, setShapes: (list) => { shapes = new Map(list.map((s) => [s.type, s])); }, setMaps: (list) => { maps = new Map(list.map((m) => [m.type, m])); }, setParamType: (f) => { paramType = f; }, paramType: (c, i) => paramType(c, i) };
}

// whether a statement always ends in return or throw
export function alwaysReturns(s) {
  if (!s) return false;
  switch (s.type) {
    case 'ReturnStatement': case 'ThrowStatement': return true;
    case 'BlockStatement': return s.body.some(alwaysReturns);
    case 'IfStatement': return alwaysReturns(s.consequent) && alwaysReturns(s.alternate);
    case 'TryStatement': return alwaysReturns(s.block) && (!s.handler || alwaysReturns(s.handler.body)) || alwaysReturns(s.finalizer);
    default: return false;
  }
}

// Narrow every candidate binding and direct function to a fixpoint (the caller loops across modules too)
export function inferModule(mod, typer) {
  return narrow([...mod.candidates, ...mod.localParams], [...mod.directFns, ...mod.knownFns], typer, (f, t) => { const changed = t !== f.ret; f.ret = t; return changed; });
}

// one round over some bindings and functions; `setRet` keeps a function's return type, saying whether it changed
export function narrow(candidates, fns, typer, setRet) {
  const { typeOf, meet } = typer;
  // (a vector made by a literal or a call of numbers, or an item of an array of vectors held as values, has number
  // elements, so any element read fits)
  const heldItem = (e) => e?.type === 'MemberExpression' && e.computed && VECTORS.has(typeOf(e.object));
  const numbers = (e) => heldItem(e) || e?.type === 'ArrayExpression' || e?.type === 'CallExpression';
  const value = (b, t) => N_KINDS.has(t) && !(b.assigns?.length) && b.uses && fits(numbers(b.init) ? b.numberUses : b.uses, t, typer.paramType, true);
  let changed = false;
  for (const b of candidates) {
    if (b.args) { const t = b.mapOf && !mapped(b.mapOf, typeOf) ? 'V' : argsType(b.args, typer); if (t !== b.type) { b.type = t; changed = true; } continue; }
    let t = b.vectors ?? (b.subarray ? 'Sub' : b.picked ? typer.pickedType(b.picked) : b.itemsOf ? listItems(b.itemsOf, typer) ?? 'V' : b.of ? listItems(b.of, typer) ?? ofItem(typeOf(b.of)) : b.init ? typeOf(b.init) : '?');
    for (const a of b.assigns ?? []) {
      if (a.type === 'UpdateExpression') t = meet(t, 'd');
      else if (a.type === 'AssignmentExpression') t = meet(t, a.operator === '=' ? typeOf(a.right) : typeOf(a));
      else t = 'V';
    }
    if (TYPED_KINDS.has(t) && (b.assigns?.length ?? 0) > 0) t = 'V';
    if (t !== 'd' && t !== 'b' && t !== '?' && t !== 'Sub' && !TYPED_KINDS.has(t) && !VECTORS.has(t) && !typer.objectType(t) && !typer.nullableRecord(t) && !value(b, t)) t = 'V';
    if (t !== b.type) { b.type = t; changed = true; }
  }
  for (const f of fns) if (setRet(f, returnType(f, typer))) changed = true;
  return changed;
}

// a for-of's item over a value of type t: a typed array's is a number
const ofItem = (t) => (t === '?' ? '?' : TYPED_KINDS.has(t) ? 'd' : 'V');

// what every call gives a local function's parameter (passes/local-params.mjs): a number, a boolean, a typed array or a
// record, else V
function argsType(args, { typeOf, meet, objectType }) {
  const t = args.reduce((acc, a) => (typeof a === 'string' ? meet(acc, a) : a ? meet(acc, typeOf(a)) : 'V'), '?');
  return t === '?' || t === 'd' || t === 'b' || TYPED_KINDS.has(t) || objectType(t) ? t : 'V';
}

// (a map's callback is typed only while the map is a vector, or may still be one)
const mapped = (call, typeOf) => { const t = typeOf(call); return t === '?' || N_KINDS.has(t); };

// what a function answers: a number, a boolean, a vector, a record or a typed Map, else V
// (a known local function answers only a record: its calls go through the value model, cast to the record's class)
export function returnType(f, typer) {
  const node = f.node, { typeOf, meet } = typer;
  let t;
  if (node.async || node.generator) t = 'V';
  else if (node.body.type !== 'BlockStatement') t = typeOf(node.body);
  else if (!alwaysReturns(node.body) || node._fn.returns.length === 0) t = 'V';
  else t = node._fn.returns.reduce((acc, r) => meet(acc, r.argument ? typeOf(r.argument) : 'V'), '?');
  const plain = f.direct || f.local ? t === 'd' || t === 'b' || N_KINDS.has(t) || TYPED_KINDS.has(t) : false;
  return t !== '?' && !plain && !typer.objectType(t) ? 'V' : t;
}
