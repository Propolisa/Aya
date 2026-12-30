// module-params: a parameter of a module's function only ever called by its name, in any module, takes the record every
// call gives it, in place, as local-params.mjs does for a local function: `prepareCloth(Cloth cloth, ...)` with no
// overload and no guard. A defaulted one too where every call gives it, its default then never applied. Gives up (V) on
// a function taken as a value, kept under a key, passed on by an export from or a star, of a module imported whole or
// exported by the entry; on a parameter written or a pattern; and where callers disagree or give anything but a record.
import { walk } from '../ast.mjs';

// each function's parameters such a function may type, with the calls giving them
export function moduleParams(mods, resolve, entry) {
  const calls = new Map(), open = new Set(), parent = new Map();
  for (const m of mods) if (m.an) {
    walk(m.ast.program, (n, p) => { parent.set(n, p); });
    for (const e of m.exports.values()) if (e.from) open.add(`${e.from}#${e.name}`);
    for (const from of m.stars) open.add(`${from}#*`);
    for (const sc of m.an.scopes) for (const b of sc.bindings.values()) if (b.kind === 'import') {
      if (b.importOf?.name === '*') open.add(`${b.importOf.from}#*`);
      const to = resolve(b);
      if (to) calls.set(to, [...(calls.get(to) ?? []), ...b.refs]);
    }
    // (an import exported again is its function's value)
    for (const e of m.exports.values()) if (e.local && m.an.root.bindings.get(e.local)?.kind === 'import') { const to = resolve(m.an.root.bindings.get(e.local)); if (to) open.add(to); }
  }
  const out = [];
  for (const m of mods) if (m.an) {
    for (const b of m.an.root.bindings.values()) {
      const f = b.fn;
      if (!f?.direct || f.rest || open.has(b) || open.has(`${m.file}#${b.name}`) || open.has(`${m.file}#*`) || (m.file === entry && [...m.exports.values()].some((e) => e.local === b.name))) continue;
      const refs = [...b.refs, ...(calls.get(b) ?? [])];
      const sites = refs.map((r) => parent.get(r));
      if (!refs.length || sites.some((c, k) => c?.type !== 'CallExpression' || c.callee !== refs[k] || c.arguments.some((a) => a.type === 'SpreadElement'))) continue;
      f.node.params.forEach((p, i) => {
        const name = p.type === 'Identifier' ? p : p.type === 'AssignmentPattern' && p.left.type === 'Identifier' && sites.every((c) => c.arguments[i]) ? p.left : null;
        if (!name || name._b.writes.length || f.paramTypes[i] !== 'V') return;
        name._b.type = '?';
        out.push({ f, i, b: name._b, args: sites.map((c) => c.arguments[i] ?? null) });
      });
    }
  }
  return out;
}

// each parameter's record, where every call gives one and the same; whether any changed
export function typeModuleParams(params, typer) {
  let changed = false;
  for (const x of params) {
    const t = x.args.reduce((acc, a) => (acc === 'V' ? 'V' : !a ? 'V' : (() => { const u = typer.typeOf(a); return u === '?' ? acc : acc === '?' ? u : acc === u ? acc : 'V'; })()), '?');
    const kept = t === '?' || (typer.shapeOf(t) && !typer.shapeOf(t).demoted) ? t : 'V';
    if (kept !== x.b.type) { x.b.type = kept; changed = true; }
  }
  return changed;
}

// the types, as the functions' own parameter types, once settled
export function fixModuleParams(params) {
  for (const x of params) {
    if (x.b.type === '?') x.b.type = 'V';
    x.f.paramTypes[x.i] = x.b.type;
  }
}
