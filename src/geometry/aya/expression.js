// SPDX-License-Identifier: CC0-1.0
// A face's expression as numbers: how far each of its parts goes from rest, in heads as its rows are (faces.js), so one learned on a
// head plays on any. Skull, brow bone, eyes, ears and upper teeth are bone or stand on it, and stay.

// each part's side (1 the right, -1 the left, 0 the middle) and its cells: its ends `a` and `b`, the other corner `c` of what bends from
// corner to corner, r1 and r2
export const CELLS = 11;
const SIDED = ['Brow', 'Cheekbone', 'Cheek', 'Jaw', 'Socket', 'Nose Wing', 'Eyelid', 'Nostril', 'Eye Opening'], MIDDLE = ['Barrel', 'Chin', 'Nose Bridge', 'Nose Tip', 'Philtrum', 'Upper Lip', 'Lower Lip', 'Lower Teeth', 'Tongue', 'Mouth Opening', 'Cavity'];
export const PARTS = [...SIDED.flatMap((name) => [{ name, side: 1 }, { name, side: -1 }]), ...MIDDLE.map((name) => ({ name, side: 0 }))];
export const NUMBERS = PARTS.length * CELLS, CORNERED = /Lip|Teeth|Mouth Opening/;
const PLACE = new Map(PARTS.map(({ name, side }, i) => [`${name} ${side}`, i * CELLS]));
/** where a shape's numbers begin, or undefined where it stays */
export const cellsOf = ({ name, side }) => PLACE.get(`${name} ${side}`);

// (lids and lips stop where they meet; and an eye's lid lies over its ball and cornea as it shuts, or those would come through it)
const MEET = 0.006, LID = 0.003, met = (s) => { const wide = Math.max(0, s.r1 + s.r2), t = Math.min(1, wide / MEET), gap = wide * t * t * (3 - 2 * t), middle = (s.r1 - s.r2) / 2; return { ...s, r1: middle + gap / 2, r2: gap / 2 - middle }; };
/** a face's shapes (head.js faceOf) as an expression's numbers move them */
export function expressed(shapes, x) {
  if (!x) return shapes;
  const gone = shapes.map((s) => {
    const at = cellsOf(s); if (at == null) return s;
    const go = (p, k) => p.map((v, e) => v + x[at + k + e]), open = /Eye Opening|Mouth Opening/.test(s.name), out = { ...s, a: go(s.a, 0), b: go(s.b, 3), ...(CORNERED.test(s.name) && { c: go([-s.b[0], s.b[1], s.b[2]], 6) }), r1: s.r1 + x[at + 9], r2: s.r2 + x[at + 10] };
    return open ? met(out) : { ...out, r1: Math.max(1e-3, out.r1), r2: Math.max(1e-3, out.r2) };
  }), named = (list, name, side) => list.find((s) => s.name === name && s.side === side);
  return gone.map((s) => {
    if (s.name !== 'Eyelid') return s; const [was, is] = [shapes, gone].map((l) => named(l, 'Eye Opening', s.side)), [ball, cornea] = ['Eye', 'Cornea'].map((n) => named(gone, n, s.side)), shut = Math.min(1, Math.max(0, 1 - (is.r1 + is.r2) / (was.r1 + was.r2))), over = (p, q) => p.map((v, e) => v + shut * (q[e] - v));
    return { ...s, a: over(s.a, ball.a), b: over(s.b, cornea.a), r1: s.r1 + shut * (ball.r1 + LID - s.r1), r2: s.r2 + shut * (cornea.r1 + LID - s.r2) };
  });
}
/** the same numbers with left and right changed over */
export function mirrored(x) {
  const out = new Float64Array(NUMBERS);
  PARTS.forEach(({ name, side }, i) => {
    const to = i * CELLS, from = side ? cellsOf({ name, side: -side }) : to, bent = CORNERED.test(name);
    for (let k = 0; k < CELLS; k++) { const other = bent && k >= 3 && k < 9 ? (k < 6 ? k + 3 : k - 3) : k; out[to + k] = (k < 9 && k % 3 === 0 ? -1 : 1) * x[from + other]; }
  });
  return out;
}
// what opens, read off its edges: its corners, and how high the middle of each stands over the line between them
const mean = (ps) => ps[0].map((_, e) => ps.reduce((s, p) => s + p[e], 0) / ps.length);
function opened([upper, lower], at) {
  const ends = [upper, lower].flatMap((l) => [l[0], l.at(-1)]).map(at).sort((p, q) => p[0] - q[0]), low = mean(ends.slice(0, 2)), high = mean(ends.slice(2)), over = (l) => { const m = at(l[Math.floor(l.length / 2)]), t = (m[0] - low[0]) / (high[0] - low[0] || 1); return m[1] - low[1] - t * (high[1] - low[1]); }; return { low, high, up: over(upper), down: over(lower) };
}
/** the numbers of the lids' and the mouth's openings put into `x`: `edges` { upper, lower } vertices of each eye and the mouth, at(v) where one rests and by(v) how far it goes, in a head's own
 * frame [right, up, ahead], on its `place` of a `size` (head.js) */
export function openedInto(x, edges, at, by, { chin: _, tall, wide, deep }, size) {
  const heads = (d) => [d[0] / (wide * tall), d[1] / tall, d[2] / (deep * tall)];
  edges.forEach(({ upper, lower }, i) => {
    const l = [upper, lower], a = opened(l, at), b = opened(l, (v) => at(v).map((q, e) => q + by(v)[e])), side = i === 2 ? 0 : Math.sign(a.low[0] + a.high[0]), cell = cellsOf({ name: side ? 'Eye Opening' : 'Mouth Opening', side }), [low, high] = ['low', 'high'].map((k) => heads(b[k].map((q, e) => q - a[k][e]))), put = (k, d) => d.forEach((v, e) => (x[cell + k + e] = v));
    // (an eye's inner corner first; a mouth's right one, then its left)
    if (side) { put(0, side < 0 ? high : low); put(3, side < 0 ? low : high); } else { put(6, low); put(3, high); } x[cell + 9] = (b.up - a.up) / size; x[cell + 10] = -(b.down - a.down) / size;
  }); return x;
}
// ---- a face's parts gone with the flesh about them: GNM's vertices near each of a part's ends, and how much of each
const NEARBY = 0.006, INSIDE_MOUTH = [[/Lower Teeth/, 'teeth'], [/Tongue/, 'tongue']];
/** what each part of a face goes with: `shapes` laid on their place (head.js set), at(v) where a vertex rests in the head's own frame, and which are its `skin`, lower `teeth` and `tongue` */
export function fleshOf(shapes, at, groups) {
  const about = (p, r, of) => { const l = []; let all = 0; for (const v of of) { const q = at(v), far = Math.max(0, Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) - r) / NEARBY; if (far > 3) continue; const w = Math.exp(-far * far); all += w; l.push([v, w]); } return l.map(([v, w]) => [v, w / all]); };
  return PARTS.flatMap(({ name, side }, i) => {
    if (/Opening|Cavity/.test(name)) return []; const s = shapes.find((q) => q.name === name && q.side === side), of = groups[INSIDE_MOUTH.find(([k]) => k.test(name))?.[1] ?? 'skin'], bent = /Lip|Teeth/.test(name), to = (k, p, r) => ({ name, cell: i * CELLS + k, by: about(p, r, of) });
    return [to(0, s.a, s.r1), to(3, s.b, bent ? s.r1 : s.r2), ...(bent ? [to(6, [-s.b[0], s.b[1], s.b[2]], s.r1)] : [])];
  });
}
/** the numbers of a face whose parts go with that flesh, by(v) how far a vertex goes in the head's own frame and sum(i) how far all of the i-th of `flesh` does; its openings by their `edges`, its mouth's hollow with its jaw */
export function goneWith(flesh, edges, at, by, place, size, sum = (i) => flesh[i].by.reduce((s, [v, w]) => { const d = by(v); return s.map((q, e) => q + w * d[e]); }, [0, 0, 0])) {
  const x = new Float64Array(NUMBERS), heads = (d) => [d[0] / (place.wide * place.tall), d[1] / place.tall, d[2] / (place.deep * place.tall)], put = (k, d) => heads(d).forEach((q, e) => (x[k + e] = q));
  flesh.forEach(({ cell }, i) => put(cell, sum(i))); const jaw = sum(flesh.findIndex((f) => f.name === 'Lower Teeth')), hollow = cellsOf({ name: 'Cavity', side: 0 }); for (const k of [0, 3]) put(hollow + k, jaw.map((v) => v / 2)); x[hollow + 9] = x[hollow + 10] = Math.max(0, -jaw[1] / 2) / size; return openedInto(x, edges, at, by, place, size);
}
