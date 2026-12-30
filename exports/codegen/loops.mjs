// The C# loops inline-callbacks calls run as: one local function per call, over its receiver `r`, calling the callback
// local function `cb` with as many of (item, index, array) as it takes. Each does what the support library's method
// does (support/Builtins.cs, Globals.cs) on an array and a typed array, forEach on a Map and a Set and Array.from on
// anything, so a call plays the same either way. Any other receiver fails loudly. A receiver local-escape found to be
// a literal is never made: its items come as a span on the stack, or Array.from's { length } as the length alone.

// the kinds of receiver a loop runs over: the local it is matched to (one each, as a pattern's local is the
// function's), how it is matched (null: the receiver is the span itself) and how an item is
// read as a value
const ARRAY = { name: 'array', local: 'arr', match: (r, a) => `if (${r}.O is JsArray ${a})`, item: (a, i) => `${a}[${i}]` };
const TYPED = { name: 'typed', local: 'typed', match: (r, a) => `if (${r}.O is JsTypedArray ${a})`, item: (a, i) => `new V(${a}[${i}])` };
const SPAN = { name: 'span', match: null, item: (a, i) => `${a}[${i}]` };

// the callback's arguments: the first `given` of what the method hands it
const argsOf = (given, all) => all.slice(0, given).join(', ');
const indent = (lines, by = '  ') => lines.map((l) => by + l);
const localFn = (signature, body) => [signature, '{', ...indent(body), '}'];

// any other receiver: the TypeError JS throws when it has no such method, else a loud unsupported (a delegate here
// would move the callback's captured variables onto the heap on every call)
const fallback = (method, r) => `throw R.NotLooped(${r}, "${method}");`;

// what each loop's local function answers, as the emitter types it
export const LOOP_TYPES = { forEach: 'V', map: 'V', filter: 'V', flatMap: 'V', some: 'b', every: 'b', find: 'V', findIndex: 'd', reduce: 'V', from: 'V' };

// what a loop runs over: the receiver's C# type, its kinds and what follows them, from the call's literal receiver
function receiverOf(x, r) {
  if (x.literal === 'elements') return { type: 'System.ReadOnlySpan<V>', kinds: [SPAN], otherwise: [] };
  return { type: 'V', kinds: [ARRAY, TYPED], otherwise: [fallback(x.method, r)] };
}

// one loop per kind of receiver over its items, as many as it has when the loop starts. shape({ kind, a, n, i, item,
// call }) gives { before, each, after }: statements before the loop, in it and after it; call(v) calls the callback
function overEachKind(x, r, kinds, shape) {
  return kinds.flatMap((kind) => {
    const block = x.block(), a = kind.match ? x.local(kind.local) : r, n = block('n'), i = block('i'), item = kind.item(a, i);
    const call = (v = item) => `${x.cb}(${argsOf(x.given, [x.as?.(v) ?? v, `new V(${i})`, r])})`;
    const { before = [], each, after } = shape({ kind, a, n, i, item, call });
    const open = kind.match ? [kind.match(r, a), '{'] : ['{'];
    return [...open, `  int ${n} = ${a}.Length;`, ...indent(before), `  for (int ${i} = 0; ${i} < ${n}; ${i}++)`, ...indent(each, '    '), ...indent(after), '}'];
  });
}

// a method's local function: its loops for each kind, then what follows them
function looped(x, answer, shape, extra = () => []) {
  const r = x.local('r'), { type, kinds, otherwise } = receiverOf(x, r);
  const loops = overEachKind(x, r, kinds, shape);
  return localFn(`${answer} ${x.run}(${type} ${r})`, [...loops, ...(x.literal ? [] : extra(r)), ...otherwise]);
}

// forEach also runs over a Map, as (value, key, map), and a Set, as (key, key, set), on a snapshot of their entries
function forEach(x) {
  const entries = (r, type, held, args) => {
    const m = x.local(type === 'JsMap' ? 'map' : 'set'), e = x.block()('entry');
    return [`if (${r}.O is ${type} ${m})`, '{', `  foreach (var ${e} in B.LiveEntries(${held(m)})) ${x.cb}(${argsOf(x.given, args(e).map((a, k) => (k ? a : x.as?.(a) ?? a)))});`, '  return default;', '}'];
  };
  const mapAndSet = (r) => [
    ...entries(r, 'JsMap', (m) => m, (e) => [`${e}.v`, `${e}.k`, r]),
    ...entries(r, 'JsSet', (m) => `${m}.M`, (e) => [`${e}.k`, `${e}.k`, r]),
  ];
  return looped(x, 'V', ({ call }) => ({ each: [`${call()};`], after: ['return default;'] }), mapAndSet);
}

// map keeps a typed array's kind, its items read back as numbers
function map(x) {
  const out = x.local('o');
  return looped(x, 'V', ({ kind, a, n, i, call }) => (kind === TYPED
    ? { before: [`var ${out} = ${a}.Make(${n});`], each: [`${out}[${i}] = R.Num(${call()});`], after: [`return new V(${out});`] }
    : { before: [`var ${out} = new JsArray(${n});`], each: [`${out}.Push(${call()});`], after: [`return new V(${out});`] }));
}

// filter keeps a typed array's kind: the kept items gathered, then copied into one of their number
function filter(x) {
  const out = x.local('o'), v = x.local('v');
  return looped(x, 'V', ({ kind, a, item, call }) => {
    const keep = ['{', `  var ${v} = ${item};`, `  if (R.Truthy(${call(v)})) ${out}.Push(${v});`, '}'];
    if (kind !== TYPED) return { before: [`var ${out} = new JsArray();`], each: keep, after: [`return new V(${out});`] };
    const t = x.local('t'), k = x.local('k');
    return { before: [`var ${out} = new JsArray();`], each: keep, after: [`var ${t} = ${a}.Make(${out}.Length);`, `for (int ${k} = 0; ${k} < ${out}.Length; ${k}++) ${t}[${k}] = ${out}.Items[${k}].N;`, `return new V(${t});`] };
  });
}

function flatMap(x) {
  const out = x.local('o'), v = x.local('v'), inner = x.local('va'), k = x.local('k');
  return looped(x, 'V', ({ call }) => ({
    before: [`var ${out} = new JsArray();`],
    each: ['{', `  var ${v} = ${call()};`, `  if (${v}.O is JsArray ${inner}) for (int ${k} = 0; ${k} < ${inner}.Length; ${k}++) ${out}.Push(${inner}.Items[${k}]);`, `  else ${out}.Push(${v});`, '}'],
    after: [`return new V(${out});`],
  }));
}

// some, every, find and findIndex: the loop stops at the first item that settles it
function untilFound(x, type, found, notFound) {
  const v = x.local('v');
  return looped(x, type, ({ item, i, call }) => ({ each: ['{', `  var ${v} = ${item};`, `  ${found(call(v), v, i)}`, '}'], after: [`return ${notFound};`] }));
}
const some = (x) => untilFound(x, 'bool', (test) => `if (R.Truthy(${test})) return true;`, 'false');
const every = (x) => untilFound(x, 'bool', (test) => `if (!R.Truthy(${test})) return false;`, 'true');
const find = (x) => untilFound(x, 'V', (test, v) => `if (R.Truthy(${test})) return ${v};`, 'default');
const findIndex = (x) => untilFound(x, 'double', (test, v, i) => `if (R.Truthy(${test})) return ${i};`, '-1');

// reduce(cb, start) and reduce(cb): the second starts from the first item, and an empty receiver throws
function reduce(x) {
  const r = x.local('r'), acc = x.local('acc'), started = x.local('started'), { type, kinds, otherwise } = receiverOf(x, r);
  const loops = kinds.flatMap((kind) => {
    const block = x.block(), a = kind.match ? x.local(kind.local) : r, n = block('n'), i = block('i'), item = (k) => kind.item(a, k);
    const call = `${x.cb}(${argsOf(x.given, [acc, item(i), `new V(${i})`, r])})`;
    return [
      ...(kind.match ? [kind.match(r, a), '{'] : ['{']),
      `  int ${n} = ${a}.Length, ${i} = 0;`,
      `  if (!${started})`,
      '  {',
      `    if (${n} == 0) throw new JsThrow(R.MakeError("TypeError", "Reduce of empty array with no initial value"));`,
      `    ${acc} = ${item(0)};`,
      `    ${i} = 1;`,
      '  }',
      `  for (; ${i} < ${n}; ${i}++) ${acc} = ${call};`,
      `  return ${acc};`,
      '}',
    ];
  });
  return localFn(`V ${x.run}(${type} ${r}, V ${acc} = default, bool ${started} = false)`, [...loops, ...otherwise]);
}

// Array.from(source, cb): an iterable through its iteration, as for-of has it, anything else as an array-like; from
// { length: n } only the length is given. An array or a typed array is read by index, as its iterator reads it, into an
// array made at its length.
function from(x) {
  const r = x.local('r'), out = x.local('o'), i = x.local('i'), n = x.local('n'), it = x.local('it'), a = x.local('arr'), t = x.local('typed');
  const call = (v) => `${out}.Push(${x.cb}(${argsOf(x.given, [v, `new V(${i})`])}));`;
  const counted = (length, item) => [`int ${n} = G.Length(R.Num(${length}));`, `${out} = new JsArray(${n});`, `for (; ${i} < ${n}; ${i}++) ${call(item)}`];
  const indexed = (match, local, item) => [`${match} ${local})`, '{', `  ${out} = new JsArray(${local}.Length);`, `  for (; ${i} < ${local}.Length; ${i}++) ${call(item)}`, '}'];
  const body = x.literal === 'length'
    ? counted(r, 'default')
    : [
        ...indexed(`if (${r}.O is JsArray`, a, `${a}[${i}]`),
        ...indexed(`else if (${r}.O is JsTypedArray`, t, `new V(${t}[${i}])`),
        `else if (${r}.O is string or JsMap or JsSet or JsIterator)`,
        '{',
        `  ${out} = new JsArray();`,
        `  foreach (V ${it} in R.ForOf(${r})) { ${call(it)} ${i}++; }`,
        '}',
        'else',
        '{',
        ...indent(counted(`R.Get(${r}, "length")`, `R.Get(${r}, (double)${i})`)),
        '}',
      ];
  return localFn(`V ${x.run}(V ${r})`, [`JsArray ${out};`, `int ${i} = 0;`, ...body, `return new V(${out});`]);
}

// Array.from(subarray, cb) read as a vector of kind N3 or N4: each item's callback in turn, the first ones kept, NaN
// past the last (as the vector reads the array JS makes)
function vector({ run, cb, kind, given }) {
  const size = kind === 'N3' ? 3 : 4, items = Array.from({ length: size }, (_, i) => `o[${i}]`);
  return localFn(`${kind} ${run}(Subarray r)`, [
    `System.Span<double> o = stackalloc double[${items.length}]; o.Fill(double.NaN);`,
    'for (int i = 0; i < r.Length; i++)',
    '{',
    `  double v = ${cb}(${argsOf(given, ['new V(r[i])'])});`,
    '  if (i < o.Length) o[i] = v;',
    '}',
    `return new ${kind}(${items.join(', ')});`,
  ]);
}

export const LOOPS = { forEach, map, filter, flatMap, some, every, find, findIndex, reduce, from, vector };
