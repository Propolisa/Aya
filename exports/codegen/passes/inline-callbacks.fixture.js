// Fuzz cases for inline-callbacks: each export takes a number array and returns what the inlined loops make of it

export const mapped = (xs) => [xs.map((x) => x * 2), xs.map((x, i) => x + i), xs.map((x, i, all) => all.length - i + x)];

export const typed = (xs) => {
  const t = Float64Array.from(xs), kept = t.filter((x) => x > 0), doubled = t.map((x) => x * 2);
  return [kept.constructor.name, Array.from(kept), doubled.constructor.name, Array.from(doubled), t.reduce((a, x) => a + x)];
};

export const kept = (xs) => [xs.filter((x) => x > 0), xs.filter((x, i) => i % 2), xs.flatMap((x, i) => (i % 2 ? [x, -x] : x))];

export const found = (xs) => [
  xs.some((x) => x > 0.5), xs.some((x) => x > 9), xs.every((x) => x < 9), xs.every((x) => x < 0),
  xs.find((x) => x < 0), xs.find((x) => x > 9), xs.findIndex((x) => x < 0), xs.findIndex((x) => x > 9),
];

export const reduced = (xs) => {
  let thrown = '';
  try { [].reduce((a, x) => a + x); } catch (e) { thrown = e.name; }
  return [xs.reduce((a, x) => a + x, 10), xs.reduce((a, x) => a + x), xs.reduce((a, x, i) => a + x * i, 0), [].reduce((a, x) => a + x, 5), thrown];
};

// the callback writes what it captures, and the array grows while forEach runs over it
export const visited = (xs) => {
  let sum = 0, count = 0;
  const grown = xs.slice();
  grown.forEach((x) => { sum += x; count++; grown.push(x); });
  return [sum, count, grown.length];
};

export const keyed = (xs) => {
  const m = new Map(xs.map((x, i) => [`k${i}`, x])), s = new Set(xs.map((x) => Math.round(x * 2)));
  const pairs = [], members = [];
  m.forEach((v, k, all) => pairs.push([k, v, all.size]));
  s.forEach((v, k) => members.push(v + k));
  return [pairs, members];
};

// loops inside callbacks, in expression bodies, after earlier declarators, in loop bodies and heads
export const nested = (xs) => {
  const a = xs.length, scaled = xs.map((x) => xs.map((y) => x * y + a).reduce((s, v) => s + v, 0));
  const total = (ys) => ys.filter((y) => y > 0).map((y) => y * a).reduce((s, y) => s + y, 0);
  const rows = [];
  for (let k = 0; k < xs.filter((x) => x > 0).length; k++) rows.push(xs.map((x) => x + k));
  for (let i = 0, ys = xs.map((x) => -x); i < 2; i++) rows.push(ys);
  return [scaled, total(xs), rows];
};

// callbacks the pass leaves as functions: one that reads its own this, and one that is named
export const leftAlone = (xs) => [xs.map(function (x) { return this === undefined ? x : -x; }), xs.map(function twice(x) { return x * 2; })];

// Array.from over an array, a typed array, a Set, a string and an array-like, the callback given (item, index)
export const fromAny = (xs) => [
  Array.from(xs, (x, i) => x * i), Array.from(Float64Array.from(xs), (x) => -x), Array.from(new Set(xs.map((x) => Math.sign(x))), (s, i) => s + i),
  Array.from('aya', (c, i) => c + i), Array.from({ length: 3, 0: xs[0], 2: xs[2] }, (v, i) => (v === undefined ? i : v)),
];
