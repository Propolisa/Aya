// helper-summaries: what each direct function gives back and does with its arguments, to a fixed point across modules.
// fresh: every return is an array literal of one length, without spreads or holes, or a call of a function fresh with
// that length, so the caller holds the only reference to what it gets. keeps: the parameters whose value may outlive
// the call or be seen by other code: stored, returned, captured, given to a method or passed where it may be kept.
// reads: the parameters only read item by item, so a copy given in their place is seen as the value would be: an index
// or the length read and not written or called, a spread into Math or an array literal, or a parameter that only reads.
// A fresh helper's value form takes as numbers (double, N3, N4) the parameters it reads only as numbers, an item of a
// returned literal counting as one, as the caller reads the vector; with a parameter typed so, it is an overload.
// A vector spread into Math is read whole: such a parameter is exact, given only a vector of its kind. A helper that
// answers a vector itself has a value form where its parameters differ, called wherever its exact arguments fit.
// Gives up (not fresh, kept) on what it cannot see: async functions and generators, a function that can end without
// returning, a call of a function value, a parameter that is a pattern, written or captured; and on any other use for
// reads, a comparison above all, as a copy is not the value.
import { parents } from '../ast.mjs';
import { alwaysReturns } from '../types.mjs';
import { usedAsNumber } from '../values.mjs';

// methods that read their receiver without keeping it, when given no callback
const READS = new Set(['slice', 'indexOf', 'lastIndexOf', 'includes', 'join', 'at', 'concat']);
const COMPARES = new Set(['===', '!==', '==', '!=', '<', '>', '<=', '>=', '+', '-', '*', '/', '%', '**', 'instanceof', 'in']);

// what a function returns: its expression body, or each return statement's argument (null where one has none)
function returnsOf(node) {
  if (node.body.type !== 'BlockStatement') return [node.body];
  if (!alwaysReturns(node.body)) return null;
  return node._fn.returns.map((r) => r.argument);
}

// (what an item of a vector can never be: a vector's items are read as numbers)
const NOT_NUMBERS = new Set(['SpreadElement', 'ArrayExpression', 'ObjectExpression', 'ArrowFunctionExpression', 'FunctionExpression', 'ClassExpression', 'NewExpression', 'StringLiteral', 'TemplateLiteral', 'BooleanLiteral', 'NullLiteral']);

// the length of the fresh array a return gives, or 0
export function freshLength(e, fnOf) {
  if (e?.type === 'ArrayExpression') return e.elements.every((x) => x && !NOT_NUMBERS.has(x.type)) ? e.elements.length : 0;
  if (e?.type === 'CallExpression' && e.callee.type === 'Identifier') return fnOf(e.callee._b)?.fresh ?? 0;
  return 0;
}

function freshOf(f, fnOf) {
  const node = f.node, returns = node.async || node.generator ? null : returnsOf(node);
  if (!returns?.length) return 0;
  const lengths = new Set(returns.map((e) => freshLength(e, fnOf)));
  return lengths.size === 1 && !lengths.has(0) ? [...lengths][0] : 0;
}

// whether one reference to a parameter lets its value out of the call
function letsOut(ref, parent, fnOf) {
  const p = parent.get(ref);
  if (p?.type === 'MemberExpression' && p.object === ref) {
    const call = parent.get(p);
    if (call?.type !== 'CallExpression' || call.callee !== p) return false;
    return p.computed || !READS.has(p.property.name) || call.arguments.some((a) => /Function/.test(a.type));
  }
  if (p?.type === 'SpreadElement') return false;
  if (p?.type === 'BinaryExpression' && COMPARES.has(p.operator)) return false;
  if (p?.type === 'UnaryExpression') return false;
  if ((p?.type === 'IfStatement' || p?.type === 'ConditionalExpression' || p?.type === 'WhileStatement') && p.test === ref) return false;
  if (p?.type === 'CallExpression' && p.callee.type === 'Identifier' && p.arguments.every((a) => a.type !== 'SpreadElement')) {
    const g = fnOf(p.callee._b), i = p.arguments.indexOf(ref);
    return !g?.summary || i < 0 || g.summary.keeps.has(i);
  }
  return true;
}

// whether one reference to a parameter only reads its items
function onlyReads(ref, parent, fnOf) {
  const p = parent.get(ref), user = parent.get(p);
  if (p?.type === 'MemberExpression' && p.object === ref) return (p.computed || p.property.name === 'length') && !isWritten(p, user) && !(user?.type === 'CallExpression' && user.callee === p);
  if (p?.type === 'SpreadElement') return user?.type === 'ArrayExpression' || isMathCall(user);
  if (p?.type === 'CallExpression' && p.callee.type === 'Identifier' && p.arguments.every((a) => a.type !== 'SpreadElement')) return Boolean(fnOf(p.callee._b)?.summary?.reads.has(p.arguments.indexOf(ref)));
  return false;
}
const isWritten = (member, user) => (user?.type === 'AssignmentExpression' && user.left === member) || user?.type === 'UpdateExpression' || (user?.type === 'UnaryExpression' && user.operator === 'delete');
const isMathCall = (n) => n?.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.object.name === 'Math' && !n.callee.object._b;

function readsOf(f, parent, fnOf) {
  const reads = new Set();
  f.node.params.forEach((p, i) => {
    const b = p.type === 'Identifier' ? p._b : null;
    if (b && !b.writes.length && !b.captured && b.refs.every((r) => onlyReads(r, parent, fnOf))) reads.add(i);
  });
  return reads;
}

function keepsOf(f, parent, fnOf) {
  const keeps = new Set();
  f.node.params.forEach((p, i) => {
    const b = p.type === 'Identifier' ? p._b : null;
    if (!b || b.writes.length || b.captured || b.refs.some((r) => letsOut(r, parent, fnOf))) keeps.add(i);
  });
  return keeps;
}

// each direct function's summary, f.fresh (a length, or 0), f.summary.keeps and .reads (parameter indices), to a fixed point
export function helperSummaries(mods, fnOf) {
  const fns = mods.flatMap((m) => (m.an ? m.directFns.map((f) => ({ f, parent: m.parent ?? parents(m.ast.program) })) : []));
  for (const { f } of fns) { f.fresh = 0; f.summary = null; }
  for (let changed = true; changed;) {
    changed = false;
    for (const { f, parent } of fns) {
      const fresh = freshOf(f, fnOf), keeps = keepsOf(f, parent, fnOf), reads = readsOf(f, parent, fnOf);
      const same = f.summary && f.fresh === fresh && keeps.size === f.summary.keeps.size && reads.size === f.summary.reads.size;
      if (!same) { f.fresh = fresh; f.summary = { keeps, reads }; changed = true; }
    }
  }
}

// whether a read (a name or an item) is read as a number by the value form: in arithmetic or Math, or as an item of a
// literal the helper returns
function readAsNumber(read, parent, returned) {
  const user = parent.get(read);
  return usedAsNumber(read, user) || (returned.has(user) && user.elements.includes(read));
}

// a name's type in the value form: 'd' when every read is a number, N3 or N4 when every read is a literal item that is
// one or a spread into Math (then exact: the argument must be a vector of that kind, as the spread reads all of it),
// else null
function valueRead(b, parent, returned) {
  if (!b || b.writes.length || b.captured || !b.refs.length) return null;
  if (b.refs.every((r) => readAsNumber(r, parent, returned))) return 'd';
  const items = b.refs.map((r) => itemRead(r, parent, returned)), at = items.filter((k) => k !== 'spread'), top = Math.max(-1, ...at);
  if (!at.every((k) => k >= 0 && Number.isInteger(k)) || top >= 4) return null;
  const kind = top < 3 ? 'N3' : 'N4';
  return items.includes('spread') ? { kind, exact: true } : kind;
}
// the literal index a read takes as a number, 'spread' for a spread into Math, or -1
function itemRead(r, parent, returned) {
  const m = parent.get(r);
  if (m?.type === 'SpreadElement') return isMathCall(parent.get(m)) ? 'spread' : -1;
  return m?.type === 'MemberExpression' && m.object === r && m.computed && m.property.type === 'NumericLiteral' && readAsNumber(m, parent, returned) ? m.property.value : -1;
}

// a parameter's type in the value form, or null where it stays as the helper takes it; an array pattern of up to four
// names read as numbers is a vector
function valueParam(p, parent, returned) {
  if (p.type === 'Identifier') return valueRead(p._b, parent, returned);
  const names = p.type === 'ArrayPattern' && p.elements.length <= 4 && p.elements.every((e) => e?.type === 'Identifier');
  return names && p.elements.every((e) => valueRead(e._b, parent, returned) === 'd') ? (p.elements.length < 4 ? 'N3' : 'N4') : null;
}

// each fresh helper's value form parameters (f.valueParams), where one differs from the helper's own, and those whose
// argument must be a vector of the kind (f.exactParams)
export function valueForms(mods) {
  for (const m of mods) if (m.an) for (const f of m.directFns) {
    const returns = f.fresh ? returnsOf(f.node) : null;
    if (!returns) continue;
    const returned = new Set(returns.filter((e) => e.type === 'ArrayExpression')), parent = m.parent ?? parents(m.ast.program);
    const read = f.node.params.map((p) => valueParam(p, parent, returned));
    const types = read.map((t, i) => t?.kind ?? t ?? f.paramTypes[i]), differs = types.some((t, i) => t !== f.paramTypes[i]);
    f.valueParams = differs ? types : undefined;
    f.exactParams = differs ? read.flatMap((t, i) => (t?.exact ? [i] : [])) : [];
  }
}
