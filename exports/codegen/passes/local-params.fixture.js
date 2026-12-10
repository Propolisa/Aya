// Fuzz cases for local-params: a local function's parameters take what every call gives them; callers that disagree
// leave one V

export const agreed = (xs) => {
  const table = new Float64Array(8), at = { k: 0 };
  const put = (i, v, into, rec) => { into[i & 7] = v; rec.k += i; return into[i & 7] * 2; };
  let sum = 0;
  for (let i = 0; i < xs.length; i++) sum += put(i, xs[i] ?? 0, table, at);
  function count(n, flag) { return n > 0 && flag ? count(n - 1, flag) + 1 : 0; }
  return [sum, at.k, count(3, true), ...table];
};

export const disagreed = (xs) => {
  const show = (v, n) => `${v}:${n}`;
  return [show(xs[0], 1), show('a', 2), show(null, xs.length)];
};

export const leftOut = (x) => {
  const scale = (v, k) => (k === undefined ? v : v * k);
  return [scale(x), scale(x, 3)];
};
