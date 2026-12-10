// guarded-entry: a function with typed overloads (call-site-types.mjs) takes one from its untyped form too, when the
// values it is given hold that overload's types, checked on one line per overload at its top, as a JIT's type guard
// with its fallback:
// `if (arg.O is AccumulatorV accumulatorV && @out.O is F64 outF64) return over(accumulatorV, k, @base, outF64);`
// Exact for any value: the untyped body runs on anything else. Applies where each parameter the overload types is a
// number, a boolean, a typed array or a record (a record's class holds its fields' types). Gives up (no guard) on a
// typed Map, whose class does not check its values, and on any other type.
import { TYPED_KINDS } from '../types.mjs';
import { csType } from '../emit.mjs';

// the guard line of f's untyped form for one of its overloads, or null: `names` its parameters' C# names, `take` a
// fresh local name, `as` a value of one type as another
export function guardOf(f, { types, ret }, names, shapeOf, take, as) {
  const tests = [], args = [];
  for (const [i, t] of types.entries()) {
    const name = names[i], was = f.paramTypes[i];
    if (t === was) { args.push(name); continue; }
    if (was !== 'V') return null;
    if (t === 'd') { tests.push(`${name}.IsNum`); args.push(`${name}.N`); continue; }
    if (t === 'b') { tests.push(`${name}.IsBool`); args.push(`${name}.N != 0`); continue; }
    const s = shapeOf(t);
    if (!TYPED_KINDS.has(t) && !s) return null;
    const local = take(s ? s.name[0].toLowerCase() + s.name.slice(1) : name.replace(/^@/, '') + t);
    tests.push(`${name}.O is ${csType(t)} ${local}`);
    args.push(local);
  }
  return tests.length ? `if (${tests.join(' && ')}) return ${as({ c: `${f.cs}(${args.join(', ')})`, t: ret }, f.ret ?? 'V')};` : null;
}
