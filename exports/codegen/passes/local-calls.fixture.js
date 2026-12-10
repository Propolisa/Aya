// Fuzz cases for local-calls: local functions only called by name are C# local functions; one used as a value is not

export const called = (xs) => {
  const scale = (v, k) => (k === undefined ? v : v * k);
  const out = [];
  for (let i = 0; i < 3; i++) {
    const at = (j) => xs[(i + j) % xs.length] ?? 0;
    out.push(scale(at(0)), scale(at(1), 2), half(at(2)));
  }
  function half(v) { return depth(v, 3) / 2; }
  function depth(v, n) { return n ? depth(v + 1, n - 1) : v; }
  return out;
};

export const asValue = (xs) => {
  const twice = (v) => v * 2, kept = { twice };
  return [twice(xs[0]), kept.twice(xs[1]), xs.map(twice)];
};
