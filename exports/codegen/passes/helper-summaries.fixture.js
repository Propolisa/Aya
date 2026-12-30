// Fuzz cases for helper-summaries: helpers fresh with 3 or 4 items, read as vectors by callers and kept by others

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
const sum3 = (a) => a[0] + a[1] + a[2];
const conj = (q) => [q[0], -q[1], -q[2], -q[3]];
const flip = (q, on) => (on ? conj(q) : [q[0], q[1], q[2], q[3]]);
const tail = (xs) => { if (xs.length > 3) return [xs[1], xs[2], xs[3]]; return [xs[0], xs[0], xs[0]]; };
const maybe = (xs) => { if (xs[0] > 0) return [xs[0], 0, 0]; };
const kept = [];

export const read = (xs) => [dot(conj(xs), xs), dot(flip(xs, xs[0] > 0), conj(xs)), sum3(tail(xs)), sum3(tail([xs[0]])), sum3(maybe(xs) ?? [1, 2, 3])];

// a fresh value the caller keeps stays an array; one short of items reads as NaN either way
export const keptToo = (xs) => {
  const q = conj(xs);
  kept.length = 0;
  kept.push(q, flip(xs, false));
  return [q, kept.length, dot(conj([xs[0], xs[1]]), xs)];
};

// a helper answering a vector has a value form too: one spread into Math takes only a vector of its kind, and one
// given to another value form takes that form's type
const spin = (r) => { const a = Math.hypot(...r); return [a, r[0] * a, r[1] * a, r[2] * a]; };
const turned = (q, v) => dot(conj(q), [0, ...v]);
export const vectors = (xs) => {
  const at = [xs[0], xs[1], xs[2]], own = [...at, 1];
  return [spin([xs[0], xs[1], xs[2]]), spin(at), spin(xs), spin([xs[0]]), turned(xs, at), turned([xs[0], xs[1]], xs), own];
};

// a helper answering rows (arrays of numbers) is no vector: its rows stay arrays, read row by row
const rows = (q) => [[q[0], q[1], q[2]], [q[1], q[2], q[3]], [q[2], q[3], q[0]]];
const trace = (m) => m[0][0] + m[1][1] + m[2][2];
export const rowsRead = (xs) => { const q = [xs[0], xs[1], xs[2], xs[3]], m = rows(q); return [trace(m), trace(rows(xs)), m[1][2], rows(q).length]; };
