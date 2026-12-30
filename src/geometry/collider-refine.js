// Refines a Collider on a model's skin, engine-neutral: the sizes and places of its shapes moved together until the surface
// they make lies on the skin (damped least squares, Levenberg-Marquardt), so a sculpt measured from sections, or shapes
// placed by hand, close their last gap. Each shape keeps its kind, name, bone and blend, and sections that meet still meet.
import { compile, distanceOf } from '@propolisa/sdf';
import { distanceIn, listable, listed as told } from './aya/match.js';

// (a field read as data where it can be, for nothing need be compiled as each number is tried)
const fieldOf = (node) => (listable(node) ? distanceIn(told(node)).at : distanceOf(compile(node)));
// the numbers of a shape that may move, as [the list or object holding it, its key]
const listed = (a) => a.map((_, k) => [a, k]);
const moveOf = (n) => n.modifiers.flatMap(({ op, args }) => (op === 'opTranslate' ? listed(args.t) : op === 'opTransform' ? [12, 13, 14].map((k) => [args.transform, k]) : []));
const FREE = {
  sdTaperedBox: ({ args }) => [...listed(args.b1), ...listed(args.b2), ...listed(args.o), [args, 'h'], [args, 'r']],
  sdRoundCone: ({ args }) => [...listed(args.a), ...listed(args.b), [args, 'r1'], [args, 'r2']],
  sdCapsule: ({ args }) => [...listed(args.a), ...listed(args.b), [args, 'r']],
  sdSphere: ({ args }) => [[args, 'r']],
};
// a box that stands on the ground, by numbers that leave its underside where it is: each end's half width and height, how far to the side it lies and how far out it
// reaches; `up`, which way along its third axis is up
const STANDS = ['wide', 'high', 'aside', 'out'].flatMap((k) => [`${k}1`, `${k}2`]);
function standing({ args: { b1, b2, o }, args }, T, up) {
  const by = (get, set) => ({ enumerable: true, get, set: (v) => set(v - get()) }), all = {}, has = { aside1: 0, aside2: 0, out1: 0, out2: 0 }, free = (k, set) => by(() => has[k], (d) => { has[k] += d; set(d); });
  return Object.defineProperties(all, {
    wide1: by(() => b1[0], (d) => { b1[0] += d; }), wide2: by(() => b2[0], (d) => { b2[0] += d; }),
    high1: by(() => b1[1], (d) => { b1[1] += d; o[1] -= up * d; T[14] -= up * d; }), high2: by(() => b2[1], (d) => { b2[1] += d; o[1] += up * d; }),
    aside1: free('aside1', (d) => { o[0] -= d; T[12] -= d; }), aside2: free('aside2', (d) => { o[0] += d; }),
    out1: free('out1', (d) => { args.h += d; T[13] += d; }), out2: free('out2', (d) => { args.h += d; }),
  });
}
const freeOf = (n, { up, held } = {}) => (up ? ((box) => STANDS.filter((k) => !k.endsWith(held)).map((k) => [box, k]))(standing(n, transformOf(n), up)) : [...FREE[n.op](n), ...moveOf(n)]), shapesIn = (node) => (node.children?.length ? node.children.flatMap(shapesIn) : FREE[node.op] ? [node] : []);
// (a size stays above LEAST, and a box's rounding within ROUND of what it was, so no edge of it turns sharp)
const LEAST = 1e-3, ROUND = 0.7;
const bounded = ({ a, k, shape: { args }, first, least = -Infinity, most = Infinity }) => Math.min(most, Math.max(least, a === args && k === 'r' ? Math.min(first / ROUND, Math.max(first * ROUND, a[k])) : a === args || a === args.b1 || a === args.b2 ? Math.max(a[k], LEAST) : a[k]));
// (how far a shape's number may go from where it was, as shares of its radius: a size, or a place)
const within = ({ args }, a, k, { move, size, up }) => { if (up) { const at = a[k], [w, h] = args.b1, far = /wide|high/.test(k) ? size * (at + args.r) : move * (Math.min(w, h) + args.r); return { least: Math.max(at - far, /wide|high/.test(k) ? LEAST : -Infinity), most: at + far }; } const r = ((args.r1 ?? args.r) + (args.r2 ?? args.r)) / 2, far = a === args ? size * a[k] : move * r; return { least: a[k] - far, most: a[k] + far }; };

// how much a number's move from where it was weighs against a point's gap; the step of the derivatives (m); a point's gap
// past which it pulls no harder, so a stray one never bends the rest (m); how much nearer another shape may lie to a point
// for a shape still to form the surface there (m); how far out of the shapes skin may lie and be theirs (m)
const KEEP = 0.25, H = 1e-4, FAR = 0.02, REACH = 0.08, STRAY = 0.05;

// ---- a body's two sides: across the plane x = at, a shape named Left is its Right's reflection, and one without a pair
// lies on the plane
const pairOf = (n, shapes) => (n.name?.startsWith('Left ') ? shapes.find((o) => o.op === n.op && o.name === n.name.replace('Left ', 'Right ')) : null);
const placesOf = (n) => [n.args.a, n.args.b, ...(n.modifiers ?? []).filter((m) => m.op === 'opTranslate').map((m) => m.args.t)].filter(Array.isArray);
function reflectInto(from, to, at) {
  for (const [k, v] of Object.entries(from.args)) if (!Array.isArray(v)) to.args[k] = v;
  const own = placesOf(to); placesOf(from).forEach((p, i) => { own[i][0] = 2 * at - p[0]; own[i][1] = p[1]; own[i][2] = p[2]; });
  if (from.op !== 'sdTaperedBox') return;
  // (a box is its own reflection across its first axis, so its placement takes both)
  const A = transformOf(from), B = transformOf(to), sign = (r) => (r ? 1 : -1);
  for (const k of ['b1', 'b2']) from.args[k].forEach((v, i) => (to.args[k][i] = v)); from.args.o.forEach((v, i) => (to.args.o[i] = sign(i) * v));
  for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) B[4 * c + r] = sign(r) * sign(c) * A[4 * c + r]; B[12 + r] = sign(r) * (A[12 + r] + 2 * at * A[r]); }
}
// (whether a number moves its shape across the plane: a place's x, or a box's along whichever of its axes lies across)
const across = (n, a, k) => (placesOf(n).includes(a) ? k === 0 : a === n.args.o ? Math.abs(transformOf(n)[k ? 2 : 0]) > 0.9 : a === transformOf(n) && Math.abs(a[k - 12]) > 0.9);
const transformOf = (n) => n.modifiers.find((m) => m.op === 'opTransform')?.args.transform;
// (the x a shape stands at)
const xOf = (n) => { const [p] = placesOf(n), T = transformOf(n); return p ? p[0] : -(T[0] * T[12] + T[1] * T[13] + T[2] * T[14]); };
// how much the two sides' gaps may differ before each is fitted on its own, m
const UNEVEN = 0.002;
const medianOf = (xs) => Float64Array.from(xs).sort()[xs.length >> 1] ?? 0;

// ---- the air beside the skin, which the shapes stay out of as much as they reach the skin: a point AIR out along each
// skin point's normal, and how far from any skin it lies (m); skin with less air than BURIED of
// the way anywhere along that (a mouth's insides, a foot in its shoe) is left out, and air
// that is not OPEN (the gap round an ankle in a shoe) may be filled
const AIR = 0.02, BURIED = 0.6, OPEN = 0.9;
function airOf(skin) {
  const cells = new Map(), cell = (p) => p.slice(0, 3).map((v) => Math.floor(v / AIR)), key = (i, j, k) => `${i},${j},${k}`;
  for (const p of skin) { const c = key(...cell(p)); (cells.get(c) ?? cells.set(c, []).get(c)).push(p); }
  const clear = (p) => { const [i, j, k] = cell(p); let least = AIR; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const q of cells.get(key(i + a, j + b, k + c)) ?? []) least = Math.min(least, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); return least; };
  const out = (p, far) => [0, 1, 2].map((e) => p[e] + far * p[3 + e]), buried = (p) => [AIR / 4, AIR / 2, AIR].some((far) => clear(out(p, far)) < BURIED * far);
  return (p) => { if (p.length < 6) return null; const air = out(p, AIR); return Object.assign(air, { clear: clear(air), buried: buried(p) }); };
}

/** settings ({ scene, bones }) refined on points of the skin ([x, y, z, and its normal where known] each), the shapes under the nodes named `regions`
 * (all when none) moved, each point taken by them that lies nearest them of all the scene's branches; its surface `cover`
 * m outside the skin; `far` m the gap past which a point pulls no harder; `keep` how much a move from where a number was
 * weighs against a point's gap; at most `most` points and `rounds` of the
 * solve; `give` a shape's { move, size }, the furthest it may go, shares of its radius, and for a box that stands on the ground `up`, which way along its third axis is up, and which of its ends is `held`, 1 or 2. mirror: the x of the plane its two sides mirror across, null for none; sides that differ are then fitted apart. widens: the names of round cones no thinner at their first end than at their second, whichever skin is hidden */
export function refined(settings, skin, options = {}) {
  const { mirror = null } = options, plain = ({ scene, bones }) => ({ scene, bones }), out = widened(settings, skin, options); if (mirror === null) return plain(out);
  const { shapes, taken, gaps } = out.on, sides = [-1, 1].map((side) => gaps(taken.filter((p) => side * (p[0] - mirror) > 0)));
  return shapes.some((n) => pairOf(n, shapes)) && Math.abs(medianOf(sides[0]) - medianOf(sides[1])) > UNEVEN ? plain(widened(out, skin, { ...options, mirror: null })) : plain(out);
}
// (a cone the skin would have thinner at its first end is solved again as thick at both)
function widened(settings, skin, options) { const out = solve(settings, skin, options), even = shapesIn(out.scene).filter((n) => options.widens?.includes(n.name) && n.args.r1 < n.args.r2).map((n) => n.name); return even.length ? solve(settings, skin, { ...options, even }) : out; }
const asOne = (args) => { const both = { get r() { return args.r1; }, set r(v) { args.r1 = args.r2 = v; } }; both.r = (args.r1 + args.r2) / 2; return both; };
function solve({ scene, bones }, skin, { even = [], regions = null, cover = 0.003, most = 2500, rounds = 30, far = FAR, keep = KEEP, give = null, mirror = null }) {
  const out = structuredClone(scene), under = (n) => (!regions || regions.includes(n.name) ? shapesIn(n) : (n.children ?? []).flatMap(under)), shapes = under(out), moved = new Set(shapes);
  const pairs = mirror === null ? [] : shapes.flatMap((n) => { const o = pairOf(n, shapes); return o ? [[n, o]] : []; }), mirrored = new Set(pairs.map(([, o]) => o)), paired = new Set(pairs.flat()), sync = () => pairs.forEach(([n, o]) => reflectInto(n, o, mirror));
  const free = shapes.filter((n) => !mirrored.has(n)).flatMap((n) => { const one = even.includes(n.name) && asOne(n.args); return freeOf(n, give?.(n)).filter(([a, k]) => !one || a !== n.args || k !== 'r2').filter(([a, k]) => mirror === null || paired.has(n) || !across(n, a, k)).map(([a, k]) => ({ ...(one && a === n.args && k === 'r1' ? { a: one, k: 'r' } : { a, k }), shape: n, first: a[k], ...(give && within(n, a, k, give(n))) })); }), P = free.length;
  // (the scene's branches holding what moves alone are compiled, as each number tried compiles them again)
  const holds = (n) => moved.has(n) || !!n.children?.some(holds), [moving, still] = [true, false].map((m) => ({ ...out, children: out.children.filter((c) => holds(c) === m) }));
  const at = (node, ps) => { sync(); const d = fieldOf(node); return Float64Array.from(ps, (p) => d(p[0], p[1], p[2])); };
  const [mine, others] = [moving, still].map((s) => (s.children.length ? at(s, skin) : null)), taken = skin.filter((_, i) => mine[i] < STRAY && (!others || mine[i] < others[i])), every = Math.max(1, taken.length / most);
  // (the points of both sides on the one that is solved)
  const side = pairs.length ? Math.sign(xOf(pairs[0][0]) - mirror) : 0, fold = (p) => (side && side * (p[0] - mirror) < 0 ? Object.assign([2 * mirror - p[0], p[1], p[2]], { clear: p.clear }) : p), air = airOf(skin);
  // (air well inside the shapes as they start is a hollow, and the skin before it a garment's lining, unless it is known to be bare)
  const start = fieldOf(moving), hollow = (a) => start(a[0], a[1], a[2]) < -AIR / 2;
  const points = Array.from({ length: Math.floor(taken.length / every) }, (_, i) => taken[Math.floor(i * every)]).flatMap((p) => { const a = air(p); return !a || p.bare ? [p] : a.buried || hollow(a) ? [] : a.clear < OPEN * AIR ? [p] : [p, a]; }).map(fold), n = points.length, all = points.map((_, i) => i), on = { shapes, taken, gaps: (ps) => at(moving, ps) };
  if (!P || !n) return { scene: out, bones, on };
  const gaps = (is = all) => at(moving, is.map((i) => points[i])).map((d, k) => { const { clear } = points[is[k]]; return clear === undefined ? d + cover : Math.min(0, d + cover - clear); }), kept = () => free.reduce((s, f) => s + (keep * (f.a[f.k] - f.first)) ** 2, 0);
  const pull = (g) => 1 / Math.max(1, Math.abs(g) / far), cost = (g) => g.reduce((s, v) => s + (Math.abs(v) < far ? v * v : far * (2 * Math.abs(v) - far)), kept());
  let g = gaps(), now = cost(g), damping = 1e-2, slow = 0;
  for (let round = 0; round < rounds; round++) {
    const A = new Float64Array(P * P), B = new Float64Array(P), slopes = [];
    // (each shape's numbers by the points it forms the surface near)
    for (const shape of new Set(free.map((f) => f.shape))) {
      const alone = (ps) => at({ op: 'opUnion', args: {}, material: {}, modifiers: [], children: [shape] }, ps), own = alone(points), near = all.filter((i) => own[i] - g[i] < REACH), there = near.map((i) => points[i]);
      // (how much the surface there moves with the shape's own, then the shape's own with each of its numbers)
      shape.modifiers.push({ op: 'opRound', args: { r: H } }); const swollen = gaps(near), share = near.map((i, k) => (g[i] - swollen[k]) / H); shape.modifiers.pop();
      for (const f of free) if (f.shape === shape) { f.a[f.k] += H; const d = alone(there), slope = new Float64Array(n); f.a[f.k] -= H; near.forEach((i, k) => (slope[i] = (share[k] * (d[k] - own[i])) / H)); slopes.push({ slope, near }); }
    }
    for (let p = 0; p < P; p++) {
      const { slope, near } = slopes[p], f = free[p];
      for (const i of near) { const w = pull(g[i]) * slope[i]; if (!w) continue; B[p] -= w * g[i]; for (let q = p; q < P; q++) A[P * p + q] += w * slopes[q].slope[i]; }
      B[p] -= keep ** 2 * (f.a[f.k] - f.first); A[P * p + p] += keep ** 2;
    }
    // (a number at its bound, pushed on past it, stays there this round)
    free.forEach((f, p) => {
      f.a[f.k] += Math.sign(B[p]) * H; const stays = bounded(f) !== f.a[f.k]; f.a[f.k] -= Math.sign(B[p]) * H;
      if (stays) { for (let q = 0; q < P; q++) A[P * Math.min(p, q) + Math.max(p, q)] = 0; A[P * p + p] = 1; B[p] = 0; }
    });
    let gained = 0;
    for (let trial = 0; trial < 8 && !gained; trial++) {
      const step = solved(A, B, P, damping), was = free.map((f) => f.a[f.k]);
      free.forEach((f, p) => { f.a[f.k] += step[p]; f.a[f.k] = bounded(f); });
      const next = gaps(), then = cost(next);
      if (then < now) { gained = now - then; damping = Math.max(damping / 5, 1e-7); [g, now] = [next, then]; } else { free.forEach((f, p) => (f.a[f.k] = was[p])); sync(); damping *= 6; }
    }
    slow = gained < 1e-3 * now ? slow + 1 : 0;
    if (!gained || slow > 2) break;
  }
  sync();
  return { scene: out, bones, on };
}
// (A + damping · its diagonal) x = b, A symmetric given by its upper half (Cholesky)
function solved(A, b, n, damping) {
  const L = new Float64Array(n * n), x = Float64Array.from(b);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = A[n * j + i] * (i === j ? 1 + damping : 1) + (i === j ? 1e-12 : 0);
    for (let k = 0; k < j; k++) s -= L[n * i + k] * L[n * j + k];
    L[n * i + j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[n * j + j];
  }
  for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) x[i] -= L[n * i + k] * x[k]; x[i] /= L[n * i + i]; }
  for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) x[i] -= L[n * k + i] * x[k]; x[i] /= L[n * i + i]; }
  return x;
}
