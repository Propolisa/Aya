// subarrays: a local `const q = a.subarray(begin, end)` read only as numbers is a Subarray (support/Typed.cs): the
// typed array and the view's place in it, with no view object. Reads go to the array, so they see it as the view would.
// Its uses: an item read as a number, a spread into Math, or Array.from(q, arrow answering a number) given to a vector
// parameter, built as the vector. Gives up (a view is made) on any other use, a `let`, or a call with other than two
// arguments.
import { useOf } from '../values.mjs';
import { isNumberArrow } from '../types.mjs';

const isGlobal = (n, name) => n.type === 'Identifier' && n.name === name && !n._b;
const isSubarrayCall = (n) => n?.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed && n.callee.property.name === 'subarray' && n.arguments.length === 2 && n.arguments.every((a) => a.type !== 'SpreadElement');

// Array.from(ref, arrow) where the result is given to a vector parameter
export function isVectorFrom(call, ref) {
  const c = call?.callee;
  const from = call?.type === 'CallExpression' && c.type === 'MemberExpression' && !c.computed && isGlobal(c.object, 'Array') && c.property.name === 'from';
  return from && call.arguments.length === 2 && call.arguments[0] === ref && isNumberArrow(call.arguments[1]) && call.arguments[1].params.length <= 1;
}

function readsAsNumbers(ref, parent, paramType) {
  const u = useOf(ref, parent);
  if (u?.index !== undefined || (u?.at && u.number) || u?.spread) return true;
  const call = parent.get(ref), as = call && useOf(call, parent);
  return isVectorFrom(call, ref) && Boolean(as?.arg) && paramType(...as.arg) !== 'V';
}

// marks each such local (b.subarray) and its call (call._subarray)
export function subarrayLocals(mods, paramType) {
  for (const m of mods) if (m.an && m.parent) for (const b of m.candidates) {
    if (b.kind !== 'const' || !isSubarrayCall(b.init) || !b.refs.length) continue;
    if (!b.refs.every((r) => readsAsNumbers(r, m.parent, paramType))) continue;
    b.subarray = true;
    b.init._subarray = true;
  }
}
