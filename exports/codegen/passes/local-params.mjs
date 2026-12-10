// local-params: a parameter of a local function only ever called by its name (local-calls.mjs) takes the type every
// call gives it, in place: all its callers are in view, so it needs no overload and no guard (`V sample(double i,
// double j, V t)` in sensedGround). A number, a boolean, a typed array or a record, to a fixed point with the other types
// (types.mjs narrow), so typed parameters type the calls inside, which type their own local callees. Gives up (V) on a
// parameter written, defaulted or a pattern, on a call leaving it out, and where callers disagree; that last is listed.
// The callback of a map made a vector (types.mjs typeOfVectorMap) is called only by it, so its item and index take
// what the map gives: the literal's items or a vector's numbers, and a number.
import { walk } from '../ast.mjs';
import { isNumberArrow } from '../types.mjs';

// each such parameter's binding, with the arguments its calls give it
export function localParams(mod) {
  const params = [];
  for (const sc of mod.an.scopes) for (const b of sc.bindings.values()) {
    if (!b.known?.local) continue;
    const calls = b.refs.map((r) => mod.parent.get(r));
    b.known.node.params.forEach((p, i) => {
      if (p.type !== 'Identifier' || p._b.writes.length) return;
      p._b.args = calls.map((c) => c.arguments[i] ?? null);
      p._b.type = '?';
      params.push(p._b);
    });
  }
  walk(mod.ast.program, (n) => {
    const cb = n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed && n.callee.property.name === 'map' && n.arguments.length === 1 ? n.arguments[0] : null;
    if (!isNumberArrow(cb)) return;
    const r = n.callee.object, items = r.type === 'ArrayExpression' ? r.elements : ['d', 'd', 'd', 'd'];
    cb.params.forEach((p, i) => {
      if (p._b.writes.length) return;
      Object.assign(p._b, { mapOf: n, args: i ? items.map(() => 'd') : items, type: '?' });
      params.push(p._b);
    });
  });
  return params;
}

// the parameters some caller gives a typed value but which stay V, as shape notes
export const disagreed = (params, typeOf) => params.filter((b) => !b.mapOf && b.type === 'V' && b.args.some((a) => a && typeOf(a) !== 'V')).map((b) => ({ node: b.node, reason: "a local function's callers give this parameter values of different types: it stays V" }));
