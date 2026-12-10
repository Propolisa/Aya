// Fuzz cases for local-escape: literal receivers looped over without being made, and for-of over each kind it iterates

export const items = (xs) => {
  const [a, b, c] = xs, order = [];
  const at = (k) => { order.push(k); return xs[k]; };
  let thrown = '';
  try { [].reduce((s, x) => s + x); } catch (e) { thrown = e.name; }
  return [
    [a, b, c].map((x, i) => x * i), [0, 1, 2, 3].map((e) => xs[e] * 2), [at(2), at(0), at(1)].filter((x) => x > 0), order,
    [a, b].some((x) => x > 0), [a, b, c].every((x, i) => x > -9 + i), [c, b, a].find((x) => x < 0), [a, c].findIndex((x) => x > 0),
    [a, b, c].reduce((s, x, i) => s + x * i, 1), [a, b, c].reduce((s, x) => s + x), [].reduce((s, x) => s + x, 7), thrown,
    [a, [b, c]].flatMap((x) => x), [].map((x) => x),
  ];
};

export const counted = (xs) => {
  let sum = 0;
  [xs[0], xs[1]].forEach((x) => { sum += x; });
  return [Array.from({ length: xs.length }, (_, i) => i * xs[i]), Array.from({ length: -2 }, () => 1), Array.from({ length: 2.7 }, (u, i) => [u, i]), sum];
};

// for-of over an array that grows as it goes, a typed array, a Set, a Map and a string
export const iterated = (xs) => {
  const grown = xs.slice(0, 3), seen = [];
  for (const x of grown) { seen.push(x); if (grown.length < 6) grown.push(x * 2); }
  let typed = 0;
  for (const x of Float64Array.from(xs)) typed += x;
  const keys = [];
  for (const k of new Set(xs.map((x) => x > 0))) keys.push(k);
  for (const [k, v] of new Map([['a', xs[0]], ['b', xs[1]]])) keys.push(k, v);
  for (const ch of 'ay') keys.push(ch);
  return [seen, typed, keys];
};
