// A typed number as Blender takes one: arithmetic with + - * / % ^ (or **), parentheses, pi, e, tau and a few functions,
// and the variables given (a driver's). Parsed here, never evaluated as code.
const FUNCTIONS = { sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil,
  round: Math.round, min: Math.min, max: Math.max, clamp: (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v)), log: Math.log, exp: Math.exp, radians: (d) => (d * Math.PI) / 180, degrees: (r) => (r * 180) / Math.PI };
const CONSTANTS = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI };

export function evaluate(text, vars = {}) {
  const tokens = String(text).match(/\d*\.?\d+(?:e[+-]?\d+)?|[a-z_]\w*|\*\*|\S/gi) ?? [];
  let i = 0;
  const peek = () => tokens[i], next = () => tokens[i++];
  const expect = (t) => { if (next() !== t) throw new Error(`expected ${t}`); };
  const sum = () => { let v = product(); while (peek() === '+' || peek() === '-') v = next() === '+' ? v + product() : v - product(); return v; };
  const product = () => {
    let v = unary();
    while (['*', '/', '%'].includes(peek())) { const op = next(), r = unary(); v = op === '*' ? v * r : op === '/' ? v / r : v % r; }
    return v;
  };
  const unary = () => (peek() === '-' ? (next(), -unary()) : peek() === '+' ? (next(), unary()) : power());
  const power = () => { const base = atom(); return peek() === '^' || peek() === '**' ? (next(), base ** unary()) : base; };
  const call = (name) => { expect('('); const args = [sum()]; while (peek() === ',') { next(); args.push(sum()); } expect(')'); return FUNCTIONS[name](...args); };
  const atom = () => {
    const t = next();
    if (t === '(') { const v = sum(); expect(')'); return v; }
    if (/^[\d.]/.test(t ?? '')) return +t;
    if (Object.hasOwn(vars, t ?? '')) return +vars[t];
    if (Object.hasOwn(CONSTANTS, t ?? '')) return CONSTANTS[t];
    if (Object.hasOwn(FUNCTIONS, t ?? '')) return call(t);
    throw new Error(t ? `unknown ${t}` : 'incomplete expression');
  };
  const value = sum();
  if (i < tokens.length) throw new Error(`unexpected ${peek()}`);
  if (!Number.isFinite(value)) throw new Error('not a finite number');
  return value;
}
