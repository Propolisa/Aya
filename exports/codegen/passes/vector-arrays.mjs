// vector-arrays: locals that hold an array of vectors, as fk's at and rot do, held as values (support/Vectors.cs). A
// local is one when it is `const a = []`, every write into it is a[i] = a fresh vector (a literal of 3 or 4 items, or a
// call of a helper always fresh with as many: helper-summaries), all of one length, and it is otherwise only read by
// index or for its length, or given to an object literal. Nothing past that needs proving: where the array or an item
// of it reaches dynamic code, its JS array is made once and is the only copy from then on (each place listed by the
// emitter). Gives up on (leaves a JS array) any other use of the local, another write, and vectors of two lengths.
import { freshLength } from './helper-summaries.mjs';

const isIndex = (member, ref) => member?.type === 'MemberExpression' && member.object === ref && member.computed;
const isLength = (member, ref) => member?.type === 'MemberExpression' && member.object === ref && !member.computed && member.property.name === 'length';
const isWritten = (n, parent) => { const p = parent.get(n); return (p?.type === 'AssignmentExpression' && p.left === n) || p?.type === 'UpdateExpression' || (p?.type === 'UnaryExpression' && p.operator === 'delete'); };

// marks each such local's type (b.vectors: 'N3[]' or 'N4[]'); whether any was found
export function vectorLocals(mods, fnOf) {
  let found = false;
  for (const m of mods) if (m.an && m.parent) for (const b of m.candidates) {
    const kind = vectorsOf(b, m.parent, fnOf);
    if (kind) { b.vectors = kind; found = true; }
  }
  return found;
}

// the type of a local filled only with fresh vectors of one length, or null
function vectorsOf(b, parent, fnOf) {
  if (b.kind !== 'const' || b.init?.type !== 'ArrayExpression' || b.init.elements.length) return null;
  const lengths = new Set();
  for (const r of b.refs) {
    const p = parent.get(r), a = parent.get(p);
    if (isIndex(p, r) && a?.type === 'AssignmentExpression' && a.left === p) lengths.add(a.operator === '=' ? freshLength(a.right, fnOf) : 0);
    else if ((isIndex(p, r) || isLength(p, r)) && !isWritten(p, parent)) continue;
    else if (p?.type !== 'ObjectProperty' || p.value !== r) return null;
  }
  const [n] = lengths;
  return lengths.size === 1 && (n === 3 || n === 4) ? `N${n}[]` : null;
}
