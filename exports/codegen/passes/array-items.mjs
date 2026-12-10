// array-items: a local array whose items are all one record or typed Map holds it, as map-values does for a Map's values.
// A local made `[]` or `Array.from({ length: n }, () => null)` qualifies when every use indexes it, reads its length or
// pushes to it, so nothing else can put into it; an item read is the record or null (`((JsMap)R.Get(pool, a).O)`). Each
// value put is of that type, null, or a parameter of no known type, which may come from dynamic code: that is taken in
// with a checked cast failing loudly on anything else, listed where it is put. Gives up (items stay V) on any other use
// or put, an item updated otherwise, and items put of two types.
import { walk } from '../ast.mjs';
import { TYPED_KINDS } from '../types.mjs';

const isNull = (n) => n?.type === 'NullLiteral' || (n?.type === 'Identifier' && n.name === 'undefined' && !n._b);
const madeEmpty = (n) => (n?.type === 'ArrayExpression' && !n.elements.length) || (n?.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.object.name === 'Array' && !n.callee.object._b && n.callee.property.name === 'from'
  && n.arguments[0]?.type === 'ObjectExpression' && n.arguments[1]?.type === 'ArrowFunctionExpression' && isNull(n.arguments[1].body));

// a parameter: a value its caller gives, which may come from dynamic code
const isParam = (n) => n.type === 'Identifier' && n._b?.kind === 'param';

// the values a reference puts into the array, [] for a read, or null for a use that gives up
function putsOf(r, parent) {
  const m = parent.get(r);
  if (m?.type !== 'MemberExpression' || m.object !== r) return null;
  const up = parent.get(m);
  if (!m.computed) {
    if (m.property.name === 'length') return up?.type === 'AssignmentExpression' && up.left === m ? null : [];
    return m.property.name === 'push' && up?.type === 'CallExpression' && up.callee === m && up.arguments.every((a) => a.type !== 'SpreadElement') ? up.arguments : null;
  }
  if (up?.type === 'AssignmentExpression' && up.left === m) return up.operator === '=' || up.operator === '??=' ? [up.right] : null;
  if (up?.type === 'UpdateExpression' || (up?.type === 'UnaryExpression' && up.operator === 'delete')) return null;
  return [];
}

const isEmpty = (n) => n?.type === 'ArrayExpression' && !n.elements.length;
const isArrayFrom = (n) => n.callee.type === 'MemberExpression' && n.callee.object.name === 'Array' && !n.callee.object._b && n.callee.property.name === 'from';
const returnsOf = (fn) => {
  if (fn.body.type !== 'BlockStatement') return [fn.body];
  const out = [];
  walk(fn.body, (x) => { if (/Function/.test(x.type)) return false; if (x.type === 'ReturnStatement') out.push(x.argument); });
  return out;
};
const known = (id) => (id?.type === 'Identifier' && !id._b?.assigns?.length ? id._b?.known?.node ?? (/Function/.test(id._b?.init?.type) ? id._b.init : null) : null);

// the typed array kind of the items of an array a value is, made by `Array.from(_, f)` or `xs.map(f)` where f answers
// one, or by a known function answering such arrays; else undefined
function arrayOf(n, typer, seen = new Set()) {
  if (n?.type !== 'CallExpression' || seen.has(n)) return undefined;
  seen.add(n);
  const kind = (fn) => {
    const ts = fn && /Function/.test(fn.type) && !fn.async && !fn.generator ? returnsOf(fn).map((r) => r && typer.typeOf(r)) : [];
    return ts.length && ts.every((t) => t === ts[0] && TYPED_KINDS.has(t)) ? ts[0] : undefined;
  };
  if (isArrayFrom(n) && n.arguments.length === 2) return kind(n.arguments[1]);
  const c = n.callee;
  if (c.type === 'MemberExpression' && !c.computed && c.property.name === 'map' && n.arguments.length === 1 && !TYPED_KINDS.has(typer.typeOf(c.object))) return kind(n.arguments[0]);
  const fn = known(c), rs = fn && !fn.async && !fn.generator ? returnsOf(fn) : [];
  const ks = rs.map((r) => arrayOf(r, typer, seen));
  return ks.length && ks.every((k) => k && k === ks[0]) ? ks[0] : undefined;
}

// what a value given to the field says of its items: '?' for `[]`, a typed array kind, or undefined
const givenItems = (v, typer) => (isEmpty(v) ? '?' : arrayOf(v, typer));
const meetItems = (a, b) => (a === '?' ? b : b === '?' || a === b ? a : undefined);

// A record's field holds numbers or typed arrays in the same way when every value given to it, by a literal or a
// write of the whole field, is `[]` or an array made of one typed array kind (`views(this.at, 3)`, `rest.map((o) =>
// Float64Array.from(o))`), and every other use through a value of the record indexes it, reads its length or puts
// items of that kind. Code reading the record as a plain value can still put anything into it, so an item read is
// checked as it is read (`R.NumAt(k.At, o)`, `R.ItemAt<F64>(pose.Joint, b)`), failing loudly on anything else, listed
// where it is read. Gives up on a copy of the record giving the key, and on any other use or value.
export function fieldItems(mods, shapes, typer) {
  const members = (fieldItems.members ??= mods.filter((m) => m.an).flatMap((m) => {
    const out = [];
    walk(m.ast.program, (n) => { if ((n.type === 'MemberExpression' && !n.computed) || n._copy) out.push({ n, m }); });
    return out;
  }));
  let changed = false;
  const done = new Set();
  for (const s of shapes) for (const [k, f] of s.fields) {
    if (done.has(f)) continue;
    done.add(f);
    let items = s.demoted || f.type !== 'V' ? undefined : '?';
    for (const site of items ? s.sites : []) {
      const p = site.properties.find((x) => (x.key?.name ?? x.key?.value) === k);
      items = p ? meetItems(items, givenItems(p.value, typer)) : undefined;
      if (!items) break;
    }
    for (const { n, m } of items ? members : []) {
      if (n.type === 'ObjectExpression') { if (n._copy && typer.typeOf(n) === s.type && n.properties.some((p) => (p.key?.name ?? p.key?.value) === k)) { items = undefined; break; } continue; }
      if (n.property.name !== k || typer.shapeOf(typer.typeOf(n.object))?.fields.get(k) !== f) continue;
      const up = m.parent.get(n);
      if (up?.type === 'AssignmentExpression' && up.left === n) items = up.operator === '=' ? meetItems(items, givenItems(up.right, typer)) : undefined;
      else for (const v of putsOf(n, m.parent) ?? [null]) items = v && meetItems(items, typer.typeOf(v) === 'd' ? 'd' : typer.typeOf(v));
      if (!items || !(items === '?' || items === 'd' || TYPED_KINDS.has(items))) { items = undefined; break; }
    }
    if (items === '?') items = s.family ? undefined : 'd';
    if (items !== f.items) { f.items = items; changed = true; }
  }
  return changed;
}

// A local holds typed arrays of one kind in the same way when every value it is given, at its declaration or by `=` or
// `??=`, is null, `[]` or an array made of that kind (`let rows = null; rows ??= Array.from({ length: N }, (_, i) =>
// Float64Array.from(...))`), and it, and each such write's value, is only indexed, measured or given items of that
// kind: an item read is `R.ItemAt<F64>(rows, k)`, checked to be one, failing loudly on anything else (past its end
// too). Gives up on any other value, write or use.
function heldItems(b, m, typer) {
  const writes = b.assigns ?? [];
  if (!b.init || !writes.every((w) => w.type === 'AssignmentExpression' && (w.operator === '=' || w.operator === '??='))) return undefined;
  const uses = [...b.refs.filter((r) => !writes.some((w) => w.left === r)), ...writes.filter((w) => m.parent.get(w)?.type !== 'ExpressionStatement')];
  const puts = uses.map((u) => putsOf(u, m.parent));
  if (puts.some((p) => p === null)) return undefined;
  const made = [b.init, ...writes.map((w) => w.right)].filter((v) => !isNull(v) && !isEmpty(v));
  const kinds = new Set([...made.map((v) => arrayOf(v, typer)), ...puts.flat().map((v) => typer.typeOf(v))]);
  const kind = kinds.size === 1 ? [...kinds][0] : undefined;
  return TYPED_KINDS.has(kind) ? kind : undefined;
}

// marks each such local (b.itemType: the record its items are; b.items: the typed array kind they are); whether any
// changed
export function arrayItems(mods, typer) {
  let changed = false;
  for (const m of mods) if (m.an) for (const b of m.candidates) {
    const held = heldItems(b, m, typer);
    if (held !== b.items) { b.items = held; changed = true; }
    if (b.assigns?.length || !madeEmpty(b.init)) continue;
    const puts = b.refs.map((r) => putsOf(r, m.parent));
    let t = '?';
    if (puts.some((p) => p === null)) t = 'V';
    else for (const v of puts.flat()) {
      const vt = typer.typeOf(v);
      if (vt !== 'V') t = typer.meet(t, vt);
      else if (!isNull(v) && !isParam(v)) t = 'V';
    }
    const items = t !== '?' && typer.objectType(t) ? t : undefined;
    if (items !== b.itemType) { b.itemType = items; changed = true; }
  }
  return changed;
}
