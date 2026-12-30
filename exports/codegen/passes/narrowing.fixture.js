// Fuzz cases for narrowing: a test on a literal discriminant narrows a name to the record holding that string, and a
// literal spreading a record in the middle is a record. Data with the same discriminant (a package's) is no record and
// is not narrowed

const cache = new WeakMap();
const framesOf = (xs) => cache.get(xs) ?? cache.set(xs, { values: Float64Array.from(xs), count: xs.length }).get(xs);

function opsOf(xs) {
  const ops = [];
  ops.push({ op: 'begin', at: 0 });
  ops.push({ op: 'take', at: 1, ...framesOf(xs), scale: 2 });
  ops.push({ op: 'end' });
  return ops;
}
function take(op, i) { return op.values[i % op.count] * op.scale; }

export const played = (xs) => {
  let sum = 0, seen = 0;
  for (const op of opsOf(xs)) {
    if (op.op === 'take') sum += take(op, 1);
    seen += op.op === 'begin' && op.at === 0 ? 1 : 0;
    sum += op.op === 'take' ? op.count : 0;
  }
  return [sum, seen];
};

// (objects as a package's data holds them: one is a take, as the records above are)
const DATA = JSON.parse('[{"op":"take","scale":3,"count":2},{"op":"end"}]');
export const scaled = (xs) => DATA.filter((d) => d.op === 'take' && d.scale > 1).map((d) => d.scale * d.count + xs.length);
