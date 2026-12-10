// Fuzz cases for call-site-types: a function its callers give numbers, typed arrays or records has a typed overload

function weigh(a, w) { return a <= 0 ? a : a * w; }
function blend(out, at, x, k) {
  for (let e = 0; e < k.size; e++) out[at + e] = (1 - x) * out[at + e] + x;
  return out;
}
export const typed = (xs) => {
  const out = Float64Array.from(xs), k = { size: Math.min(2, xs.length) };
  return [...blend(out, 0, weigh(xs.length, 0.5), k)];
};
// callers giving untyped values call the untyped function
export const untyped = (xs) => [weigh(xs[0], xs[1]), weigh('2', 3)];

// a write through a parameter that only the overload would type: no overload
function grow(r, n) { r.size = n; return r; }
export const writes = (xs) => [grow({ size: 1 }, xs.length).size, grow({ size: 'one' }, xs.length).size];

// a record parameter's names typed as its fields; a slice of the same field of an unknown value typed as the field
function scaled({ v, n }, w) { for (let i = 0; i < v.length; i++) v[i] *= w; return n * w; }
const made = (xs) => ({ v: Float64Array.from(xs), n: xs.length });
export const picked = (xs, unknown) => {
  const r = made(xs), copy = { v: (unknown ?? r).v.slice(), n: r.n };
  return [scaled(r, 2), ...r.v, ...copy.v];
};

// guarded-entry: a call from dynamic code takes the overload when its values hold the overload's types
export const guarded = (xs, loose) => {
  const r = made(xs), viaValue = [scaled][0], dynamic = loose ? { v: Float64Array.from(xs), n: 'n' } : r;
  return [viaValue(r, 3), viaValue(dynamic, 2), viaValue({ v: [1, 2], n: 1 }, 2), ...r.v];
};

// a literal's method, found by its key at calls: typed from them, taken by a guard; another value runs the untyped body
const stepper = (gain) => ({ step(k, frame) { k.n += frame.dt * gain; k.last = frame.dt; return k.n; } });
export const methods = (xs) => {
  const s = stepper(2), k = { n: 0, last: 0 };
  for (const x of xs) s.step(k, { dt: x });
  const loose = [stepper(3)][0];
  return [k.n, k.last, loose.step({ n: 1 }, { dt: 2 }), loose.step(k, { dt: 1 })];
};

// a direct function a literal holds by key, typed from the calls naming it with all its arguments; others run it untyped
function fill(base, from, scale, out) { for (let c = 0; c < out.length; c++) out[c] = base + from[c] * scale; return out; }
const filler = () => ({ fill, label: 'f' });
export const keyed = (xs) => {
  const f = [filler()][0], out = new Float64Array(3);
  f.fill(1, Float64Array.from(xs), 2, out);
  const other = { fill: (a, b) => a + b };
  return [...out, ...f.fill(0, [1, 2, 3], 1, [0, 0]), other.fill(1, 2)];
};

// a function value typed by the keys its parameter is read by, taken by its guard; any other value runs it untyped
const frameOf = (n) => ({ ...{ reset() { this.weight = 0; } }, x: new Float64Array(n), gain: 2 });
const layer = () => (f) => { for (let i = 0; i < f.x.length; i++) f.x[i] += f.gain * (f.weight ?? 1); return f.x; };
export const byKeys = (xs) => {
  const f = frameOf(xs.length), run = [layer()][0];
  f.x.set(xs); f.weight = 0.5;
  const plain = run({ x: [1, 2], gain: 1 });
  f.reset();
  return [...run(f), ...plain];
};

// a class's method typed from calls on a value of its class: an overload for a typed array, the untyped one by its guard
class Scaler {
  constructor(k) { this.k = k; }
  scale(x, by) { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * by * this.k; return s; }
}
export const method = (xs) => {
  const s = new Scaler(2), typed = Float64Array.from(xs);
  return [s.scale(typed, 3), s.scale(xs, 1), [s][0].scale(typed, 0.5)];
};

// a class's method taking a record by a pattern with a default, an index its callers leave untyped read as a number,
// and a for-of over a typed array
class Chain {
  constructor(n) { this.at = new Float64Array(n); const after = (b) => Array.from({ length: n - b - 1 }, (_, k) => b + k + 1); this.below = [...this.at].map((_, b) => Int32Array.from(after(b))); this.end = new Float64Array(1); }
  move(x, b, { gain, lift = 1 }) {
    const own = b < 0 ? this.end : this.at;
    for (const d of this.below[Math.max(b, 0)]) own[d] += x[d] * gain * lift;
    return own[b + 1] ?? own[0];
  }
}
export const chain = (xs) => {
  const c = new Chain(xs.length), x = Float64Array.from(xs), bones = JSON.parse('[0, 1, "1"]');
  const lifts = [undefined, 3], arg = (k) => ({ gain: k + 1, lift: lifts[k % 2] });
  return [...bones.map((b, k) => c.move(x, b, arg(k))), c.move(x, -1, arg(1)), c.move(xs, 0, arg(2)), ...c.at];
};
export const forOfTyped = (xs) => { const t = Float64Array.from(xs); let s = 0; for (const v of t) { if (v < 0) continue; s += v * 2; } return s; };
