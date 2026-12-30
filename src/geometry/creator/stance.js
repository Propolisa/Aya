// How a body's shapes go when its numbers change or its joints turn, as plain numbers: where each shape goes, the scene they make there, and
// the move each gives the skin that holds to it (carry.js).
import { rodsOf } from '../aya/settle.js';

const CUTS = /Subtract/;
// (an arc, as lips are, as cones end to end along it)
const PIECES = 4, alongArc = ({ id, args: { R, r, sincos }, modifiers }) => { const back = inverse(modifiers[0].args.transform), half = Math.atan2(...sincos), at = (k) => { const t = half * ((2 * k) / PIECES - 1); return point(back, [R * Math.sin(t), R * Math.cos(t), 0]); }; return Array.from({ length: PIECES }, (_, k) => ({ id, key: `${id} ${k}`, a: at(k), b: at(k + 1), r1: r, r2: r })); };
/** the shapes a scene's skin can hold to: its round cones, boxes and arcs that add to it, not those that cut */
export function holdsOf(scene) {
  const out = [], visit = (n) => { if (n.op === 'sdRoundCone') out.push({ id: n.id, key: n.id, ...n.args }); if (n.op === 'sdTaperedBox') out.push(...rodsOf(n).map((l, k) => ({ id: n.id, key: `${n.id} ${k}`, ...l }))); if (n.op === 'sdCappedTorus') out.push(...alongArc(n)); (CUTS.test(n.op) ? n.children.slice(0, 1) : n.children ?? []).forEach(visit); }; visit(scene); return out;
}
// (4 by 4, column-major, as the renderer's)
const times = (A, B) => { const out = new Float64Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[4 * c + r] += A[4 * k + r] * B[4 * c + k]; return out; }, point = (M, p) => [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]);
const sub = (a, b) => a.map((v, k) => v - b[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export { point as takenBy };
/** a scene with each shape taken by matrixOf(its node), a matrix from where it rests to where it goes (null: it stays): by its ends, or by the
 * placing it has already, so a pose is other numbers in the same program; or its ends where endsOf(its node) has them */
export function posedScene(scene, matrixOf, endsOf = () => null) {
  const visit = (n) => {
    if (n.children?.length) return { ...n, children: n.children.map(visit) }; const ends = endsOf(n); if (ends) return { ...n, args: { ...n.args, a: ends[0], b: ends[1] } }; const M = matrixOf(n); if (!M) return n;
    const wide = Math.cbrt(Math.abs(dot([M[0], M[1], M[2]], cross([M[4], M[5], M[6]], [M[8], M[9], M[10]])))), { a, b, r, r1, r2 } = n.args, [first, ...rest] = n.modifiers ?? [];
    if (!first && a && b) return { ...n, args: { ...n.args, a: point(M, a), b: point(M, b), ...(r != null && { r: r * wide }), ...(r1 != null && { r1: r1 * wide, r2: r2 * wide }) } };
    const placed = first?.op === 'opTransform'; return { ...n, modifiers: [{ op: 'opTransform', args: { transform: placed ? times(first.args.transform, inverse(M)) : inverse(M) } }, ...(placed ? rest : n.modifiers ?? [])] };
  }; return visit(scene);
}
/** how a head nods on a neck, for what bears both (carry.js): the chest's move, then the neck's joint and its turn, the head's and its, each turn a vector; `at` where joints rest, `M` where they go */
export function nodOf({ parent, at }, M, neck, head) {
  const whole = (m) => m ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], chest = whole(M[parent[neck]]), by = (up, own) => turnOf(times(inverse(whole(up)), whole(own))); return [...[0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => chest[4 * c + r])), ...(at[neck] ?? [0, 0, 0]), 0, ...by(M[parent[neck]], M[neck]), 0, ...(at[head] ?? [0, 0, 0]), 0, ...by(M[neck], M[head]), 0];
}
/** where a place goes with it, `bears` how much of it the head bears and the neck */
export function nodded(nod, [head, neck], p) {
  const at = (k) => nod.slice(k, k + 3), some = (r, w, v) => point(spun(r.map((q) => q * w)), v), a = some(at(24), head, sub(p, at(20))).map((v, e) => v + nod[20 + e]), b = some(at(16), head + neck, sub(a, at(12))).map((v, e) => v + nod[12 + e]); return [0, 1, 2].map((r) => dot(at(4 * r), b) + nod[4 * r + 3]);
}
// (the turn a matrix makes, as a vector)
function turnOf(m) { const v = [m[6] - m[9], m[8] - m[2], m[1] - m[4]], s = Math.hypot(...v), a = Math.atan2(s, m[0] + m[5] + m[10] - 1); return s < 1e-9 ? [0, 0, 0] : v.map((q) => (q * a) / s); }
// (a turn by a vector: about it, as many radians as it is long)
const spun = (r) => { const a = Math.hypot(...r); if (a < 1e-9) return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; const [x, y, z] = r.map((v) => v / a), c = Math.cos(a), s = Math.sin(a), t = 1 - c; return [t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0, t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0, 0, 0, 0, 1]; };
/** a scene whose eyes look elsewhere: `look` { Left, Right }, each a turn in the model's own axes, by which its ball and cornea go about the ball's middle */
export function lookingScene(scene, look) {
  const find = (n, name) => (n.name === name ? n : (n.children ?? []).reduce((f, c) => f ?? find(c, name), null)), by = new Map(Object.entries(look).flatMap(([side, r]) => { const ball = find(scene, `${side} Eye`); if (!ball) return []; const at = ball.args.a, R = spun(r), M = [...R.slice(0, 12), ...sub(at, point(R, at)), 1]; return [[`${side} Eye`, M], [`${side} Cornea`, M]]; }));
  return posedScene(scene, (n) => by.get(n.name) ?? null);
}
/** a way turned by such a turn */
export const lookedBy = (r, way) => point(spun(r), way);
export function inverse(m) {
  const [a, b, c, d, e, f, g, h, i] = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]], det = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e), n = [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((v) => v / det), t = [m[12], m[13], m[14]];
  return [n[0], n[1], n[2], 0, n[3], n[4], n[5], 0, n[6], n[7], n[8], 0, ...[0, 1, 2].map((r) => -(n[r] * t[0] + n[3 + r] * t[1] + n[6 + r] * t[2])), 1];
}
const same = (a, b) => a.every((v, k) => v === b[k]);
// how a cone goes from what it was to what it is by its own numbers alone: turned the shortest way, as much longer as it is and as much thicker
function changed(was, now) {
  const u = unit(sub(was.b, was.a)), v = unit(sub(now.b, now.a)), long = Math.hypot(...sub(now.b, now.a)) / (Math.hypot(...sub(was.b, was.a)) || 1), thick = (now.r1 + now.r2) / (was.r1 + was.r2 || 1), ball = Math.hypot(...sub(was.b, was.a)) < 1e-5 || Math.hypot(...sub(now.b, now.a)) < 1e-5, c = ball ? 1 : dot(u, v), x = ball ? [0, 0, 0] : cross(u, v), k = 1 / (1 + Math.max(c, -0.999)), turn = (p) => { const s = cross(x, p), d = dot(x, p); return p.map((q, e) => q * c + s[e] + x[e] * d * k); }, stretch = Math.hypot(...sub(was.b, was.a)) > 1e-5 ? long : thick;
  const taken = (p) => { const along = dot(p, u); return turn(p.map((q, e) => thick * (q - along * u[e]) + stretch * along * u[e])); }, columns = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(taken), at = taken(was.a); return [...columns.flatMap((q) => [...q, 0]), ...now.a.map((q, e) => q - at[e]), 1];
}
/** which of `holds` a part about [x, y, z, r] can be of: those that come within `slack` of it */
export const holdsNear = (holds, [x, y, z, r], slack = 0.03) => holds.flatMap((h, i) => { const ab = sub(h.b, h.a), p = sub([x, y, z], h.a), u = Math.max(0, Math.min(1, dot(p, ab) / (dot(ab, ab) || 1e-12))); return Math.hypot(...p.map((v, e) => v - u * ab[e])) - Math.max(h.r1, h.r2) < r + slack ? [i] : []; });
/** what of `moves` those are, told as one, by which a change is known */
export const movedAs = (moves, near) => near.map((i) => moves.subarray(12 * i, 12 * i + 12).join()).join('|');
const keys = new WeakMap(), keyed = (scene) => keys.get(scene) ?? keys.set(scene, new Map(holdsOf(scene).map((h) => [h.key, h]))).get(scene);
/** `holds` as they rest in `scene` now, in the same order */
export const restingOf = (holds, scene) => { const now = keyed(scene); return holds.map((h) => now.get(h.key) ?? h); };
/** each hold's move from where it rests in `holds` to where it is in `scene` (null: it rests), and, where a pose turns it, by matrixOf(its node) before that; rows of four, three a hold */
export function movesOf(holds, scene, matrixOf = () => null) {
  const now = scene ? keyed(scene) : new Map(), out = new Float32Array(12 * holds.length);
  holds.forEach((h, i) => { const to = now.get(h.key) ?? h, own = same(to.a, h.a) && same(to.b, h.b) && to.r1 === h.r1 && to.r2 === h.r2 ? null : changed(h, to), pose = matrixOf(h), M = own && pose ? times(pose, own) : own ?? pose ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) out[12 * i + 4 * r + c] = M[4 * c + r]; }); return out;
}
/** where each joint of a skeleton { names, parent, at } goes as `turns` ({ its name: [x, y, z] in degrees, about the model's own axes }) turn it and all it bears: a matrix each, from rest */
export function stood({ names, parent, at }, turns) {
  const out = []; names.forEach((n, j) => { const up = out[parent[j]] ?? null, t = turns[n]; if (!t) { out[j] = up; return; } const [x, y, z] = t.map((d) => (d * Math.PI) / 180), [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)], R = [[cy * cz, cy * sz, -sy], [sx * sy * cz - cx * sz, sx * sy * sz + cx * cz, sx * cy], [cx * sy * cz + sx * sz, cx * sy * sz - sx * cz, cx * cy]], o = at[j], own = [...R.flatMap((c) => [...c, 0]), ...[0, 1, 2].map((r) => o[r] - (R[0][r] * o[0] + R[1][r] * o[1] + R[2][r] * o[2])), 1]; out[j] = up ? times(up, own) : own; }); return out;
}
// (the least turn from one way to another, as three columns; undone; and as degrees about x, y and z, as `stood` takes them)
const turning = (from, to) => { const a = unit(from), b = unit(to), v = cross(a, b), l = Math.hypot(...v), t = Math.atan2(l, dot(a, b)), m = spun(l < 1e-9 ? [0, 0, 0] : v.map((q) => (q / l) * t)); return [m.slice(0, 3), m.slice(4, 7), m.slice(8, 11)]; }, undone = (R, p) => R.map((c) => dot(c, p)), after = (A, Q) => Q.map((c) => [0, 1, 2].map((r) => A[0][r] * c[0] + A[1][r] * c[1] + A[2][r] * c[2]));
const degreesOf = ([a, b, c]) => [Math.atan2(b[2], c[2]), Math.asin(Math.max(-1, Math.min(1, -a[2]))), Math.atan2(a[1], a[0])].map((v) => (v * 180) / Math.PI);
// (how each arm's bones lie, outward, up and forward: hanging at ease, or with something in the hands)
const LIES = { relaxed: [['Biceps', 'Forearm', [0.23, -1, 0.02]], ['Forearm', 'Palm Index', [0.08, -1, 0.24]]], carrying: [['Biceps', 'Forearm', [0.2, -1, 0.05]], ['Forearm', 'Palm Index', [0.04, -0.1, 1]]] }, DROPS = 5;
/** the turns that stand a body at ease with its arms hanging, or `as` it carries, by where its arms' shapes are borne: any skeleton { names, parent, at } its `bones` are of */
export function relaxedTurns({ scene, bones }, { names, parent, at }, as = 'relaxed') {
  const ids = new Map(), visit = (n) => { ids.set(n.name, n.id); (n.children ?? []).forEach(visit); }; visit(scene); const jointOf = (name) => names.indexOf(bones[ids.get(name)]), turns = {};
  for (const [side, out] of [['Left', 1], ['Right', -1]]) {
    const [arm] = LIES[as].map(([n]) => jointOf(`${side} ${n}`)); if (arm < 0) continue; const way = Math.sign(at[arm][0]) || out; let borne = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const turn = (j, R) => { turns[names[j]] = degreesOf(R); borne = after(borne, R); }; if (parent[arm] >= 0) { const m = spun([0, 0, (-way * DROPS * Math.PI) / 180]); turn(parent[arm], [m.slice(0, 3), m.slice(4, 7), m.slice(8, 11)]); }
    for (const [from, to, [x, y, z]] of LIES[as]) { const [a, b] = [from, to].map((n) => jointOf(`${side} ${n}`)); if (a < 0 || b < 0 || a === b) break; turn(a, turning(sub(at[b], at[a]), undone(borne, [way * x, y, z]))); }
  }
  return turns;
}
/** the move that takes places `was` nearest to where they are `now` without bending them (Horn): 4 by 4, column-major */
export function carriedBy(was, now) {
  const mid = (l) => l[0].map((_, e) => l.reduce((s, p) => s + p[e], 0) / l.length), [a, b] = [mid(was), mid(now)], S = [0, 1, 2].map((i) => [0, 1, 2].map((j) => was.reduce((s, p, k) => s + (p[i] - a[i]) * (now[k][j] - b[j]), 0))), t = S[0][0] + S[1][1] + S[2][2], v = [S[1][2] - S[2][1], S[2][0] - S[0][2], S[0][1] - S[1][0]];
  const N = [[t, ...v], ...[0, 1, 2].map((i) => [v[i], ...[0, 1, 2].map((j) => S[i][j] + S[j][i] - (i === j ? t : 0))])], up = 3 * Math.hypot(...N.flat()); let q = [1, 0, 0, 0]; for (let k = 0; k < 400; k++) { const r = N.map((row, i) => row.reduce((s, w, j) => s + w * q[j], up * q[i])), l = Math.hypot(...r) || 1; q = r.map((w) => w / l); }
  const [w, x, y, z] = q, R = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y), 0, 2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x), 0, 2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1], at = point(R, a); return [...R.slice(0, 12), ...b.map((p, e) => p - at[e]), 1];
}
// (what tells how a shape's own skin goes: its ends, and round each the six places its own size away)
const SIX = [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], EVEN = 0.004, APART = 0.004, WHOLE = 0.095, bends = new WeakMap();
// (the places of a region that tell its bend, and what turns where they go into it: worked out once, for only where they go changes)
function bendsOn(holds, region) {
  const all = bends.get(holds) ?? bends.set(holds, new Map()).get(holds), key = region.join(), had = all.get(key); if (had) return had;
  const places = []; for (const i of holdsNear(holds, region, 0.02)) { const h = holds[i]; for (const [c, R] of [[h.a, h.r1], [h.b, h.r2 ?? h.r1]]) for (const s of SIX) { const p = c.map((v, e) => v + (R || 0) * s[e]); if (!places.some((q) => Math.hypot(...sub(q.p, p)) < APART)) places.push({ p, i }); } }
  const n = places.length, m = n + 4, A = Array.from({ length: m }, (_, k) => { const row = new Float64Array(2 * m); row[m + k] = 1; return row; }), mid = region.slice(0, 3); places.forEach(({ p }, i) => { places.forEach(({ p: q }, j) => { A[i][j] = i === j ? -EVEN : Math.hypot(...sub(p, q)); }); [1, ...sub(p, mid)].forEach((v, k) => { A[i][n + k] = A[n + k][i] = v; }); });
  for (let c = 0; c < m; c++) { let best = c; for (let k = c + 1; k < m; k++) if (Math.abs(A[k][c]) > Math.abs(A[best][c])) best = k; [A[c], A[best]] = [A[best], A[c]]; const d = A[c][c]; for (let j = c; j < 2 * m; j++) A[c][j] /= d; for (let k = 0; k < m; k++) { const f = A[k][c]; if (k !== c && f) for (let j = c; j < 2 * m; j++) A[k][j] -= f * A[c][j]; } }
  const out = { places, mid, back: A.map((row) => row.slice(m, m + n)) }; all.set(key, out); return out;
}
/** one smooth bend of the space about `region` that takes the shapes of `holds` there as `moves` (movesOf) do, nothing torn between two that go apart (thin plates: each place pulls by |p - q|): { count, told }, the region's
 * middle and how far below it, `up` a head's, all goes with the bend, then a place and its pull each, then the even part's four rows and `up`. For a face finished as a model's: carried shape by shape its lids would leave its eyes */
export function bendOf(holds, moves, region, up) {
  const { places, mid, back } = bendsOn(holds, region), n = places.length, off = places.map(({ p, i }) => [0, 1, 2].map((e) => moves[12 * i + 4 * e] * p[0] + moves[12 * i + 4 * e + 1] * p[1] + moves[12 * i + 4 * e + 2] * p[2] + moves[12 * i + 4 * e + 3] - p[e])), told = new Float32Array(8 * n + 24); told.set([...mid, WHOLE]); told.set(up, 8 * n + 20);
  back.forEach((row, k) => { const pull = [0, 0, 0]; for (let j = 0; j < n; j++) for (let e = 0; e < 3; e++) pull[e] += row[j] * off[j][e]; if (k < n) told.set([...places[k].p, 0, ...pull, 0], 4 + 8 * k); else told.set(pull, 4 + 8 * n + 4 * (k - n)); }); return { count: n, told };
}
