// Fuzz cases for shapes-seed, shapes-flow and shapes-emit: literals made as records, their fields read and written,
// copies, added keys, and records seen by dynamic code

const SETTINGS = { speed: 2, most: 0.5, name: 'walk' };
const pointOf = (x, y) => ({ x, y, on: x > y });
const made = (xs) => ({ at: [xs[0], xs[1], xs[2]], weight: xs[0] * 2, kind: xs[1] > 0 ? 'up' : 'down' });

export const fields = (xs) => {
  const p = pointOf(xs[0], xs[1]), q = { ...p, y: xs[2] };
  p.x += xs[2]; p.y *= 2; p.x++; --q.y;
  const r = made(xs);
  r.weight = r.weight / SETTINGS.speed + SETTINGS.most;
  return [p.x, p.y, p.on, q.x, q.y, q.on, r.at, r.weight, r.kind, SETTINGS.name];
};

// a key added later stays a property of its own, after the fields
export const added = (xs) => {
  const s = { phase: xs[0], rate: 1 };
  s.later = xs[1];
  Object.assign(s, { 2: 'two' });
  s.phase += s.later;
  return [Object.keys(s), JSON.stringify(s), { ...s }, Object.assign({}, s), Object.entries(s), 'later' in s, s.phase];
};

// a literal written with a computed key or deleted from is a plain object
export const demoted = (xs) => {
  const a = { k: xs[0], j: xs[1] }, b = { k: xs[2], j: 0 };
  a[xs[0] > 0 ? 'k' : 'j'] = 7;
  delete b.k;
  return [a, b, Object.keys(b)];
};

// a local holding two shapes is V; a known local function gives its shape
export const mixed = (xs) => {
  const fresh = () => ({ a: xs[0], b: [xs[1]] });
  let v = { a: 1, c: 2 };
  if (xs[0] > 0) v = { b: 3 };
  const f = fresh();
  f.a -= 1;
  f.b.push(xs[2]);
  return [v, f, f.a, f.b.length];
};

// records seen by dynamic code: frozen, spread, stringified, iterated
export const dynamic = (xs) => {
  const r = Object.freeze({ u: xs[0], w: xs[1] }), list = [{ u: 1, w: 2 }, r];
  let sum = 0;
  for (const k in r) sum += r[k];
  const read = (o) => o.u + o.w;
  return [sum, read(r), list.map(read), JSON.parse(JSON.stringify(list)), Object.isFrozen(r), Object.values(r)];
};

// a class's instance is a record, its subclass's one that extends it; methods give their shapes
class Mover {
  constructor(speed) { Object.assign(this, { speed, at: [0, 0], moving: false }); this.steps = 0; }
  step(dt) { this.at[0] += this.speed * dt; this.steps++; this.moving = true; return { at: this.at, steps: this.steps }; }
}
class Runner extends Mover {
  constructor(speed, burst) { super(speed); this.burst = burst; }
  sprint(dt) { this.speed += this.burst; return this.step(dt).at[0]; }
}
export const classes = (xs) => {
  const m = new Mover(xs[0]), r = new Runner(xs[1], xs[2]);
  const at = m.step(0.5).at[0];
  r.extra = 1;
  return [at, r.sprint(0.25), r.step(1).steps, Object.keys(r), JSON.stringify(m), { ...r }, r instanceof Mover, m.moving];
};

// a constructor reading keys it already gave; fields of typed arrays, read by index and changed by dynamic code
class Posed {
  constructor(n, rest) {
    const views = (array, size) => Array.from({ length: n }, (_, b) => array.subarray(size * b, size * (b + 1)));
    this.at = new Float64Array(3 * n); this.joint = views(this.at, 3); this.offsets = rest.map((o) => Float64Array.from(o));
    this.lean = this.joint.length;
  }
  move(b, dy) { this.joint[b][1] += dy * this.lean + this.offsets[b][1]; return this.joint[b][1]; }
}
export const typedItems = (xs) => {
  const p = new Posed(3, [[xs[0], xs[1], 0], [0, xs[2], 1], [1, 1, 1]]);
  const moved = [p.move(0, xs[0]), p.move(2, xs[1])];
  const plain = (o) => o;
  plain(p).joint[1] = new Float64Array([4, 5, 6]);
  return [moved, p.move(1, xs[2]), [...p.at], Array.isArray(p.joint)];
};

// Object.assign of a literal into a record: its keys written in turn, each value read before any write it could see
export const assignedFields = (xs) => {
  const frame = { x: xs[0], y: 1 }, readX = () => frame.x;
  Object.assign(frame, { x: xs[1], late: readX(), y: xs[2] });
  Object.assign(frame, { weight: 1, state: null });
  const before = Object.keys(frame).join();
  Object.assign(frame, { x: 'text' });
  return [frame.x, frame.late, frame.y + frame.weight, frame.state, before, JSON.stringify(frame)];
};
