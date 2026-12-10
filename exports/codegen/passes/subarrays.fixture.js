// Fuzz cases for subarrays, vector maps and vector items at an index: views read as numbers, written through their
// array, placed past either end, mapped into a vector parameter; vectors mapped and read in a counted loop

const qmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0], a[2] * b[2], a[3] + b[3]];

export const views = (xs) => {
  const a = Float64Array.from(xs), q = a.subarray(1, 5), far = a.subarray(-3, -1), odd = a.subarray(1.7, NaN);
  const before = q[0] * 1;
  a[1] = 5;
  return [before, q[0] * 1, q[3] + 1, q[9] * 1, Math.hypot(...q), Math.max(...far), Math.min(...odd)];
};

export const mapped = (xs) => {
  const a = Float64Array.from(xs), out = [];
  for (let b = 0; b < 3; b++) {
    const q = a.subarray(2 * b, 2 * b + 4), l = Math.hypot(...q) || 1;
    out.push(qmul([1, 0, 0, 0], Array.from(q, (c) => c / l)));
  }
  return out;
};

export const loose = (a) => {
  const q = a.subarray(0, 4);
  return q[0] * 2 + q[1];
};

export const vectors = (xs) => {
  const q = [0, 1, 2, 3].map((e) => (xs[e] ?? 1) * 2), l = Math.hypot(...q) || 1;
  const x0 = xs[0] ?? 1, turned = qmul(q.map((v) => v / l), [1, 2, 3, 4]), out = [], v = [x0, 1, 2].map((x, i) => x * i);
  for (let e = 0; e < 4; e++) out[e] = turned[e];
  let s = 0;
  for (let i = 0; i < 5; i++) s += v[i] * 1;
  return [out, s];
};
