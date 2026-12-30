// record-lists: an array whose items are all one record, followed wherever the array goes. A local or parameter
// holding it, a record's field it is kept in and a function answering it are one list with the array, as are what
// filter and slice make of it. Its items are the record every push or item write puts into it, and an item read, a
// for-of's item and an iterating callback's item are that record, cast as they are read (failing loudly on anything
// else dynamic code put there, as when a function that is a value hands one out). Gives up on a list any of whose
// arrays is given or used in any other way, or is a parameter of a function called other than directly by its name or
// passed out of its module.
import { walk } from '../ast.mjs';

const SAME = new Set(['filter', 'slice']);
// (the methods whose callback is given an item first)
export const ITEM_METHODS = new Set(['forEach', 'map', 'filter', 'flatMap', 'some', 'every', 'find', 'findIndex']);
const READS = new Set(['forEach', 'map', 'flatMap', 'some', 'every', 'find', 'findIndex', 'reduce', 'includes', 'indexOf', 'join', 'at']);
const isEmpty = (n) => n?.type === 'ArrayExpression' && !n.elements.length;
const keyName = (p) => p.key?.name ?? p.key?.value;

export function recordLists(mods, typer, resolve) {
  const parentOf = (n) => n._m?.parent.get(n);
  // (each binding's references across modules, imports by what they import)
  const refsOf = new Map(), fields = new Map(), give = (b, r) => refsOf.set(b, [...(refsOf.get(b) ?? []), ...r]);
  for (const m of mods) if (m.an) {
    walk(m.ast.program, (n) => {
      n._m = m;
      if (n.type === 'MemberExpression' && !n.computed) fields.set(n.property.name, [...(fields.get(n.property.name) ?? []), n]);
    });
    for (const sc of m.an.scopes) for (const b of sc.bindings.values()) give(b.kind === 'import' ? resolve(b) ?? b : b, b.refs);
  }
  const exported = new Set(mods.filter((m) => m.an).flatMap((m) => [...m.exports.values()].map((e) => e.b ?? (e.local && m.an.root.bindings.get(e.local)))).filter(Boolean));

  // union-find over the lists: a key per local or parameter binding, record field and function; each visited once
  const up = new Map(), puts = new Map(), lost = new Set(), queue = [], shapeOfField = new Map();
  for (const s of typer.shapes()) for (const f of s.fields.values()) shapeOfField.set(f, s);
  const find = (k) => { while (up.get(k) !== k) k = up.get(k); return k; };
  const add = (k) => { if (!up.has(k)) { up.set(k, k); queue.push(k); } return k; };
  const join = (a, b) => { const x = find(add(a)), y = find(add(b)); if (x !== y) up.set(x, y); };
  const put = (k, v) => { add(k); puts.set(k, [...(puts.get(k) ?? []), v]); };
  const lose = (k) => lost.add(add(k));

  const fieldOf = (n) => n.type === 'MemberExpression' && !n.computed ? typer.shapeOf(typer.typeOf(n.object))?.fields.get(n.property.name) ?? null : null;
  const fnBinding = (fn) => {
    if (fn?.type === 'FunctionDeclaration') return fn.id?._b;
    const d = fn && parentOf(fn);
    return fn?.type === 'ArrowFunctionExpression' && d?.type === 'VariableDeclarator' && d.init === fn ? d.id._b : null;
  };
  const fnOfBinding = (b) => (b.kind === 'function' ? b.node : /Function/.test(b.init?.type) ? b.init : null);
  const calledFn = (c) => (c?.type === 'CallExpression' && c.callee.type === 'Identifier' ? typer.fnOf(c.callee._b)?.node ?? null : null);
  // the list an array value is, or null for a value that is none
  const listOf = (v) => {
    if (v.type === 'Identifier' && v._b && (v._b.kind === 'param' || v._b.kind === 'let' || v._b.kind === 'const') && !fnOfBinding(v._b)) return v._b;
    const f = fieldOf(v);
    if (f) return f;
    if (v.type === 'CallExpression' && v.callee.type === 'MemberExpression' && !v.callee.computed && SAME.has(v.callee.property.name)) return listOf(v.callee.object);
    const fn = calledFn(v);
    return fn ? fnBinding(fn) ?? null : null;
  };
  // a value given to list k: an empty array, or another list it joins
  const given = (k, v) => {
    if (isEmpty(v)) return add(k);
    const l = v && listOf(v);
    return l ? join(k, l) : lose(k);
  };
  // a use of list k's array at node u
  const used = (k, u) => {
    const p = parentOf(u);
    if (p?.type === 'MemberExpression' && p.object === u) {
      const q = parentOf(p), name = p.computed ? null : p.property.name;
      if (p.computed) return q?.type === 'AssignmentExpression' && q.left === p ? (q.operator === '=' ? put(k, q.right) : lose(k)) : q?.type === 'UpdateExpression' || (q?.type === 'UnaryExpression' && q.operator === 'delete') ? lose(k) : add(k);
      if (name === 'length') return q?.type === 'AssignmentExpression' && q.left === p ? lose(k) : add(k);
      const call = q?.type === 'CallExpression' && q.callee === p ? q : null;
      if (call && name === 'push' && call.arguments.every((a) => a.type !== 'SpreadElement')) return call.arguments.forEach((a) => put(k, a));
      if (call && SAME.has(name)) return used(k, call);
      return call && READS.has(name) ? add(k) : lose(k);
    }
    if (p?.type === 'ForOfStatement' && p.right === u) return add(k);
    if (p?.type === 'SpreadElement' && parentOf(p)?.type === 'ArrayExpression') return add(k);
    if (p?.type === 'ExpressionStatement') return add(k);
    if (p?.type === 'VariableDeclarator' && p.init === u && p.id.type === 'Identifier') return join(k, p.id._b);
    if (p?.type === 'AssignmentExpression' && p.right === u && p.operator === '=') { const l = listOf(p.left); return l ? join(k, l) : lose(k); }
    if (p?.type === 'ReturnStatement' || (p?.type === 'ArrowFunctionExpression' && p.body === u)) {
      let fn = p; while (fn && !/Function/.test(fn.type)) fn = parentOf(fn);
      const b = fnBinding(fn);
      // (handed out by a function that is a value, as a method an engine calls: read there, its item reads checked)
      return b ? join(k, b) : add(k);
    }
    if (p?.type === 'ObjectProperty' && p.value === u && !p.computed) {
      const f = typer.shapeOf(typer.typeOf(parentOf(p)))?.fields.get(keyName(p));
      return f ? join(k, f) : lose(k);
    }
    if (p?.type === 'CallExpression' && p.callee !== u) {
      const fn = calledFn(p), q = fn?.params[p.arguments.indexOf(u)];
      return q?.type === 'Identifier' && q._b ? join(k, q._b) : lose(k);
    }
    return lose(k);
  };
  // (a function's returns, without those of the functions in it)
  const returnsOf = (fn) => {
    if (fn.body.type !== 'BlockStatement') return [fn.body];
    const out = [];
    walk(fn.body, (x) => { if (/Function/.test(x.type)) return false; if (x.type === 'ReturnStatement') out.push(x.argument); });
    return out;
  };
  // what gives list k's arrays and how they are used
  const visit = (k) => {
    const s = shapeOfField.get(k);
    if (s) {
      if (s.demoted || s.classNode || s.family || k.type !== 'V') return lose(k);
      for (const site of s.sites) { const p = site.properties.find((x) => keyName(x) === k.key); p && !p.computed ? given(k, p.value) : lose(k); }
      for (const n of fields.get(k.key) ?? []) if (fieldOf(n) === k) { const q = parentOf(n); q?.type === 'AssignmentExpression' && q.left === n ? (q.operator === '=' ? given(k, q.right) : lose(k)) : used(k, n); }
      return;
    }
    const fn = fnOfBinding(k);
    if (fn) {
      if (k.writes.length || exported.has(k)) return lose(k);
      for (const r of returnsOf(fn)) given(k, r);
      for (const r of refsOf.get(k) ?? []) { const c = parentOf(r); c?.type === 'CallExpression' && c.callee === r ? used(k, c) : lose(k); }
      return;
    }
    if (k.kind === 'param') {
      const fn = parentOf(k.node), own = fnBinding(fn), at = fn?.params?.indexOf(k.node) ?? -1;
      if (at < 0 || !own || own.writes.length || exported.has(own) || k.writes.length) return lose(k);
      for (const r of refsOf.get(own) ?? []) { const c = parentOf(r); c?.type === 'CallExpression' && c.callee === r && c.arguments[at] && c.arguments.every((a) => a.type !== 'SpreadElement') ? given(k, c.arguments[at]) : lose(k); }
    } else if (k.kind === 'let' || k.kind === 'const') {
      if (k.destructured) return lose(k);
      if (k.init) given(k, k.init);
      for (const w of k.assigns ?? []) w.type === 'AssignmentExpression' && w.operator === '=' ? given(k, w.right) : lose(k);
    } else return lose(k);
    for (const r of k.refs) used(k, r);
  };
  for (const m of mods) if (m.an) for (const sc of m.an.scopes) for (const b of sc.bindings.values()) if ((b.kind === 'let' || b.kind === 'const') && isEmpty(b.init)) add(b);
  while (queue.length) visit(queue.shift());

  // each list's record: the one every put is, none where any array is lost
  const items = new Map();
  for (const k of up.keys()) {
    const root = find(k);
    if (lost.has(k)) items.set(root, null);
    if (items.get(root) === null) continue;
    for (const v of puts.get(k) ?? []) {
      const t = typer.typeOf(v), was = items.get(root);
      items.set(root, t === '?' ? was : !typer.shapeOf(t) || typer.shapeOf(t).demoted ? null : was === undefined || was === t ? t : typer.meet(was, t) === 'V' ? null : typer.meet(was, t));
      if (items.get(root) === null) break;
    }
  }
  let changed = false;
  for (const k of up.keys()) {
    const t = items.get(find(k)) ?? null;
    if (t !== k.listOf) { k.listOf = t; changed = true; }
  }
  return changed;
}

// the record a value's items are, if it is such a list (recordLists), else null
export function listItems(v, typer) {
  if (!v) return null;
  if (v.type === 'Identifier') {
    const b = v._b;
    if (b?.itemType || b?.listOf !== undefined) return b?.itemType ?? b.listOf;
    // (a const no list holds, made by filtering or slicing one: as a typed form reads it, where its receiver is known)
    return b?.kind === 'const' && !b.assigns?.length && b.init?.type === 'CallExpression' && SAME.has(b.init.callee.property?.name) ? listItems(b.init, typer) : null;
  }
  if (v.type === 'MemberExpression' && !v.computed) return typer.shapeOf(typer.typeOf(v.object))?.fields.get(v.property.name)?.listOf ?? null;
  if (v.type === 'CallExpression' && v.callee.type === 'MemberExpression' && !v.callee.computed && SAME.has(v.callee.property.name)) return listItems(v.callee.object, typer);
  if (v.type === 'CallExpression' && v.callee.type === 'Identifier') { const fn = typer.fnOf(v.callee._b)?.node, d = fn?._m?.parent.get(fn); const b = fn?.type === 'FunctionDeclaration' ? fn.id?._b : d?.type === 'VariableDeclarator' ? d.id._b : null; return b?.listOf ?? null; }
  return null;
}
