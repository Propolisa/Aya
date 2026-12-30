// SPDX-License-Identifier: CC0-1.0
// Any numbers that make a distance field, moved together until its surface is another's: a face's shapes, a body's sliders.
// `build(x)` gives the field's nodes at some numbers, always of one form. Each step is one of damped least squares over
// fresh points of the surface: there the field should be nought and turn as the surface turns, and in the open air by it
// stand off as far as it does and within it be solid, so nothing is left out, nothing is added and nothing is hollow. Which numbers bear on a point is known from
// the shapes that make the field there, a few of them, so a step costs little more than asking for the distances.
import { solve } from './solve.js';

const CONE = 0, CYLINDER = 1, TORUS = 2, WEDGE = 3, SHAPES = { sdRoundCone: CONE, sdCylinder: CYLINDER, sdCappedTorus: TORUS, sdSolidAngle: WEDGE };
/** how many numbers a shape has room for in a list */
export const WIDE = 16;
const UNION = 0, SUBTRACT = 1, INTERSECT = 2, KINDS = { opUnion: UNION, opSmoothUnion: UNION, opSubtract: SUBTRACT, opSmoothSubtract: SUBTRACT, opIntersect: INTERSECT, opSmoothIntersect: INTERSECT };
// (whether a field is all of kinds a list holds: a round one's shapes may be swollen, none other's)
const PLACED = (n) => (n.op === 'sdCappedTorus' || n.op === 'sdSolidAngle' ? n.modifiers?.length === 1 && n.modifiers[0].op === 'opTransform' : (n.modifiers ?? []).every((m) => m.op === 'opRound' && n.op === 'sdRoundCone'));
export const listable = (n) => (n.op in SHAPES ? PLACED(n) : n.op in KINDS && !n.modifiers?.length && n.children.length > 0 && n.children.every(listable));
/** nodes as lists: `of` each shape's kind, `args` its numbers, and the combining of them in order: `kind`, `a`, `b`, `k`, each into a slot after the shapes' */
export function listed(root) {
  const of = [], args = [], kind = [], a = [], b = [], k = [], shapes = [];
  const gather = (n) => { if (n.op in SHAPES) shapes.push(n); else n.children.forEach(gather); }; gather(root); const at = new Map(shapes.map((n, i) => [n, i]));
  for (const { op, args: v, modifiers } of shapes) {
    of.push(SHAPES[op]); const out = new Array(WIDE).fill(0);
    if (op === 'sdCappedTorus' || op === 'sdSolidAngle') { const t = modifiers.find((m) => m.op === 'opTransform').args.transform; for (let e = 0; e < 3; e++) for (let c = 0; c < 4; c++) out[4 * e + c] = t[4 * c + e]; [out[12], out[13], out[14], out[15]] = [v.R ?? 0, v.r, ...v.sincos]; }
    else { const d = v.b.map((q, e) => q - v.a[e]), l2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2; [...v.a, ...d, l2].forEach((q, e) => (out[e] = q)); if (op === 'sdCylinder') out[7] = v.r; else { const rr = v.r1 - v.r2, more = (modifiers ?? []).reduce((s, m) => s + m.args.r, 0); [out[7], out[8], out[9], out[10], out[11]] = [v.r1 + more, v.r2 + more, rr, l2 - rr * rr, 1 / l2]; } }
    args.push(...out);
  }
  const visit = (n) => { if (at.has(n)) return at.get(n); let d = visit(n.children[0]); for (const c of n.children.slice(1)) { const e = visit(c); kind.push(KINDS[n.op]); a.push(d); b.push(e); k.push(n.args?.k ?? 0); d = shapes.length + kind.length - 1; } return d; };
  const top = visit(root); return { of: Uint8Array.from(of), args: Float64Array.from(args), kind: Uint8Array.from(kind), a: Int32Array.from(a), b: Int32Array.from(b), k: Float64Array.from(k), top };
}
// a shape's distance, its numbers from `o` in A (as src/sdf's ops have them)
function shapeAt(kind, A, o, x, y, z) {
  if (kind === WEDGE) { const u = A[o] * x + A[o + 1] * y + A[o + 2] * z + A[o + 3], v = A[o + 4] * x + A[o + 5] * y + A[o + 6] * z + A[o + 7], w = A[o + 8] * x + A[o + 9] * y + A[o + 10] * z + A[o + 11], q = Math.sqrt(u * u + w * w), r = A[o + 13], s = A[o + 14], c = A[o + 15], t = Math.min(r, Math.max(0, q * s + v * c)); return Math.max(Math.sqrt(q * q + v * v) - r, Math.sqrt((q - s * t) ** 2 + (v - c * t) ** 2) * Math.sign(c * q - s * v)); }
  if (kind === TORUS) {
    const qx = Math.abs(A[o] * x + A[o + 1] * y + A[o + 2] * z + A[o + 3]), qy = A[o + 4] * x + A[o + 5] * y + A[o + 6] * z + A[o + 7], qz = A[o + 8] * x + A[o + 9] * y + A[o + 10] * z + A[o + 11], R = A[o + 12], s = A[o + 14], c = A[o + 15], flat = qx * qx + qy * qy;
    return Math.sqrt(Math.max(0, flat + qz * qz + R * R - 2 * R * (c * qx > s * qy ? qx * s + qy * c : Math.sqrt(flat)))) - A[o + 13];
  }
  const px = x - A[o], py = y - A[o + 1], pz = z - A[o + 2], bx = A[o + 3], by = A[o + 4], bz = A[o + 5], l2 = A[o + 6], on = px * bx + py * by + pz * bz, wx = px * l2 - bx * on, wy = py * l2 - by * on, wz = pz * l2 - bz * on, w2 = wx * wx + wy * wy + wz * wz;
  if (kind === CYLINDER) { const u = Math.sqrt(w2) - A[o + 7] * l2, v = Math.abs(on - l2 / 2) - l2 / 2, u2 = u * u, v2 = v * v * l2, d = Math.max(u, v) < 0 ? -Math.min(u2, v2) : (u > 0 ? u2 : 0) + (v > 0 ? v2 : 0); return (Math.sign(d) * Math.sqrt(Math.abs(d))) / l2; }
  const r1 = A[o + 7], r2 = A[o + 8], rr = A[o + 9], a2 = A[o + 10], il2 = A[o + 11];
  if (a2 <= 0) return Math.min(Math.sqrt(px * px + py * py + pz * pz) - r1, Math.sqrt((px - bx) ** 2 + (py - by) ** 2 + (pz - bz) ** 2) - r2);
  const far = on - l2, y2 = on * on * l2, z2 = far * far * l2, k = Math.sign(rr) * rr * rr * w2;
  if (Math.sign(far) * a2 * z2 > k) return Math.sqrt(w2 + z2) * il2 - r2;
  if (Math.sign(on) * a2 * y2 < k) return Math.sqrt(w2 + y2) * il2 - r1;
  return (Math.sqrt(w2 * a2 * il2) + on * rr) * il2 - r1;
}
/** a field's distance at a point, and `d`, every shape's and combination's own */
export function distanceIn({ of, args, kind, a, b, k, top }) {
  const n = of.length, d = new Float64Array(n + kind.length), at = (x, y, z) => {
    for (let i = 0; i < n; i++) d[i] = shapeAt(of[i], args, WIDE * i, x, y, z);
    for (let i = 0; i < kind.length; i++) { const p = kind[i] === INTERSECT ? -d[a[i]] : d[a[i]], q = kind[i] === UNION ? d[b[i]] : -d[b[i]], g = p - q, h = k[i] > 0 ? Math.max(0, k[i] - Math.abs(g)) : 0, soft = h ? (h * h) / (4 * k[i]) : 0; d[n + i] = kind[i] === UNION ? Math.min(p, q) - soft : kind[i] === SUBTRACT ? Math.max(p, q) + soft : -(Math.min(p, q) - soft); }
    return d[top];
  };
  return { at, d };
}
// what each number does to the field: the shapes it changes, as they would be a little on, and the blends
export function bearings(build, x, now, free, step) {
  const on = Array.from({ length: now.of.length }, () => []), softens = Array.from({ length: now.kind.length }, () => []), to = [...x];
  free.forEach((i, j) => { to[i] = x[i] + step[i]; const then = listed(build(to)); to[i] = x[i]; for (let s = 0; s < now.of.length; s++) { let same = true; for (let e = WIDE * s; same && e < WIDE * (s + 1); e++) same = then.args[e] === now.args[e]; if (!same) on[s].push([j, then.args.slice(WIDE * s, WIDE * (s + 1)), 1 / step[i]]); } for (let s = 0; s < now.k.length; s++) if (then.k[s] !== now.k[s]) softens[s].push([j, (then.k[s] - now.k[s]) / step[i]]); });
  return { on, softens };
}
/** the distance at a point and its slope in every free number, into `row`, `used` telling which */
function slopeIn(field, { on, softens }) {
  const { of, args, kind, a, b, k, top } = field, n = of.length, { at, d } = distanceIn(field), w = new Float64Array(n + kind.length);
  return (x, y, z, row, used, marked) => {
    const out = at(x, y, z); w.fill(0); w[top] = 1; let count = 0; const give = (j, v) => { if (!marked[j]) { marked[j] = 1; used[count++] = j; } row[j] += v; };
    for (let i = kind.length - 1; i >= 0; i--) {
      const mine = w[n + i]; if (mine === 0) continue; const p = kind[i] === INTERSECT ? -d[a[i]] : d[a[i]], q = kind[i] === UNION ? d[b[i]] : -d[b[i]], g = p - q, h = k[i] > 0 ? Math.max(0, k[i] - Math.abs(g)) : 0, less = h / (2 * (k[i] || 1)), low = g < 0 === (kind[i] !== SUBTRACT);
      // (the nearer of the two carries the field, but for its blend's share)
      const share = low ? 1 - less : less; w[a[i]] += mine * share; w[b[i]] += (kind[i] === SUBTRACT ? -1 : 1) * mine * (1 - share); if (h) for (const [j, by] of softens[i]) give(j, (kind[i] === UNION ? -1 : 1) * mine * by * (h / (2 * k[i]) - (h * h) / (4 * k[i] * k[i])));
    }
    for (let i = 0; i < n; i++) if (w[i] > 1e-5 || w[i] < -1e-5) for (const [j, then, by] of on[i]) give(j, w[i] * by * (shapeAt(of[i], then, 0, x, y, z) - d[i]));
    return { out, count };
  };
}
/** the matching of build(x) to a surface: `points(count, field)` a fresh few of it, the field as it stands, { on: [x, y, z, its normal, two ways along it] flat by 12, open: [x, y, z, how far off it, less than nought in the solid] flat by 4 };
 * `spread` how far each number may well go from where it starts (0 stays), `low`, `high` how far at most, `step` how much of it is a little;
 * `near` and `turn`, an error in place and in slope that counts as one; `sure` how much its points weigh against the spread.
 * `heads` { build, points } each, where one x is to suit several;
 * step() makes one and gives { x, gain, off, slope }, the middle error of each */
export function matching({ build, points, heads = [{ build, points }], x: from, spread, low = spread.map((s) => -3 * s), high = spread.map((s) => 3 * s), little = 1e-5, count = 1500, near = 3e-4, turn = 0.06, sure = 2500, along = 4e-4 }) {
  const free = spread.flatMap((s, i) => (s > 0 ? [i] : [])), P = free.length, begun = [...from], tiny = spread.map(() => little); let x = [...from], damp = 0.01; 
  // (a place far off is as wrong as it is far, a hole or a horn; a slope far off may be an edge's, and counts for less)
  const doubt = (what, r) => (what !== 1 ? Math.max(1, Math.abs(r) / 3) : 1 + (r * r) / 9), costs = (what, r) => (what === 1 ? 9 * Math.log(doubt(what, r)) : Math.abs(r) < 3 ? r * r : 6 * Math.abs(r) - 9);
  // (each point's rows: its place, its slope along two ways; or how far short of the open air's)
  const visit = (at, { on, open }, each) => { for (let i = 0; i < on.length; i += 12) { const [px, py, pz] = [on[i], on[i + 1], on[i + 2]]; each(0, [[px, py, pz, 1 / near]], 0); for (const o of [6, 9]) { const u = along * on[i + o], v = along * on[i + o + 1], w = along * on[i + o + 2], by = 1 / (2 * along * turn); each(1, [[px + u, py + v, pz + w, by], [px - u, py - v, pz - w, -by]], 0); } } for (let i = 0; i < open.length; i += 4) { const off = open[i + 3]; each(2, [[open[i], open[i + 1], open[i + 2], Math.sign(off) / near]], (0.6 * Math.abs(off)) / near); } };
  const total = (to, ons) => { let s = 0; heads.forEach(({ build: made }, h) => { const f = distanceIn(listed(made(to))).at, on = ons[h], share = sure / on.rows / heads.length; visit(f, on, (what, at, less) => { let r = -less; for (const [px, py, pz, by] of at) r += by * f(px, py, pz); if (what === 2 && r > 0) return; s += share * costs(what, r); }); }); for (const i of free) s += ((to[i] - begun[i]) / spread[i]) ** 2; return s; };
  return { get x() { return x; }, free, step() {
    const A = Array.from({ length: P }, () => new Float64Array(P)), g = new Float64Array(P), row = new Float64Array(P), used = new Int32Array(P), marked = new Uint8Array(P), off = [], turns = [], part = new Float64Array(P), all = new Int32Array(P), among = new Uint8Array(P), ons = []; let was = 0;
    for (const { build: made, points: told } of heads) { const now = listed(made(x)), on = told(count, distanceIn(now).at); on.rows = on.on.length / 12 * 3; ons.push(on); const slope = slopeIn(now, bearings(made, x, now, free, tiny)), share = sure / on.rows / heads.length; visit(null, on, (what, at, less) => {
      let r = -less, n = 0;
      for (const [px, py, pz, by] of at) { const { out, count: c } = slope(px, py, pz, row, used, marked); r += by * out; for (let i = 0; i < c; i++) { const j = used[i]; if (!among[j]) { among[j] = 1; all[n++] = j; } part[j] += by * row[j]; row[j] = 0; marked[j] = 0; } }
      if (what === 0) off.push(Math.abs(r) * near); if (what === 1) turns.push(Math.abs(r) * turn); const clear = () => { for (let i = 0; i < n; i++) { among[all[i]] = 0; part[all[i]] = 0; } }; if (what === 2 && r > 0) return clear(); was += share * costs(what, r); const w = share / doubt(what, r);
      for (let i = 0; i < n; i++) { const p = all[i], v = w * part[p], into = A[p]; g[p] -= v * r; for (let j = 0; j < n; j++) into[all[j]] += v * part[all[j]]; } clear();
    }); }
    free.forEach((i, j) => { const s = 1 / spread[i] ** 2; A[j][j] += s; g[j] -= s * (x[i] - begun[i]); was += s * (x[i] - begun[i]) ** 2; });
    let gain = 0; for (let tries = 0; tries < 6 && !gain; tries++) { const by = solve(A.map((r, i) => Array.from(r, (v, j) => (i === j ? v * (1 + damp) : v))), g), to = [...x]; free.forEach((i, j) => (to[i] = Math.min(begun[i] + high[i], Math.max(begun[i] + low[i], x[i] + Math.max(-0.6 * spread[i], Math.min(0.6 * spread[i], by[j])))))); const c = total(to, ons); if (c < was) { gain = (was - c) / was; x = to; damp = Math.max(1e-5, damp * 0.3); } else damp *= 5; }
    const middle = (v, q) => v.sort((p, q2) => p - q2)[Math.floor(q * v.length)]; return { x, gain, off: [middle(off, 0.5), middle(off, 0.9)], slope: [middle(turns, 0.5), middle(turns, 0.9)] };
  } };
}
