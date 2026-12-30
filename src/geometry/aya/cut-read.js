// The haircut a model came with, read off its hair's own geometry: cards or strips followed from root to tip along their texture's
// layout, as far as they are not see-through (of its picture that alone is asked, and only where along a card its hair begins and ends), and from them a field over the head that a groom grows by (groom.js): which way the hair lies, how far
// off the skin its outside is, how long it is, how it leaves the skin, where it is rooted, and where it lies, which is further where it overhangs.
import { insideOf, lineIn } from './scalp.js';
import { skinFrom } from './skull.js';

const { abs, acos, floor, hypot, max, min, PI, round, sign, sqrt } = Math;
const add = (a, b, s = 1) => a.map((v, e) => v + s * b[e]), sub = (a, b) => add(a, b, -1), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = hypot(...a) || 1; return a.map((v) => v / l); }, clamp = (v, a, b) => max(a, min(b, v)), laidOn = (v, n) => add(v, n, -dot(v, n));
const usual = (list, share = 0.5) => { const l = [...list].sort((a, b) => a - b); return l[floor(share * (l.length - 1))]; };

/** the field's cells a side, laid over all ways from the middle of a head as an octahedron unfolds, and what each holds */
export const SIDE = 64;
const KEEPS = ['x', 'y', 'z', 'off', 'long', 'lift', 'grows', 'lies'], MOST = { off: 0.09, long: 0.65, lift: 90 };
const folded = ([x, y, z]) => { const s = abs(x) + abs(y) + abs(z) || 1; let [a, b] = [x / s, z / s]; if (y < 0) [a, b] = [(1 - abs(b)) * (a < 0 ? -1 : 1), (1 - abs(a)) * (b < 0 ? -1 : 1)]; return [(a + 1) / 2, (b + 1) / 2]; };
const unfolded = ([u, v]) => { let [a, b] = [2 * u - 1, 2 * v - 1]; const y = 1 - abs(a) - abs(b); if (y < 0) [a, b] = [(1 - abs(b)) * (a < 0 ? -1 : 1), (1 - abs(a)) * (b < 0 ? -1 : 1)]; return unit([a, y, b]); };

/** the way to the middle of each cell, row by row */
export const cellsOf = (side = SIDE) => Array.from({ length: side * side }, (_, i) => unfolded([((i % side) + 0.5) / side, (floor(i / side) + 0.5) / side]));
/** what a cell holds told as it is kept: [{ way, off, long (m of a usual head), lift (degrees), grows, lies }] for each of cellsOf() */
export function keptOf(cells) {
  const bytes = new Uint8Array(KEEPS.length * cells.length); cells.forEach(({ way, off, long, lift, grows, lies }, i) => bytes.set([...way.map((v) => round(127.5 + 127.5 * v)), round(255 * sqrt(clamp(off / MOST.off, 0, 1))), round(255 * sqrt(clamp(long / MOST.long, 0, 1))), round((255 * lift) / MOST.lift), 255 * grows, 255 * lies], KEEPS.length * i)); return { side: sqrt(cells.length), at: btoa(String.fromCharCode(...bytes)) };
}
/** a number told for each cell, in rows of four in the list `table`, between those about a way `d`, in a shader: lines that end in `cell5`, the number */
export const foldedCode = (d, table, side, told = (v) => v) => { const last = `${side}.0 - 1.0`, corner = (n, x, y) => `vec2 q5${n} = b5 + vec2(${x}.0, ${y}.0); q5${n} = mix(q5${n}, vec2(clamp(q5${n}.x, 0.0, ${last}), ${last} - q5${n}.y), step(q5${n}.x, -0.5) + step(${last} + 0.5, q5${n}.x)); q5${n} = mix(q5${n}, vec2(${last} - q5${n}.x, clamp(q5${n}.y, 0.0, ${last})), step(q5${n}.y, -0.5) + step(${last} + 0.5, q5${n}.y)); int i5${n} = int(q5${n}.x + 0.5) + ${side} * int(q5${n}.y + 0.5);`, of = (n) => told(`${table}[i5${n} / 4][i5${n} % 4]`); return `vec3 s5 = ${d} / max(0.0001, abs(${d}.x) + abs(${d}.y) + abs(${d}.z)); vec2 u5 = vec2(s5.x, s5.z); if (s5.y < 0.0) { u5 = (vec2(1.0) - abs(vec2(s5.z, s5.x))) * mix(vec2(-1.0), vec2(1.0), step(vec2(0.0), u5)); }
  u5 = (0.5 * u5 + vec2(0.5)) * ${side}.0 - vec2(0.5); vec2 b5 = floor(u5); vec2 f5 = u5 - b5; ${corner('a', 0, 0)} ${corner('b', 1, 0)} ${corner('c', 0, 1)} ${corner('d', 1, 1)}
  float cell5 = mix(mix(${of('a')}, ${of('b')}, f5.x), mix(${of('c')}, ${of('d')}, f5.x), f5.y);`; };

// ---- lines along the hairs of a mesh
// (vertices at one place are one: a mesh is split where its texture is)
function weldedOf(P) { const at = new Map(), of = new Uint32Array(P.length / 3); for (let i = 0; i < of.length; i++) { const k = `${round(P[3 * i] * 2e4)} ${round(P[3 * i + 1] * 2e4)} ${round(P[3 * i + 2] * 2e4)}`; if (!at.has(k)) at.set(k, at.size); of[i] = at.get(k); } return of; }
function piecesOf({ positions: P, indices: I }) {
  const of = weldedOf(P), up = new Map(), root = (a) => { let r = a; while (up.has(r) && up.get(r) !== r) r = up.get(r); while (up.get(a) !== r && up.has(a)) { const n = up.get(a); up.set(a, r); a = n; } return r; }, out = new Map();
  for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => of[I[t + k]]); for (const q of [b, c]) { const [x, y] = [root(a), root(q)]; if (x !== y) up.set(x, y); } }
  for (let t = 0; t < I.length; t += 3) { const r = root(of[I[t]]); if (!out.has(r)) out.set(r, []); out.get(r).push(t); } return [...out.values()];
}
// (a line of hair is there where SEEN of the strip of card about it, WIDE of the card, shows)
const ACROSS = [0.12, 0.31, 0.5, 0.69, 0.88], POINTS = 16, SHORT = 0.006, SEEN = 0.25, WIDE = 0.18, ASKED = 48;
const seenOn = (solid, at) => { let from = -1, to = -1; for (let j = 0; j < ASKED; j++) { const s = (j + 0.5) / ASKED; let shows = 0; for (let q = 0; q < 9; q++) shows += solid(at(s, WIDE * (q / 8 - 0.5))) ? 1 / 9 : 0; if (shows >= SEEN) { if (from < 0) from = s; to = s; } } return from < 0 ? null : [max(0.01, from - 0.5 / ASKED), min(0.99, to + 0.5 / ASKED)]; };
/** lines along the hairs of hair meshes [{ positions, uvs, indices, solid(uv): whether it shows there, where it can be asked }], root or tip first as it comes: { lines: [[x, y, z] ...], cards (how many pieces gave any), pieces } */
export function linesOf(meshes) {
  const lines = []; let cards = 0, pieces = 0;
  for (const mesh of meshes) {
    const { positions: P, uvs: U, indices: I } = mesh, all = piecesOf(mesh); pieces += all.length; if (!U) continue;
    // (which of its picture's two ways hairs run is one for a mesh: a card is longer than it is wide)
    const told = all.map((list) => { const box = [[Infinity, -Infinity], [Infinity, -Infinity]]; let [su, sv] = [0, 0]; for (const t of list) { const [a, b, c] = [0, 1, 2].map((k) => I[t + k]), uv = [a, b, c].map((i) => [U[2 * i], U[2 * i + 1]]), p = [a, b, c].map((i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]]); for (const q of uv) for (let e = 0; e < 2; e++) { box[e][0] = min(box[e][0], q[e]); box[e][1] = max(box[e][1], q[e]); }
      const [d1, d2] = [sub(uv[1].concat(0), uv[0].concat(0)), sub(uv[2].concat(0), uv[0].concat(0))], [e1, e2] = [sub(p[1], p[0]), sub(p[2], p[0])], det = d1[0] * d2[1] - d2[0] * d1[1]; if (abs(det) < 1e-12) continue; su += (abs(det) / 2) * hypot(...e1.map((v, e) => (v * d2[1] - e2[e] * d1[1]) / det)); sv += (abs(det) / 2) * hypot(...e1.map((v, e) => (e2[e] * d1[0] - v * d2[0]) / det)); } const area = (box[0][1] - box[0][0]) * (box[1][1] - box[1][0]) || 1; return { list, box, wide: [su, sv].map((s, e) => (s / area) * (box[e][1] - box[e][0])) }; });
    const votes = told.reduce((s, { wide: [u, v], list }) => s + sign(v - u) * list.length, 0), along = votes >= 0 ? 1 : 0;
    for (const { list, box } of told) {
      if (list.length < 4 || box.some(([a, b]) => b - a < 1e-5)) continue; const tris = list.map((t) => [0, 1, 2].map((k) => I[t + k])).map((v) => ({ v, uv: v.map((i) => [U[2 * i], U[2 * i + 1]]) })); let gave = 0;
      const placeAt = (q) => { let best = null, most = -1e-3; for (const { v, uv: [a, b, c] } of tris) { const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (abs(den) < 1e-12) continue; const x = ((b[1] - c[1]) * (q[0] - c[0]) + (c[0] - b[0]) * (q[1] - c[1])) / den, y = ((c[1] - a[1]) * (q[0] - c[0]) + (a[0] - c[0]) * (q[1] - c[1])) / den, w = min(x, y, 1 - x - y); if (w > most) { most = w; best = [0, 1, 2].map((e) => x * P[3 * v[0] + e] + y * P[3 * v[1] + e] + (1 - x - y) * P[3 * v[2] + e]); } } return best; };
      for (const share of ACROSS) { const at = (s, aside = 0) => { const q = [0, 0]; q[along] = box[along][0] + s * (box[along][1] - box[along][0]); q[1 - along] = box[1 - along][0] + clamp(share + aside, 0, 1) * (box[1 - along][1] - box[1 - along][0]); return q; }, ends = mesh.solid ? seenOn(mesh.solid, at) : [0.01, 0.99]; if (!ends) continue; const L = []; for (let j = 0; j < POINTS; j++) { const p = placeAt(at(ends[0] + ((ends[1] - ends[0]) * j) / (POINTS - 1))); if (p) L.push(p); } if (L.length < 5) continue; const steps = L.slice(1).map((p, i) => hypot(...sub(p, L[i]))), long = steps.reduce((a, b) => a + b, 0); if (long < SHORT || max(...steps) > 0.35 * long) continue; lines.push({ line: L, mesh, long, uv: at((ends[0] + ends[1]) / 2) }); gave++; }
      cards += gave > 0;
    }
  }
  return { lines, cards, pieces };
}

// ---- which end is the root: the deeper one, low hair growing down, the same end of the picture for all cards of a mesh as far as they agree, and as its neighbours do
function rooted(lines, head, agreed) {
  const { middle, up, k } = head, off = (p) => head.at(p)[0], told = lines.map((l) => { const a = off(l.line[1]), b = off(l.line.at(-2)), way = unit(sub(l.line.at(-1), l.line[0])), mid = l.line[l.line.length >> 1], low = dot(sub(mid, middle), up) < 0 ? 1.5 * sign(-dot(way, up)) * min(1, 1.5 * abs(dot(way, up))) : 0; return { l, way, mid, seed: clamp((b - a) / 0.004, -1.5, 1.5) + low, s: 0 }; });
  for (const mesh of new Set(lines.map((l) => l.mesh))) { const own = told.filter((q) => q.l.mesh === mesh), clear = own.filter((q) => abs(q.seed) > 0.5), agree = clear.reduce((s, q) => s + sign(q.seed), 0) / (clear.length || 1); agreed.push(agree); for (const q of own) q.seed += 3 * sign(agree) * max(0, 2 * abs(agree) - 0.6); }
  const CELL = 0.015 * k, cells = new Map(), key = (p) => p.map((v) => floor(v / CELL)); told.forEach((q) => { const n = key(q.mid).join(); if (!cells.has(n)) cells.set(n, []); cells.get(n).push(q); q.s = sign(q.seed + 1e-6); });
  const near = told.map((q) => { const c = key(q.mid), found = []; for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) for (const o of cells.get([c[0] + x, c[1] + y, c[2] + z].join()) ?? []) if (o !== q) found.push([hypot(...sub(o.mid, q.mid)), o]); return found.sort((a, b) => a[0] - b[0]).slice(0, 24).map(([, o]) => o); });
  for (let turn = 0; turn < 40; turn++) { let turned = 0; told.forEach((q, i) => { if ((i + turn) % 3 === 0) return; const asks = near[i].reduce((s, o) => { const a = dot(o.way, q.way); return s + a * abs(a) * o.s; }, 0), now = sign(1.2 * q.seed + 0.55 * asks + 1e-6); if (now !== q.s) { q.s = now; turned++; } }); if (!turned) break; }
  return told.map((q) => ({ long: q.l.long, mesh: q.l.mesh, uv: q.l.uv, line: q.s < 0 ? q.l.line.toReversed() : q.l.line }));
}

// ---- the field
// (where head hair begins on anyone; what is rooted further below that, degrees, is a beard)
const USUAL = { hairLine: 0.5, hairTemples: 0.3 }, BEARD = -14, FACE = 100;
const roundIn = ([x, , z]) => (Math.atan2(x, z) * 180) / PI, heightIn = ([, y]) => (Math.asin(clamp(y, -1, 1)) * 180) / PI;
/** how low hair comes near the skin all round a head: its height from the middle of the skull, degrees, every EDGE degrees round from behind over its right and its brow and back */
export const EDGE = 2.5, WAYS = 360 / EDGE; const LOWEST = 0.03, NEAR = 0.008;
/** the height of such an `edge` at a place round a head (degrees, 0 in front, its left above 0) */
export const edgeAt = (edge, round) => { const x = (((round + 180) / EDGE - 0.5) % WAYS + WAYS) % WAYS, i = floor(x); return edge[i] + (x - i) * (edge[(i + 1) % WAYS] - edge[i]); };
function edgeOf(lines, head) {
  const lows = Array.from({ length: WAYS }, () => []); for (const { line } of lines) for (let j = 1; j < line.length; j++) { const steps = Math.ceil(hypot(...sub(line[j], line[j - 1])) / (0.001 * head.k)); for (let q = 0; q <= steps; q++) { const p = add(line[j - 1], sub(line[j], line[j - 1]), q / steps); if (head.at(p)[0] > NEAR * head.k) continue; const d = head.own(unit(sub(p, head.middle))); lows[floor((roundIn(d) + 180) / EDGE) % WAYS].push(heightIn(d)); } }
  const told = lows.map((l) => (l.length > 8 ? usual(l, LOWEST) : null)); if (!told.some((v) => v !== null)) return null;
  // (a way round where none comes near the skin is between those beside it that have some)
  return told.map((v, i) => { if (v !== null) return round(10 * v) / 10; let [a, b] = [1, 1]; while (told[(i - a + WAYS) % WAYS] === null) a++; while (told[(i + b) % WAYS] === null) b++; return round((10 * (told[(i - a + WAYS) % WAYS] * b + told[(i + b) % WAYS] * a)) / (a + b)) / 10; });
}
// (how many hairs are rooted about each place of a beard beside where it is full: as many as THICK of the way up from its thinnest is full, for on a jaw cards lie in many rows and on a lip in one, each counted ROOM m about it, half a card's width. Cards stand in few rows: where the first ROOTS of one lies within LOW m of the skin, some are rooted under it)
const THICK = 0.25, ROOM = 0.002, ROOTS = 0.7, LOW = 0.006;
function thickOf(roots, places) {
  const much = places.map((p) => p && roots.reduce((s, r) => { const d = hypot(...sub(r, p)) / ROOM; return d < 3 ? s + Math.exp(-0.5 * d * d) : s; }, 0)), full = usual(much.filter((v) => v > 0.3), THICK); return much.map((v) => (v ? min(1, v / full) : 0));
}
/** the haircut of hair `meshes` over a `head` (groom.js headOf): { cut (what is kept: fieldOf reads it), line, temples (where its hairline is, as hair.js has them), told: { pieces, cards, lines, roots: the lines that begin on the skin, read: the share of the hair's place on the head that lines run over, filled: the rest, told by those about it } }, or { why } where no line can be followed. Of a `beard`, its head's middle in the jaw, `grows` is how thickly it does at a place, and it has no edge of its own */
export function cutOf(meshes, head, beard = false) {
  const { lines: raw, cards, pieces } = linesOf(meshes), k = head.k; if (cards < 12) return { why: `This model's ${beard ? 'beard' : 'hair'} has no strips that can be followed: only its outline could be read`, told: { pieces, cards, lines: raw.length } };
  const agreed = [], highIn = (d) => insideOf(roundIn(d), heightIn(d), USUAL), lines = rooted(raw, head, agreed).filter(({ line }) => { const d = head.own(unit(sub(line[0], head.middle))); return beard || abs(roundIn(d)) > FACE || highIn(d) > BEARD; }), n = SIDE * SIDE, cell = Array.from({ length: n }, () => ({ passes: [], begins: [] })), dirOf = (p) => unit(sub(p, head.middle)), own = (v) => head.own(v), cellOf = (p) => { const [u, v] = folded(own(dirOf(p))).map((w) => min(SIDE - 1, floor(w * SIDE))); return u + SIDE * v; }, roots = []; let begins = 0;
  for (const { line, long } of lines) {
    // (a card may begin a little over the skin or in it: its first place near that is its root)
    const offs = line.map((p) => head.at(p)[0]), from = offs.findIndex((d) => d < 0.02 * k), root = from < 0 ? -1 : from; if (root >= 0 && root < line.length / 3) { const p = line[root], n1 = unit(head.at(p)[1]), d = unit(sub(line[min(line.length - 1, root + 2)], p)); cell[cellOf(p)].begins.push({ long, lift: (Math.asin(clamp(dot(d, n1), 0, 1)) * 180) / PI }); begins++; }
    for (let j = 0; j < line.length - 1; j++) { const steps = max(1, Math.ceil(hypot(...sub(line[j + 1], line[j])) / (0.003 * k))); for (let q = 0; q < steps; q++) { const p = add(line[j], sub(line[j + 1], line[j]), (q + 0.5) / steps), [off, s] = head.at(p); if (beard && off < LOW && (j + 0.5) / (line.length - 1) < ROOTS) roots.push(add(p, unit(s), -off)); if (off > MOST.off || off < -0.02) continue; const way = laidOn(sub(line[j + 1], line[j]), unit(s)); if (hypot(...way) > 1e-6) cell[cellOf(p)].passes.push({ off, way: own(unit(way)), at: (j + (q + 0.5) / steps) / (line.length - 1) }); } }
  }
  const way = Array.from({ length: n }, () => null), off = new Float32Array(n), long = new Float32Array(n), lift = new Float32Array(n), grows = new Float32Array(n);
  cell.forEach(({ passes, begins: b }, i) => {
    if (passes.length) { const top = usual(passes.map((q) => q.off), 0.85), outer = passes.filter((q) => q.off >= top - 0.004 * k), mean = outer.reduce((s, q) => add(s, q.way), [0, 0, 0]), main = outer.reduce((best, q) => { const c = outer.reduce((s, o) => s + max(0, dot(o.way, q.way)) ** 4, 0); return c > best[0] ? [c, q.way] : best; }, [-1, mean])[1]; way[i] = unit(outer.reduce((s, q) => (dot(q.way, main) > 0.5 ? add(s, q.way) : s), [0, 0, 0])); off[i] = max(0.001, top); }
    if (b.length) { long[i] = beard ? usual(b.map((q) => q.long)) : max(...b.map((q) => q.long)); lift[i] = usual(b.map((q) => q.lift)); }
  });
  // (a way, a height or a length nobody told is told by the nearest that have one, those of one mind)
  const ways = cellsOf(), about = (i, has, share, reach) => { const near = []; for (let j = 0; j < n; j++) if (has(j)) { const a = acos(clamp(dot(ways[i], ways[j]), -1, 1)); if (a < reach) near.push([a, j]); } return near.sort((a, b) => a[0] - b[0]).slice(0, share); };
  const read = way.map((w) => w !== null), hasLong = Array.from(long, (l) => l > 0), REACH = 0.5, lies = Float32Array.from(read, Number), edge = beard ? null : edgeOf(lines, head), thick = beard && thickOf(roots, ways.map((d) => { const far = head.out(d), at = skinFrom(head, far); return at > 0.02 ? add(head.middle, far, at) : null; })); for (let i = 0; i < n; i++) { grows[i] = beard ? thick[i] : edge && heightIn(ways[i]) > edgeAt(edge, roundIn(ways[i])) ? 1 : 0; if (grows[i]) lies[i] = 1; }
  const wayNow = way.slice(), offNow = off.slice(), longNow = long.slice(), liftNow = lift.slice(); for (let i = 0; i < n; i++) { const w = about(i, (j) => read[j], 6, REACH); if (w.length) { const main = way[w[0][1]], own1 = w.filter(([, j]) => dot(way[j], main) > 0.5), sum = own1.reduce((s, [a, j]) => add(s, way[j], 1 / (0.05 + a)), [0, 0, 0]), all = own1.reduce((s, [a]) => s + 1 / (0.05 + a), 0); wayNow[i] = unit(laidOn(sum, ways[i])); offNow[i] = own1.reduce((s, [a, j]) => s + off[j] / (0.05 + a), 0) / all; } const l = about(i, (j) => hasLong[j], 8, REACH); if (l.length) { longNow[i] = usual(l.map(([, j]) => long[j]), 0.75); liftNow[i] = usual(l.map(([, j]) => lift[j])); } }
  // (its hairline and temples as the numbers that say them, by which the scalp under it is shaded)
  const { hairLine: line, hairTemples: temples } = beard ? {} : lineIn(ways.flatMap(([x, y, z], i) => (y > -0.2 && z > -0.2 ? [{ round: (Math.atan2(x, z) * 180) / PI, high: (Math.asin(y) * 180) / PI, hair: grows[i] > 0 }] : [])));
  const place = grows.reduce((s, v) => s + v, 0), kept = keptOf(ways.map((_, i) => ({ way: wayNow[i] ?? [0, 0, 0], off: offNow[i] / k, long: longNow[i] / k, lift: liftNow[i], grows: grows[i], lies: lies[i] })));
  return { cut: { ...kept, ...(beard ? { beard } : { edge }) }, line, temples, told: { pieces, cards, lines: lines.length, roots: begins, agreed: agreed.map((v) => round(100 * abs(v)) / 100), read: read.reduce((s, v, i) => s + (v && grows[i]), 0) / place, long: read.reduce((s, v, i) => s + (hasLong[i] && grows[i]), 0) / place, rows: lines } };
}
const combed = new WeakMap();
/** whether hair read off a model lies up and back from its line over the brow, not down on it */
export function combedBack(read) {
  if (!combed.has(read)) { const at = fieldOf(read), rad = PI / 180; let up = 0; for (let round = -40; round <= 40; round += 10) { const a = round * rad, e = (edgeAt(read.edge, round) + 6) * rad, [x, y, z] = at([Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]).way; up += y * Math.cos(e) - (x * Math.sin(a) + z * Math.cos(a)) * Math.sin(e); } combed.set(read, up > 0); }
  return combed.get(read);
}
/** a kept cut to grow by: at(d), `d` a way from the middle of a head (across, up, ahead; one long): { way (along the skin), off (m, of a usual head), long (m), lift (degrees), grows (whether it is rooted there, 0 to 1), lies (whether any lies there) }. Across a parting it is one side's or the other's, never between */
export function fieldOf({ side, at }) {
  const text = atob(at), B = Uint8Array.from(text, (c) => c.charCodeAt(0)), K = KEEPS.length, got = (i) => { const o = K * i; return { way: [0, 1, 2].map((e) => B[o + e] / 127.5 - 1), off: MOST.off * (B[o + 3] / 255) ** 2, long: MOST.long * (B[o + 4] / 255) ** 2, lift: (MOST.lift * B[o + 5]) / 255, grows: B[o + 6] / 255, lies: B[o + 7] / 255 }; }, all = Array.from({ length: side * side }, (_, i) => got(i));
  // (past the square's rim the fold goes on, half of that side turned round)
  const last = side - 1, cellAt = (x, y) => { if (x < 0 || x > last) [x, y] = [clamp(x, 0, last), last - y]; if (y < 0 || y > last) [x, y] = [last - x, clamp(y, 0, last)]; return all[x + side * y]; };
  return (d) => {
    const [u, v] = folded(d).map((w) => w * side - 0.5), [x, y] = [floor(u), floor(v)], [f, g] = [u - x, v - y], near = [[0, 0, (1 - f) * (1 - g)], [1, 0, f * (1 - g)], [0, 1, (1 - f) * g], [1, 1, f * g]].map(([a, b, w]) => [cellAt(x + a, y + b), w]), first = near.reduce((a, b) => (b[1] > a[1] ? b : a))[0], alike = near.map(([q, w]) => [q, dot(q.way, first.way) > 0.3 ? w : 0]), sum = alike.reduce((s, [, w]) => s + w, 0) || 1, mean = (key) => alike.reduce((s, [q, w]) => s + w * q[key], 0) / sum;
    return { way: unit(alike.reduce((s, [q, w]) => add(s, q.way, w), [0, 0, 0])), off: mean('off'), long: mean('long'), lift: mean('lift'), ...Object.fromEntries(['grows', 'lies'].map((key) => [key, near.reduce((s, [q, w]) => s + w * q[key], 0)])) };
  };
}
// (what of a beard is cheek, by how far aside it is)
const ASIDE = [0.3, 0.7];
/** how thickly a beard grows at a way from the middle of its jaw, its cheeks' line as its record has it: 0.5 as told, more for one that begins lower */
export const thickAt = (read, line = 0.5) => { const field = fieldOf(read); return (d) => { const aside = clamp((abs(d[0]) - ASIDE[0]) / (ASIDE[1] - ASIDE[0]), 0, 1), up = d[1] - 0.8 * (line - 0.5) * aside, l = hypot(d[0], up, d[2]) || 1; return field([d[0] / l, up / l, d[2] / l]).grows; }; };
