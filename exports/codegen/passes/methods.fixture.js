// Fuzz cases for methods: a class's methods as instance methods, overridden, called through super, from dynamic code,
// one whose name is given to an object elsewhere, and a record of either class taken from a record by a pattern

class Shape {
  constructor(size) { this.size = size; this.scaled = 0; }
  area() { return this.size * this.size; }
  grow(by = 1, { twice } = {}) { this.size += twice ? 2 * by : by; return this; }
  describe(prefix) { return `${prefix}:${this.area()}`; }
  reset() { this.scaled = 0; }
}
class Circle extends Shape {
  constructor(size) { super(size); this.round = true; }
  area() { return Math.PI * super.area(); }
  scale(k) { this.scaled += k; return [1, 2, 3].map((i) => this.area() * k * i); }
}
const loose = JSON.parse('{}');
loose.reset = () => 'given';

export const methods = (xs) => {
  const s = new Shape(xs[0]), c = new Circle(xs[1]);
  const shapes = [s, c];
  const areas = shapes.map((x) => x.area());
  c.grow(xs[2], { twice: xs[2] > 0 }).grow();
  s.reset();
  const dynamic = shapes.map((x) => x.describe('a'));
  const through = Shape.prototype.area.call(c);
  return [areas, c.area(), c.scale(xs[0]), dynamic, through, s.describe('b'), loose.reset(), c.scaled, Object.keys(c)];
};

export const picked = (xs) => {
  const made = { shape: xs[0] > 0 ? new Shape(xs[1]) : new Circle(xs[1]), n: xs[2] }, { shape, n } = made;
  return [shape.area(), n, shape.grow(1).size, shape === made.shape];
};
