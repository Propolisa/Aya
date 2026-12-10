// narrowing: TypeScript's narrowing on a literal discriminant. The members of the union are the records whose key k is
// always one string: every literal of the shape gives k that string and no write anywhere names k. Under a test
// `x.k === 'lit'` (an if's test, the left of &&, a conditional's test, or a conjunct of one), a name x of no known type
// is the one member with that string, and its reads are that record's fields: `if (op.op === 'sample') sample(op, ...)`
// is `if (...) { EmitSampleOp emitSampleOp = (EmitSampleOp)op.O; sample(emitSampleOp, ...); }`. The cast fails loudly
// on another object with that k from dynamic code. Gives up on a name written or at a module's top, and on a string two
// shapes share.
import { walk } from '../ast.mjs';

const isMember = (n) => n?.type === 'MemberExpression' && !n.computed;

// each `k=string` a discriminant takes, with the shapes that hold it
function members(mods, shapes) {
  const written = new Set();
  for (const m of mods) if (m.an) walk(m.ast.program, (n) => {
    const target = n.type === 'AssignmentExpression' ? n.left : n.type === 'UpdateExpression' || (n.type === 'UnaryExpression' && n.operator === 'delete') ? n.argument : null;
    if (isMember(target)) written.add(target.property.name);
  });
  const by = new Map();
  for (const s of shapes) if (!s.classNode && !s.demoted) for (const k of s.keys) {
    if (written.has(k)) continue;
    const values = new Set(s.sites.map((site) => site.properties.find((p) => p.type !== 'SpreadElement' && (p.key.name ?? p.key.value) === k)?.value).map((v) => (v?.type === 'StringLiteral' ? v.value : null)));
    const [value] = values;
    if (values.size === 1 && value !== null) by.set(`${k}=${value}`, [...(by.get(`${k}=${value}`) ?? []), s]);
  }
  return by;
}

// the name and shape a test `x.k === 'lit'` narrows, or null
function narrowed(test, by, typer) {
  if (test?.type !== 'BinaryExpression' || test.operator !== '===') return null;
  const [m, lit] = test.right.type === 'StringLiteral' ? [test.left, test.right] : [test.right, test.left];
  if (lit.type !== 'StringLiteral' || !isMember(m) || m.object.type !== 'Identifier') return null;
  const b = m.object._b, shapes = by.get(`${m.property.name}=${lit.value}`);
  if (!b || b.scope.kind === 'module' || b.writes.length || shapes?.length !== 1 || typer.bindingType(b) !== 'V') return null;
  return { b, type: shapes[0].type };
}
// the conjuncts of a test, left to right
const conjuncts = (t) => (t.type === 'LogicalExpression' && t.operator === '&&' ? [...conjuncts(t.left), ...conjuncts(t.right)] : [t]);

// marks each narrowed read (n._narrow, the shape's type) and each if that narrows its consequent (s._narrows); whether
// any read was newly marked
export function narrowings(mods, shapes, typer) {
  const by = members(mods, shapes);
  let marked = false;
  const mark = (node, { b, type }) => walk(node, (n) => {
    if (n.type === 'Identifier' && n._b === b && !n._narrow) { n._narrow = type; marked = true; }
  });
  for (const m of mods) if (m.an) walk(m.ast.program, (n) => {
    const tested = n.type === 'IfStatement' || n.type === 'ConditionalExpression' ? [n.test, n.consequent] : n.type === 'LogicalExpression' && n.operator === '&&' ? [n.left, n.right] : null;
    if (!tested) return;
    const parts = conjuncts(tested[0]);
    parts.forEach((c, i) => {
      const x = narrowed(c, by, typer);
      if (!x) return;
      for (const later of parts.slice(i + 1)) mark(later, x);
      mark(tested[1], x);
      if (n.type === 'IfStatement' && !(n._narrows ??= []).some((y) => y.b === x.b)) n._narrows.push(x);
    });
  });
  return marked;
}
