// Fuzz cases for array-items: a local holding typed arrays of one kind, made lazily or pushed, read checked

// (rows made on first read, as a decoded move's samples)
const lazyRows = (valueAt, n, width) => {
  let rows = null;
  return (k) => (rows ??= Array.from({ length: n }, (_, i) => Float64Array.from({ length: width }, (_, c) => valueAt(c, i))))[Math.max(0, Math.min(n - 1, k))];
};

export const rowSums = (xs) => {
  const row = lazyRows((c, i) => (xs[(c + i) % xs.length] ?? 0) * (c + 1), 5, 3);
  let s = 0;
  for (let k = -1; k < 7; k++) s += row(k)[0] + row(k)[2] - row(k).length;
  return s;
};

export const pushedRows = (xs) => {
  const coefs = [];
  for (let c = 0; c < 3; c++) coefs.push(Float64Array.from(xs.slice(c), (v) => v * (c + 1)));
  const at = (c, i) => coefs[c][i] ?? -1;
  return [at(0, 0), at(1, 2), at(2, 9), coefs.length, coefs[2].length];
};

// a local given another value too stays a plain array
export const mixedRows = (xs) => {
  const rows = [];
  rows.push(Float64Array.from(xs));
  rows.push(xs.slice(1));
  return rows[0][0] + rows[1][0];
};

// past its end an item read fails loudly in C#, as reading into undefined throws in JS
export const pastEnd = (xs) => {
  const rows = [Float64Array.from(xs)].map((r) => r.map((v) => v * 2));
  return rows[1][0];
};
