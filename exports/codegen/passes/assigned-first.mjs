// assigned-first: a `let x;` that every path assigns before anything reads it is typed by what it is assigned, as a
// local with a value is (types.mjs narrow): no read ever sees its undefined. Followed through blocks and if/else in the
// statements after it; anything else that names it first keeps it a value.
import { walk } from '../ast.mjs';

export function assignedFirst(mod, parentOf) {
  const out = [];
  for (const sc of mod.an.scopes) for (const b of sc.bindings.values()) {
    if (b.kind !== 'let' || b.init || b.destructured || !b.assigns?.length) continue;
    const declarator = parentOf.get(b.node), declaration = parentOf.get(declarator), block = parentOf.get(declaration);
    const list = block?.body ?? block?.consequent;
    if (declarator?.id !== b.node || !Array.isArray(list)) continue;
    const refs = new Set(b.refs), writes = new Set(b.writes);
    try {
      let assigned = false;
      for (const s of list.slice(list.indexOf(declaration) + 1)) assigned = after(s, assigned, refs, writes);
      out.push(b);
    } catch (e) {
      if (e !== READ) throw e;
    }
  }
  return out;
}

const READ = Symbol('read before assigned');
const names = (n, refs) => { let found = false; walk(n, (x) => { if (refs.has(x)) found = true; return !found; }); return found; };
// whether `x` is assigned once statement s has run, `assigned` before it; READ thrown where it may be read unassigned
function after(s, assigned, refs, writes) {
  if (assigned) return true;
  if (s.type === 'BlockStatement') return s.body.reduce((a, c) => after(c, a, refs, writes), assigned);
  if (s.type === 'IfStatement') {
    if (names(s.test, refs)) throw READ;
    const yes = after(s.consequent, false, refs, writes), no = s.alternate ? after(s.alternate, false, refs, writes) : false;
    return yes && no;
  }
  const e = s.type === 'ExpressionStatement' ? s.expression : null;
  if (e?.type === 'AssignmentExpression' && e.operator === '=' && writes.has(e.left)) {
    if (names(e.right, refs)) throw READ;
    return true;
  }
  if (names(s, refs)) throw READ;
  return false;
}
