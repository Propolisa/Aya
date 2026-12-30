// SPDX-License-Identifier: CC0-1.0
// What a character's own mesh shows of its face, seen from straight ahead: its eyeballs, how much of them its lids leave
// open, and the crease its lips meet in. In a head's own frame, [out to its right, up, ahead]; fitBody's `known`.

import { solve } from './solve.js';

const EYE = { wide: [0.012, 0.052], out: [0.012, 0.085], up: [-0.02, 0.2], round: 0.62, deep: 0.2, alike: 0.006, aside: 0.03 }, STEP = 0.0003, NOT_SKIN = /hair|lash|brow|beard/i;
/** a mesh's pieces, each its triangles joined by where its vertices lie */
export function pieces({ points, indices }) {
  const N = points.length, seen = new Map(), root = Array.from({ length: N }, (_, i) => i), find = (a) => { while (root[a] !== a) a = root[a] = root[root[a]]; return a; };
  points.forEach((p, v) => { const k = p.map((x) => Math.round(x * 2e4)).join(); if (seen.has(k)) root[find(v)] = find(seen.get(k)); else seen.set(k, v); });
  for (let t = 0; t < indices.length; t += 3) { root[find(indices[t])] = find(indices[t + 1]); root[find(indices[t + 1])] = find(indices[t + 2]); }
  const out = new Map(); for (let v = 0; v < N; v++) { const r = find(v); (out.get(r) ?? out.set(r, []).get(r)).push(v); } return [...out.values()];
}
const boxOf = (ps) => [Math.min, Math.max].map((f) => [0, 1, 2].map((e) => ps.reduce((s, p) => f(s, p[e]), ps[0][e])));
/** a window seen from ahead, `step` a pixel: how far ahead the nearest thing stands at each, and which mesh's which triangle */
export function seenFrom(meshes, [x0, y0, x1, y1], step = STEP) {
  const W = Math.ceil((x1 - x0) / step), H = Math.ceil((y1 - y0) / step), ahead = new Float64Array(W * H).fill(-Infinity), of = new Int32Array(W * H).fill(-1), at = new Int32Array(W * H).fill(-1);
  meshes.forEach(({ points, indices }, n) => { for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => points[indices[t + k]]), X = [a, b, c].map((p) => (p[0] - x0) / step), Y = [a, b, c].map((p) => (y1 - p[1]) / step); if (Math.max(...X) < 0 || Math.min(...X) >= W || Math.max(...Y) < 0 || Math.min(...Y) >= H) continue;
    const area = (X[1] - X[0]) * (Y[2] - Y[0]) - (Y[1] - Y[0]) * (X[2] - X[0]); if (Math.abs(area) < 1e-9) continue;
    for (let y = Math.max(0, Math.floor(Math.min(...Y))); y <= Math.min(H - 1, Math.ceil(Math.max(...Y))); y++) for (let x = Math.max(0, Math.floor(Math.min(...X))); x <= Math.min(W - 1, Math.ceil(Math.max(...X))); x++) { const u = ((x - X[0]) * (Y[2] - Y[0]) - (y - Y[0]) * (X[2] - X[0])) / area, v = ((X[1] - X[0]) * (y - Y[0]) - (Y[1] - Y[0]) * (x - X[0])) / area; if (u < 0 || v < 0 || u + v > 1) continue; const z = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]), i = y * W + x; if (z > ahead[i]) { ahead[i] = z; of[i] = n; at[i] = t; } }
  } });
  return { W, H, ahead, of, at, place: (x, y) => [x0 + x * step, y1 - y * step, ahead[y * W + x]] };
}
/** an opening's corners and how far its edges stand off the line between them, from the pixels it shows: the corner
 * nearest the nose first */
export function openingIn(seen, shown) {
  const cols = new Map(); for (let y = 0; y < seen.H; y++) for (let x = 0; x < seen.W; x++) if (shown(y * seen.W + x)) { const c = cols.get(x) ?? cols.set(x, [y, y]).get(x); c[0] = Math.min(c[0], y); c[1] = Math.max(c[1], y); }
  const xs = [...cols.keys()].sort((a, b) => a - b); if (xs.length < 8) return null;
  const end = (x) => { const [a, b] = cols.get(x); return seen.place(x, Math.round((a + b) / 2)); }, [p, q] = [end(xs[0]), end(xs.at(-1))].sort((a, b) => Math.abs(a[0]) - Math.abs(b[0])), rise = ([x, y]) => y - p[1] - ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0]);
  return { inner: p, outer: q, up: Math.max(...xs.map((x) => rise(seen.place(x, cols.get(x)[0])))), low: -Math.min(...xs.map((x) => rise(seen.place(x, cols.get(x)[1])))) };
}
/** the crease lips meet in, from its middle out: { corner, middle }, or null where there is none; `ahead(x, y)` how far ahead
 * a face stands, `foot` where its nose ends */
export function creaseIn(ahead, foot, reach) {
  const step = 0.0005, notch = (x, from, to) => { let best = 0, where = null; for (let y = from; y > to; y -= step) { const z = ahead(x, y), near = (d) => Math.max(...[2, 4, 6, 8].map((k) => ahead(x, y + d * k * step))), dip = Math.min(near(1), near(-1)) - z; if (dip > best && isFinite(dip)) { best = dip; where = y; } } return { best, where }; };
  const mid = notch(0.001, foot - 0.09 * reach, foot - 0.62 * reach); if (mid.best < 0.0006) return null;
  let last = { x: 0.001, y: mid.where }, gone = 0; for (let x = 0.0015; x < 0.75 * reach && gone < 5; x += step) { const { best, where } = notch(x, last.y + 0.0035, last.y - 0.0035); if (best > 0.0005) { last = { x, y: where }; gone = 0; } else gone++; }
  return { corner: [last.x, last.y, ahead(last.x, last.y)], middle: [0, mid.where, ahead(0.001, mid.where)] };
}
/** the plane a face is its own mirror image about, over a head's frame: { turn, aside }, how far round and how far off its middle
 * (at the depth of its ears): a model's head may be bound a little askew */
export function mirrorOf(points, ear = 0) {
  const CELL = 0.005, SPAN = 512, cells = new Map(), whole = (v) => Math.floor(v / CELL) + SPAN / 2, key = (i, j, k) => (i * SPAN + j) * SPAN + k; for (const p of points) { const k = key(...p.map(whole)); (cells.get(k) ?? cells.set(k, []).get(k)).push(p); }
  const every = Math.ceil(points.length / 500), some = points.filter((_, i) => i % every === 0), near = (x, y, z) => { const i = whole(x), j = whole(y), k = whole(z); let best = CELL * CELL; for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (let c = k - 1; c <= k + 1; c++) for (const q of cells.get(key(a, b, c)) ?? []) { const d = (q[0] - x) ** 2 + (q[1] - y) ** 2 + (q[2] - z) ** 2; if (d < best) best = d; } return Math.sqrt(best); };
  const off = ([turn, aside]) => { const c = Math.cos(turn), s = Math.sin(turn); return some.reduce((sum, [x, y, z]) => { const d = 2 * ((x - aside) * c + (z - ear) * s); return sum + near(x - d * c, y, z - d * s); }, 0); };
  let at = [0, 0], best = off(at); for (let step = [0.02, 0.002]; step[0] > 5e-4; ) { let moved = false; for (const e of [0, 1]) for (const way of [1, -1]) { const to = [...at]; to[e] += way * step[e]; const v = off(to); if (v < best) { best = v; at = to; moved = true; } } if (!moved) step = step.map((v) => v / 2); }
  return { turn: at[0], aside: at[1] };
}
// the ball an eye is, by its sides and back: { at, r }; its front may stand out, a cornea's, or lie flat, and then the ball ends there
// (and a little short of there, for the cornea such a one has not)
const FRONT = 0.45, ROOM = 1.06;
function ballOf(points, front, r) {
  const own = points.filter((p) => p[2] < front - FRONT * r), n = own.length || 1, c = [0, 1, 2].map((e) => own.reduce((s, p) => s + p[e], 0) / n), A = Array.from({ length: 4 }, () => [0, 0, 0, 0]), g = [0, 0, 0, 0];
  for (const p of own) { const row = [...p.map((v, e) => 2 * (v - c[e])), 1], d = p.reduce((s, v, e) => s + (v - c[e]) ** 2, 0); row.forEach((u, i) => { g[i] += u * d; row.forEach((v, j) => (A[i][j] += u * v)); }); }
  const [x, y, z, k] = solve(A, g), R = Math.sqrt(Math.max(0, k + x * x + y * y + z * z)); return own.length > 12 && Math.abs(R - r) < 0.25 * r ? { at: [c[0] + x, c[1] + y, Math.min(c[2] + z, front - ROOM * R)], r: R } : null;
}
const mean = (a, b) => a.map((v, e) => (v + (e ? b[e] : -b[0])) / 2);
/** a head's face among all its meshes' pieces, { mesh, vertices } of its skin and its two `eyes` { mesh, vertices, at, r }
 * (its right first): the eyes the roundest pair alike on either side, and the skin the piece that lies closest about them, so
 * no hood, hair, mask or glasses; or null where it has no eyes of their own. meshes [{ name, points (in its head's frame), indices }] */
export function faceIn(meshes) {
  const all = meshes.flatMap((m, mesh) => (NOT_SKIN.test(m.name ?? '') ? [] : pieces(m)).filter((vs) => vs.length > 15).map((vs) => { const [lo, hi] = boxOf(vs.map((v) => m.points[v])); return { mesh, vs, size: hi.map((v, e) => v - lo[e]), at: lo.map((v, e) => (v + hi[e]) / 2), hi }; }));
  const round = all.filter(({ size: [w, h, d], at }) => Math.min(w, h) > EYE.wide[0] && Math.max(w, h) < EYE.wide[1] && Math.min(w, h) > EYE.round * Math.max(w, h) && d > EYE.deep * w && Math.abs(at[0]) < EYE.out[1] && at[1] > EYE.up[0] && at[1] < EYE.up[1]);
  let eyes = null; for (const a of round) for (const b of round) { if (a.at[0] - b.at[0] < 2 * EYE.out[0] || Math.abs(a.at[0] + b.at[0]) > EYE.aside) continue; const off = Math.hypot(a.at[1] - b.at[1], a.at[2] - b.at[2]) + Math.abs(a.size[0] - b.size[0]); if (off < EYE.alike && a.size[0] > (eyes?.[0].size[0] ?? 0)) eyes = [a, b]; }
  if (!eyes) return null;
  const rim = eyes.flatMap(({ at, size }) => Array.from({ length: 16 }, (_, i) => [at[0] + 0.5 * size[0] * Math.cos(i * 0.3927), at[1] + 0.5 * size[1] * Math.sin(i * 0.3927), at[2]])), near = ({ mesh, vs }) => rim.reduce((s, q) => s + Math.sqrt(vs.reduce((m, v) => { const p = meshes[mesh].points[v]; return Math.min(m, (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2); }, 1)), 0) / rim.length;
  const skin = all.filter((p) => !eyes.includes(p) && p.vs.length > 150 && p.size[0] > 0.08).map((p) => ({ p, d: near(p) })).sort((a, b) => a.d - b.d)[0]; if (!skin) return null;
  // (`middle`, how far off its bone a face's middle is: a bone may stand aside)
  return { middle: (eyes[0].at[0] + eyes[1].at[0]) / 2, mesh: skin.p.mesh, vertices: new Set(skin.p.vs), eyes: eyes.map(({ mesh, vs, at, size, hi }) => ({ mesh, vertices: new Set(vs), ...(ballOf(vs.map((v) => meshes[mesh].points[v]), hi[2], Math.max(size[0], size[1]) / 2) ?? { at: [at[0], at[1], hi[2] - Math.max(size[0], size[1]) / 2], r: Math.max(size[0], size[1]) / 2 }) })) };
}
/** what that face shows: `eye` { at, r }, `lids` { inner, outer, up, low } and `mouth` { corner, middle }, of its right side, both
 * sides' mean; `foot` where its nose ends */
export function shownBy(meshes, face, { chin, tall }, foot) {
  const out = {}, only = (mesh, vertices) => ({ points: meshes[mesh].points, indices: Array.from({ length: meshes[mesh].indices.length / 3 }, (_, t) => [...meshes[mesh].indices.slice(3 * t, 3 * t + 3)]).filter(([v]) => vertices.has(v)).flat() }), skin = only(face.mesh, face.vertices), views = face.eyes.map((e) => { const w = e.r + 0.004, view = seenFrom([skin, only(e.mesh, e.vertices)], [e.at[0] - w, e.at[1] - w, e.at[0] + w, e.at[1] + w]); return openingIn(view, (i) => view.of[i] === 1); }), [a, b] = face.eyes, R = (a.r + b.r) / 2;
  out.eye = { at: mean(a.at, b.at), r: R };
  if (views[0] && views[1]) { const [p, q] = views; out.lids = { inner: mean(p.inner, q.inner), outer: mean(p.outer, q.outer), up: (p.up + q.up) / 2, low: (p.low + q.low) / 2 }; }
  if (foot != null) { const px = 0.0004, x0 = -0.2 * tall, y1 = foot + 0.02 * tall, view = seenFrom([skin], [x0, chin, -x0, y1], px), at = (x, y) => { const i = Math.round((x - x0) / px), j = Math.round((y1 - y) / px); return i < 0 || j < 0 || i >= view.W || j >= view.H ? -Infinity : view.ahead[j * view.W + i]; }, both = creaseIn((x, y) => Math.max(at(x, y), at(-x, y)), foot, 0.28 * tall); if (both) out.mouth = both; }
  return out;
}
