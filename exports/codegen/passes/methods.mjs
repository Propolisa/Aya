// methods: which methods of a class record are C# instance methods, called directly where the receiver is a record of
// the class. A method is one when every class of its family that has the name has a plain method of it (not a getter,
// setter, static or computed one; not async, a generator, with a rest parameter or reading `arguments`) and all of them
// take as many parameters. A call is direct only when nothing can put another function under the name: no field of the
// family has it, and no assignment of a member and no Object.assign or Object.defineProperty of a literal anywhere in
// the project gives it to the family or to a prototype. Where one gives it to a value of no known type, which may be a
// record of the family, the call is direct while the record has no own property of the name, else through the value
// model (`pose.Unshadowed("turn") ? pose.Turn(...) : R.Invoke(...)`), and the method is shadowable. Gives up on (keeps a
// function value, listed) each method that fails one of these.
// Each instance method gets: cs, its C# name; arity; ret, its C# return type (the methods' common one, else V);
// virtual or override, by whether a class above or below has the name.
import { walk } from '../ast.mjs';
import { pascal, MEMBERS } from './shapes-seed.mjs';

const isPlainMethod = (m) => m.kind === 'method' && !m.static && !m.computed && !m.async && !m.generator && !m.node?._fn?.usesArguments && m.params.at(-1)?.type !== 'RestElement';
const keyName = (k) => k.name ?? String(k.value);
const isPrototype = (n) => n.type === 'MemberExpression' && !n.computed && n.property.name === 'prototype';

// every key a member assignment, Object.assign or Object.defineProperty of a literal gives, project-wide, each with
// the families its target may be of: a record's own family, or any (null) where the target is another value
function keysGiven(mods, typer) {
  const keys = new Map(), familyOf = (target) => (isPrototype(target) ? 'prototype' : typer.shapeOf(typer.typeOf(target))?.family ?? null);
  const give = (key, target) => keys.set(key, [...(keys.get(key) ?? []), familyOf(target)]);
  const isObjectCall = (n, name) => n.callee.type === 'MemberExpression' && n.callee.object.type === 'Identifier' && n.callee.object.name === 'Object' && !n.callee.object._b && n.callee.property.name === name;
  for (const m of mods) {
    if (!m.an) continue;
    walk(m.ast.program, (n) => {
      if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && !n.left.computed) give(n.left.property.name, n.left.object);
      if (n.type !== 'CallExpression') return;
      if (isObjectCall(n, 'assign')) for (const a of n.arguments.slice(1)) for (const p of a.properties ?? []) if (p.key && !p.computed) give(keyName(p.key), n.arguments[0]);
      if (isObjectCall(n, 'defineProperty') && n.arguments[1]?.type === 'StringLiteral') give(n.arguments[1].value, n.arguments[0]);
    });
  }
  return keys;
}

// the classes of a family that have a member of the name, each with its class node member
function definitions(family, name) {
  return family.flatMap((s) => s.classNode.body.body.filter((x) => (x.type === 'ClassMethod' || x.type === 'ClassProperty') && !x.computed && keyName(x.key) === name).map((member) => ({ s, member })));
}

const ancestors = (s) => { const out = []; for (let p = s.parent; p; p = p.parent) out.push(p); return out; };
const descendants = (s) => s.children.flatMap((c) => [c, ...descendants(c)]);
// the return type the methods of a name share, else V
const sharedRet = (defs, name) => { const rets = new Set(defs.map(({ s }) => s.methods.get(name).ret)); return rets.size === 1 ? [...rets][0] : 'V'; };

// why a method of a family cannot be an instance method, or null
function whyNot(family, name, given, defs) {
  if (given.get(name)?.some((f) => f === 'prototype' || f === family)) return `its name is given to an object elsewhere (${name})`;
  if (family.some((s) => s.fields.has(name))) return `a field of the family has its name (${name})`;
  if (!defs.every(({ member }) => member.type === 'ClassMethod' && isPlainMethod(member))) return 'it is not a plain method in every class that has it';
  if (new Set(defs.map(({ member }) => member.params.length)).size > 1) return 'its classes take different numbers of parameters';
  if (family.some((s) => s.mod.an.root.bindings.has(pascal(name)))) return `a module of the family has a top name ${pascal(name)}`;
  return null;
}

// marks each record method that is an instance method (method.instance), and notes each that is not on its module
export function recordMethods(mods, shapes, typer) {
  const given = keysGiven(mods, typer), families = new Set(shapes.filter((s) => s.classNode && !s.demoted).map((s) => s.family));
  for (const family of families) {
    const names = new Set(family.flatMap((s) => [...s.methods.keys()]));
    for (const name of names) {
      const defs = definitions(family, name), reason = whyNot(family, name, given, defs);
      if (reason) {
        for (const { s, member } of defs) (s.mod.shapeNotes ??= []).push({ node: member, reason: `method stays a function value: ${reason}` });
        continue;
      }
      const ret = sharedRet(defs, name), cs = methodName(family, name);
      for (const { s } of defs) {
        const above = ancestors(s).some((a) => a.methods.has(name)), below = descendants(s).some((d) => d.methods.has(name));
        s.methods.get(name).instance = { cs, arity: defs[0].member.params.length, ret, override: above, virtual: !above && below, shadowable: given.get(name)?.includes(null) ?? false };
      }
    }
  }
}

// a method's C# name: PascalCase, unless a class of the family, a field or the support library's record takes it
function methodName(family, name) {
  const taken = new Set(family.flatMap((s) => [s.name, ...[...s.fields.values()].map((f) => f.cs)]));
  let cs = pascal(name);
  while (taken.has(cs) || MEMBERS.has(cs)) cs += '_';
  return cs;
}
