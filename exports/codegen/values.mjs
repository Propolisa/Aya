// Fixed-length number arrays (3 or 4 long: vectors, quaternions) as C# value types N3 and N4. A binding may hold one
// only when every use reads it (an element, .slice(1), or an argument to a parameter of the same type); anywhere else
// the value is copied into a fresh JS array, as the literal it came from would have been. An element at an index that
// is not a literal is read as a number (NaN past the end reads as undefined would), or within a counted loop's bound.
import { parents, walk } from './ast.mjs';

export const N_KINDS = new Set(['N3', 'N4']);
export const sizeOf = (t) => (t === 'N3' ? 3 : t === 'N4' ? 4 : 0);
const kindOf = (size) => (size === 3 ? 'N3' : size === 4 ? 'N4' : 'V');
export { parents };

// array methods that read their receiver without keeping it: a value may be copied into a JS array for them
const READS = new Set(['map', 'reduce', 'some', 'every', 'join', 'includes', 'indexOf', 'forEach']);
const ARITH = new Set(['+', '-', '*', '/', '%', '**']);
const RELATIONS = new Set(['<', '>', '<=', '>=']);

const isMath = (n) => n?.type === 'Identifier' && n.name === 'Math' && !n._b;
const isLiteralOne = (args) => args.length === 1 && args[0].type === 'NumericLiteral' && args[0].value === 1;
const callsMember = (call, member) => call?.type === 'CallExpression' && call.callee === member;

// whether the value of `read` (an element read) is used as a number: in arithmetic, compared with a number, or given to
// Math; there a missing element or a string reads the same
export function usedAsNumber(read, user) {
  if (user?.type === 'BinaryExpression') return ARITH.has(user.operator) || (RELATIONS.has(user.operator) && [user.left, user.right].some((x) => x.type === 'NumericLiteral'));
  if (user?.type === 'UnaryExpression') return user.operator === '-' || user.operator === '+';
  return user?.type === 'CallExpression' && user.callee !== read && user.callee.type === 'MemberExpression' && isMath(user.callee.object);
}

// the bound K of a counted loop's index, for (let e = 0; e < K; e++) with e written nowhere else, read in its body; or 0
function boundOf(index, parent) {
  const b = index.type === 'Identifier' ? index._b : null;
  const loop = b?.kind === 'let' && b.init?.type === 'NumericLiteral' && b.init.value === 0 ? parent.get(parent.get(parent.get(b.node))) : null;
  if (loop?.type !== 'ForStatement' || loop.init !== parent.get(parent.get(b.node))) return 0;
  const { test, update, body } = loop;
  const counted = test?.type === 'BinaryExpression' && test.operator === '<' && test.left._b === b && test.right.type === 'NumericLiteral';
  const stepped = update?.type === 'UpdateExpression' && update.operator === '++' && update.argument._b === b && b.writes.length === 1;
  return counted && stepped && index.start >= body.start && index.end <= body.end ? test.right.value : 0;
}

// (numbers: the value's elements are numbers already, an item of an array of vectors held as values, so any read is one)
function useAsReceiver(member, user, numbers, parent) {
  const k = member.property;
  if (member.computed && k.type === 'NumericLiteral' && Number.isInteger(k.value) && k.value >= 0 && (numbers ? !isWrite(member, user) : usedAsNumber(member, user))) return { index: k.value };
  if (member.computed && k.type !== 'NumericLiteral' && !isWrite(member, user) && !callsMember(user, member)) {
    const within = boundOf(k, parent), number = usedAsNumber(member, user);
    if (number || (numbers && within)) return { at: true, within, number };
  }
  if (!member.computed && k.name === 'slice' && callsMember(user, member) && isLiteralOne(user.arguments)) return { slice: 1 };
  if (!member.computed && READS.has(k.name) && callsMember(user, member)) return { box: true };
  return null;
}

const isWrite = (member, user) => (user?.type === 'AssignmentExpression' && user.left === member) || user?.type === 'UpdateExpression' || (user?.type === 'UnaryExpression' && user.operator === 'delete');

const isMathSpread = (spread, call) => call?.type === 'CallExpression' && call.callee.type === 'MemberExpression' && isMath(call.callee.object) && call.arguments.length === 1 && call.arguments[0] === spread;

// (with where the call is an argument in turn, as a helper's value form takes its parameters where it is read so)
function useAsArgument(ref, call, parent) {
  if (call?.type !== 'CallExpression' || call.callee.type !== 'Identifier' || !call.callee._b || call.arguments.some((a) => a.type === 'SpreadElement')) return null;
  const i = call.arguments.indexOf(ref);
  return i >= 0 ? { arg: [call.callee, i, useAsArgument(call, parent.get(call), parent)?.arg] } : null;
}

// how a reference is used: { index }, { slice }, { box }, { spread }, { arg: [callee, i] }, or null where the value
// would escape
export function useOf(ref, parent, numbers = false) {
  const p = parent.get(ref), g = parent.get(p);
  if (p?.type === 'MemberExpression' && p.object === ref) return useAsReceiver(p, g, numbers, parent);
  if (p?.type === 'SpreadElement' && (isMathSpread(p, g) || g?.type === 'ArrayExpression')) return { spread: true };
  if (p?.type === 'CallExpression') return useAsArgument(ref, p, parent);
  return null;
}

// whether one use fits type t, given each callee parameter's type
// (a spread or a method sees every element, so only a value of known length, a local, may be copied out for one)
function fitsUse(u, t, paramType, local) {
  if (!u) return false;
  if (u.index !== undefined) return u.index < sizeOf(t);
  // (a local's vector has exactly its kind's length, so a number read past it is undefined in JS too)
  if (u.at) return (u.within > 0 && u.within <= sizeOf(t)) || (local && u.number);
  if (u.slice) return t === 'N4';
  if (u.box || u.spread) return local;
  return paramType(...u.arg) === t;
}
export const fits = (uses, t, paramType, local) => uses.every((u) => fitsUse(u, t, paramType, local));

const writesProperty = (n) => (n.type === 'AssignmentExpression' && n.left.type !== 'Identifier') || (n.type === 'UpdateExpression' && n.argument.type !== 'Identifier') || (n.type === 'UnaryExpression' && n.operator === 'delete');

// whether a function writes no object's properties, so reading a parameter's elements on entry reads what it would have
function writesNothing(fn) {
  let pure = true;
  walk(fn.body, (n) => {
    if (writesProperty(n)) pure = false;
    return pure;
  });
  return pure;
}

// the smallest vector kind a parameter's uses need: N3 or N4, or '?' when it is only passed on
function kindNeeded(uses) {
  const top = Math.max(-1, ...uses.map((u) => u.index ?? (u.slice ? 3 : -1)));
  return top >= 0 ? kindOf(Math.max(3, top + 1)) : '?';
}

// a direct function's parameters that every use reads, each with the kind it needs
function vectorParams(f, parent) {
  const found = [];
  f.node.params.forEach((p, i) => {
    if (p.type !== 'Identifier' || p._b.writes.length) return;
    const uses = p._b.refs.map((r) => useOf(r, parent));
    if (!uses.length || uses.some((u) => !u)) return;
    found.push({ f, i, b: p._b, uses, t: kindNeeded(uses) });
  });
  return found;
}

// Parameter types of direct functions, to a fixpoint across modules: a parameter is N3 or N4 when its function writes
// no properties and every use of it reads it. An argument to a call read as a vector takes the parameter of the
// helper's value form (helper-summaries), once value forms are known
export function typeParams(mods, fnOf) {
  const params = [];
  for (const m of mods) {
    if (!m.an) continue;
    const parent = parents(m.ast.program);
    m.parent = parent;
    for (const b of m.candidates) { b.uses = b.refs.map((r) => useOf(r, parent)); b.numberUses = b.refs.map((r) => useOf(r, parent, true)); }
    for (const f of m.directFns) {
      f.paramTypes = f.node.params.map(() => 'V');
      if (writesNothing(f.node)) params.push(...vectorParams(f, parent));
    }
  }
  const paramType = (callee, i, outer) => {
    const f = fnOf(callee._b), read = N_KINDS.has(f?.ret) ? f.ret : outer && paramType(...outer);
    return (N_KINDS.has(read) && f.fresh === sizeOf(read) && f.valueParams?.[i]) || (f?.paramTypes?.[i] ?? 'V');
  };
  // (a parameter only passed on takes the kind of the parameter it is passed to)
  const passedOnKind = (x) => x.uses.map((u) => u.arg && paramType(...u.arg)).find((k) => N_KINDS.has(k)) ?? 'V';
  for (const x of params) x.f.paramTypes[x.i] = x.t;
  for (let changed = true; changed;) {
    changed = false;
    for (const x of params) {
      let t = x.f.paramTypes[x.i];
      if (t === '?') t = passedOnKind(x);
      if (t !== 'V' && !fits(x.uses, t, paramType)) t = 'V';
      if (t !== x.f.paramTypes[x.i]) { x.f.paramTypes[x.i] = t; changed = true; }
    }
  }
  for (const x of params) x.b.type = x.f.paramTypes[x.i];
  return paramType;
}
