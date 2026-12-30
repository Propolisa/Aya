// SPDX-License-Identifier: CC0-1.0
// A body brought the rest of the way onto a mesh, a character's own or GNM's: what of the mesh can be seen, the
// layer of corrections (detail.js) between that and the body's shapes, and the way it is shaded.
import { cross, dot, norm } from './vec.js';
import { detailed, distanceTo } from './detail.js';
import { pieces } from './features.js';
import { seenSurface } from './surface.js';

const NEAR = 0.003, FADE = 0.012, DEEP = 0.012, FAR = 0.017, SIDE = 0.0006, FINE = 0.0002, LOOKED = 0.002, EYE = 0.0025, FOLD = 0.001, ALONG = 0.8, SHARE = 0.02, TURNED = 0.3, INTO = 2, OVER = 0.88;
// (a face goes in, and what lies deep in it is not its skin; a part that hands over far out is solid)
const deepOf = (fade) => (fade > FADE ? { DEEP: 0.02, FAR: 0.026 } : { DEEP, FAR });
const reachOf = (fade) => Math.max(fade, 0.024);
/** raised when what a likeness is made of changes, so one kept is made again */
export const MADE_BY = 13;
/** a mesh with its corners joined where they meet */
export function joined({ points, normals, indices }) {
  const ids = new Map(), P = [], N = [], put = (p, n) => { const k = p.map((v) => Math.round(v * 1e6)).join(); let i = ids.get(k); if (i === undefined) { i = P.length; ids.set(k, i); P.push(p); N.push([0, 0, 0]); } for (let e = 0; e < 3; e++) N[i][e] += n[e]; return i; }, V = Array.from(indices, (v) => put(points[v], normals[v])), T = [];
  for (let t = 0; t < V.length; t += 3) if (V[t] !== V[t + 1] && V[t + 1] !== V[t + 2] && V[t] !== V[t + 2]) T.push(V[t], V[t + 1], V[t + 2]); return { points: P, normals: N.map(norm), indices: T };
}
const wayOf = ([a, b, c]) => norm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
const facingOf = ({ points: P, normals: N, indices: I }) => { let s = 0; for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => P[I[t + k]]); s += Math.sign(dot(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]), N[I[t]])); } return Math.sign(s) || 1; };
/** what of `meshes` [{ points, normals, indices }] a body is the likeness of, `field` its skin and `ball` its eyes': the `skin` of the mesh most
 * of whose skin lies along it about a face, [x, y, z, r], less its pieces that do not about the part in hand, a `region` too, or about those it `meets`, which so find the same skin, as hair or a hood, and the `eyes` of any, each { mesh, points, normals, indices } */
export function skinOf(meshes, field, ball, [x, y, z, r], region = [x, y, z, r], meets = []) {
  // (lying along it, and turned as it is: a lash or a wire over it stands on edge)
  const h = 5e-4, along = (f, { points: P, normals: N }, vs) => { const some = vs.filter((_, k) => k % Math.ceil(vs.length / 200) === 0); return some.reduce((s, i) => { const p = P[i], g = [0, 1, 2].map((e) => { const [a, b] = [[...p], [...p]]; a[e] += h; b[e] -= h; return f(...a) - f(...b); }); return s + Math.abs(dot(norm(g), N[i])); }, 0) > ALONG * some.length; };
  const liesIn = ({ mesh, vs }, [u, v, w, wide]) => { const { points: P } = meshes[mesh], here = vs.filter((i) => (P[i][0] - u) ** 2 + (P[i][1] - v) ** 2 + (P[i][2] - w) ** 2 < wide * wide), near = here.filter((i) => Math.abs(field(...P[i])) < NEAR); return near.length > here.length / 2 && along(field, meshes[mesh], near); }, lies = (p) => [region, ...meets].some((ball) => liesIn(p, ball));
  const all = meshes.flatMap((m, mesh) => pieces(m).map((vs) => ({ mesh, vs, on: vs.filter((v) => Math.hypot(m.points[v][0] - x, m.points[v][1] - y, m.points[v][2] - z) < r && Math.abs(field(...m.points[v])) < NEAR).length, eye: vs.length > 15 && vs.reduce((s, v) => s + Math.abs(ball(...m.points[v])), 0) / vs.length < EYE && along(ball, m, vs) }))), { mesh, on: most, vs: { length: size } } = all.filter((p) => !p.eye).reduce((a, b) => (b.on > a.on ? b : a)), is = new Map(all.flatMap((p) => { const kind = p.eye ? 'eye' : p.mesh === mesh && (p.on === most || (p.vs.length > SHARE * size && lies(p))) ? 'skin' : null; return kind ? p.vs.map((v) => [`${p.mesh} ${v}`, kind]) : []; }));
  const part = (k, kind) => { const { indices: I } = meshes[k], out = []; for (let t = 0; t < I.length; t += 3) if (is.get(`${k} ${I[t]}`) === kind) out.push(I[t], I[t + 1], I[t + 2]); return { ...meshes[k], mesh: k, indices: out }; }; return { skin: part(mesh, 'skin'), eyes: meshes.map((_, k) => part(k, 'eye')).filter((e) => e.indices.length) };
}
// what of a skin a likeness is made of, about [x, y, z, r] and not `without` such others: its triangles there, joined, and whether a place of it is one to match, seen past `others`
function matched(skin, others, [x, y, z, r], { ahead, without }) {
  const about = ({ indices: I, points: P, ...m }, by) => { const out = []; for (let t = 0; t < I.length; t += 3) if ([0, 1, 2].some((k) => { const p = P[I[t + k]]; return Math.hypot(p[0] - x, p[1] - y, p[2] - z) < by; })) out.push(I[t], I[t + 1], I[t + 2]); return { ...m, points: P, indices: out }; };
  const own = joined(about(skin, r + 0.02)), inBall = (p, [u, v, w, q]) => (p[0] - u) ** 2 + (p[1] - v) ** 2 + (p[2] - w) ** 2 < q * q, inside = (p) => inBall(p, [x, y, z, r]) && !without.some(([u, v, w, q]) => inBall(p, [u, v, w, OVER * q])), looked = new Set(), cell = (p) => p.map((v) => Math.floor(v / LOOKED)), name = (i, j, k) => (i * 4096 + j) * 4096 + k;
  // (and a little way into every fold from what is seen, a lip's or a nostril's)
  const some = own.indices.length ? seenSurface(about(skin, 1), others.filter((o) => o.indices.length), { ahead, weigh: (p) => (inside(p) ? 1 : 0) }).seen : []; for (const p of some) { const [i, j, k] = cell(p.slice(0, 3)); for (let a = -INTO; a <= INTO; a++) for (let b = -INTO; b <= INTO; b++) for (let c = -INTO; c <= INTO; c++) looked.add(name(i + a, j + b, k + c)); }
  return { own, name, inBall, counts: (p) => inside(p) && looked.has(name(...cell(p))) };
}
/** a skin about [x, y, z, r] as a graphics card asks it (creator/skin.js), flat: `corners` of its triangles and the normals they are `shades` by, the `ways` each lies about
 * its corners, sides and middle (in w whether the skin ends there), and a grid of them */
export function skinGrid(skin, region) { const [x, y, z, r] = region, I = skin.indices, near = []; for (let t = 0; t < I.length; t += 3) if ([0, 1, 2].some((k) => { const p = skin.points[I[t + k]]; return Math.hypot(p[0] - x, p[1] - y, p[2] - z) < r + 0.02; })) near.push(I[t], I[t + 1], I[t + 2]); return gridOf(joined({ ...skin, indices: near }), region); }
/** the grid of a skin already whole, its triangles in their own order */
export function gridOf(own, region) {
  const way = facingOf(own), n = own.indices.length / 3, corners = new Float32Array(12 * n), ways = new Float32Array(28 * n), shades = new Float32Array(12 * n), sides = new Map(), about = own.points.map(() => [0, 0, 0, 0]), side = (a, b) => (a < b ? a * 1e7 + b : b * 1e7 + a), faces = [];
  for (let t = 0; t < n; t++) { const v = [0, 1, 2].map((k) => own.indices[3 * t + k]), p = v.map((i) => own.points[i]), face = wayOf(p).map((q) => way * q); faces.push(face); for (let k = 0; k < 3; k++) { corners.set(p[k], 12 * t + 4 * k); shades.set(own.normals[v[k]], 12 * t + 4 * k); const s = side(v[k], v[(k + 1) % 3]), sum = sides.get(s) ?? sides.set(s, [0, 0, 0, 0]).get(s), u = p[(k + 1) % 3].map((q, e) => q - p[k][e]), w = p[(k + 2) % 3].map((q, e) => q - p[k][e]), turn = Math.acos(Math.max(-1, Math.min(1, dot(u, w) / (Math.sqrt(dot(u, u) * dot(w, w)) || 1)))); for (let e = 0; e < 3; e++) { sum[e] += face[e]; about[v[k]][e] += turn * face[e]; } sum[3]++; } }
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) { const [a, b] = [own.indices[3 * t + k], own.indices[3 * t + ((k + 1) % 3)]]; if (sides.get(side(a, b))[3] === 1) about[a][3] = about[b][3] = 1; }
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) { const v = own.indices[3 * t + k], s = sides.get(side(v, own.indices[3 * t + ((k + 1) % 3)])); ways.set([...norm(about[v].slice(0, 3)), about[v][3]], 28 * t + 4 * k); ways.set([...norm(s.slice(0, 3)), s[3] === 1 ? 1 : 0], 28 * t + 12 + 4 * k); if (!k) ways.set([...faces[t], 0], 28 * t + 24); }
  // (the grid, a cell's triangles one after another)
  const G = 0.005, lo = [0, 1, 2].map((e) => region[e] - region[3] - 0.03), D = [0, 1, 2].map(() => Math.ceil((2 * region[3] + 0.06) / G)), starts = new Uint32Array(D[0] * D[1] * D[2] + 1), each = (t, put) => { const r = [0, 1, 2].map((e) => { const q = [0, 1, 2].map((k) => corners[12 * t + 4 * k + e]); return [Math.max(0, Math.floor((Math.min(...q) - lo[e]) / G)), Math.min(D[e] - 1, Math.floor((Math.max(...q) - lo[e]) / G))]; }); for (let i = r[0][0]; i <= r[0][1]; i++) for (let j = r[1][0]; j <= r[1][1]; j++) for (let k = r[2][0]; k <= r[2][1]; k++) put((i * D[1] + j) * D[2] + k); };
  for (let t = 0; t < n; t++) each(t, (c) => starts[c + 1]++); for (let c = 1; c < starts.length; c++) starts[c] += starts[c - 1]; const lists = new Uint32Array(starts.at(-1)), fill = starts.slice(); for (let t = 0; t < n; t++) each(t, (c) => (lists[fill[c]++] = t));
  return { corners, ways, shades, grid: { lo, size: G, dims: D, starts, lists } };
}
/** all a graphics card needs to make a layer itself (creator/bake.js): such a skin, and `around` it the model and what stands in its way, `others`, flat, three a
 * triangle, the skin's told in w, `way` it winds out; it lets go over `fade` past where the skin ends, and where that lies deep all at once, or `easy`, as far as it is asked, for a head on a body not its own */
export function toBake(skin, others, region, { without = [], ebb = null, fade = FADE, easy = false } = {}) {
  const [x, y, z] = region, laid = skinGrid(skin, region), near = [skin, ...others].map(({ points: P, indices: I }) => { const out = []; for (let t = 0; t < I.length; t += 3) if ([0, 1, 2].some((k) => { const p = P[I[t + k]]; return Math.hypot(p[0] - x, p[1] - y, p[2] - z) < 1; })) out.push(P[I[t]], P[I[t + 1]], P[I[t + 2]]); return out; }), around = new Float32Array(4 * near.reduce((n, l) => n + l.length, 0));
  let at = 0; near.forEach((l, k) => l.forEach((p) => { around.set([p[0], p[1], p[2], k ? 0 : 1], at); at += 4; })); return { ...laid, around, way: facingOf(skin), region, without, ebb, cell: LOOKED, far: { ...deepOf(fade), ...(easy && { FAR: reachOf(fade) }), FADE: fade, REACH: reachOf(fade) } };
}
/** the corrections that bring field onto `skin` as far as it is seen past `others`, about [x, y, z, r] and not `without` such others, `ebb` a way up, the height
 * along it they begin to let go at and over how much: { at(x, y, z), nodes, seen } */
export function likeness(field, skin, others, region, { ahead = [0, 0, 1], without = [], ebb = null, fade = FADE, least = 0.000125, within = 2e-5, coarse = 0.004 } = {}) {
  const { own, name, inBall, counts } = matched(skin, others, region, { ahead, without }), [x, y, z, r] = region, deep = deepOf(fade);
  const near = distanceTo([own], facingOf(own), 0.0015, reachOf(fade));
  // (past where the skin ends it stands off the shapes as it does there, not as its last triangles run on, and lets go smoothly, and where that lies too deep to be this body's)
  const eased = (x) => { const u = Math.max(0, Math.min(1, x)); return 1 - u * u * (3 - 2 * u); }, truth = (px, py, pz) => { const q = near(px, py, pz); if (!q) return null; const f = field(px, py, pz), off = q.past ? -field(...q.hit) : q.d - f; return f + eased((q.past ? Math.hypot(q.d, q.past) : 0) / fade) * eased((Math.abs(off) - deep.DEEP) / (deep.FAR - deep.DEEP)) * (ebb ? eased((ebb[3] - ebb[0] * px - ebb[1] * py - ebb[2] * pz) / ebb[4]) : 1) * off; };
  // (places over it SIDE apart, and FINE where two skins face each other across a fold, as lips and nostrils do)
  const corners = (t) => [0, 1, 2].map((k) => own.points[own.indices[t + k]]), folds = new Map(), fold = (p) => name(...p.map((v) => Math.floor(v / FOLD))), samples = [], put = (p) => { if (counts(p) && Math.abs(field(...p)) < FAR) samples.push(...p); };
  const over = (t, step, use) => { const [a, b, c] = corners(t), long = Math.sqrt(Math.max(...[[a, b], [b, c], [c, a]].map(([p, q]) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2))), n = Math.max(1, Math.ceil(long / step)); for (let i = 0; i <= n; i++) for (let k = 0; k <= n - i; k++) use(a.map((x, e) => x + (i / n) * (b[e] - x) + (k / n) * (c[e] - x))); };
  for (let t = 0; t < own.indices.length; t += 3) { const n = wayOf(corners(t)); over(t, FOLD, (p) => { const f = folds.get(fold(p)); if (!f) folds.set(fold(p), { n, folded: false }); else if (dot(f.n, n) < TURNED) f.folded = true; }); }
  for (let t = 0; t < own.indices.length; t += 3) { if (corners(t).every((p) => !inBall(p, [x, y, z, r + 0.01]))) continue; let folded = false; over(t, FOLD, (p) => (folded ||= folds.get(fold(p)).folded)); over(t, folded ? FINE : SIDE, put); }
  return { ...detailed(field, truth, Float64Array.from(samples), { coarse, least, within, band: FAR }), truth, samples };
}
