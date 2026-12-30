// shapes-flow: each shape's field types, and the shapes that cannot stay records. A shape reaches locals, returns and
// calls of known local functions through types.mjs, where a value holding two shapes, or a shape and anything else, is
// V. Here each field's type is the meet of every value a literal or a copy gives it and every write through a value of
// the shape (a slice of the same field of an unknown value gives the field's own type): a number, a boolean, a typed array, another shape, a Map holding one (map-values.mjs), or V. Run with types.mjs to a fixed point.
// A write of undefined or null by a computed key (`frame[key] = undefined`, clearing what another write gave) is a
// clear of what dynamic code gave: each record field written through a value of no known type may hold null (undefined
// is held as null); a clear of any other field is refused as it runs, as dynamic code's writes are. Gives up on (demotes to a
// plain object, listed with the reason) any other write with a computed key and a delete. A key that
// a write adds is a field of its own (shapes-late.mjs), else a property added to the record, read and written through
// the value model, listed where it is written. A value that holds more than one shape is listed where it is declared.
// A statement `Object.assign(o, { k: v, ... })` of plain keys is a write of each key in turn (emit.mjs reads every
// value first, as Object.assign does).
import { walk } from '../ast.mjs';
import { possible } from './narrowing.mjs';
import { lateFields } from './shapes-late.mjs';

const ARITH = new Set(['-=', '*=', '/=', '%=', '**=', '|=', '&=', '^=', '<<=', '>>=', '>>>=']);
const LOGICAL = new Set(['??=', '||=', '&&=']);
// the field types a record holds unboxed; any other (a vector, unknown) is held as V
const FIELD_TYPES = new Set(['d', 'b', 'F64', 'F32', 'I32', 'N3[]', 'N4[]']);

const isMember = (n) => n?.type === 'MemberExpression' && n.object.type !== 'Super';
// (undefined or null: what a clear writes)
export const isClear = (n) => n?.type === 'NullLiteral' || (n?.type === 'Identifier' && n.name === 'undefined' && !n._b) || (n?.type === 'UnaryExpression' && n.operator === 'void');
// a record a clear goes into (project.mjs makes the fields dynamic code writes nullable); whether it was not cleared before
export const clearShape = (s) => !!s && !s.demoted && !s.cleared && (s.cleared = true);

const isPlainKey = (p) => p.type === 'ObjectProperty' && !p.computed && (p.key.type === 'Identifier' || p.key.type === 'StringLiteral') && (p.key.name ?? p.key.value) !== '__proto__';
// a statement `Object.assign(o, { k: v, ... })` of plain keys as the assignments `o.k = v` it makes, else null
export function fieldWrites(call, statement) {
  if (call._fieldWrites !== undefined) return call._fieldWrites;
  const c = call.callee, [o, lit] = call.arguments;
  const plain = statement && c?.type === 'MemberExpression' && !c.computed && c.object.type === 'Identifier' && c.object.name === 'Object' && !c.object._b && c.property.name === 'assign'
    && call.arguments.length === 2 && o.type === 'Identifier' && lit.type === 'ObjectExpression' && lit.properties.every(isPlainKey);
  return (call._fieldWrites = plain ? lit.properties.map((p) => ({ type: 'AssignmentExpression', operator: '=', loc: p.loc,
    left: { type: 'MemberExpression', object: o, computed: false, loc: p.loc, property: { type: 'Identifier', name: p.key.name ?? p.key.value, loc: p.key.loc } }, right: p.value })) : null);
}

// every member written in a module: { member, value(typeOf, current) } or { member, deletes }
function writesOf(mod) {
  const writes = [], add = (w) => writes.push({ ...w, mod });
  const intoPattern = (p) => walk(p, (n) => { if (isMember(n)) { add({ member: n, value: () => 'V' }); return false; } });
  const assigns = (n) => add({ member: n.left, clears: n.operator === '=' && isClear(n.right), value: (typeOf, current, meet) => assigned(n, typeOf, current, meet) });
  walk(mod.ast.program, (n) => {
    if (n.type === 'ExpressionStatement') for (const e of n.expression.type === 'SequenceExpression' ? n.expression.expressions : [n.expression]) if (e.type === 'CallExpression') fieldWrites(e, true)?.forEach(assigns);
    if (n.type === 'AssignmentExpression' && isMember(n.left)) assigns(n);
    else if (n.type === 'AssignmentExpression') intoPattern(n.left);
    else if ((n.type === 'ForOfStatement' || n.type === 'ForInStatement') && n.left.type !== 'VariableDeclaration') intoPattern(n.left);
    else if (n.type === 'UpdateExpression' && isMember(n.argument)) add({ member: n.argument, value: () => 'd' });
    else if (n.type === 'UnaryExpression' && n.operator === 'delete' && isMember(n.argument)) add({ member: n.argument, deletes: true });
  });
  return writes;
}

// `{ k: x.k.slice() }`: a copy of a field of the same name (slice or subarray of it), the field's own type; taken in with
// a checked cast where x is not known (emit.mjs)
const COPIES = new Set(['slice', 'subarray']);
export const isFieldCopy = (v, k) => v?.type === 'CallExpression' && isMember(v.callee) && !v.callee.computed && COPIES.has(v.callee.property.name)
  && isMember(v.callee.object) && !v.callee.object.computed && v.callee.object.property.name === k;

// the type a member assignment gives its field
function assigned(n, typeOf, current, meet) {
  if (n.operator === '=') return typeOf(n.right);
  if (ARITH.has(n.operator)) return 'd';
  // (a number field adds a value from dynamic code taken in as a number, checked: emit.mjs)
  if (n.operator === '+=') return meet(current, typeOf(n.right)) === 'd' || ((current === 'd' || current === '?') && typeOf(n.right) === 'V') ? 'd' : 'V';
  return LOGICAL.has(n.operator) ? meet(current, typeOf(n.right)) : 'V';
}

const keyOf = (member) => (member.computed ? null : member.property.name);
// (a field given only null so far may yet hold a record or null)
const asField = (t, typer) => (t === '?' || t === 'null' || FIELD_TYPES.has(t) || typer.objectType(t) || typer.nullableRecord(t) ? t : 'V');

export function makeShapeFlow(mods, shapes, typer, resolve) {
  const possibleOf = possible(mods, resolve);
  const writes = mods.filter((m) => m.an).flatMap(writesOf);
  const copies = mods.filter((m) => m.an).flatMap((m) => { const out = []; walk(m.ast.program, (n) => { if (n._copy) out.push(n); }); return out; });
  const { typeOf, shapeOf } = typer;

  // (a class's record goes with its whole family: a base's methods read this as theirs)
  const demote = (s, reason, node) => {
    if (s.demoted) return false;
    for (const x of s.family ?? [s]) x.demoted ??= { reason, node };
    return true;
  };
  // what each field is given: by its literals, the copies of its shape and the writes through it
  // the values each of a shape's own fields is given where it is made (a base's fields are typed with the base's)
  function givens(s) {
    const given = new Map((s.own ?? s.keys).map((k) => [k, []]));
    for (const site of s.sites) for (const [k, t] of valuesOf(site)) given.get(k)?.push(t);
    for (const x of s.family ?? []) for (const lit of x.assigned) for (const p of lit.properties) given.get(p.key.name ?? p.key.value)?.push(typeOf(p.value));
    for (const c of copies) if (c._copy && typeOf(c) === s.type) for (const p of c.properties.slice(1)) if (p.type === 'ObjectProperty') given.get(p.key.name ?? p.key.value)?.push(typeOf(p.value));
    return given;
  }

  // each key a literal gives with the type of its value: a spread record's keys with its fields' types
  const valuesOf = (site) => site.properties.flatMap((p, i) => {
    const k = p.key?.name ?? p.key?.value;
    if (p.type !== 'SpreadElement') return [[k, isFieldCopy(p.value, k) && typeOf(p.value) === 'V' ? '?' : typeOf(p.value ?? p)]];
    const from = shapeOf(site._spreads[i]);
    return from.keys.map((k) => [k, from.fields.get(k).type]);
  });
  // whether a write through a value of a shape adds a key to it
  const addsKeys = (s) => writes.some((w) => !w.deletes && shapeOf(typeOf(w.member.object)) === s && !s.fields.has(keyOf(w.member)));

  // one round: field types from what is given, demotions from writes; whether anything changed
  function round() {
    let changed = false;
    // (a value of no known type that can only be some records is written into those alone)
    const records = possibleOf(typer), mayHold = (o, s) => o.type !== 'Identifier' || !records(o)?.size || records(o).has(s.type);
    // (a literal's spread no longer the record it was made from: its keys are not known)
    for (const s of shapes) for (const site of s.sites) if (site._spreads?.some((t, i) => t && typeOf(site.properties[i].argument) !== t)) changed = demote(s, 'a spread whose record is not known', site) || changed;
    for (const w of writes) {
      const s = shapeOf(typeOf(w.member.object));
      if (!s || s.demoted) continue;
      const k = keyOf(w.member);
      if (w.deletes) changed = demote(s, 'a delete of its key', w.member) || changed;
      else if (k === null && w.clears) changed = clearShape(s) || changed;
      else if (k === null) changed = demote(s, 'a write with a computed key', w.member) || changed;
    }
    for (const s of shapes) {
      if (s.demoted) continue;
      const given = givens(s);
      for (const w of writes) {
        const f = w.deletes ? null : shapeOf(typeOf(w.member.object))?.fields.get(keyOf(w.member));
        if (f && given.has(f.key) && s.fields.get(f.key) === f) given.get(f.key).push(w.value(typeOf, f.type, typer.meet));
        // (a typed value written through a value of no known type may be written into this record: a value from dynamic
        // code is checked as it is taken in)
        else if (!w.deletes && typeOf(w.member.object) === 'V' && given.has(keyOf(w.member)) && mayHold(w.member.object, s)) {
          const t = w.value(typeOf, s.fields.get(keyOf(w.member)).type, typer.meet);
          if (t !== 'V' && t !== '?') given.get(keyOf(w.member)).push(t);
          s.fields.get(keyOf(w.member)).dynamic = true;
        }
      }
      for (const [k, f] of s.fields) {
        if (!given.has(k)) continue;
        const t = asField(given.get(k).reduce(typer.meet, '?'), typer);
        if (t !== f.type) { f.type = t; changed = true; }
      }
    }
    return changed;
  }

  // after the fixed point: unknown fields are V; each demoted shape and each value holding more than one shape is noted
  // on its module (mod.shapeNotes: { node, reason })
  function finish() {
    for (const s of shapes) for (const f of s.fields.values()) if (f.type === '?' || f.type === 'null') f.type = 'V';
    for (const s of shapes) if (s.demoted) for (const site of s.sites) note(s.mod, site, `object literal demoted to V: ${s.demoted.reason}`);
    for (const s of shapes) if (s.demoted && s.classNode) note(s.mod, s.classNode, `class instances demoted to V: ${s.demoted.reason}`);
    lateFields(writes, shapeOf, typeOf);
    for (const w of writes) {
      const s = shapeOf(typeOf(w.member.object)), k = keyOf(w.member);
      if (s && !w.deletes && k !== null && !s.fields.has(k)) note(w.mod, w.member, `a key added to a record: ${k}`);
    }
    for (const m of mods) for (const b of m.candidates ?? []) {
      const given = [b.init, ...(b.assigns ?? []).map((a) => a.right)].filter(Boolean).map(typeOf);
      if (b.type === 'V' && given.some(shapeOf)) note(m, b.node, 'a value holding more than one shape, or a shape and another value');
    }
  }
  const note = (mod, node, reason) => (mod.shapeNotes ??= []).push({ node, reason });
  return { round, finish, addsKeys };
}
