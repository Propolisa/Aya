// The head of a face's package cut along the seams of its skin's picture: node exports/face/seams.mjs <who-face folder> ... A corner shared by triangles that lie apart on the
// picture is doubled there, each with its own place on it, or what lies between is drawn across the whole picture. Everything the package has by point goes with it. Run write.mjs after.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const PER = { 'position.f32': 3, 'normal.f32': 3, 'uv.f32': 2, 'skinRest.f32': 4, 'skinLies.f32': 4, 'skinIs.f32': 4, 'skinPaint.f32': 4, 'bones.f32': 4, 'weights.f32': 4 };
// (a triangle that spans this much more of the picture than its size asks for, and at least this share of it, lies over a seam; corners nearer than that are on one side; and a bare strip is a seam up to so many triangles from its edge)
const MORE = 4, LEAST = 0.012, NARROW = 3;
const sub = (a, b) => a.map((v, e) => v - b[e]), dot = (a, b) => a.reduce((s, v, e) => s + v * b[e], 0), apart = (a, b) => Math.hypot(...sub(a, b));

for (const folder of process.argv.slice(2)) {
  const at = join(folder, basename(folder).replace(/-face$/, '')), read = (n, T = Float32Array) => { const b = readFileSync(join(at, n)); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }, write = (n, a) => writeFileSync(join(at, n), Buffer.from(a.buffer, a.byteOffset, a.byteLength));
  const P = read('head.position.f32'), paint = read('head.skinPaint.f32'), I = read('head.index.u32', Uint32Array), points = P.length / 3, place = (v) => [P[3 * v], P[3 * v + 1], P[3 * v + 2]], uv = (v) => [paint[4 * v], paint[4 * v + 1]], corners = (t) => [I[3 * t], I[3 * t + 1], I[3 * t + 2]], sides = [[0, 1], [1, 2], [2, 0]], n = I.length / 3;
  const per = (a, b) => apart(uv(a), uv(b)) / Math.max(apart(place(a), place(b)), 3e-4), all = []; for (let t = 0; t < n; t++) for (const [a, b] of sides) { const r = per(corners(t)[a], corners(t)[b]); if (r > 0) all.push(r); } all.sort((a, b) => a - b); const usual = all[all.length >> 1], torn = (a, b) => per(a, b) > MORE * usual && apart(uv(a), uv(b)) > LEAST;
  // (a corner told no place on the picture lies on none; its triangles, and those over a seam, take theirs from the triangles beside them, from either side of the seam till they meet)
  const none = (v) => paint[4 * v] === 0 && paint[4 * v + 1] === 0, own = (t) => corners(t).map(uv), side = (a, b) => (a < b ? `${a} ${b}` : `${b} ${a}`), beside = new Map(), laid = new Map(), bare = new Set();
  for (let t = 0; t < n; t++) { const c = corners(t); for (const [a, b] of sides) (beside.get(side(c[a], c[b])) ?? beside.set(side(c[a], c[b]), []).get(side(c[a], c[b]))).push(t); if (c.some(none) || sides.some(([a, b]) => torn(c[a], c[b]))) bare.add(t); else laid.set(t, own(t)); }
  const near = (t) => sides.flatMap(([a, b]) => beside.get(side(corners(t)[a], corners(t)[b]))).filter((q) => q !== t);
  // (only where it is narrow: what is bare farther in, as a mouth's inside, is so for good)
  const ring = new Map(), pools = [], met = new Set(); for (const from of bare) { if (met.has(from)) continue; const pool = [from]; met.add(from); for (let i = 0; i < pool.length; i++) for (const q of near(pool[i])) if (bare.has(q) && !met.has(q)) { met.add(q); pool.push(q); } pools.push(pool); }
  const narrow = pools.filter((pool) => { let edge = pool.filter((t) => near(t).some((q) => laid.has(q))); edge.forEach((t) => ring.set(t, 1)); for (let r = 2; edge.length; r++) { edge = [...new Set(edge.flatMap(near))].filter((q) => bare.has(q) && !ring.has(q)); edge.forEach((t) => ring.set(t, r)); } return pool.every((t) => ring.get(t) <= NARROW); }), over = narrow.flat();
  if (!over.length) { console.log(folder, 'no seam to cut'); continue; }
  // (where a place would lie on the picture, were the triangle `t` to run on)
  const runOn = (t, p) => { const [a, b, c] = corners(t), [ua, ub, uc] = laid.get(t), o = place(a), u = sub(place(b), o), w = sub(place(c), o), r = sub(p, o), uu = dot(u, u), uw = dot(u, w), ww = dot(w, w), k = uu * ww - uw * uw; if (k < 1e-20) return null; const g = (ww * dot(r, u) - uw * dot(r, w)) / k, h = (uu * dot(r, w) - uw * dot(r, u)) / k; return [0, 1].map((e) => ua[e] + g * (ub[e] - ua[e]) + h * (uc[e] - ua[e])); };
  for (let left = over.filter((t) => !laid.has(t)); left.length;) {
    const now = []; for (const t of left) { const from = near(t).find((q) => laid.has(q)); if (from === undefined) continue; const c = corners(t), f = corners(from), at = laid.get(from), got = c.map((v) => (f.includes(v) ? at[f.indexOf(v)] : null)), k = got.indexOf(null), m = got.find(Boolean); if (k >= 0) got[k] = !none(c[k]) && apart(uv(c[k]), m) < LEAST ? uv(c[k]) : runOn(from, place(c[k])) ?? m; now.push([t, got]); }
    if (!now.length) break; for (const [t, got] of now) laid.set(t, got); left = left.filter((t) => !laid.has(t));
  }
  // (a corner on a seam shows as much of the picture as those about it that lie on none)
  const seam = new Set(over.flatMap(corners)), about = new Map(); for (let t = 0; t < n; t++) for (const v of corners(t)) if (seam.has(v)) (about.get(v) ?? about.set(v, []).get(v)).push(...corners(t)); const shown = new Map(); for (let r = 0; r < NARROW + 1; r++) for (const v of seam) if (!shown.get(v)) shown.set(v, Math.max(0, ...about.get(v).map((q) => (seam.has(q) ? shown.get(q) ?? 0 : paint[4 * q + 2]))));
  const added = [], places = [], named = new Map(), alike = (a, b) => apart(a, b) < 0.002, first = new Map();
  for (const t of [...seam].length ? Array.from({ length: n }, (_, t) => t) : []) { if (!laid.has(t)) continue; corners(t).forEach((v, k) => { if (!seam.has(v)) return; const to = laid.get(t)[k]; if (!first.has(v)) { first.set(v, to); return; } if (alike(first.get(v), to)) return; const all = named.get(v) ?? named.set(v, []).get(v); let q = all.find((x) => alike(x.to, to)); if (!q) { q = { to, i: points + added.length }; all.push(q); added.push(v); places.push([...to, shown.get(v)]); } I[3 * t + k] = q.i; }); }
  for (const [v, to] of first) paint.set([...to, shown.get(v)], 4 * v);
  const kit = JSON.parse(readFileSync(join(at, 'kit.json'), 'utf8')), grown = (a, size) => { const out = new a.constructor(a.length + size * added.length); out.set(a); added.forEach((v, i) => { for (let e = 0; e < size; e++) out[a.length + size * i + e] = a[size * v + e]; }); return out; };
  for (const [name, size] of Object.entries(PER)) { const a = grown(name === 'skinPaint.f32' ? paint : read(`head.${name}`), size); if (name === 'skinPaint.f32') places.forEach((p, i) => a.set(p, 4 * (points + i))); write(`head.${name}`, a); }
  // (each expression's moves: the head's points, then all the insides of its mouth)
  const moves = read('moves.f32'), K = kit.moves.keys.length, out = new Float32Array(moves.length + 3 * K * added.length); for (let k = 0; k < K; k++) out.set(grown(moves.subarray(3 * points * k, 3 * points * (k + 1)), 3), 3 * (points + added.length) * k); out.set(moves.subarray(3 * points * K), 3 * (points + added.length) * K); write('moves.f32', out);
  write('head.index.u32', I); kit.parts.find((p) => p.name === 'head').count = points + added.length; writeFileSync(join(at, 'kit.json'), JSON.stringify(kit));
  // (what light goes where is tied to each point drawn: write.mjs makes it anew)
  if (existsSync(join(at, 'head.handed'))) rmSync(join(at, 'head.handed')); console.log(folder, over.length, 'triangles over a seam of', n, '|', added.length, 'corners doubled |', n - laid.size, 'bare for good');
}
