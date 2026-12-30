// Fuzz cases for nullable record fields and locals (types.mjs nullable): a record or null, held as the record

const state = (xs) => ({ phase: xs[0], inertia: null, landing: null });

// a field null until ??= gives it a record: truthiness, == and === null, ??, ?. and the record to dynamic code
export const fields = (xs) => {
  const s = state(xs), out = [!!s.inertia, s.inertia === null, s.inertia == null, s.inertia === undefined, s.inertia?.speed, JSON.stringify(s)];
  for (let i = 0; i < 3; i++) {
    const k = s.inertia ??= { speed: xs[1], offset: [0, 0] };
    k.speed += xs[2];
    k.offset[0] += i;
  }
  if (xs[0] > 0) s.landing = { at: xs[1] };
  const at = (s.landing ?? { at: -1 }).at;
  out.push(!!s.inertia, s.inertia.speed, s.inertia?.offset, s.landing === null, at, JSON.stringify(s), Object.values(s));
  s.inertia = null;
  out.push(s.inertia ?? 'none', s.inertia?.speed);
  return out;
};

// a local of a record or null
export const locals = (xs) => {
  let held = null;
  for (const x of xs) if (x > 0 && !held) held = { first: x };
  return [held ? held.first : null, held === null, held];
};

// a clear by a computed key through a parameter a typed overload takes, of a field dynamic code gives (as a layer's
// extras are given and cleared): the record field holds null after, the number field keeps its type
function clearAll(o, keys) {
  for (const k of keys) o[k] = undefined;
  return o.phase;
}
export const clears = (xs) => {
  const s = { phase: xs[0], inertia: { speed: xs[1] } }, given = xs[2] > 1e9 ? JSON.parse('{}') : s;
  given.inertia = { speed: xs[2] };
  const phase = clearAll(s, ['inertia']);
  return [s.inertia ?? 'none', s.inertia?.speed, phase + 1];
};
