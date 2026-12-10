// Fuzz cases for narrowing: a test on a literal discriminant narrows a name to the record holding that string, and a
// literal spreading a record in the middle is a record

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
