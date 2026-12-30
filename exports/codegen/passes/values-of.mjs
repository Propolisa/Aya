// values-of: the object literals a value may be, followed through consts, picks, for-of items, record fields, the
// functions that answer them, the parameters they are given to and a const table's entries read by a computed key;
// null where not known. Used where a wrong answer only costs speed: which overloads a call through a key may reach
// (call-site-types.mjs), as its guarded entry still takes any value.
import { walk } from '../ast.mjs';

const SAME = new Set(['filter', 'slice']);
const keyName = (p) => p.key?.name ?? p.key?.value;
const isNothing = (n) => n.type === 'NullLiteral' || (n.type === 'Identifier' && n.name === 'undefined' && !n._b);

export function valuesOf(mods, typer, resolve) {
  const parent = (n) => n._vm?.parent.get(n), callsOf = new Map();
  for (const m of mods) if (m.an) {
    walk(m.ast.program, (n) => { n._vm = m; });
    for (const sc of m.an.scopes) for (const b of sc.bindings.values()) {
      const to = b.kind === 'import' ? resolve(b) : b;
      if (to) callsOf.set(to, [...(callsOf.get(to) ?? []), ...b.refs]);
    }
  }
  const union = (sets) => (sets.length && sets.every(Boolean) ? new Set(sets.flatMap((s) => [...s])) : null);
  const fnOf = (b) => (b?.kind === 'function' ? b.node : /Function/.test(b?.init?.type) ? b.init : null);
  const returnsOf = (fn) => {
    if (fn.body.type !== 'BlockStatement') return [fn.body];
    const out = [];
    walk(fn.body, (x) => { if (/Function/.test(x.type)) return false; if (x.type === 'ReturnStatement') out.push(x.argument); });
    return out;
  };
  const target = (b) => (b?.kind === 'import' ? resolve(b) : b);
  // (what each direct call of the function that has this parameter gives it)
  const argsOf = (b) => {
    const fn = parent(b.node), at = fn?.params?.indexOf(b.node) ?? -1, d = fn && parent(fn);
    const own = fn?.type === 'FunctionDeclaration' ? fn.id?._b : d?.type === 'VariableDeclarator' ? d.id._b : null;
    const calls = at < 0 || !own ? [] : (callsOf.get(own) ?? []).map((r) => parent(r));
    return calls.length && calls.every((c) => c?.type === 'CallExpression' && c.arguments[at]) ? calls.map((c) => c.arguments[at]) : null;
  };
  // (a for-of's pattern name: the loop and the key it picks)
  const loopPick = (b) => {
    const prop = parent(b.node), pattern = prop && parent(prop), decl = pattern && parent(pattern), list = decl && parent(decl), loop = list && parent(list);
    return prop?.type === 'ObjectProperty' && pattern.type === 'ObjectPattern' && loop?.type === 'ForOfStatement' && loop.left === list ? { over: loop.right, key: keyName(prop) } : null;
  };

  const memo = new Map(), busy = new Set();
  const once = (tag, n, f) => {
    const k = n && `${tag}`;
    if (!n) return null;
    let m = memo.get(n);
    if (!m) memo.set(n, (m = new Map()));
    if (m.has(k)) return m.get(k);
    if (busy.has(n)) return null;
    busy.add(n);
    const out = f();
    busy.delete(n);
    m.set(k, out);
    return out;
  };
  const fieldOf = (literals, key) => (literals ? union([...literals].map((l) => { const p = l.properties.find((q) => q.type !== 'SpreadElement' && !q.computed && keyName(q) === key); return p ? literalsOf(p.value) : null; })) : null);

  // the object literals a value may be
  const literalsOf = (n) => once('l', n, () => {
    if (n.type === 'ObjectExpression') return new Set([n]);
    // (null and undefined hold none)
    if (isNothing(n)) return new Set();
    const s = typer.shapeOf(typer.typeOf(n));
    if (s && !s.demoted && !s.classNode) return new Set(s.sites);
    if (n.type === 'Identifier') {
      const b = target(n._b);
      if (!b || b.writes.length) return null;
      if (b.picked) return fieldOf(literalsOf(b.picked.from), b.picked.key);
      if (b.kind === 'param') { const args = argsOf(b); return args ? union(args.map(literalsOf)) : null; }
      const pick = loopPick(b);
      if (pick) return fieldOf(itemsOf(pick.over), pick.key);
      if (b.of) return itemsOf(b.of);
      return b.init ? literalsOf(b.init) : null;
    }
    if (n.type === 'MemberExpression' && !n.computed) return fieldOf(literalsOf(n.object), n.property.name);
    if (n.type === 'MemberExpression' && n.object.type === 'Identifier') {
      const b = target(n.object._b), table = b && !b.writes.length && b.init?.type === 'ObjectExpression' ? b.init : null;
      return table && table.properties.every((p) => p.type === 'ObjectProperty' && !p.computed) ? union(table.properties.map((p) => literalsOf(p.value))) : null;
    }
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier') { const fn = fnOf(target(n.callee._b)); return fn ? union(returnsOf(fn).map((r) => (r ? literalsOf(r) : new Set()))) : null; }
    return null;
  });
  // the object literals an array's items may be
  const itemsOf = (n) => once('i', n, () => {
    if (n.type === 'ArrayExpression') return n.elements.every((e) => e && e.type !== 'SpreadElement') ? union(n.elements.map(literalsOf)) : null;
    if (n.type === 'Identifier') {
      const b = target(n._b);
      if (!b || b.writes.length) return null;
      if (b.kind === 'param') { const args = argsOf(b); return args ? union(args.map((a) => itemsOf(a))) : null; }
      if (b.picked) return null;
      if (b.init?.type !== 'ArrayExpression' || b.init.elements.length) return b.init ? itemsOf(b.init) : null;
      return union(pushedInto(b));
    }
    if (n.type === 'MemberExpression' && !n.computed) { const ls = literalsOf(n.object); return ls ? union([...ls].map((l) => { const p = l.properties.find((q) => q.type !== 'SpreadElement' && !q.computed && keyName(q) === n.property.name); return p ? itemsOf(p.value) : null; })) : null; }
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed && SAME.has(n.callee.property.name)) return itemsOf(n.callee.object);
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier') { const fn = fnOf(target(n.callee._b)); return fn ? union(returnsOf(fn).map((r) => (r ? itemsOf(r) : new Set()))) : null; }
    return null;
  });
  // (what is pushed into a local array, there and in the functions it is given to)
  const pushedInto = (b, seen = new Set()) => {
    if (seen.has(b)) return [];
    seen.add(b);
    return b.refs.flatMap((r) => {
      const p = parent(r), q = p && parent(p);
      if (p?.type === 'MemberExpression' && p.object === r && !p.computed && p.property.name === 'push' && q?.type === 'CallExpression') return q.arguments.map(literalsOf);
      if (p?.type === 'CallExpression' && p.callee !== r && p.callee.type === 'Identifier') { const fn = fnOf(target(p.callee._b)), q2 = fn?.params[p.arguments.indexOf(r)]; return q2?._b ? pushedInto(q2._b, seen) : []; }
      return [];
    });
  };
  return { literalsOf, itemsOf };
}
