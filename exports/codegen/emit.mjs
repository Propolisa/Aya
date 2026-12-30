// The C# emitter: one static class per module, typed where types.mjs proved it, the value model (V) elsewhere
import { guardOf } from './passes/guarded-entry.mjs';
import { listItems, ITEM_METHODS } from './passes/record-lists.mjs';
import { pickedFields } from './passes/call-site-types.mjs';
import { patternNames } from './scope.mjs';
import { globalName, TYPED, TYPED_KINDS, VECTORS, itemOf, nullable, present } from './types.mjs';
import { freshLength } from './passes/helper-summaries.mjs';
import { isVectorFrom } from './passes/subarrays.mjs';
import { isFieldCopy } from './passes/shapes-flow.mjs';
import { N_KINDS, sizeOf } from './values.mjs';
import { LOOPS, LOOP_TYPES } from './loops.mjs';

const KEYWORDS = new Set('abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while var dynamic value add remove get set yield async await partial when where record init nameof'.split(' '));
const RESERVED = new Set(['_', 'N3', 'N4', 'Shape', 'R', 'G', 'B', 'V', 'Num', 'Js', 'JsMath', 'JsArray', 'JsObject', 'JsFunction', 'JsClass', 'F64', 'F32', 'I32', 'U8', 'Tag', 'Key', 'Math', 'System', 'Exception', 'Host', 'Json', 'Init', 'Exports', 'Aya', 'Gen']);
export const fnValueName = (cs) => cs.replace(/^@/, '') + '__fn';
export const sanitize = (name) => { const s = name.replace(/\$/g, '_S'); return KEYWORDS.has(s) ? '@' + s : RESERVED.has(s) ? s + '_' : s; };
const CS_TYPE = { Sub: 'Subarray', d: 'double', b: 'bool', V: 'V', F64: 'F64', F32: 'F32', I32: 'I32', N3: 'N3', N4: 'N4', 'N3[]': 'Vectors<N3>', 'N4[]': 'Vectors<N4>' };
const ZERO = { Sub: 'default', d: '0d', b: 'false', V: 'default', F64: 'null', F32: 'null', I32: 'null', N3: 'default(N3)', N4: 'default(N4)' };
// a type's C# name and zero: a shape's type is its record class's name (shapes-seed)
export const csType = (t) => CS_TYPE[t] ?? (nullable(t) ? present(t) : /^(Weak)?Map#/.test(t) ? `Js${t.split('#')[0]}` : t);
const zeroOf = (t) => ZERO[t] ?? (t === '?' ? 'default' : 'null');
const MATH_FNS = new Set(['abs', 'sqrt', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh', 'exp', 'expm1', 'log', 'log1p', 'log2', 'log10', 'cbrt', 'floor', 'ceil', 'trunc', 'sign', 'fround', 'pow', 'imul', 'clz32', 'round', 'max', 'min', 'hypot', 'random']);
// methods that answer a new array or object
const MAKES_NEW = new Set(['map', 'filter', 'slice', 'concat', 'flat', 'flatMap', 'keys', 'values', 'entries', 'from', 'of', 'fromEntries', 'split', 'toSorted', 'toReversed', 'with', 'subarray', 'bind']);
// operators the support library computes, as JS does, on numbers
const BIT_FNS = { '**': 'R.Pow', '|': 'R.BitOr', '&': 'R.BitAnd', '^': 'R.BitXor', '<<': 'R.Shl', '>>': 'R.Shr', '>>>': 'R.UShr' };
// compound assignments a number field takes
const ARITH_OPS = new Set(['+=', '-=', '*=', '/=', '%=', '**=', '|=', '&=', '^=', '<<=', '>>=', '>>>=']);
const MATH_CONSTS = new Set(['PI', 'E', 'LN2', 'LN10', 'LOG2E', 'LOG10E', 'SQRT2', 'SQRT1_2']);
const GLOBALS = new Set(['Object', 'Array', 'JSON', 'Number', 'String', 'Boolean', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Error', 'TypeError', 'RangeError', 'Promise', 'Date', 'performance', 'console', 'Float64Array', 'Float32Array', 'Int32Array', 'Uint32Array', 'Int16Array', 'Uint16Array', 'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'ArrayBuffer', 'DataView', 'TextEncoder', 'TextDecoder', 'RegExp', 'URLSearchParams', 'globalThis', 'Math', 'structuredClone', 'parseFloat', 'parseInt', 'isFinite', 'isNaN', 'fetch', 'URL', 'btoa', 'atob']);

export const str = (s) => JSON.stringify(s).replace(/[\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16));
export function numLit(n) {
  if (Number.isNaN(n)) return 'double.NaN';
  if (n === Infinity) return 'double.PositiveInfinity';
  const s = String(n);
  return /[.e]/.test(s) ? s + 'd' : s + 'd';
}

class Unsupported extends Error {}

// The C# names of one scope: a name is free when no enclosing scope and no scope inside holds it, as C# forbids a
// local hiding another in its method. A JS binding may hide one of an enclosing function of its own JS name (C# lets a
// lambda's locals hide its method's), as JS code then reads only the inner one; so may `self`, `args` and a value a
// pattern is bound from, as only their own function reads them. A taken name gets a number.
class Names {
  constructor(parent = null, fn = false) { this.parent = parent; this.fn = fn; this.own = new Map(); this.below = new Set(); }
  free(n, js) {
    if (RESERVED.has(n) || this.below.has(n)) return false;
    let crossed = this.fn;
    for (let s = this.parent; s; crossed ||= s.fn, s = s.parent) if (s.own.has(n) && !(js && crossed && s.own.get(n) === js)) return false;
    return true;
  }
  // a name for a JS binding (js: its JS name) or for a generated local
  take(name, js = null) {
    let base = sanitize(name), n = base, i = 2;
    while (!this.free(n, js)) n = `${base}_${i++}`;
    this.own.set(n, js);
    for (let s = this; s; s = s.parent) s.below.add(n);
    return n;
  }
}
// a destructured parameter's name: arg, or by its place when a function has more than one (arg1, arg2)
const isPattern = (p) => !(p.type === 'Identifier' || p.type === 'RestElement' || (p.type === 'AssignmentPattern' && p.left.type === 'Identifier'));
export function patternParam(params, i) {
  return params.filter(isPattern).length > 1 ? `arg${i + 1}` : 'arg';
}
// the module's top names, which a local hides only as a JS binding of the same name
function topNames(mod) {
  const top = new Names(null, true);
  for (const name of mod.an.root.bindings.keys()) top.own.set(sanitize(name), name);
  return top;
}

// One function's emission: its temporaries, its `this` and the names it shares with its enclosing method
// a function value called with its own parameters, with no array of arguments (support/R.cs): it reads no `this` and
// has at most three parameters, none a rest
const hasFixedArity = (node) => (node._fn.arrow || !node._fn.usesThis) && node.params.length <= 6 && node.params.every((p) => p.type !== 'RestElement');

class Frame {
  constructor(info, parent, names) {
    this.info = info; this.parent = parent; this.names = names; this.temps = [];
    this.self = info?.arrow ? parent?.self ?? 'default(V)' : names.take('self', 'this');
  }
  temp(type = 'V', base = '_t') { const n = this.names.take(base); this.temps.push(`${csType(type)} ${n} = ${zeroOf(type)};`); return n; }
  // `this` as its class's record, a local of the method it is in: `Body body = (Body)self.O;`
  selfAs(cls) {
    let f = this;
    while (f.info?.arrow && f.parent) f = f.parent;
    if (!f._selfAs) { f._selfAs = f.names.take(cls[0].toLowerCase() + cls.slice(1)); f.temps.push(`${cls} ${f._selfAs} = (${cls})${f.self}.O;`); }
    return f._selfAs;
  }
  // the class whose members are being emitted, from the nearest frame that set one
  get classVar() { for (let f = this; f; f = f.parent) if (f._classVar) return f._classVar; return null; }
  set classVar(v) { this._classVar = v; }
}

// an array literal of exactly n items, without spreads or holes
const isItems = (node, n) => node.type === 'ArrayExpression' && node.elements.length === n && node.elements.every((e) => e && e.type !== 'SpreadElement');
// the name suffix of a fresh helper's value form, which returns kind k
// what a loop's callback gives, by method
const CALLBACK_NOUN = { forEach: 'Each', map: 'Item', filter: 'Kept', flatMap: 'Items', some: 'Test', every: 'Test', find: 'Test', findIndex: 'Test', reduce: 'Step', from: 'Item' };
const STATEMENTS = /Statement$|Declaration$|Function|Program/;
// the name a call's result is held in: the variable, field or key it is given to, through the calls it is an argument
// of; else the name of what it runs over
function holderOf(call, parent) {
  for (let n = call, p = parent?.get(n); p && !STATEMENTS.test(p.type); n = p, p = parent.get(p)) {
    if (p.type === 'VariableDeclarator' && p.init === n && p.id.type === 'Identifier') return p.id.name;
    if (p.type === 'AssignmentExpression' && p.right === n) return nameOf(p.left);
    if (p.type === 'ObjectProperty' && p.value === n) return nameOf(p.key);
  }
  return nameOf(receiverOf(call));
}
// words joined in camel case: camel(['at', 'points'], 'Item') is atPointsItem
const camel = (words, last = '') => [...words, last].filter(Boolean).map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w)).join('');
// what a loop runs over, through a chain of calls (parts.filter(...).map(...) runs over parts)
function receiverOf(call) {
  let r = call.callee?.type === 'MemberExpression' ? (globalName(call.callee.object) === 'Array' ? call.arguments[0] : call.callee.object) : null;
  while (r?.type === 'CallExpression' && r.callee.type === 'MemberExpression' && !globalName(r.callee.object)) r = r.callee.object;
  return r;
}
const nameOf = (n) => (n?.type === 'Identifier' ? n.name : n?.type === 'MemberExpression' && !n.computed ? n.property.name : n?.type === 'StringLiteral' && /^[A-Za-z_]\w*$/.test(n.value) ? n.value : null);

// a parameter given no argument: undefined, as its type reads it
const localRet = (b) => (b.known.ret === '?' ? 'V' : b.known.ret);
// a local function's parameter as its callers give it (passes/local-params.mjs), else V
const paramTypeOf = (p) => (p?.type === 'Identifier' && p._b.args ? p._b.type : 'V');
// a literal number, string, boolean or null, or a negated number
const isConstant = (n) => /^(Numeric|String|Boolean|Null)Literal$/.test(n.type) || (n.type === 'UnaryExpression' && n.operator === '-' && n.argument.type === 'NumericLiteral');
const formName = (b, i) => `${b.cs}Typed${i ? i + 1 : ''}`;
const missingArg = (t) => (N_KINDS.has(t) ? `${t}.Of(default)` : t === 'd' ? 'double.NaN' : 'default');
// a value form's name after its helper's, where it cannot be an overload: it takes every parameter as the helper does
export const valueForm = () => 'Vector';

export class ModuleEmitter {
  constructor(mod, project) {
    this.mod = mod; this.project = project; this.blockers = new Map(); this.fallbacks = 0; this.fields = []; this.shapes = new Map();
    this.sites = []; this.here = null;
    // (lines to put before the statement being emitted, its local functions; null where there is no such place)
    this.pre = null;
    this.topNames = new Set([...mod.an.root.bindings.keys()].map(sanitize));
  }
  // a property site's inline cache, a static of the module
  ic(n) {
    if (n.computed) return '';
    const name = `_ic${this.fields.length}`;
    this.fields.push(`static R.IC ${name};`);
    return `, ref ${name}`;
  }
  // an object literal's shape, one static per set of keys
  shape(keys) {
    const k = keys.map(str).join(', ');
    if (!this.shapes.has(k)) { const name = `_shape${this.fields.length}`; this.fields.push(`static readonly Shape ${name} = Shape.Of(${k});`); this.shapes.set(k, name); }
    return this.shapes.get(k);
  }
  block(what) {
    this.blockers.set(what, (this.blockers.get(what) ?? 0) + 1);
    this.site('construct', what);
    return `R.NotSupported(${str(what)})`;
  }
  // a site the generated code cannot make plain: a construct it cannot generate, an operation on an untyped value
  // (dynamic) or an object it makes (alloc), with the node it was emitted for and the function around it
  site(kind, reason) { this.sites.push({ kind, reason, node: this.here, fn: this.frame?.info?.node ?? null }); }
  dynamic(reason) { this.site('dynamic', reason); }
  alloc(reason) { this.site('alloc', reason); }

  // ---- references
  terminal(b) { return b.kind === 'import' ? this.project.resolveImport(b) : { mod: this.mod, b }; }
  qualify(t) {
    if (!t) return null;
    if (t.namespace) return `${t.mod.cls}.Exports()`;
    const name = t.b.cs;
    return t.mod === this.mod ? name : `${t.mod.cls}.${name}`;
  }
  id(n) {
    const b = n._b;
    if (!b) return this.global(n.name);
    if (b.scope.kind === 'module') {
      const t = this.terminal(b);
      if (!t) return { c: this.block(`import ${n.name} unresolved`), t: 'V' };
      if (t.namespace) return { c: this.qualify(t), t: 'V' };
      if (t.b.fn?.direct) return { c: (t.mod === this.mod ? '' : t.mod.cls + '.') + fnValueName(t.b.fn.cs), t: 'V' };
      return { c: this.qualify(t), t: t.b.type === '?' ? 'V' : t.b.type ?? 'V' };
    }
    if (b.fn?.direct) return { c: fnValueName(b.cs), t: 'V' };
    const narrow = this.project.typer.narrowTo(n);
    if (narrow) return { c: this.narrowed?.get(b) ?? `((${narrow})${b.cs}.O)`, t: narrow };
    return { c: b.cs, t: b.type === '?' ? 'V' : b.type ?? 'V' };
  }
  global(name) {
    if (name === 'undefined') return { c: 'V.Undefined', t: 'V' };
    if (name === 'NaN') return { c: 'double.NaN', t: 'd' };
    if (name === 'Infinity') return { c: 'double.PositiveInfinity', t: 'd' };
    if (GLOBALS.has(name)) return { c: `G.${name}`, t: 'V' };
    return { c: this.block(`global ${name}`), t: 'V' };
  }

  // ---- conversions
  V(e) { return this.nullable(e.t) ? `V.NullOr(${e.c})` : e.t === 'Sub' ? `${e.c}.View()` : e.item || VECTORS.has(e.t) ? this.viewOf(e) : e.t === 'd' ? `new V(${e.c})` : e.t === 'b' ? `V.Bool(${e.c})` : TYPED_KINDS.has(e.t) || this.shapeOf(e.t) ? `new V(${e.c})` : this.mapOf(e.t) ? this.mapView(e) : N_KINDS.has(e.t) ? `new V(${e.c}.Box())` : e.c; }
  Vx(n) { return this.V(this.ex(n)); }
  // an array of vectors held as values, or an item of one, to dynamic code: its JS array, made once and the only copy
  viewOf(e) {
    this.site('shape', `${e.item ? 'an item of an array' : 'an array'} of vectors held as values reaches dynamic code: its JS array is made, the only copy from here`);
    return e.item ?? `${e.c}.View()`;
  }

  // a[i] or a.length on an array of vectors held as values: the vector as a value, else the JS array's own item
  heldItem(o, n) {
    if (!n.computed) return n.property.name === 'length' ? { c: `${o.c}.Length`, t: 'd' } : undefined;
    const k = this.ex(n.property);
    return { c: `${o.c}.At(${this.as(k, 'd')})`, t: itemOf(o.t), item: `${o.c}.Item(${this.V(k)})` };
  }
  // ---- records (passes/shapes-*.mjs)
  shapeOf(t) { return this.project.typer.shapeOf(t); }
  mapOf(t) { return this.project.typer.mapOf(t); }
  // a Map holding one record (passes/map-values.mjs) to dynamic code, which may set anything: typed gets check the class
  mapView(e) {
    this.site('shape', 'a Map holding one record reaches dynamic code: its typed gets check each value');
    return `new V(${e.c})`;
  }
  // m.get(k), m.set(k, v) and m.has(k) on a Map holding one record
  mapCall(n, o) {
    const m = n.callee.property.name, [k, v] = n.arguments.map((a) => this.Vx(a)), value = this.mapOf(o.t).value;
    if (m === 'get' && n.arguments.length === 1) return { c: `${o.c}.Get<${value}>(${k})`, t: value };
    if (m === 'set' && n.arguments.length === 2) return { c: `${o.c}.Put(${k}, ${v})`, t: o.t };
    return m === 'has' && n.arguments.length === 1 ? { c: `${o.c}.HasKey(${k})`, t: 'b' } : null;
  }
  // the field a member names on a value of a shape, or null
  fieldOf(o, member) {
    const s = this.shapeOf(o.t);
    return s && !member.computed ? s.fields.get(member.property.name) ?? null : null;
  }
  // a literal of a shape: its class made from its values in order
  newRecord(n, s) {
    this.alloc('object literal');
    const values = n._spreads ? this.spreadValues(n, s) : n.properties.map((p, i) => this.fieldValue(p.value ?? p, s.fields.get(s.keys[i])));
    return { c: `new ${s.cs}(${values.join(', ')})`, t: s.type };
  }
  // a literal's value for a field: a copy of the same field of a dynamic value checked as it is taken in
  fieldValue(v, f) {
    if (f.type !== 'V' && isFieldCopy(v, f.key) && this.project.typer.typeOf(v) === 'V') this.site('shape', 'a copy of a field from dynamic code: checked as it is taken in');
    return this.asType(v, f.type);
  }
  // { a, ...rec, b }: each value in order, a spread record's fields read from it once (shapes-seed spreadShapes)
  spreadValues(n, s) {
    return n.properties.flatMap((p, i) => {
      if (p.type !== 'SpreadElement') return [this.asType(p.value ?? p, s.fields.get(p.key.name ?? p.key.value).type)];
      const from = this.shapeOf(n._spreads[i]), rec = this.frame.temp(from.type, sanitize(from.name[0].toLowerCase() + from.name.slice(1)));
      return from.keys.map((k, j) => {
        const f = from.fields.get(k), read = { c: `${j ? rec : `(${rec} = ${this.as(this.ex(p.argument), from.type)})`}.${f.cs}`, t: f.type };
        return this.as(read, s.fields.get(k).type);
      });
    });
  }
  // { ...a, k: v, ...b }: a's record copied, then each property written in order
  copyRecord(n, s) {
    this.alloc('object literal with a spread');
    const t = this.frame.temp(s.type), steps = [`${t} = ${this.asType(n.properties[0].argument, s.type)}.Spread<${s.cs}>()`];
    for (const p of n.properties.slice(1)) {
      if (p.type === 'SpreadElement') { steps.push(`R.SpreadInto(${t}, ${this.Vx(p.argument)})`); continue; }
      const f = s.fields.get(p.key.name ?? p.key.value);
      steps.push(`${t}.${f.cs} = ${this.asType(p.value ?? p, f.type)}`);
    }
    return { c: steps.reduceRight((rest, step) => `R.Then(${step}, ${rest})`, t), t: s.type };
  }
  // a value written into a field: one from dynamic code checked as a write from dynamic code is (JsRecord.Set)
  fieldValueOf(right, f) {
    if (f.type === 'V' || N_KINDS.has(f.type) || VECTORS.has(f.type) || this.nullable(f.type)) return this.asType(right, f.type);
    const r = this.ex(right), key = str(f.key);
    if (r.t !== 'V') return this.as(r, f.type);
    return f.type === 'd' ? `R.NumField(${r.c}, ${key})` : f.type === 'b' ? `R.BoolField(${r.c}, ${key})` : `R.ObjField<${csType(f.type)}>(${r.c}, ${key})`;
  }
  // Object.assign(o, { k: v, ... }) into a record's fields as shapes-flow took it: the values read before the first write they could see
  assignFields(call) {
    const writes = call._fieldWrites, o = writes && this.ex(writes[0].left.object), fields = writes?.map((w) => this.fieldOf(o, w.left));
    if (!fields?.every(Boolean)) return null;
    const inert = (v) => /Literal$/.test(v.type) || (v.type === 'Identifier' && v._b !== writes[0].left.object._b);
    const seen = writes.findLastIndex((w) => !inert(w.right)), held = writes.map((w, i) => (i <= seen && seen > 0 ? this.frame.temp(fields[i].type) : null));
    const values = writes.map((w, i) => this.fieldValueOf(w.right, fields[i]));
    return [...held.flatMap((t, i) => (t ? [`${t} = ${values[i]};`] : [])), ...fields.map((f, i) => `${o.c}.${f.cs} = ${held[i] ?? values[i]};`)];
  }
  // o.k = v, or o.k op= v on a number field
  assignField(o, f, op, right) {
    if (op === '=') return { c: `(${o.c}.${f.cs} = ${this.fieldValueOf(right, f)})`, t: f.type };
    if (op === '**=' || BIT_FNS[op.slice(0, -1)]) {
      const ot = this.frame.temp(o.t);
      return { c: `((${ot} = ${o.c}).${f.cs} = ${(BIT_FNS[op.slice(0, -1)])}(${ot}.${f.cs}, ${this.N(right)}))`, t: 'd' };
    }
    if (op === '+=' && this.project.typer.typeOf(right) === 'V') {
      this.site('shape', 'a value from dynamic code added to a number field: checked to be a number as it is taken in');
      return { c: `(${o.c}.${f.cs} += R.CheckedNum(${this.Vx(right)}))`, t: 'd' };
    }
    return { c: `(${o.c}.${f.cs} ${op} ${this.N(right)})`, t: 'd' };
  }
  N(n) {
    if (n.type === 'MemberExpression' && !globalName(n.object)) {
      const o = this.ex(n.object), typed = this.typedMember(n, o);
      if (typed) return this.as(typed, 'd');
      this.dynamic('property read on an untyped value');
      if (!n.computed && n.property.name === 'length') return `R.Len(${this.V(o)})`;
      return `R.GetNum(${this.V(o)}, ${this.key(n)}${this.ic(n)})`;
    }
    return this.numOf(this.ex(n));
  }
  // an emitted expression as a number
  numOf(e) {
    if (e.t !== 'd' && e.t !== 'b') this.dynamic('number read from an untyped value');
    return e.t === 'd' ? e.c : e.t === 'b' ? `(${e.c} ? 1d : 0d)` : `R.Num(${this.V(e)})`;
  }
  Bo(n) {
    if (n.type === 'LogicalExpression' && n.operator !== '??') return `(${this.Bo(n.left)} ${n.operator} ${this.Bo(n.right)})`;
    if (n.type === 'UnaryExpression' && n.operator === '!') return `!${this.Bo(n.argument)}`;
    const e = this.ex(n);
    if (this.nullable(e.t)) return `(${e.c} != null)`;
    return e.t === 'b' ? e.c : `R.Truthy(${e.t === 'd' ? e.c : this.V(e)})`;
  }
  as(e, t) {
    if (e.t === t) return e.c;
    if (this.nullable(t)) return this.asNullable(e, t);
    if (this.nullable(e.t) && this.shapeOf(t) && this.project.typer.meet(present(e.t), t) === t) return `R.Present(${e.c})`;
    if (t === 'd') return e.t === 'b' ? `(${e.c} ? 1d : 0d)` : `R.Num(${this.V(e)})`;
    if (t === 'b') return `R.Truthy(${this.V(e)})`;
    if (TYPED_KINDS.has(t)) return `((${t})(${this.V(e)}).O)`;
    if (N_KINDS.has(t)) return `${t}.Of(${this.V(e)})`;
    if (VECTORS.has(t)) return `${csType(t)}.Of(${this.V(e)})`;
    // (a record of a class below t is one of t)
    if (this.shapeOf(t) && this.project.typer.meet(e.t, t) === t) return e.c;
    if (this.shapeOf(t)) return `((${t})(${this.V(e)}).O)`;
    if (this.mapOf(t)) return `((${csType(t)})(${this.V(e)}).O)`;
    return this.V(e);
  }
  // a value as a record or null: null as null, a record checked to be one (a record from a Map's miss is undefined)
  asNullable(e, t) {
    if (e.c === 'V.Null') return 'null';
    const r = present(t);
    if (this.shapeOf(e.t) && this.project.typer.meet(e.t, r) === r) return e.c.startsWith('new ') ? e.c : `R.Present(${e.c})`;
    if (this.nullable(e.t) && this.project.typer.meet(present(e.t), r) === r) return e.c;
    return `R.NullOr<${r}>(${this.V(e)})`;
  }
  nullable(t) { return this.project.typer.nullableRecord(t); }
  // an argument a parameter only reads (helper-summaries): an item of an array of vectors held as values is given a copy
  readArg(a, t) {
    const item = t === 'V' && a.type === 'MemberExpression' && a.computed && VECTORS.has(this.project.typer.typeOf(a.object));
    if (!item) return this.arg(a, t);
    this.site('shape', 'an item of an array of vectors held as values is copied for a function that only reads it');
    return `new V(${this.ex(a).c}.Box())`;
  }
  // an argument as a parameter's type
  arg(a, t) {
    if (N_KINDS.has(t) && isSpreadTail(a, sizeOf(t))) return this.vectorOfSpread(a, t);
    return this.asType(a, t);
  }
  // [a, ...v] given to a vector parameter: read straight into the vector, as the parameter reads only its elements
  vectorOfSpread(a, t) {
    const head = a.elements.slice(0, -1).map((x) => this.vectorItem(this.ex(x))), spread = a.elements.at(-1).argument, v = this.frame.temp();
    const tail = Array.from({ length: sizeOf(t) - head.length }, (_, i) => `R.VecItem(${i ? v : `${v} = ${this.Vx(spread)}`}, ${i}d)`);
    return `new ${t}(${[...head, ...tail].join(', ')})`;
  }
  key(n) {
    if (!n.computed) return str(n.property.name);
    const k = this.ex(n.property);
    return k.t === 'd' ? k.c : k.t === 'b' ? this.V(k) : k.c;
  }

  // ---- expressions: { c: code, t: type }
  ex(n) {
    const was = this.here;
    this.here = n;
    try {
      const f = this[n.type];
      if (!f) return { c: this.block(n.type), t: 'V' };
      return f.call(this, n);
    } finally { this.here = was; }
  }
  ParenthesizedExpression(n) { return this.ex(n.expression); }
  NumericLiteral(n) { return { c: numLit(n.value), t: 'd' }; }
  StringLiteral(n) { return { c: `new V(${str(n.value)})`, t: 'V' }; }
  BooleanLiteral(n) { return { c: n.value ? 'true' : 'false', t: 'b' }; }
  NullLiteral() { return { c: 'V.Null', t: 'V' }; }
  RegExpLiteral(n) { return { c: `R.Regex(${str(n.pattern)}, ${str(n.flags)})`, t: 'V' }; }
  TemplateLiteral(n) {
    const parts = [];
    n.quasis.forEach((q, i) => {
      if (q.value.cooked) parts.push(str(q.value.cooked));
      if (i < n.expressions.length) { const e = this.ex(n.expressions[i]); parts.push(e.t === 'd' ? `R.Str(${e.c})` : `R.Str(${this.V(e)})`); }
    });
    return { c: `new V(string.Concat(${parts.length ? parts.join(', ') : '""'}))`, t: 'V' };
  }
  Identifier(n) { return this.id(n); }
  ArrowFunctionExpression(n) { return { c: this.fnValue(n), t: 'V' }; }
  FunctionExpression(n) { return { c: this.fnValue(n), t: 'V' }; }
  ObjectMethod(n) { return { c: this.fnValue(n, n.key.name ?? String(n.key.value)), t: 'V' }; }
  ThisExpression(n) {
    const t = this.project.typer.typeOf(n);
    return this.shapeOf(t) ? { c: this.frame.selfAs(this.shapeOf(t).name), t } : { c: this.frame.self, t: 'V' };
  }

  ArrayExpression(n) {
    const nt = this.project.typer.typeOf(n);
    if (N_KINDS.has(nt)) return { c: `new ${nt}(${n.elements.map((x) => this.N(x)).join(', ')})`, t: nt };
    this.alloc(n.elements.some((e) => e?.type === 'SpreadElement') ? 'array literal with a spread' : 'array literal');
    if (n.elements.some((e) => e?.type === 'SpreadElement')) return { c: `new V(${this.built(n.elements, 'R.Copy', 'Done')})`, t: 'V' };
    return { c: `new V(R.Arr(${n.elements.map((e) => (e ? this.Vx(e) : 'default')).join(', ')}))`, t: 'V' };
  }
  ObjectExpression(n) {
    const shaped = this.shapeOf(this.project.typer.typeOf(n));
    if (shaped) return n._copy ? this.copyRecord(n, shaped) : this.newRecord(n, shaped);
    const plain = n.properties.every((p) => p.type === 'ObjectProperty' && !p.computed && p.key.type !== 'NumericLiteral');
    const keyOf = (p) => (p.key.type === 'Identifier' ? p.key.name : String(p.key.value));
    this.alloc(n.properties.some((p) => p.type === 'SpreadElement') ? 'object literal with a spread' : 'object literal');
    if (plain) {
      if (!n.properties.length) return { c: 'new V(R.Obj())', t: 'V' };
      const keys = n.properties.map(keyOf), shaped = new Set(keys).size === keys.length;
      return { c: `new V(R.Obj(${shaped ? this.shape(keys) : `new[] { ${keys.map(str).join(', ')} }`}, new V[] { ${n.properties.map((p) => this.Vx(p.value)).join(', ')} }))`, t: 'V' };
    }
    let c = 'R.Obj()';
    for (const p of n.properties) {
      const k = p.type === 'SpreadElement' ? null : p.computed ? this.Vx(p.key) : str(keyOf(p));
      if (p.type === 'SpreadElement') c = `R.SpreadInto(${c}, ${this.Vx(p.argument)})`;
      else if (p.type === 'ObjectProperty') c = `R.Put(${c}, ${k}, ${this.Vx(p.value)})`;
      else if (p.type === 'ObjectMethod') {
        const fn = this.fnValue(p, p.computed ? 'method' : keyOf(p));
        c = p.kind === 'get' ? `R.DefineGet(${c}, ${k}, ${fn})` : p.kind === 'set' ? `R.DefineSet(${c}, ${k}, ${fn})` : `R.Put(${c}, ${k}, ${fn})`;
      } else c = this.block(p.type);
    }
    return { c: `new V(${c})`, t: 'V' };
  }

  MemberExpression(n) {
    const g = globalName(n.object);
    if (g === 'Math' && !n.computed && MATH_CONSTS.has(n.property.name)) return { c: `JsMath.${n.property.name}`, t: 'd' };
    if (n.object.type === 'Super') return { c: `R.Get(${this.superProto()}, ${this.key(n)})`, t: 'V' };
    const o = this.ex(n.object), typed = this.typedMember(n, o);
    if (typed) return typed;
    this.dynamic('property read on an untyped value');
    const read = { c: `R.Get(${this.V(o)}, ${this.key(n)}${this.ic(n)})`, t: 'V' }, items = this.itemTypeOf(n);
    return items ? { c: this.as(read, items), t: items } : read;
  }
  // the type of an array's items (passes/array-items.mjs) where a member is one of its items, else null
  itemTypeOf(m) { return m.computed ? listItems(m.object, this.project.typer) : null; }
  // a value put into an array of typed items: one from dynamic code checked as it is taken in
  itemValue(l, right, r = this.ex(right)) {
    const items = this.itemTypeOf(l);
    if (!items || r.t !== 'V' || right.type === 'NullLiteral') return this.V(r);
    this.site('shape', 'a value from dynamic code put into an array of typed items: checked as it is taken in');
    return this.V({ c: this.as(r, items), t: items });
  }
  // a member of a value whose type is known (o, already emitted): a record's field, a vector's item, a typed array's
  // element or length; null for any other
  typedMember(n, o) {
    const field = this.fieldOf(o, n);
    if (field) return { c: `${o.c}.${field.cs}`, t: field.type };
    if (N_KINDS.has(o.t)) return this.itemOfVector(o, n);
    if (o.t === 'Sub' && n.computed) return { c: `${o.c}[${this.N(n.property)}]`, t: 'd' };
    if (TYPED_KINDS.has(o.t) && n.computed) return { c: `${o.c}.At(${this.N(n.property)})`, t: 'd' };
    if (TYPED_KINDS.has(o.t) && n.property.name === 'length') return { c: `${o.c}.Length`, t: 'd' };
    if (VECTORS.has(o.t)) return this.heldItem(o, n);
    const items = n.computed && this.project.typer.itemsOf(n.object);
    if (items === 'd') {
      this.site('shape', 'an item of a record field of numbers, which dynamic code may change: checked to be a number as it is read');
      return { c: `R.NumAt(${this.V(o)}, ${this.N(n.property)})`, t: 'd' };
    }
    if (TYPED_KINDS.has(items)) {
      this.site('shape', 'an item of an array of typed arrays, which dynamic code may change: checked to be one as it is read');
      return { c: `R.ItemAt<${items}>(${this.V(o)}, ${this.N(n.property)})`, t: items };
    }
    return null;
  }
  // an item of a vector: a field for a literal index, At for any other (values.mjs proved it is read as a number or
  // within the vector)
  itemOfVector(o, n) {
    if (!n.computed) return { c: `R.Get(${this.V(o)}, ${this.key(n)})`, t: 'V' };
    if (n.property.type !== 'NumericLiteral') return { c: `${o.c}.At(${this.N(n.property)})`, t: 'd' };
    return n.property.value < sizeOf(o.t) ? { c: `${o.c}.X${n.property.value}`, t: 'd' } : { c: `R.Get(${this.V(o)}, ${this.key(n)})`, t: 'V' };
  }
  OptionalMemberExpression(n) { return this.chain(n); }
  OptionalCallExpression(n) { return this.chain(n); }
  // an optional chain: each `?.` link a guard that, when nullish, makes the whole chain undefined
  chain(n) {
    this.dynamic('optional chain on an untyped value');
    const guards = [];
    const walk = (m) => {
      if (m.type === 'OptionalMemberExpression' || (m.type === 'MemberExpression' && isChain(m.object))) {
        let o = walk(m.object);
        if (m.optional) { const t = this.frame.temp(); guards.push(`(${t} = ${o}).IsNullish`); o = t; }
        return `R.Get(${o}, ${this.key(m)}${this.ic(m)})`;
      }
      if (m.type === 'OptionalCallExpression' || (m.type === 'CallExpression' && isChain(m.callee))) {
        const args = this.args(m.arguments);
        const c = m.callee;
        if (c.type === 'OptionalMemberExpression' || c.type === 'MemberExpression') {
          let o = isChain(c.object) || c.type === 'OptionalMemberExpression' ? walk(c.object) : this.Vx(c.object);
          if (c.optional) { const t = this.frame.temp(); guards.push(`(${t} = ${o}).IsNullish`); o = t; }
          const self = this.frame.temp();
          const fn = `R.Get(${self} = ${o}, ${this.key(c)})`;
          if (m.optional) { const t = this.frame.temp(); guards.push(`(${t} = ${fn}).IsNullish`); return `R.Call(${t}, ${self}${args})`; }
          return `R.Call(${fn}, ${self}${args})`;
        }
        let f = isChain(c) ? walk(c) : this.Vx(c);
        if (m.optional) { const t = this.frame.temp(); guards.push(`(${t} = ${f}).IsNullish`); f = t; }
        return `R.Call(${f}, default(V)${args})`;
      }
      return this.Vx(m);
    };
    const isChain = (m) => m.type === 'OptionalMemberExpression' || m.type === 'OptionalCallExpression' || ((m.type === 'MemberExpression' || m.type === 'CallExpression') && isChain(m.object ?? m.callee));
    const body = walk(n);
    return { c: guards.length ? `(${guards.join(' || ')} ? V.Undefined : ${body})` : body, t: 'V' };
  }

  // items with spreads: a lone spread is one copy (`copy`), else a builder sized for the items it knows
  built(items, copy, done) {
    const pieces = items.map((e) => (e?.type === 'SpreadElement' ? { spread: this.ex(e.argument) } : { c: e ? this.Vx(e) : 'default' }));
    const spreadOf = (e) => (N_KINDS.has(e.t) ? e.c : this.V(e));
    if (pieces.length === 1) return `${copy}(${spreadOf(pieces[0].spread)})`;
    const known = pieces.reduce((n, p) => n + (!p.spread ? 1 : N_KINDS.has(p.spread.t) ? +p.spread.t.slice(1) : 0), 0);
    let c = `R.Build(${known})`;
    for (const p of pieces) c += p.spread ? `.Spread(${spreadOf(p.spread)})` : `.Add(${p.c})`;
    return `${c}.${done}()`;
  }
  args(list) {
    if (list.some((a) => a.type === 'SpreadElement')) return `, ${this.built(list, 'R.ArgsOf', 'Args')}`;
    return list.map((a) => ', ' + this.Vx(a)).join('');
  }
  CallExpression(n) {
    const c = n.callee;
    if (c.type === 'Super') return { c: `${this.classVar}.Super(${this.frame.self}, new V[] { ${n.arguments.map((a) => this.Vx(a)).join(', ')} })`, t: 'V' };
    if (c.type === 'Import') return { c: this.block('dynamic import()'), t: 'V' };
    if (c.type === 'MemberExpression' && !c.computed && globalName(c.object) === 'Math') {
      const math = this.mathCall(c.property.name, n.arguments);
      if (math) return math;
    }
    const test = this.numberTest(c, n.arguments);
    if (test) return test;
    if (n._subarray) return this.subarray(n);
    const loop = c.type === 'MemberExpression' && this.pre ? this.mod.loops?.get(n) : null;
    if (loop) return this.loopCall(n, loop);
    if (c.type === 'MemberExpression') {
      if (c.object.type === 'Super') return this.baseCall(n) ?? { c: `R.Call(R.Get(${this.superProto()}, ${this.key(c)}), ${this.frame.self}${this.args(n.arguments)})`, t: 'V' };
      const o = this.ex(c.object);
      const instance = this.instanceCall(n, o);
      if (instance) return instance;
      const map = this.mapOf(o.t) && !c.computed ? this.mapCall(n, o) : null;
      if (map) return map;
      if (o.t === 'N4' && !c.computed && c.property.name === 'slice' && n.arguments.length === 1 && n.arguments[0].value === 1) return { c: `${o.c}.Tail()`, t: 'N3' };
      if (TYPED_KINDS.has(o.t) && !c.computed && c.property.name === 'subarray' && n.arguments.length === 2) return { c: `${o.c}.Sub(${this.N(n.arguments[0])}, ${this.N(n.arguments[1])})`, t: o.t };
      this.methodSite(c);
      const r = { c: `R.Invoke(${this.V(o)}, ${c.computed ? this.Vx(c.property) : str(c.property.name)}${this.args(n.arguments)})`, t: 'V' };
      const method = c.computed ? null : this.project.typer.methodOf(o.t, c.property.name);
      if (method && this.shapeOf(method.ret)) return { c: this.as(r, method.ret), t: method.ret };
      const g = globalName(c.object);
      if (g && TYPED[g] && !c.computed && (c.property.name === 'from' || c.property.name === 'of')) return { c: `((${TYPED[g]})${r.c}.O)`, t: TYPED[g] };
      return r;
    }
    const direct = this.directTarget(n);
    const form = direct && this.project.typer.formFor(direct.f, n.arguments);
    if (form) return this.directCall(n, direct, '', form.ret, form.types);
    if (direct) return this.answersVector(n, direct.f) ? this.directCall(n, direct, '', direct.f.ret, direct.f.valueParams) : this.directCall(n, direct);
    const spread = this.spreadTarget(n);
    if (spread) return this.spreadCall(n, spread);
    if (c.type === 'Identifier' && c._b?.known?.local) return this.localCall(n, c._b);
    this.dynamic('call of a function value');
    const call = { c: `R.Call(${this.Vx(c)}, default(V)${this.args(n.arguments)})`, t: 'V' }, known = c.type === 'Identifier' ? c._b?.known : null;
    return known && this.project.typer.objectType(known.ret) ? { c: this.as(call, known.ret), t: known.ret } : call;
  }
  // a.subarray(begin, end) held as a Subarray (passes/subarrays.mjs)
  subarray(n) {
    const a = this.ex(n.callee.object), [begin, end] = n.arguments;
    const c = TYPED_KINDS.has(a.t) ? `new Subarray(${a.c}, ${this.N(begin)}, ${this.N(end)})` : `Subarray.Of(${this.V(a)}, ${this.Vx(begin)}, ${this.Vx(end)})`;
    return { c, t: 'Sub' };
  }
  // a call of a record's instance method (passes/methods.mjs) on a value of its class: o.Fk(x, position)
  instanceCall(n, o) {
    const c = n.callee, method = c.computed ? null : this.project.typer.methodOf(o.t, c.property.name);
    if (!method?.instance) return null;
    if (!method.instance.shadowable) return this.callInstance(o.c, method, n.arguments);
    // (a name dynamic code may give the record as its own property: direct while it has none)
    const name = c.property.name, r = /^\w+$/.test(o.c) ? o.c : this.frame.temp(o.t), first = r === o.c ? r : `(${r} = ${o.c})`;
    const direct = this.callInstance(r, method, n.arguments);
    if (!direct) return null;
    this.site('shape', `a method dynamic code may shadow (${name}): called directly while the record has no own ${name}`);
    const dynamic = { c: `R.Invoke(new V(${r}), ${str(name)}${this.args(n.arguments)})`, t: 'V' };
    return { c: `(${first}.Unshadowed(${str(name)}) ? ${direct.c} : ${this.as(dynamic, direct.t)})`, t: direct.t };
  }
  // super.m(...) in an instance method, when the base's m is one: base.M(...)
  baseCall(n) {
    const record = this.frame.instanceOf, c = n.callee;
    const method = record?.parent && !c.computed ? this.project.typer.methodOf(record.parent.type, c.property.name) : null;
    return method?.instance ? this.callInstance('base', method, n.arguments) : null;
  }
  callInstance(receiver, method, args) {
    const { cs, arity, ret } = method.instance;
    if (args.length > arity || args.some((a) => a.type === 'SpreadElement')) return null;
    const typer = this.project.typer, form = method.node._classMethod?.forms?.find((x) => x.types.every((t, i) => t === 'V' || (args[i] && typer.typeOf(args[i]) === t)));
    const values = Array.from({ length: arity }, (_, i) => (form && form.types[i] !== 'V' ? this.asType(args[i], form.types[i]) : args[i] ? this.Vx(args[i]) : 'default'));
    const call = { c: `${receiver}.${cs}(${values.join(', ')})`, t: ret };
    return ret === 'V' && this.shapeOf(method.ret) ? { c: this.as(call, method.ret), t: method.ret } : call;
  }
  // the direct function a call names, with its module, when its arguments fit its parameters
  directTarget(n) {
    const c = n.callee;
    if (c.type !== 'Identifier' || !c._b) return null;
    const t = this.terminal(c._b), f = t?.b?.fn;
    const fits = f?.direct && n.arguments.every((a) => a.type !== 'SpreadElement') && (f.rest || n.arguments.length <= f.arity);
    return fits ? { mod: t.mod, f } : null;
  }
  // a direct function of fixed parameters called with one spread last: `mul(out, q0, ...local)`
  spreadTarget(n) {
    const c = n.callee, args = n.arguments, at = args.length - 1;
    if (c.type !== 'Identifier' || !c._b || args[at]?.type !== 'SpreadElement' || args.slice(0, at).some((a) => a.type === 'SpreadElement')) return null;
    const t = this.terminal(c._b), f = t?.b?.fn;
    return f?.direct && !f.rest && at < f.arity && Array.from({ length: f.arity - at }, (_, k) => f.paramTypes?.[at + k] ?? 'V').every((x) => x === 'V') ? { mod: t.mod, f } : null;
  }
  // its parameters past the spread read the spread's items, as the call would give them (undefined past its end)
  spreadCall(n, { mod, f }) {
    const at = n.arguments.length - 1, s = this.frame.temp();
    const items = Array.from({ length: f.arity - at }, (_, k) => (k ? `R.Get(${s}, ${k}d)` : `R.Get(${s} = R.Spreadable(${this.Vx(n.arguments[at].argument)}), 0d)`));
    const name = mod === this.mod ? f.cs : `${mod.cls}.${f.cs}`;
    return { c: `${name}(${[...n.arguments.slice(0, at).map((a, i) => this.arg(a, f.paramTypes?.[i] ?? 'V')), ...items].join(', ')})`, t: f.ret === '?' ? 'V' : f.ret ?? 'V' };
  }
  // a direct function called with fixed arguments; `form` names its value form (helper-summaries), which answers `ret`
  directCall(n, { mod, f }, form = '', ret = f.ret === '?' ? 'V' : f.ret ?? 'V', types = f.paramTypes) {
    const fixed = n.arguments.slice(0, f.arity).map((a, i) => (f.summary?.reads.has(i) ? this.readArg(a, types?.[i] ?? 'V') : this.arg(a, types?.[i] ?? 'V')));
    while (fixed.length < f.arity) fixed.push(missingArg(types?.[fixed.length]));
    if (f.rest) fixed.push(`R.Arr(${n.arguments.slice(f.arity).map((a) => this.Vx(a)).join(', ')})`);
    const name = mod === this.mod ? f.cs : `${mod.cls}.${f.cs}`;
    return { c: `${name}${form}(${fixed.join(', ')})`, t: ret };
  }
  // an expression as a vector kind k: a literal of k items as its numbers, a call of a helper fresh with k items as its
  // value form, anything else read as one (each reads an item as N3.Of and N4.Of would)
  toKind(node, k) {
    if (node.type === 'CallExpression' && isVectorFrom(node, node.arguments[0]) && this.project.typer.typeOf(node.arguments[0]) === 'Sub') return this.vectorFrom(node, k);
    if (isItems(node, sizeOf(k))) return `new ${k}(${node.elements.map((e) => this.vectorItem(this.ex(e))).join(', ')})`;
    const direct = node.type === 'CallExpression' ? this.directTarget(node) : null;
    if (direct && direct.f.ret === 'V' && direct.f.fresh === sizeOf(k) && this.exactArgs(node, direct.f)) return this.directCall(node, direct, direct.f.valueParams ? '' : valueForm(k), k, direct.f.valueParams).c;
    return this.as(this.ex(node), k);
  }
  // whether a call of a helper that answers a vector itself goes to its value form
  answersVector(n, f) {
    return N_KINDS.has(f.ret) && f.valueParams && this.exactArgs(n, f);
  }
  // whether each argument a value form reads whole (a spread into Math) is a vector of its parameter's kind
  exactArgs(node, f) {
    return (f.exactParams ?? []).every((i) => {
      const a = node.arguments[i], k = f.valueParams[i];
      return a && (isItems(a, sizeOf(k)) || this.project.typer.typeOf(a) === k);
    });
  }
  // one item of a vector literal as a number, guarded as N3.Of and N4.Of guard theirs
  vectorItem(x) {
    return x.t === 'V' ? `R.VecNum(${x.c})` : this.as(x, 'd');
  }
  // an expression as type t, through toKind for a vector kind
  asType(node, t) {
    if (VECTORS.has(t) && node.type === 'ArrayExpression' && !node.elements.length) return `new ${csType(t)}()`;
    return N_KINDS.has(t) ? this.toKind(node, t) : this.as(this.ex(node), t);
  }
  // xs.method(callback) as a loop over the array, the callback a local function, both placed before the statement
  // (inline-callbacks found the call, local-escape a receiver literal that need not be made; loops.mjs writes the loop)
  loopCall(n, { method, receiver, callback, start }) {
    const vector = method === 'map' ? this.project.typer.typeOf(n) : 'V';
    if (N_KINDS.has(vector)) return this.vectorMap(n, receiver, callback, vector);
    const { cb, run } = this.loopNames(n, method);
    // (the loop's own locals, in a local function of its own: they may hide any but the callback's, as it reads no other)
    const loopNames = new Names(null, true);
    loopNames.own.set(cb, null);
    const literal = this.mod.literals?.get(n), local = (base) => loopNames.take(base);
    // (a callback given a record list's items (record-lists.mjs) takes each as its record, checked as it is given)
    const item = ITEM_METHODS.has(method) && callback.params[0]?._b?.itemsOf && this.project.typer.objectType(callback.params[0]._b.type) ? callback.params[0]._b.type : null;
    this.pre.push(...this.localFunction(cb, callback, 'V', item ? [item] : null));
    const as = item ? (v) => `R.As<${csType(item)}>(${v}, "${cb}")` : null;
    // (a block's own locals, which a block beside it may hold too)
    const block = () => { const own = new Names(loopNames); return (base) => own.take(base); };
    this.pre.push(...LOOPS[method]({ method, run, cb, given: callback.params.length, local, block, literal: literal?.literal, as }));
    if (MAKES_NEW.has(method)) this.alloc(`.${method}() result`);
    const from = this.loopReceiver(receiver, literal);
    return { c: `${run}(${from}${start ? `, ${this.Vx(start)}, true` : ''})`, t: LOOP_TYPES[method] };
  }
  // a loop's callback and loop function, named from what the call's result is held in (turnedItem, mapTurned), else
  // from what it runs over
  loopNames(call, method) {
    const noun = CALLBACK_NOUN[method] ?? 'Item', names = this.frame.names;
    const holders = [...new Set([holderOf(call, this.mod.parent), nameOf(receiverOf(call))].filter(Boolean))];
    // (a second holder joins the first where the first's names are taken: atPointsItem)
    const tries = [...holders.slice(0, 1).map((h) => [h]), holders].filter((h) => h.length);
    const pick = tries.find((h) => names.free(sanitize(camel(h, noun))) && names.free(sanitize(camel([method, ...h])))) ?? tries.at(-1);
    if (!pick) return { cb: names.take(camel([noun.toLowerCase()])), run: names.take(method) };
    return { cb: names.take(camel(pick, noun)), run: names.take(camel([method, ...pick])) };
  }
  // xs.map(callback) as a vector of kind t (types.mjs): the callback, a local function answering a number, called on
  // each item in turn
  vectorMap(n, receiver, callback, t) {
    const { cb } = this.loopNames(n, 'map');
    this.pre.push(...this.localFunction(cb, callback, 'd'));
    const [item, index] = callback.params.map(paramTypeOf), number = (c, t) => (t === 'd' ? c : `new V(${c})`);
    const items = receiver.type === 'ArrayExpression' ? receiver.elements.map((e) => this.asType(e, item)) : this.itemsOf(this.ex(receiver)).map((x) => number(x, item));
    const calls = items.map((x, i) => `${cb}(${[x, number(`${i}d`, index)].slice(0, callback.params.length).join(', ')})`);
    return { c: `new ${t}(${calls.join(', ')})`, t };
  }
  // Array.from(q, callback) of a Subarray, read as a vector of kind k: the callback on each item in turn, NaN past the
  // last, as the vector reads the array JS makes
  vectorFrom(n, k) {
    const { cb, run } = this.loopNames(n, 'from');
    this.pre.push(...this.localFunction(cb, n.arguments[1], 'd'));
    this.pre.push(...LOOPS.vector({ run, cb, kind: k, given: n.arguments[1].params.length }));
    return `${run}(${this.ex(n.arguments[0]).c})`;
  }
  // a vector's items, the vector read once
  itemsOf(v) {
    const held = /^\w+$/.test(v.c) ? v.c : this.frame.temp(v.t);
    return Array.from({ length: sizeOf(v.t) }, (_, i) => `${i || held === v.c ? held : `(${held} = ${v.c})`}.X${i}`);
  }
  // the receiver as the loop takes it: its items as an array (constant items one made once), its length alone, or the
  // value
  loopReceiver(receiver, literal) {
    if (literal?.literal === 'elements') {
      const items = `new V[] { ${literal.items.map((e) => this.Vx(e)).join(', ')} }`;
      if (!literal.items.every(isConstant)) return items;
      const name = `_items${this.fields.length}`;
      this.fields.push(`static readonly V[] ${name} = ${items};`);
      return name;
    }
    if (literal?.literal === 'length') return this.Vx(literal.length);
    return this.Vx(receiver);
  }
  // a local function only called by its name (passes/local-calls.mjs), as a C# local function, and a call of it
  // with its typed overloads (call-site-types.mjs), each a local function of its own name
  knownLocal(b, fn) {
    const forms = (b.known.forms ?? []).flatMap((form, i) => this.project.withForm(b.known, form, () => this.localFunction(formName(b, i), fn, form.ret, form.types)));
    return [...this.localFunction(b.cs, fn, localRet(b)), ...forms];
  }
  localCall(n, b) {
    const params = b.known.node.params, form = this.project.typer.formFor(b.known, n.arguments), i = b.known.forms?.indexOf(form);
    const types = params.map((p, k) => form?.types[k] ?? paramTypeOf(p));
    const args = n.arguments.map((a, k) => this.asType(a, types[k]));
    while (args.length < params.length) args.push(missingArg(types[args.length]));
    return form ? { c: `${formName(b, i)}(${args.join(', ')})`, t: form.ret } : { c: `${b.cs}(${args.join(', ')})`, t: localRet(b) };
  }
  // a JS function as a C# local function over V parameters
  localFunction(name, fn, ret = 'V', types = null) {
    const frame = new Frame(fn._fn, this.frame, this.namesOf(fn._fn));
    if (!fn._fn.arrow) frame.self = 'default(V)';
    frame.ret = ret;
    const params = this.paramSlots(fn, frame.names);
    const body = this.withFrame(frame, () => this.functionBody(fn, params.map((x) => ({ ...x, from: x.csName })), ret));
    return [`${csType(ret)} ${name}(${params.map((x, i) => `${csType(types?.[i] ?? paramTypeOf(x.p))} ${x.csName}`).join(', ')})`, ...body.split('\n')];
  }
  // each parameter's C# name: its own for a plain or defaulted name, a fresh one a pattern is bound from
  paramSlots(fn, names) {
    return fn.params.map((p, i) => {
      if (p.type === 'RestElement') return { p, csName: names.take('rest'), rest: null };
      if (p.type === 'Identifier') return { p, csName: p._b.cs };
      if (p.type === 'AssignmentPattern' && p.left.type === 'Identifier') return { p, csName: p.left._b.cs };
      return { p, csName: names.take(patternParam(fn.params, i), '(pattern)') };
    });
  }
  // a method called through the value model, and the object it makes when it is one that answers a new one
  methodSite(callee) {
    const m = callee.computed ? null : callee.property.name;
    this.dynamic(m ? `.${m}() through the value model` : 'computed method call');
    if (MAKES_NEW.has(m)) this.alloc(`.${m}() result`);
  }
  // Number.isNaN(x), Number.isFinite(x), isNaN(x), isFinite(x) of a number: the double's own test; null for anything else
  numberTest(c, args) {
    const name = c.type === 'Identifier' ? globalName(c) && c.name : c.type === 'MemberExpression' && !c.computed && globalName(c.object) === 'Number' ? c.property.name : null;
    const test = { isNaN: 'IsNaN', isFinite: 'IsFinite' }[name];
    if (!test || args.length !== 1 || this.project.typer.typeOf(args[0]) !== 'd') return null;
    return { c: `double.${test}(${this.N(args[0])})`, t: 'b' };
  }
  // Math.f(...): straight to JsMath with numbers; a spread of a vector as its elements; null for anything else
  mathCall(m, args) {
    const variadic = m === 'max' || m === 'min' || m === 'hypot';
    const call = (xs) => ({ c: `JsMath.${m}(${xs.join(', ')})`, t: 'd' });
    if (MATH_FNS.has(m) && args.every((a) => a.type !== 'SpreadElement')) return call(args.map((a) => this.N(a)));
    const spread = args.length === 1 && args[0].type === 'SpreadElement' ? this.ex(args[0].argument) : null;
    if (spread && N_KINDS.has(spread.t)) return call(this.itemsOf(spread));
    if (spread?.t === 'Sub' && variadic) return call([`${spread.c}.Items`]);
    if (!variadic) return null;
    return { c: args.length === 1 ? `JsMath.${m}(R.NumsOf(${this.Vx(args[0].argument)}))` : `JsMath.${m}(R.Nums(${this.args(args).slice(2)}))`, t: 'd' };
  }
  NewExpression(n) {
    const g = globalName(n.callee);
    this.alloc(`new ${g ?? 'object'}`);
    const r = `R.New(${this.Vx(n.callee)}${this.args(n.arguments)})`, t = this.project.typer.typeOf(n);
    if (g && TYPED[g]) return { c: `((${TYPED[g]})${r}.O)`, t: TYPED[g] };
    if (this.mapOf(t)) return { c: n.arguments.length ? this.as({ c: r, t: 'V' }, t) : `new ${csType(t)}()`, t };
    return this.shapeOf(t) ? { c: this.as({ c: r, t: 'V' }, t), t } : { c: r, t: 'V' };
  }
  SequenceExpression(n) {
    const parts = n.expressions.map((e) => this.ex(e)), last = parts.at(-1);
    return { c: `R.Seq(${parts.slice(0, -1).map((p) => `(${p.c})`).join(', ')}, ${last.c})`, t: last.t };
  }
  AwaitExpression(n) { return { c: `R.Await(${this.Vx(n.argument)})`, t: 'V' }; }

  UnaryExpression(n) {
    const op = n.operator;
    if (op === '-') return { c: `(-${this.N(n.argument)})`, t: 'd' };
    if (op === '+') return { c: this.N(n.argument), t: 'd' };
    if (op === '!') return { c: `!${this.Bo(n.argument)}`, t: 'b' };
    if (op === '~') return { c: `R.BitNot(${this.N(n.argument)})`, t: 'd' };
    if (op === 'typeof') {
      if (n.argument.type === 'Identifier' && !n.argument._b && !GLOBALS.has(n.argument.name) && n.argument.name !== 'undefined') return { c: 'new V("undefined")', t: 'V' };
      return { c: `new V(R.TypeOf(${this.Vx(n.argument)}))`, t: 'V' };
    }
    if (op === 'void') return { c: `R.Seq(${this.ex(n.argument).c}, V.Undefined)`, t: 'V' };
    if (op === 'delete') {
      const a = n.argument;
      if (a.type !== 'MemberExpression') return { c: 'true', t: 'b' };
      return { c: `R.Delete(${this.Vx(a.object)}, ${a.computed ? this.Vx(a.property) : `new V(${str(a.property.name)})`})`, t: 'b' };
    }
    return { c: this.block(`unary ${op}`), t: 'V' };
  }
  BinaryExpression(n) {
    const op = n.operator;
    const arith = { '-': '-', '*': '*', '/': '/', '%': '%' };
    if (arith[op]) return { c: `(${this.N(n.left)} ${arith[op]} ${this.N(n.right)})`, t: 'd' };
    // (x ** 2 is x * x, as fdlibm's pow answers for y = 2, which V8 uses)
    if (op === '**' && n.right.type === 'NumericLiteral' && n.right.value === 2) return { c: `R.Sq(${this.N(n.left)})`, t: 'd' };
    if (BIT_FNS[op]) return { c: `${BIT_FNS[op]}(${this.N(n.left)}, ${this.N(n.right)})`, t: 'd' };
    if (op === '+') {
      const a = this.ex(n.left), b = this.ex(n.right);
      if (a.t === 'd' && b.t === 'd') return { c: `(${a.c} + ${b.c})`, t: 'd' };
      this.dynamic('+ on an untyped value');
      if (a.t === 'd') return { c: `R.Add(${a.c}, ${this.V(b)})`, t: 'V' };
      if (b.t === 'd') return { c: `R.Add(${this.V(a)}, ${b.c})`, t: 'V' };
      return { c: `R.Add(${this.V(a)}, ${this.V(b)})`, t: 'V' };
    }
    if (['<', '>', '<=', '>='].includes(op)) {
      const a = this.ex(n.left), b = this.ex(n.right);
      if (a.t === 'V' && b.t === 'V' && !isNumeric(n.left) && !isNumeric(n.right)) this.dynamic('comparison of untyped values');
      if (a.t === 'V' && b.t === 'V' && !isNumeric(n.left) && !isNumeric(n.right)) return { c: `R.${{ '<': 'Lt', '>': 'Gt', '<=': 'Le', '>=': 'Ge' }[op]}(${a.c}, ${b.c})`, t: 'b' };
      return { c: `(${this.numOf(a)} ${op} ${this.numOf(b)})`, t: 'b' };
    }
    if (op === '===' || op === '!==' || op === '==' || op === '!=') {
      const not = op[0] === '!', loose = op.length === 2;
      const eq = this.equality(n.left, n.right, loose);
      return { c: not ? `!(${eq})` : eq, t: 'b' };
    }
    if (op === 'in') return { c: `R.In(${this.Vx(n.left)}, ${this.Vx(n.right)})`, t: 'b' };
    if (op === 'instanceof') return { c: `R.InstanceOf(${this.Vx(n.left)}, ${this.Vx(n.right)})`, t: 'b' };
    return { c: this.block(`binary ${op}`), t: 'V' };
  }
  equality(l, r, loose) {
    const isUndef = (x) => (x.type === 'Identifier' && x.name === 'undefined' && !x._b) || (x.type === 'UnaryExpression' && x.operator === 'void');
    const isNull = (x) => x.type === 'NullLiteral';
    if ((isUndef(r) || isNull(r)) && !(isUndef(l) || isNull(l))) [l, r] = [r, l];
    if (isUndef(l) || isNull(l)) {
      const o = this.ex(r);
      // (a record is null where a Map had none: undefined)
      if (this.shapeOf(o.t)) return isNull(l) && !loose ? 'false' : `(${o.c} == null)`;
      if (this.nullable(o.t)) return isNull(l) || loose ? `(${o.c} == null)` : 'false';
      if (o.t !== 'V') return 'false';
      if (loose) return `${o.c}.IsNullish`;
      return isNull(l) ? `${o.c}.IsNull` : `${o.c}.IsUndefined`;
    }
    const a = this.ex(l), b = this.ex(r);
    if (a.t === b.t && (a.t === 'd' || a.t === 'b')) return `(${a.c} == ${b.c})`;
    if (loose) return `R.LooseEq(${this.V(a)}, ${this.V(b)})`;
    if (a.t === 'd') return `R.StrictEq(${a.c}, ${this.V(b)})`;
    if (b.t === 'd') return `R.StrictEq(${this.V(a)}, ${b.c})`;
    if (r.type === 'StringLiteral') return `R.StrictEq(${this.V(a)}, ${str(r.value)})`;
    if (l.type === 'StringLiteral') return `R.StrictEq(${this.V(b)}, ${str(l.value)})`;
    return `R.StrictEq(${this.V(a)}, ${this.V(b)})`;
  }
  // xs[i] ?? y on a typed array: y where i is past its end or not an index, as JS reads undefined there
  typedItemOr(n) {
    const o = this.ex(n.left.object), b = this.ex(n.right), at = this.frame.temp(o.t), i = this.frame.temp('d');
    const t = b.t === 'd' ? 'd' : 'V', item = `${at}.At(${i})`;
    return { c: `((${at} = ${o.c}).Has(${i} = ${this.N(n.left.property)}) ? ${t === 'd' ? item : `new V(${item})`} : ${t === 'd' ? b.c : this.V(b)})`, t };
  }
  LogicalExpression(n) {
    if (n.operator === '??' && n.left.type === 'MemberExpression' && n.left.computed && TYPED_KINDS.has(this.project.typer.typeOf(n.left.object))) return this.typedItemOr(n);
    const a = this.ex(n.left), b = this.ex(n.right);
    if (n.operator === '??') {
      if (this.shapeOf(a.t) && b.t === a.t) return { c: `(${a.c} ?? ${b.c})`, t: a.t };
      const r = this.nullable(a.t) && present(a.t);
      if (r && this.shapeOf(b.t) && this.project.typer.meet(b.t, r) === r) return { c: `(${a.c} ?? ${b.c})`, t: r };
      if (r) return { c: `(${a.c} == null ? ${this.V(b)} : new V(${a.c}))`, t: 'V' };
      if (a.t !== 'V' && !this.shapeOf(a.t)) return a;
      const t = this.frame.temp();
      return { c: `((${t} = ${this.V(a)}).IsNullish ? ${this.V(b)} : ${t})`, t: 'V' };
    }
    const same = a.t === b.t && (a.t === 'd' || a.t === 'b') ? a.t : 'V';
    if (same === 'b') return { c: `(${a.c} ${n.operator} ${b.c})`, t: 'b' };
    const t = this.frame.temp(same);
    const test = same === 'd' ? `R.Truthy(${t} = ${a.c})` : `R.Truthy(${t} = ${this.V(a)})`;
    const other = same === 'd' ? b.c : this.V(b);
    return { c: n.operator === '&&' ? `(${test} ? ${other} : ${t})` : `(${test} ? ${t} : ${other})`, t: same };
  }
  ConditionalExpression(n) {
    const a = this.ex(n.consequent), b = this.ex(n.alternate);
    const t = this.project.typer.meet(a.t, b.t);
    return { c: `(${this.Bo(n.test)} ? ${this.as(a, t)} : ${this.as(b, t)})`, t };
  }

  // ---- assignment
  AssignmentExpression(n) {
    const op = n.operator, l = n.left;
    if (l.type === 'ObjectPattern' || l.type === 'ArrayPattern') {
      return { c: this.block('destructuring assignment as a value'), t: 'V' };
    }
    if (l.type === 'Identifier') return this.assignId(l, op, n.right);
    if (l.type === 'MemberExpression') return this.assignMember(l, op, n.right);
    return { c: this.block(`assign to ${l.type}`), t: 'V' };
  }
  binop(op, a, b) {
    return this.BinaryExpression({ type: 'BinaryExpression', operator: op, left: a, right: b });
  }
  assignId(l, op, right) {
    const target = this.id(l), name = target.c;
    if (l._b?.scope.kind === 'module' && l._b.kind === 'import') return { c: this.block('assignment to an import'), t: 'V' };
    if (op === '=') { const r = this.ex(right); return { c: `(${name} = ${this.as(r, target.t)})`, t: target.t }; }
    if (op === '??=' || op === '||=' || op === '&&=') {
      const r = this.ex(right);
      if (op === '??=' && this.nullable(target.t)) return { c: `(${name} ??= ${this.as(r, present(target.t))})`, t: present(target.t) };
      if (target.t !== 'V') return op === '??=' ? target : { c: this.block('logical assignment to a typed local'), t: 'V' };
      const test = op === '??=' ? `${name}.IsNullish` : op === '||=' ? `!R.Truthy(${name})` : `R.Truthy(${name})`;
      return { c: `(${test} ? (${name} = ${this.V(r)}) : ${name})`, t: 'V' };
    }
    const value = this.binop(op.slice(0, -1), l, right);
    return { c: `(${name} = ${this.as(value, target.t)})`, t: target.t === 'V' ? value.t : target.t };
  }
  assignMember(l, op, right) {
    if (l.object.type === 'Super') return { c: this.block('assignment through super'), t: 'V' };
    const o = this.ex(l.object);
    const field = this.fieldOf(o, l);
    if (field && (op === '=' || field.type === 'd' && ARITH_OPS.has(op))) return this.assignField(o, field, op, right);
    if (field && op === '??=' && this.nullable(field.type)) return { c: `(${o.c}.${field.cs} ??= ${this.asType(right, present(field.type))})`, t: present(field.type) };
    if (VECTORS.has(o.t) && l.computed && op === '=') return this.putVector(o, l, right);
    if (TYPED_KINDS.has(o.t) && l.computed) {
      const typed = this.assignTypedElement(o, l, op, right);
      if (typed) return typed;
    }
    const key = this.key(l), keyIsNum = l.computed && this.ex(l.property).t === 'd';
    if (op === '=') return this.setMember(o, l, key, keyIsNum, right);
    if (op === '??=' || op === '||=' || op === '&&=') {
      this.dynamic('property update on an untyped value');
      const fn = { '??=': 'NullishSet', '||=': 'OrSet', '&&=': 'AndSet' }[op];
      return { c: `R.${fn}(${this.V(o)}, ${l.computed ? this.Vx(l.property) : key}, () => ${this.itemValue(l, right)})`, t: 'V' };
    }
    return this.compoundMember(o, l, key, keyIsNum, op.slice(0, -1), right);
  }
  // a[i] = x on an array of vectors held as values: a fresh vector as a value, any other value through its JS array
  putVector(o, l, right) {
    const k = itemOf(o.t), i = this.N(l.property);
    if (freshLength(right, this.project.typer.fnOf) === sizeOf(k)) return { c: `${o.c}.Put(${i}, ${this.toKind(right, k)})`, t: k };
    this.site('shape', 'an array of vectors held as values is given another value: its JS array is made, the only copy from here');
    return { c: `${o.c}.Put(${i}, ${this.Vx(right)})`, t: 'V' };
  }
  // a[i] = x or a[i] op= x on a typed array
  assignTypedElement(o, l, op, right) {
    if (op === '=') return { c: `${o.c}.Put(${this.N(l.property)}, ${this.N(right)})`, t: 'd' };
    const ot = this.frame.temp(o.t), kt = this.frame.temp('d');
    const r = this.N(right), cop = op.slice(0, -1);
    if (!['+', '-', '*', '/', '%'].includes(cop)) return null;
    return { c: `(${ot} = ${o.c}).Put(${kt} = ${this.N(l.property)}, ${ot}.At(${kt}) ${cop} ${r})`, t: 'd' };
  }
  setMember(o, l, key, keyIsNum, right) {
    this.dynamic('property write on an untyped value');
    const r = this.ex(right);
    if (r.t === 'd' && keyIsNum) return { c: `R.Set(${this.V(o)}, ${key}, ${r.c})`, t: 'd' };
    const k = l.computed ? (keyIsNum ? key : this.Vx(l.property)) : key;
    return { c: `R.Set(${this.V(o)}, ${k}, ${this.itemValue(l, right, r)}${this.ic(l)})`, t: 'V' };
  }
  // o.k op= x: the object and key read once into temporaries
  compoundMember(o, l, key, keyIsNum, cop, right) {
    this.dynamic('property update on an untyped value');
    const ot = this.frame.temp(), kt = l.computed ? this.frame.temp(keyIsNum ? 'd' : 'V') : null;
    const k = l.computed ? kt : key, setK = l.computed ? `${kt} = ${keyIsNum ? key : this.Vx(l.property)}` : key;
    let value;
    if (cop === '+') {
      const r = this.ex(right);
      value = `R.Add(R.Get(${ot}, ${k}), ${r.t === 'd' ? r.c : this.V(r)})`;
    } else {
      const current = `R.GetNum(${ot}, ${k})`, arith = { '-': '-', '*': '*', '/': '/', '%': '%' }[cop];
      value = arith ? `new V(${current} ${arith} ${this.N(right)})` : `new V(${BIT_FNS[cop]}(${current}, ${this.N(right)}))`;
    }
    return { c: `R.Set(${ot} = ${this.V(o)}, ${setK}, ${value})`, t: 'V' };
  }
  UpdateExpression(n) {
    const a = n.argument, delta = n.operator === '++' ? '+' : '-';
    if (a.type === 'Identifier') {
      const t = this.id(a);
      if (t.t === 'd') return { c: n.prefix ? `${n.operator}${t.c}` : `${t.c}${n.operator}`, t: 'd' };
      return { c: `R.${n.prefix ? 'Pre' : 'Post'}${n.operator === '++' ? 'Inc' : 'Dec'}(ref ${t.c})`, t: 'd' };
    }
    if (a.type === 'MemberExpression') {
      const o = this.ex(a.object);
      const field = this.fieldOf(o, a);
      if (field?.type === 'd') return { c: n.prefix ? `${n.operator}${o.c}.${field.cs}` : `${o.c}.${field.cs}${n.operator}`, t: 'd' };
      if (TYPED_KINDS.has(o.t) && a.computed) {
        const ot = this.frame.temp(o.t), kt = this.frame.temp('d');
        const c = `(${ot} = ${o.c}).Put(${kt} = ${this.N(a.property)}, ${ot}.At(${kt}) ${delta} 1)`;
        return { c: n.prefix ? c : `(${c} ${delta === '+' ? '-' : '+'} 1)`, t: 'd' };
      }
      this.dynamic('property update on an untyped value');
      const ot = this.frame.temp(), kt = this.frame.temp(), old = this.frame.temp('d');
      const k = a.computed ? `${kt} = ${this.Vx(a.property)}` : this.key(a), kref = a.computed ? kt : this.key(a);
      return { c: `R.Seq(R.Set(${ot} = ${this.V(o)}, ${k}, new V((${old} = R.GetNum(${ot}, ${kref})) ${delta} 1)), ${n.prefix ? `${old} ${delta} 1` : old})`, t: 'd' };
    }
    return { c: this.block('update of ' + a.type), t: 'V' };
  }

  // ---- functions
  superProto() { return `new V(${this.classVar}.Prototype.Obj.Proto)`; }
  // a function as a value: a JsFunction over (this, arguments)
  fnValue(node, name) {
    const info = node._fn;
    if (node.generator) return this.block('generator function');
    if (info.usesArguments) return this.block('arguments');
    const frame = new Frame(info, this.frame, this.namesOf(info));
    const fixed = hasFixedArity(node) ? this.paramSlots(node, frame.names) : null;
    const args = fixed ? null : frame.names.take('args', 'arguments');
    const params = fixed ? fixed.map((x) => ({ ...x, from: x.csName })) : node.params.map((p, i) => ({ p, from: `R.Arg(${args}, ${i})`, rest: p.type === 'RestElement' ? `R.Rest(${args}, ${i})` : null }));
    let body = this.withFrame(frame, () => this.functionBody(node, params, 'V'));
    if (fixed && this.pre) body = this.guardedMethod(node, fixed, frame, body);
    const own = node.type === 'FunctionExpression' && node.id ? node._scope.bindings.get(node.id.name) : null;
    if (own?.refs.length && !own.cell) {
      const cell = this.frame.names.take(node.id.name);
      own.cell = cell; own.cs = cell + '.V';
      return `R.SelfRef((Cell ${cell}) => ${this.fnValue(node, name)})`;
    }
    this.alloc('closure');
    const fnName = str(name ?? node.id?.name ?? '');
    if (fixed) return `new V(R.Fn(${fnName}, (${fixed.map((x) => `V ${x.csName}`).join(', ')}) => ${body}))`;
    const self = frame.self.startsWith('default') || info.arrow ? frame.names.take('_s') : frame.self;
    return `new V(R.Fn(${fnName}, (V ${self}, V[] ${args}) => ${body}))`;
  }
  // a literal's method with typed forms (call-site-types.mjs): each a C# local function beside it, taken by a guard line
  // at the top of its value's body when the values given hold its types
  guardedMethod(node, fixed, frame, body) {
    const f = node._literalMethod;
    if (!f?.forms) return body;
    const guards = f.forms.map((form) => {
      const local = { ...f, cs: this.frame.names.take(`${f.name}Typed`) };
      const typedFrame = new Frame(node._fn, this.frame, this.namesOf(node._fn)), listed = this.sites.length;
      const typedBody = this.project.withForm(f, form, () => this.withFrame(typedFrame, () => this.functionBody(node, fixed.map((x) => ({ ...x, from: x.csName })), 'V')));
      // (its sites are the method's own, listed once)
      this.sites.length = listed;
      const sig = fixed.map((x, i) => `${csType(form.types[i])} ${x.csName}`).join(', ');
      this.pre.push(`V ${local.cs}(${sig})`, ...typedBody.split('\n'));
      return guardOf(local, { types: form.types, ret: 'V' }, fixed.map((x) => x.csName), this.shapeOf.bind(this), (n) => frame.names.take(n), (e, t) => this.as(e, t));
    }).filter(Boolean);
    return guards.length ? body.replace('{\n', `{\n${guards.map((g) => `  ${g}\n`).join('')}`) : body;
  }
  withFrame(frame, f) { const was = this.frame; this.frame = frame; try { return f(); } finally { this.frame = was; } }
  // a name a record parameter picks: its field, a default only where the field is a JS value that may be undefined
  pickField(q, record, from) {
    const f = record.fields.get(q.key.name ?? String(q.key.value)), named = q.value.type === 'AssignmentPattern' ? q.value.left : q.value;
    const bound = this.bindName(named, { c: `${from}.${f.cs}`, t: f.type }, true);
    return q.value.type === 'AssignmentPattern' && f.type === 'V' ? [bound, `if (${named._b.cs}.IsUndefined) ${named._b.cs} = ${this.Vx(q.value.right)};`] : [bound];
  }
  // a body: parameters bound (defaults, patterns, rest), temporaries declared first, async run at once
  functionBody(node, params, ret) {
    const pre = [], outerPre = this.pre;
    this.pre = null;
    for (const { p, from, rest, csName, vector, record } of params) {
      this.here = p;
      if (record) { pre.push(...p.properties.flatMap((q) => this.pickField(q, record, csName))); continue; }
      if (p.type === 'RestElement') { pre.push(...this.bindPattern(p.argument, rest, true)); continue; }
      if (vector) { pre.push(...p.elements.map((e, k) => `double ${e._b.cs} = ${csName}.X${k};`)); continue; }
      if (p.type === 'Identifier') { if (!csName) pre.push(`V ${p._b.cs} = ${from};`); continue; }
      if (p.type === 'AssignmentPattern' && p.left.type === 'Identifier') {
        const name = p.left._b.cs;
        if (!csName) pre.push(`V ${name} = ${from};`);
        // (a typed one is given by every call: its default never applies, module-params.mjs)
        if (!csName || p.left._b.type === 'V' || !p.left._b.type) pre.push(`if (${name}.IsUndefined) ${name} = ${this.Vx(p.right)};`);
        continue;
      }
      const t = csName ?? this.frame.names.take(patternParam(this.frame.info.node.params, params.findIndex((x) => x.p === p)), '(pattern)');
      if (!csName) pre.push(`V ${t} = ${from};`);
      pre.push(...this.bindPattern(p, t, true));
    }
    let body;
    if (node.body.type === 'BlockStatement') { this.pre = outerPre; body = this.stmts(node.body.body, node.body._scope ?? node._scope); }
    else body = this.expressionBody(node.body, ret);
    this.pre = outerPre;
    const tail = node.body.type === 'BlockStatement' && !(node.body.body.length && alwaysEnds(node.body.body.at(-1))) ? [`return ${ret === 'V' ? 'default' : zeroOf(ret)};`] : [];
    let lines = [...pre, ...body, ...tail];
    if (node.async) lines = [`return R.Async(() => {`, ...indent(lines), `});`];
    return ['{', ...indent([...this.frame.temps, ...lines]), '}'].join('\n');
  }

  // an arrow's expression body as a return, after any local functions it needs
  expressionBody(e, ret) {
    this.pre = [];
    const value = ret === 'V' ? this.V(this.ex(e)) : this.asType(e, ret);
    return [...this.pre, ...this.lineOf(e), `return ${value};`];
  }

  // ---- patterns: statements binding names (declaring them, or assigning existing ones) from the value in `from`
  // a name declared or assigned from a value (e, emitted)
  bindName(q, e, declaring) {
    const b = q._b;
    if (!b) return `${this.block('assign to global ' + q.name)};`;
    const t = this.id(q);
    return declaring && !b.hoisted && b.scope.kind !== 'module' ? `${csType(t.t)} ${t.c} = ${this.as(e, t.t)};` : `${t.c} = ${this.as(e, t.t)};`;
  }
  // const { a, b: c } = record, each key a field of the record's shape: each name a field read; else null
  recordPattern(d) {
    const s = d.id.type === 'ObjectPattern' ? this.shapeOf(this.project.typer.typeOf(d.init)) : null;
    const plain = (p) => p.type === 'ObjectProperty' && !p.computed && p.value.type === 'Identifier' && s.fields.has(p.key.name ?? String(p.key.value));
    if (!s || !d.id.properties.every(plain)) return null;
    const out = [];
    let o = this.ex(d.init);
    if (d.init.type !== 'Identifier') { const t = this.frame.temp(o.t, s.name[0].toLowerCase() + s.name.slice(1)); out.push(`${t} = ${o.c};`); o = { c: t, t: o.t }; }
    for (const p of d.id.properties) {
      const field = s.fields.get(p.key.name ?? String(p.key.value));
      out.push(this.bindName(p.value, { c: `${o.c}.${field.cs}`, t: field.type }, true));
    }
    return out;
  }
  bindPattern(p, from, declaring) { return this.destructure(p, from, declaring); }
  destructure(p, from, declaring) {
    const out = [];
    const target = (q, value) => {
      if (q.type === 'Identifier') { out.push(this.bindName(q, { c: value, t: 'V' }, declaring)); return; }
      if (q.type === 'AssignmentPattern') {
        const tmp = this.frame.temp();
        out.push(`${tmp} = ${value};`, `if (${tmp}.IsUndefined) ${tmp} = ${this.Vx(q.right)};`);
        target(q.left, tmp);
        return;
      }
      if (q.type === 'MemberExpression') { out.push(`R.Set(${this.Vx(q.object)}, ${q.computed ? this.Vx(q.property) : str(q.property.name)}, ${value});`); return; }
      const tmp = this.frame.temp();
      out.push(`${tmp} = ${value};`);
      this.dynamic('destructuring an untyped value');
      if (q.type === 'ObjectPattern') {
        const keys = [];
        for (const prop of q.properties) {
          if (prop.type === 'RestElement') { target(prop.argument, `new V(R.ObjectRest(${tmp}${keys.map((k) => ', ' + k).join('')}))`); continue; }
          const k = prop.computed ? `R.Key(${this.Vx(prop.key)})` : str(prop.key.type === 'Identifier' ? prop.key.name : String(prop.key.value));
          keys.push(k);
          target(prop.value, `R.Get(${tmp}, ${k})`);
        }
      } else if (q.type === 'ArrayPattern') {
        q.elements.forEach((e, i) => {
          if (!e) return;
          if (e.type === 'RestElement') target(e.argument, `R.Invoke(R.ArrOf(${tmp}), "slice", ${i}d)`);
          else target(e, `R.Get(${tmp}, ${i}d)`);
        });
      } else out.push(`${this.block('pattern ' + q.type)};`);
    };
    target(p, from);
    return out;
  }

  // ---- statements
  stmts(list, scope) {
    const out = [];
    // names a closure reads before their declaration, and function declarations, are declared at the block's top
    const hoisted = [];
    if (scope) {
      const fnHoist = [...scope.bindings.values()].some((b) => b.kind === 'function' && !b.fn?.direct);
      const selfRef = (b) => b.init && b.refs.some((r) => r.start >= b.init.start && r.end <= b.init.end);
      for (const b of scope.bindings.values()) {
        if (b.scope !== scope || b.scope.kind === 'module' || b.known?.local) continue;
        if ((fnHoist || selfRef(b)) && (b.kind === 'let' || b.kind === 'const' || b.kind === 'class')) { b.hoisted = true; hoisted.push(b); continue; }
        if (b.kind === 'function' && !b.fn?.direct) { b.hoisted = true; hoisted.push(b); continue; }
        if ((b.kind === 'let' || b.kind === 'const' || b.kind === 'class' || b.kind === 'var') && [...b.refs, ...b.writes].some((r) => r.start < b.declPos)) { b.hoisted = true; hoisted.push(b); }
        if (b.kind === 'var') { b.hoisted = true; if (!hoisted.includes(b)) hoisted.push(b); }
      }
    }
    for (const b of hoisted) out.push(`${csType(b.type === '?' ? 'V' : b.type)} ${b.cs} = ${zeroOf(b.type)};`);
    for (const s of list) if (s.type === 'FunctionDeclaration' && s.id._b && !s.id._b.fn?.direct) out.push(...(s.id._b.known?.local ? this.knownLocal(s.id._b, s) : [`${s.id._b.cs} = ${this.fnValue(s, s.id.name)};`]));
    for (const s of list) if (!(s.type === 'FunctionDeclaration' && s.id._b && !s.id._b.fn?.direct)) out.push(...this.st(s));
    return out;
  }
  // (#line maps the C# to its source for the profiling tools, by the source's path on this machine; an export has none)
  lineOf(n) { return n.loc && this.project.lines ? [`#line ${n.loc.start.line} "${this.mod.file.replace(/\\/g, '/')}"`] : []; }
  st(s) {
    const f = this['S' + s.type];
    if (!f) return [`${this.block(s.type)};`];
    // each statement's JS line, so stack traces, profiles and allocation counts name the source
    const was = this.here, outerPre = this.pre;
    this.here = s;
    this.pre = [];
    try {
      const lines = f.call(this, s);
      return [...this.pre, ...this.lineOf(s), ...lines];
    } finally { this.here = was; this.pre = outerPre; }
  }
  SEmptyStatement() { return []; }
  SDebuggerStatement() { return []; }
  SBlockStatement(s) { return ['{', ...indent(this.stmts(s.body, s._scope)), '}']; }
  SExpressionStatement(s) { return this.exprStatement(s.expression); }
  exprStatement(e) {
    if (e.type === 'SequenceExpression') return e.expressions.flatMap((x) => this.exprStatement(x));
    if (e.type === 'AssignmentExpression' && (e.left.type === 'ObjectPattern' || e.left.type === 'ArrayPattern')) {
      const t = this.frame.temp();
      return [`${t} = ${this.Vx(e.right)};`, ...this.destructure(e.left, t, false)];
    }
    if (e.type === 'LogicalExpression' && e.operator !== '??') return [`if (${e.operator === '&&' ? '' : '!'}${this.Bo(e.left)}) { ${this.exprStatement(e.right).join(' ')} }`];
    if (e.type === 'ConditionalExpression') return [`if (${this.Bo(e.test)}) { ${this.exprStatement(e.consequent).join(' ')} } else { ${this.exprStatement(e.alternate).join(' ')} }`];
    if (e.type === 'UpdateExpression' && e.argument.type === 'Identifier') { const t = this.id(e.argument); if (t.t === 'd') return [`${t.c}${e.operator};`]; }
    const assigned = e.type === 'CallExpression' && this.assignFields(e);
    if (assigned) return assigned;
    const x = this.ex(e);
    return [`_ = ${x.c};`];
  }
  SVariableDeclaration(s) {
    return s.declarations.flatMap((d) => this.declarator(d));
  }
  // one declarator, after the local functions it needs, so they see the names declared before it
  declarator(d) {
    const outerPre = this.pre;
    if (outerPre) this.pre = [];
    try {
      const lines = this.declaratorLines(d);
      return outerPre ? [...this.pre, ...lines] : lines;
    } finally { this.pre = outerPre; }
  }
  declaratorLines(d) {
    if (d.id.type !== 'Identifier') {
      const fields = this.recordPattern(d);
      if (fields) return fields;
      const tmp = this.frame.temp();
      return [`${tmp} = ${this.Vx(d.init)};`, ...this.destructure(d.id, tmp, true)];
    }
    const b = d.id._b, t = b.type === '?' ? 'V' : b.type ?? 'V';
    if (b.fn?.direct) return [];
    if (b.known?.local) return this.knownLocal(b, d.init);
    const init = d.init ? this.asType(d.init, t) : zeroOf(t);
    return [b.hoisted || b.scope.kind === 'module' ? `${b.cs} = ${init};` : `${csType(t)} ${b.cs} = ${init};`];
  }
  SReturnStatement(s) {
    const ret = this.frame.ret ?? 'V';
    if (!s.argument) return [`return ${zeroOf(ret) === 'default' ? 'V.Undefined' : zeroOf(ret)};`];
    return [`return ${this.asType(s.argument, ret)};`];
  }
  SIfStatement(s) {
    const out = [`if (${this.Bo(s.test)})`, ...this.narrowedBody(s)];
    if (s.alternate) out.push('else', ...this.body(s.alternate));
    return out;
  }
  // an if's consequent with each name its test narrows cast once: EmitSampleOp emitSampleOp = (EmitSampleOp)op.O;
  narrowedBody(s) {
    const narrows = (s._narrows ?? []).filter((x) => !this.shapeOf(x.type)?.demoted);
    if (!narrows.length) return this.body(s.consequent);
    const was = this.narrowed, names = new Map(was ?? []), decls = narrows.map(({ b, type }) => {
      const name = this.frame.names.take(this.shapeOf(type).name[0].toLowerCase() + this.shapeOf(type).name.slice(1));
      names.set(b, name);
      return `${type} ${name} = (${type})${b.cs}.O;`;
    });
    this.narrowed = names;
    try { return ['{', ...indent([...decls, ...this.body(s.consequent)]), '}']; } finally { this.narrowed = was; }
  }
  body(s) { return s.type === 'BlockStatement' ? this.SBlockStatement(s) : ['{', ...indent(this.st(s)), '}']; }
  SThrowStatement(s) { return [`throw R.Throw(${this.Vx(s.argument)});`]; }
  STryStatement(s) {
    const out = ['try', ...this.SBlockStatement(s.block)];
    if (s.handler) {
      const e = this.frame.names.take('ex');
      out.push(`catch (System.Exception ${e})`, '{');
      if (s.handler.param) {
        if (s.handler.param.type === 'Identifier') out.push(`  V ${s.handler.param._b.cs} = R.Caught(${e});`);
        else out.push(...indent(this.destructure(s.handler.param, `R.Caught(${e})`, true)));
      }
      out.push(...indent(this.stmts(s.handler.body.body, s.handler.body._scope)), '}');
    }
    if (s.finalizer) out.push('finally', ...this.SBlockStatement(s.finalizer));
    return out;
  }
  SWhileStatement(s) { return [`while (${this.Bo(s.test)})`, ...this.body(s.body)]; }
  SDoWhileStatement(s) { return ['do', ...this.body(s.body), `while (${this.Bo(s.test)});`]; }
  SBreakStatement(s) { return s.label ? [`${this.block('labelled break')};`] : ['break;']; }
  SContinueStatement(s) { return s.label ? [`${this.block('labelled continue')};`] : ['continue;']; }
  SForStatement(s) {
    // (no local functions in the head: they could not see the loop's own variables)
    const head = this.pre;
    this.pre = null;
    const before = [], init = this.forInit(s.init, before);
    const update = s.update ? this.forUpdate(s.update) : '';
    this.pre = head;
    const body = this.perIteration(s._scope, () => this.body(s.body));
    this.pre = null;
    const test = s.test ? this.Bo(s.test) : '';
    this.pre = head;
    const loop = [`for (${init}; ${test}; ${update})`, ...body];
    return before.length ? ['{', ...indent([...before, ...loop]), '}'] : loop;
  }
  // a for's declarations in its head when they share one type, else as statements before it
  forInit(init, before) {
    if (init?.type !== 'VariableDeclaration') { if (init) before.push(...this.exprStatement(init)); return ''; }
    const ds = init.declarations, types = ds.map((d) => (d.id.type === 'Identifier' ? typeName(d.id._b) : 'P'));
    const oneType = types.every((t) => t === types[0] && t !== 'P') && !ds.some((d) => d.id._b.hoisted);
    if (!oneType) { before.push(...this.SVariableDeclaration(init)); return ''; }
    const t = types[0];
    return `${csType(t)} ${ds.map((d) => `${d.id._b.cs} = ${d.init ? this.as(this.ex(d.init), t) : zeroOf(t)}`).join(', ')}`;
  }
  // a for's update as comma-separated C# expressions
  forUpdate(update) {
    const asExpression = (x) => (x.startsWith('_ = ') ? `R.Discard(${x.slice(4).replace(/;$/, '')})` : x.replace(/;$/, ''));
    return this.exprStatement(update).map(asExpression).join(', ');
  }
  // a loop body where a closure captures a let the loop changes: each iteration gets its own copy, as JS gives each
  // iteration its binding
  perIteration(scope, emitBody) {
    const own = scope ? [...scope.bindings.values()].filter((b) => b.captured && b.assigns?.length) : [];
    if (!own.length) return emitBody();
    const outer = own.map((b) => b.cs), copies = own.map((b) => this.frame.names.take(b.cs.replace(/^@/, '') + '_it'));
    own.forEach((b, i) => { b.cs = copies[i]; });
    const body = emitBody();
    own.forEach((b, i) => { b.cs = outer[i]; });
    const declare = own.map((b, i) => `${csType(typeName(b))} ${copies[i]} = ${outer[i]};`);
    const copyBack = own.map((b, i) => `${outer[i]} = ${copies[i]};`);
    return ['{', ...indent([...declare, 'try', ...body, 'finally', '{', ...indent(copyBack), '}']), '}'];
  }
  SForOfStatement(s) {
    if (s.await) return [`${this.block('for await')};`];
    const over = this.ex(s.right), id = s.left.type === 'VariableDeclaration' ? s.left.declarations[0].id : null;
    // (a typed array's numbers, in order)
    if (id?._b?.of && id._b.type === 'd' && !id._b.hoisted && !id._b.writes.length && TYPED_KINDS.has(over.t)) return [`foreach (double ${this.id(id).c} in ${over.c})`, '{', ...indent(this.bodyLines(s.body)), '}'];
    const item = this.namesOfScope(s._scope).take('item', '(pattern)');
    this.dynamic('for-of through the value model');
    const head = `foreach (V ${item} in R.ForOf(${this.V(over)}))`;
    const bind = s.left.type === 'VariableDeclaration' ? this.destructure(s.left.declarations[0].id, item, true) : this.destructure(s.left, item, false);
    return [head, '{', ...indent([...bind, ...this.bodyLines(s.body)]), '}'];
  }
  SForInStatement(s) {
    const item = this.frame.names.take('key');
    this.dynamic('for-in through the value model');
    const head = `foreach (string ${item} in R.ForIn(${this.Vx(s.right)}))`;
    const bind = s.left.type === 'VariableDeclaration' ? this.destructure(s.left.declarations[0].id, `new V(${item})`, true) : this.destructure(s.left, `new V(${item})`, false);
    return [head, '{', ...indent([...bind, ...this.bodyLines(s.body)]), '}'];
  }
  bodyLines(b) { return b.type === 'BlockStatement' ? this.stmts(b.body, b._scope) : this.st(b); }
  SFunctionDeclaration(s) {
    if (s.id._b?.fn?.direct) return [];
    return [`${s.id._b.cs} = ${this.fnValue(s, s.id.name)};`];
  }
  SClassDeclaration(s) { return [`${s.id._b.cs} = ${this.classValue(s)};`]; }
  ClassExpression(n) { return { c: this.classValue(n), t: 'V' }; }
  SLabeledStatement(s) { return [`${this.block('labelled statement')};`]; }
  SSwitchStatement(s) {
    const d = this.frame.temp();
    const out = [`${d} = ${this.Vx(s.discriminant)};`];
    // a switch as an if chain over a run of cases (fallthrough kept by a flag)
    const fell = this.frame.temp('b');
    out.push(`${fell} = false;`, 'do', '{');
    for (const c of s.cases) {
      const test = c.test ? `${fell} || R.StrictEq(${d}, ${this.Vx(c.test)})` : 'true';
      out.push(...indent([`if (${test})`, '{', ...indent([`${fell} = true;`, ...this.stmts(c.consequent, null)]), '}']));
    }
    out.push('}', 'while (false);');
    return out;
  }
  SExportNamedDeclaration(s) { return s.declaration ? this.st(s.declaration) : []; }
  SExportDefaultDeclaration(s) {
    const d = s.declaration;
    if (d.type === 'FunctionDeclaration' || d.type === 'ClassDeclaration') return d.id ? this.st(d) : [`_default = ${d.type === 'ClassDeclaration' ? this.classValue(d) : this.fnValue(d, 'default')};`];
    return [`_default = ${this.Vx(d)};`];
  }
  SImportDeclaration() { return []; }
  SExportAllDeclaration() { return []; }

  classValue(n) {
    const name = n.id?.name ?? 'anonymous';
    const cv = this.frame.names.take(name === 'anonymous' ? 'cls' : name[0].toLowerCase() + name.slice(1) + 'Class');
    const ctor = n.body.body.find((m) => m.kind === 'constructor');
    const ctorCode = (() => {
      if (ctor) return this.withClass(cv, () => this.fnValue(ctor, name));
      if (n.superClass) return `new V(R.Fn(${str(name)}, (V s, V[] a) => { ${cv}.Super(s, a); return default; }))`;
      return `new V(R.Fn(${str(name)}, (V s, V[] a) => default))`;
    })();
    const record = n.id?._b?.shape, members = record && !record.demoted ? [`${cv}.Make = (JsObject proto) => new ${record.cs}(proto);`] : [];
    for (const m of n.body.body) {
      if (m.type === 'ClassMethod' && m.kind !== 'constructor') {
        const on = m.static ? cv : `${cv}.Prototype.Obj`;
        const k = m.computed ? this.Vx(m.key) : str(m.key.name ?? String(m.key.value));
        const instance = record && !record.demoted && !m.static ? record.methods.get(m.key.name ?? String(m.key.value))?.instance : null;
        if (instance) (record.methodCode ??= []).push(...this.instanceMethods(m, record, instance, n.id._b.cs));
        const fn = instance ? this.instanceThunk(m.key.name, record, instance) : this.withClass(cv, () => this.fnValue(m, m.key.name));
        members.push(m.kind === 'get' ? `R.DefineGet(${on}, ${k}, ${fn});` : m.kind === 'set' ? `R.DefineSet(${on}, ${k}, ${fn});` : `R.Put(${on}, ${k}, ${fn});`);
      } else if (m.type === 'ClassProperty' && m.static) members.push(`R.Put(${cv}, ${str(m.key.name)}, ${m.value ? this.Vx(m.value) : 'default'});`);
      else if (m.type !== 'ClassMethod') members.push(`${this.block('class ' + m.type)};`);
    }
    const base = n.superClass ? `(JsFunction)(${this.Vx(n.superClass)}).O` : 'null';
    return `R.MakeClass(${str(name)}, ${base}, (JsClass ${cv}) => { ${members.join(' ')} return ((JsFunction)(${ctorCode}).O).F; })`;
  }
  // a record's method as C# instance methods: over V parameters, taking an overload by a guard line, and each overload
  // for typed callers (call-site-types.mjs), its sites the method's own
  instanceMethods(m, record, instance, classBinding) {
    const f = m._classMethod, forms = f?.forms ?? [], listed = this.sites.length;
    const typed = forms.map((form) => this.project.withForm(f, form, () => this.instanceMethod(m, record, instance, classBinding, form.types)));
    this.sites.length = listed;
    return [this.instanceMethod(m, record, instance, classBinding, null, forms), ...typed];
  }
  // one of them, `this` the record
  instanceMethod(m, record, { cs, ret, virtual, override }, classBinding, types = null, forms = []) {
    const names = this.namesOf(m._fn), frame = new Frame(m._fn, this.frame, names);
    Object.assign(frame, { self: 'new V(this)', _selfAs: 'this', instanceOf: record, ret });
    const params = m.params.map((p, i) => ({ p, csName: p.type === 'Identifier' ? p._b.cs : p.type === 'AssignmentPattern' && p.left.type === 'Identifier' ? p.left._b.cs : names.take(patternParam(m.params, i), '(pattern)'), record: types && pickedFields(p, types[i], this.project.typer.shapeOf).length ? this.shapeOf(types[i]) : null }));
    let body = this.withClass(`((JsClass)${classBinding}.O)`, () => this.withFrame(frame, () => this.functionBody(m, params.map((x) => ({ ...x, from: x.csName })), ret)));
    const guards = forms.map((form) => guardOf(m._classMethod, { types: form.types, ret }, params.map((x) => x.csName), this.shapeOf.bind(this), (n) => names.take(n), (e, t) => this.as(e, t))).filter(Boolean);
    if (guards.length) body = body.replace('{\n', `{\n${guards.map((g) => `  ${g}\n`).join('')}`);
    const modifier = types ? '' : override ? 'override ' : virtual ? 'virtual ' : '';
    return `public ${modifier}${csType(ret)} ${cs}(${params.map((x, i) => `${csType(types?.[i] ?? 'V')} ${x.csName}`).join(', ')})\n${body}`;
  }
  // the function value on the prototype that calls an instance method
  instanceThunk(name, record, { cs, arity, ret }) {
    this.alloc('closure');
    const self = this.frame.names.take('self'), args = this.frame.names.take('args');
    const call = `((${record.cs})${self}.O).${cs}(${Array.from({ length: arity }, (_, i) => `R.Arg(${args}, ${i})`).join(', ')})`;
    return `new V(R.Fn(${str(name)}, (V ${self}, V[] ${args}) => ${this.V({ c: call, t: ret })}))`;
  }
  withClass(cv, f) { const was = this.classVar; this.classVar = cv; try { return f(); } finally { this.classVar = was; } }
}

const isNumeric = (n) => n.type === 'NumericLiteral';
// a binding's C# type name, an unknown one as V
const typeName = (b) => (b.type === '?' ? 'V' : b.type);
// [a, b, ...v]: plain elements then one spread, no longer than `size`
const isSpreadTail = (a, size) => a.type === 'ArrayExpression' && a.elements.at(-1)?.type === 'SpreadElement' && a.elements.length <= size && a.elements.slice(0, -1).every((x) => x && x.type !== 'SpreadElement');
const alwaysEnds = (s) => s.type === 'ReturnStatement' || s.type === 'ThrowStatement';
export const indent = (lines) => lines.flatMap((l) => l.split('\n')).map((l) => '  ' + l);
export { Names, topNames, Frame, Unsupported, CS_TYPE, ZERO };
