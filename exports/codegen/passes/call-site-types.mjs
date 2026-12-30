// call-site-types: a direct function whose callers pass a number, a boolean, a typed array, a record or a typed Map at
// a parameter also has a typed overload taking it (`place(Mix arg, KSet k, double o, F64 x, ...)`), its
// locals and return typed again under those parameters. Callers passing different typed array kinds or records at a place get an
// overload per kind (`dot4(F64 a, ...)`, `dot4(F32 a, ...)`), up to MOST_FORMS, else one as if all agreed. A parameter `{ a, b: c }` taking a record has its names typed
// as the record's fields; where no typed caller gives it one, it takes the one record that has its keys (or its twins,
// shapes-emit.mjs), for
// guarded-entry.mjs to check at the function's top. A call whose arguments are of those types calls it; any other,
// and the function value, call the untyped one. The types are what every such caller agrees on, callers inside another
// overload counted with its types, to a fixed point. Proves the overload changes no record or Map flow: a member write
// through a value that is a record only there is checked as dynamic code's would be, and no Map set goes through a typed
// Map only there. A literal's method (`{ arc(k, frame) }`) is found at calls naming its key and taken by a guard in its value;
// so is a direct function a literal holds under a key (`{ evaluate }`, called as `synthesis.evaluate(model, c, phase,
// out)`), taken by its own guard. A call found by its key counts only with as many arguments as the function has parameters.
// Any other function value no call names (a layer's `(f) => { ... }`) takes for a plain parameter the record most of the
// keys it is read by are fields of (`f.x`, `f.weight`), by its guard: `V fnTyped(PoseFrame f)`. A class's instance method
// no class above or below has is typed from calls on a value of its class: a C# overload (`Fk(F64 x, V position)`),
// taken by a guard in the untyped one. An overload also takes as a number a parameter its callers leave untyped that it
// reads only as one (an index, arithmetic, an argument), by its guard: `Turn(F64 x, double bone, F64 q)`. A record
// parameter's name may have a default, applied where its field may be undefined.
// Gives up (no overload) on that,
// on a parameter written or neither a plain name nor such a pattern, and on a function with a rest parameter, a value
// form, async or a generator.
import { walk } from '../ast.mjs';
import { valuesOf } from './values-of.mjs';
import { narrow, returnType, TYPED_KINDS } from '../types.mjs';
import { usedAsNumber } from '../values.mjs';
import { clearShape, isClear } from './shapes-flow.mjs';

const ROUNDS = 10;
const MOST_FORMS = 3;
const signature = (forms) => JSON.stringify(forms.map((form) => [form.types, form.ret, [...form.locals.values()], [...form.knowns.values()]]));
const isFunction = (n) => /Function|Method/.test(n.type);

// the direct functions that may have an overload, each with the module it is in
function eligible(mods, typer) {
  const direct = mods.filter((m) => m.an).flatMap((m) => m.directFns.map((f) => ({ f, m }))).filter(({ f }) => {
    const n = f.node;
    return !f.rest && !f.fresh && !f.valueParams && !n.async && !n.generator && n.params.some((p) => plainParam(p) || recordParam(p));
  });
  return [...direct, ...mods.filter((m) => m.an).flatMap((m) => literalMethods(m, typer, new Set(mods.flatMap((x) => x.directFns ?? [])))), ...mods.filter((m) => m.an).flatMap(functionValues), ...mods.filter((m) => m.an).flatMap(localFunctions), ...classMethods(typer)];
}
// a local function called only by its name (local-calls.mjs) of plain parameters, a defaulted one kept untyped: its
// overloads C# local functions beside it, each call taking the one its arguments fit
function localFunctions(m) {
  return m.knownFns.filter((k) => k.local && !k.rest && k.node.params.some(plainParam) && k.node.params.every((p) => plainParam(p) || (p.type === 'AssignmentPattern' && plainParam(p.left)))).map((k) => {
    k.paramTypes = k.node.params.map((p) => (p.type === 'Identifier' && p._b.args && p._b.type !== '?' ? p._b.type : 'V'));
    return { f: k, m };
  });
}
// a class record's instance method (methods.mjs) that no class above or below has, of plain parameters: found at calls
// on a value of its class, its overloads C# instance methods
function classMethods(typer) {
  const out = [];
  for (const s of typer.shapes()) for (const [name, x] of s.classNode && !s.demoted ? s.methods : []) {
    const n = x.node, i = x.instance;
    if (!i || i.virtual || i.override || n._fn.usesArguments || !n.params.length || !n.params.every((p) => plainParam(p) || recordParam(p))) continue;
    n._classMethod = { node: n, name, classOf: x, cs: i.cs, arity: i.arity, paramTypes: n.params.map(() => 'V'), ret: i.ret };
    out.push({ f: n._classMethod, m: s.mod });
  }
  return out;
}
// a literal's method `{ arc(k, frame) { ... } }` or `{ arc: (k, frame) => ... }`: a function value, found by its key at
// calls `x.arc(...)`; one of plain parameters reading no `this` or `arguments`
function literalMethods(m, typer, direct) {
  const out = [];
  walk(m.ast.program, (n) => {
    if ((n.type !== 'ObjectMethod' && n.type !== 'ObjectProperty') || n.computed || n.key.type !== 'Identifier') return;
    const fn0 = n.type === 'ObjectProperty' && n.value.type === 'Identifier' ? typer.fnOf(n.value._b) : null, named = direct.has(fn0) ? fn0 : null;
    if (named) (named.keys ??= new Set()).add(n.key.name);
    const fn = n.type === 'ObjectMethod' ? (n.kind === 'method' ? n : null) : /^(Arrow)?Function/.test(n.value.type) ? n.value : null;
    if (!fn || fn.async || fn.generator || fn._fn.usesThis || fn._fn.usesArguments || !fn.params.length || !fn.params.every(plainParam)) return;
    fn._literalMethod = { node: fn, name: n.key.name, method: true, arity: fn.params.length, paramTypes: fn.params.map(() => 'V'), ret: 'V' };
    out.push({ f: fn._literalMethod, m });
  });
  return out;
}
// any other function value of plain parameters, not a callback given to a call, called only through the value model:
// typed by the keys its parameters are read by (keyedRecord); calls in it are counted with it and with the function it is in
function functionValues(m) {
  const out = [], taken = new Set([...m.directFns, ...m.knownFns].map((f) => f.node));
  walk(m.ast.program, (fn) => {
    if (!/^(Arrow)?FunctionExpression$/.test(fn.type) || fn._literalMethod || taken.has(fn) || fn.async || fn.generator || fn._fn.usesThis || fn._fn.usesArguments) return;
    const up = m.parent.get(fn);
    if (!fn.params.length || fn.params.length > 3 || !fn.params.every(plainParam) || (/Call|New/.test(up?.type) && up.callee !== fn)) return;
    fn._literalMethod = { node: fn, name: m.parent.get(fn)?.key?.name ?? 'fn', keyed: m, arity: fn.params.length, paramTypes: fn.params.map(() => 'V'), ret: 'V' };
    out.push({ f: fn._literalMethod, m });
  });
  return out;
}
// the keys a plain parameter is read by (`f.x`)
const keysRead = (p, m) => new Set(p._b.refs.map((r) => m.parent.get(r)).filter((u) => u?.type === 'MemberExpression' && !u.computed && u.object.type === 'Identifier' && u.object._b === p._b).map((u) => u.property.name));
// whether every read of a plain parameter is a number's (an index, arithmetic or an argument), one at least an index or
// arithmetic
const readsAsNumber = (p, m) => {
  const uses = plainParam(p) ? p._b.refs.map((r) => [r, m.parent.get(r)]) : [];
  const numeric = ([r, u]) => (u?.type === 'MemberExpression' && u.computed && u.property === r) || usedAsNumber(r, u);
  return uses.some(numeric) && uses.every((x) => numeric(x) || (x[1]?.type === 'CallExpression' && x[1].arguments.includes(x[0])));
};
const plainParam = (p) => p.type === 'Identifier' && !p._b.writes.length;
// (a name a record parameter picks, with or without its default)
const pickedName = (v) => (v.type === 'AssignmentPattern' ? v.left : v);
const recordParam = (p) => p.type === 'ObjectPattern' && p.properties.every((q) => q.type === 'ObjectProperty' && !q.computed && plainParam(pickedName(q.value)));
// [binding, type] for each name a record parameter `{ a, b: c }` picks from a record of type t, or [] where it is not one
export const pickedFields = (p, t, shapeOf) => {
  const s = recordParam(p) && shapeOf(t), keyOf = (q) => q.key.name ?? String(q.key.value);
  return s && p.properties.every((q) => s.fields.has(keyOf(q))) ? p.properties.map((q) => [pickedName(q.value)._b, s.fields.get(keyOf(q)).type]) : [];
};

// every call of an eligible function, with the eligible function it is written in (null at a module's top)
// whether a call through a key, x.k(...), is of f: true where x holds a literal giving k as f, false where every literal
// x may be gives it otherwise, null where what x is is not known (values-of.mjs)
function holds(n, f, values, typer) {
  const ls = values.literalsOf(n.callee.object);
  if (!ls) return null;
  return [...ls].some((l) => l.properties.some((p) => p.type !== 'SpreadElement' && !p.computed && (p.key.name ?? p.key.value) === n.callee.property.name
    && (p === f.node || p.value === f.node || (p.value?.type === 'Identifier' && typer.fnOf(p.value._b)?.node === f.node))));
}
function callSites(mods, byNode, typer, values) {
  const sites = [], methods = new Map();
  for (const { f } of byNode.values()) for (const k of f.method || f.classOf ? [f.name] : f.keys ?? []) methods.set(k, [...(methods.get(k) ?? []), f]);
  for (const m of mods) if (m.an) walk(m.ast.program, (n) => {
    if (n.type !== 'CallExpression' || n.arguments.some((a) => a.type === 'SpreadElement')) return;
    const c = n.callee, named = c.type === 'MemberExpression' && !c.computed ? (methods.get(c.property.name) ?? []).filter((f) => n.arguments.length === f.node.params.length && (!f.classOf || typer.methodOf(typer.typeOf(c.object), c.property.name) === f.classOf)) : [];
    const direct = c.type === 'Identifier' ? typer.fnOf(c._b) ?? c._b?.known : null;
    const targets = [...named, ...(byNode.has(direct?.node) ? [direct] : [])].filter((f) => n.arguments.length <= (f.arity ?? f.node.params.length));
    if (!targets.length) return;
    // (in the nearest eligible function, and in the nearest past keyed function values)
    const within = (keyed) => {
      let at = m.parent.get(n);
      while (at && !(isFunction(at) && byNode.has(at) && byNode.get(at).m === m && (keyed || !byNode.get(at).f.keyed))) at = m.parent.get(at);
      return at ? byNode.get(at).f : null;
    };
    // (and, for a function outside it, in the outermost, whose overloads type the functions in it too)
    const outermost = () => {
      let found = null;
      for (let at = m.parent.get(n); at; at = m.parent.get(at)) if (isFunction(at) && byNode.has(at) && byNode.get(at).m === m && !byNode.get(at).f.keyed) found = byNode.get(at).f;
      return found;
    };
    for (const f of targets) for (const w of new Set([within(true), within(false), f.local ? null : outermost()].filter((x, i) => i < 2 || x))) sites.push({ n, f, within: w, holds: named.includes(f) ? holds(n, f, values, typer) : null });
  });
  return sites;
}

// member writes and Map sets in a function, each [object written through, the write]: what an overload may make go
// through a record only where each fits the record's field, as a write from dynamic code is checked to
function writesIn(node) {
  const out = [];
  walk(node.body, (n) => {
    if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression') out.push([n.left.object, n]);
    else if (n.type === 'UpdateExpression' && n.argument.type === 'MemberExpression') out.push([n.argument.object, n]);
    else if (n.type === 'UnaryExpression' && n.operator === 'delete' && n.argument.type === 'MemberExpression') out.push([n.argument.object, n]);
    else if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed && n.callee.property.name === 'set') out.push([n.callee.object, n]);
  });
  return out;
}
// whether a write through a value now of type t keeps to what a write from dynamic code does: any write to a record (a
// value from dynamic code put into a typed field is checked, emit.mjs fieldValueOf), but no set on a typed Map
// (no Map set; a field given a typed value of another type, which dynamic code's check would refuse, gives up)
const fitsWrite = (t, n, typer) => {
  if (typer.mapOf(t)) return n.type !== 'CallExpression';
  const f = n.type === 'AssignmentExpression' && n.operator === '=' && !n.left.computed && typer.shapeOf(t)?.fields.get(n.left.property.name);
  const v = f && f.type !== 'V' ? typer.typeOf(n.right) : 'V';
  return v === 'V' || typer.meet(v, f.type) === f.type;
};

export function callSiteTypes(mods, typer, resolve) {
  const fns = eligible(mods, typer), byNode = new Map(fns.map((x) => [x.f.node, x]));
  // (a function reached through a key takes its overloads from the calls proven to reach it, where there are any)
  const all = callSites(mods, byNode, typer, valuesOf(mods, typer, resolve)), proven = new Set(all.filter((s) => s.holds).map((s) => s.f));
  const sites = all.filter((s) => s.holds !== false && (s.holds || !proven.has(s.f)));
  const typed = (t) => t === 'd' || t === 'b' || TYPED_KINDS.has(t) || typer.objectType(t);
  // (each function's own candidates and known local functions, typed again in its overload)
  const inside = (node, x) => x.start >= node.start && x.end <= node.end;
  const scopeOf = ({ f, m }) => ({ locals: [...m.candidates, ...m.localParams].filter((b) => inside(f.node, b.node) && !f.node.params.some((p) => p._b === b)), knowns: m.knownFns.filter((k) => inside(f.node, k.node)) });
  const scopes = new Map(fns.map((x) => [x.f, scopeOf(x)]));

  // runs `body` with a function's bindings typed as `form` has them
  function within(f, form, body) {
    if (!form) return body();
    const { locals, knowns } = scopes.get(f), plain = f.node.params.map((p, i) => (plainParam(p) ? [[p._b, form.types[i]]] : pickedFields(p, form.types[i], typer.shapeOf)));
    const params = plain.flat().map(([b]) => b), was = [params.map((b) => b.type), locals.map((b) => b.type), knowns.map((k) => k.ret)];
    plain.flat().forEach(([b, t]) => { b.type = t; });
    locals.forEach((b) => { b.type = form.locals.get(b); });
    knowns.forEach((k) => { k.ret = form.knowns.get(k); });
    try { return body(); } finally {
      params.forEach((b, i) => { b.type = was[0][i]; });
      locals.forEach((b, i) => { b.type = was[1][i]; });
      knowns.forEach((k, i) => { k.ret = was[2][i]; });
    }
  }

  // the one record holding every name a record parameter picks, if one
  const byKeys = (p) => {
    if (!p || !recordParam(p)) return null;
    const fits = new Set(typer.shapes().filter((s) => !s.demoted && pickedFields(p, s.type, typer.shapeOf).length).map((s) => s.twinOf ?? s));
    return fits.size === 1 ? [...fits][0].type : null;
  };
  // the record most of the keys a plain parameter is read by are fields of: at least two and half of them, and no other
  // as many (the guard checks it; a key no field holds is read from the record as a property)
  const keyedRecord = (p, m) => {
    const keys = plainParam(p) ? [...keysRead(p, m)] : [];
    const held = new Map();
    for (const s of typer.shapes()) if (!s.demoted && !s.twinOf) held.set(s, keys.filter((k) => s.fields.has(k)).length);
    const most = Math.max(0, ...held.values()), best = [...held].filter(([, n]) => n === most);
    return most >= 2 && 2 * most >= keys.length && best.length === 1 ? best[0][0].type : null;
  };
  const setRet = (k, t) => { const changed = t !== k.ret; k.ret = t; return changed; };
  // a function's locals and return under parameter types, or null where a write would go through a new record or Map
  function formOf(f, types) {
    const { locals, knowns } = scopes.get(f), writes = writesIn(f.node), before = writes.map(([o]) => typer.typeOf(o));
    const blank = { types, locals: new Map(locals.map((b) => [b, '?'])), knowns: new Map(knowns.map((k) => [k, '?'])) };
    return within(f, blank, () => {
      for (let pass = 0; pass < 50 && narrow(locals, knowns, typer, setRet); pass++);
      locals.forEach((b) => { if (b.type === '?') b.type = 'V'; });
      knowns.forEach((k) => { if (k.ret === '?') k.ret = 'V'; });
      const moved = writes.filter(([o], i) => typer.typeOf(o) !== before[i] && typer.objectType(typer.typeOf(o)));
      // (a clear by a computed key through a value that holds a record there clears that record wherever it runs)
      for (const [o, n] of moved) if (n.type === 'AssignmentExpression' && n.left.computed && isClear(n.right)) clearShape(typer.shapeOf(typer.typeOf(o)));
      if (moved.some(([o, n]) => !fitsWrite(typer.typeOf(o), n, typer))) return null;
      const ret = returnType(f, typer);
      return { types, ret: ret === '?' ? 'V' : ret, locals: new Map(locals.map((b) => [b, b.type])), knowns: new Map(knowns.map((k) => [k, k.ret])) };
    });
  }

  // what one call gives each parameter that its overload may take, else null, read with its overload's types where it
  // is written in one
  const given = (s) => s.f.node.params.map((p, i) => {
    const a = s.n.arguments[i], t = a ? typer.typeOf(a) : 'V';
    const fits = plainParam(p) ? typed(t) : pickedFields(p, t, typer.shapeOf).length > 0;
    return s.f.paramTypes[i] === 'V' && fits ? t : null;
  });
  // the types each function's typed callers agree on: one overload per typed array kind or record its callers pass at a place
  function agreed() {
    const calls = new Map(fns.map(({ f }) => [f, []]));
    for (const s of sites) {
      calls.get(s.f).push(given(s));
      for (const form of s.within?.forms ?? []) calls.get(s.f).push(within(s.within, form, () => given(s)));
    }
    return new Map([...calls].map(([f, list]) => [f, (list.length || !f.keyed ? groups(list) : [[]]).map((g) => agree(f, g))]));
  }
  // the calls grouped by the typed array kinds they pass: one group per kind no other group's covers, a call in each it
  // fits; all in one past MOST_FORMS
  function groups(list) {
    const kinds = (g) => g.map((t) => (TYPED_KINDS.has(t) || typer.objectType(t) ? t : '')), fits = (k, of) => k.every((t, i) => t === '' || t === of[i]);
    const keys = [...new Map(list.map((g) => [kinds(g).join(), kinds(g)])).values()];
    const top = keys.filter((k) => !keys.some((o) => o !== k && fits(k, o)));
    return top.length > MOST_FORMS ? [list] : top.map((k) => list.filter((g) => fits(kinds(g), k)));
  }
  // (an overload also takes as a number a parameter its callers leave untyped that it reads as one, by its guard)
  const agree = (f, list) => {
    const untyped = new Set(), types = f.node.params.map((p, i) => {
      const ts = new Set(list.map((g) => g[i]).filter(Boolean));
      if (!ts.size) untyped.add(i);
      return ts.size === 1 ? [...ts][0] : ts.size ? 'V' : byKeys(p) ?? (f.keyed && keyedRecord(p, f.keyed)) ?? f.paramTypes[i];
    });
    if (!types.some((t, i) => t !== f.paramTypes[i])) return types;
    return types.map((t, i) => (untyped.has(i) && t === 'V' && readsAsNumber(f.node.params[i], byNode.get(f.node).m) ? 'd' : t));
  };

  for (let round = 0, changed = true; changed && round < ROUNDS; round++) {
    changed = false;
    for (const [f, list] of agreed()) {
      const differs = (types) => types.some((t, i) => t !== f.paramTypes[i]);
      const unique = [...new Map(list.filter(differs).map((types) => [types.join(), types])).values()];
      const forms = unique.map((types) => formOf(f, types)).filter(Boolean);
      if (signature(forms) !== signature(f.forms ?? [])) changed = true;
      f.forms = forms.length ? forms : undefined;
    }
  }
  return { within };
}
