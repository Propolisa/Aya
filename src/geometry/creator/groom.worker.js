// A head of hair grown off the page's thread, as strips to draw: each hair a line of points, two vertices a point.
import { ALONE, guidesOf, hairsIn, hairsOf, headOf, POINT, pointsOf, seenOf as bareOf } from '../aya/groom.js';
import { grownField, offLips, underBeard } from '../aya/beard.js';
import { inPlaits, seenOf } from '../aya/hair.js';
import { hung } from '../aya/hang.js';
import { standIns } from '../aya/stand-ins.js';
import { alongRope, bunOf, hungOn, setOn, strandsOf } from '../aya/sway.js';
import { bentPlaces } from './bent.js';
import { nearHead, nearOf, overClothes, withBun } from './hair-near.js';

const CELL = 0.006, WIDE = 128, SHARES = 64;
// (of as many hairs a lock as these it is told what those not drawn look like, while no more than so many points are made for it)
const LIKE = 12, MADE = 250000;
// (how much light comes to the hair of a bun once it has come undone and hangs, beside what comes to hair that lies on an open head)
const HANGS = 0.8;
const SIZES = { place: 3, way: 3, like: 4, tint: 3, goes: 4, others: 4 };
// (how much light comes to each place past the hair and the head about it, asked every way alike, beside what comes to hair that lies on an open head and has half of all ways free: hair laid in cells, each cell asked, and a place told by those about it that are not in the head)
const WAYS = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => [x, y, z]))).filter((w) => w.some(Boolean)).map((w) => w.map((v) => v / Math.hypot(...w)));
function opened({ at }, wide, head, hidden) {
  const { middle } = head, held = new Float32Array(WIDE ** 3), open = new Float32Array(WIDE ** 3).fill(-1), solid = new Int8Array(WIDE ** 3), of = (v, e) => (v - middle[e]) / CELL + WIDE / 2, index = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= WIDE || y >= WIDE || z >= WIDE ? -1 : x + WIDE * (y + WIDE * z)), cell = (x, y, z) => index(Math.floor(of(x, 0)), Math.floor(of(y, 1)), Math.floor(of(z, 2))), n = at.length / 3, out = new Float32Array(n);
  for (let i = 1; i < n; i++) { const o = 3 * i, l = Math.hypot(at[o] - at[o - 3], at[o + 1] - at[o - 2], at[o + 2] - at[o - 1]), c = cell(at[o], at[o + 1], at[o + 2]); if (c >= 0 && l < 0.05) held[c] += (l * wide) / CELL ** 2; }
  for (const [x, y, z, area] of hidden) { const c = cell(x, y, z); if (c >= 0) held[c] += area / CELL ** 2; }
  const inHead = (c, x, y, z) => (solid[c] ||= head.at([x, y, z].map((v, e) => (v + 0.5 - WIDE / 2) * CELL + middle[e]))[0] < 0 ? 1 : -1) > 0;
  const through = (x, y, z, [a, b, d]) => { let sum = 0; for (let k = 1; k < 24 && sum < 12; k++) { const [p, q, r] = [x + a * k, y + b * k, z + d * k].map(Math.round), c = index(p, q, r); if (c < 0) break; if (inHead(c, p, q, r)) return 0; sum += held[c]; } return Math.exp(-0.5 * sum); };
  const asked = (x, y, z) => { const c = index(x, y, z); if (c < 0) return 1; if (open[c] < 0) open[c] = Math.min(1, (2 * WAYS.reduce((s, w) => s + through(x, y, z, w), 0)) / WAYS.length); return open[c]; };
  for (let i = 0; i < n; i++) { const f = [0, 1, 2].map((e) => of(at[3 * i + e], e) - 0.5), [x, y, z] = f.map(Math.floor); let light = 0, all = 1e-6; for (let k = 0; k < 8; k++) { const c = [k & 1, (k >> 1) & 1, k >> 2], w = c.reduce((p, v, e) => p * (v ? f[e] - Math.floor(f[e]) : 1 - f[e] + Math.floor(f[e])), 1), q = [x + c[0], y + c[1], z + c[2]], own = index(...q); if (own >= 0 && inHead(own, ...q)) continue; light += w * asked(...q); all += w; } out[i] = 0.25 + (0.75 * light) / all; }
  return out;
}
// (the hair of a bun that is not drawn as nothing shows it still keeps the light off the rest: where, and how much of it, m²)
function buried(groom, record, seen) {
  const { points, line, held, area, taut } = groom, out = []; seen.forEach((runs, g) => { if (taut[g]) for (let j = Math.ceil(held[g] * (points - 1)) + 1; j < points; j++) { const t = (j - 0.5) / (points - 1), o = (g * points + j) * POINT; if (!runs.some(([a, b]) => t > a && t < b)) out.push([line[o], line[o + 1], line[o + 2], 1e4 * record.dense * area[g] * 1e-6 * record.thick * (groom.long[g] / (points - 1))]); } }); return out;
}
// (a part of a mesh with only the places its triangles use)
function only({ strips, ...told }, kinds) {
  const to = new Map(); for (const v of strips) if (!to.has(v)) to.set(v, to.size); const out = Object.fromEntries(Object.entries(kinds).map(([k, a]) => { const size = SIZES[k], b = new Float32Array(size * to.size); for (const [v, w] of to) for (let e = 0; e < size; e++) b[size * w + e] = a[size * v + e]; return [k, b]; }));
  return { ...told, ...out, strips: strips.map((v) => to.get(v)) };
}
// (the last head of hair as it was groomed, and it on that head bent into another: not groomed anew, so it stays the hair it is. Its strands alone where its hairs are `drawn` by the card)
let last = null;
function bentOn({ bend, scene, drawn }) {
  const { place, way, sways, bun, middle, ball, wound, reach, worn, flip, free } = last, bent = (told, at) => (bend ? bentPlaces(bend, told, at, 2) : { places: told, ways: at }), one = (at) => (bend ? Array.from(bentPlaces(bend, at).places) : at), lined = (told) => (bend ? { ...told, line: bentPlaces(bend, told.line).places } : told), at = ball && one(ball), bare = nearHead(scene, middle, reach + 0.03), shapes = withBun(bare, at, wound), hair = !drawn && bent(place, way), strands = lined(sways);
  const near = free ? null : nearOf(withBun(overClothes(bare, worn), at, wound)), knot = bun && lined(bun.sways), tie = knot && bend && bentPlaces(bend, knot.at, knot.n); if (tie) Object.assign(knot, { at: Array.from(tie.places), n: Array.from(tie.ways) }); const wrapped = !drawn && bun && bent(bun.place, bun.way), placed = (told) => told && { place: Float32Array.from(told.places), way: Float32Array.from(told.ways) };
  return { ...placed(hair), sways: { ...strands, hung: free ? setOn(strands, flip) : hungOn(strands, near, flip), shapes }, bun: bun && { ...placed(wrapped), sways: { ...knot, hung: setOn(knot, flip), shapes: bare } } };
}
self.onmessage = ({ data }) => { if (!data.again) { grow(data); return; } try { self.postMessage({ id: data.id, ...(last?.id === data.again && bentOn(data)) }); } catch (e) { self.postMessage({ id: data.id, error: e.message }); } };
const grow = ({ id, solid, side, frame, record: asked, points, flip, scene, worn, beard, undone }) => {
  try {
    const head = headOf(solid, side, frame), record = beard ? { ...asked, from: 'read', read: offLips(asked.from === 'read' && asked.read?.beard ? asked.read : grownField(head, beard.eyes, beard.low), head, beard.eyes, beard) } : asked, free = !inPlaits(record), grown = guidesOf(record, head), strands = strandsOf(grown, record, head), bare = scene && nearHead(scene, frame.middle, strands.reach + 0.03), shapes = bare && withBun(bare, grown.ball, grown.wound), near = bare ? nearOf(withBun(overClothes(bare, worn), grown.ball, grown.wound)) : null, { groom, sways } = free ? hung(grown, strands, near ?? head.over, head) : { groom: grown, sways: strands }, all = hairsIn(groom, record), one = record.thick * 1e-6, seen = undone ? bareOf({ ...groom, ball: null }, record) : bareOf(groom, record), few = (told) => Math.min(all, Math.floor(points / pointsOf(groom, seen, told))), plain = { perTurn: 7, least: 9 }, told = { ...plain, wide: (one * all) / (few(plain) || 1) }, count = few(told), each = Math.max(1, Math.min(Math.ceil((LIKE * groom.count) / (count || 1)), Math.floor(all / (count || 1)), Math.floor(MADE / points))), made = hairsOf(groom, record, head, count * each, { ...told, seen }), wide = (one * all) / (count || 1);
    const tinted = new Float32Array(made.takes.length); for (let o = 0; o < tinted.length; o += 3) tinted.set(seenOf(made.takes.subarray(o, o + 3)), o);
    const { drawn, from: starts, ways, open, tint: seen3, spread, begins, ends, past, apart, at } = standIns(made, opened(made, wide / each, head, buried(groom, record, seen)), each, wide / one, (g) => wide > 1.5 * one && groom.packs[g] > 0, wide > 1.5 * one ? wide : 0, tinted, undone && ((k, t) => { const g = made.of[k]; return groom.ropes[g] >= 0 ? 10 * groom.ropes[g] + alongRope(groom, g, t * made.reach[k]) : 0; }) || undefined), n = ways.length / 3, place = new Float32Array(6 * n), way = new Float32Array(6 * n), like = new Float32Array(8 * n), tint = new Float32Array(6 * n), rods = free ? setOn(sways, flip) : hungOn(sways, near, flip), goes = new Float32Array(8 * n), bun = free ? bunOf(groom, record) : null, winds = bun && new Float32Array(8 * n).fill(-1), others = new Float32Array(8 * n), of = new Uint32Array(2 * n), roots = new Float32Array(3 * drawn.length), ranks = new Float32Array(drawn.length), from = new Uint32Array(drawn.length); let o = 0, i = 0;
    // (hairs that stand apart are drawn as wide as they lie, with the gaps between them)
    for (const q of drawn) { const size = made.sizes[q], alone = made.airy[q] === ALONE, full = alone ? one : wide, over = made.airy[q] && !alone ? Math.max(1, apart[i] / full) : 1, many = Math.max(1, Math.round((over * full) / one)), own = 0.5 * over * full * made.fine[q], g = made.of[q], reach = made.reach[q], lead = sways.leads[g], on = (t) => (sways.points - 1.001) * (t * reach) ** (1 / (sways.packs[lead] ?? 1)), kind = 2 + 0.99 * ((i * 0.618034) % 1); ranks[i] = kind % 1; roots.set(at.slice(3 * o, 3 * o + 3), 3 * i); of.fill(i, 2 * o, 2 * (o + size)); from[i++] = o; for (let j = 0; j < size; j++, o++) { const p = starts[q] + j, d = ways.slice(3 * o, 3 * o + 3), on1 = j === size - 1 ? past[i - 1] : 0, seen = seen3.slice(3 * o, 3 * o + 3), t = made.along[p]; for (let k = 0; k < 2; k++) { const v = 2 * o + k; for (let e = 0; e < 3; e++) { place[3 * v + e] = at[3 * o + e] + on1 * d[e]; way[3 * v + e] = d[e]; tint[3 * v + e] = seen[e] * open[o]; } others.set([spread[o], begins[i - 1], ends[i - 1], 1 - 1 / over], 4 * v); like.set([k ? many : -many, own * (1 - 0.6 * t ** 4), t, kind], 4 * v); goes.set([lead, lead, on(t), 0], 4 * v); if (bun && groom.ropes[g] >= 0) { const gone = alongRope(groom, g, t * reach); if (gone > 0 && undone) for (let e = 0; e < 3; e++) tint[3 * v + e] = seen[e] * Math.max(HANGS, open[o]); if (gone > 0) winds.set([groom.ropes[g], groom.ropes[g], Math.min(bun.points - 1.001, ((bun.points - 1) * gone) / bun.rest), 0], 4 * v); } }
 } }
    // (those that thin to nothing last come first, so the fewer hairs a far head shows are the first of its strips; then those drawn as thin as they are)
    const airy = (h) => +(made.airy[drawn[h]] > 0), order = Array.from(ranks.keys()).sort((a, b) => airy(a) - airy(b) || ranks[a] - ranks[b]), wound = (v) => winds?.[4 * v] >= 0 && winds[4 * v + 8] >= 0;
    const laid = (mine) => { const strips = new Uint32Array(6 * (n - drawn.length)), shows = new Uint32Array(SHARES + 1); let s = 0, dense = 0; for (const h of order) { for (let j = 0; j < made.sizes[drawn[h]] - 1; j++) { const v = 2 * (from[h] + j); if (!mine(v)) continue; strips.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], s); s += 6; } if (!airy(h)) { dense = s; shows.fill(s, Math.ceil(ranks[h] * SHARES)); } } return { strips: strips.slice(0, s), dense, shows }; };
    // (what is wound in a bun is a mesh of its own, that goes with the bun's ropes. They keep off the head alone: off the ball that loose hair slides over, their own, they would be pushed out of themselves)
    const { strips, dense, shows } = laid((v) => !wound(v)), wide1 = 0.5 * wide * made.fine.reduce((m, v) => Math.max(m, v), 0), bunned = bun && { ...only(laid(wound), { place, way, like, tint, goes: winds, others }), wide: wide1, sways: { ...bun, hung: setOn(bun, flip), shapes: bare } };
    if (!beard && !undone && bare) last = { id, place: place.slice(), way: way.slice(), sways, bun: bunned && { place: bunned.place, way: bunned.way, sways: bun }, middle: frame.middle, ball: grown.ball, wound: grown.wound, reach: strands.reach, worn, flip, free };
    self.postMessage({ id, place, way, like, tint, goes, others, of, roots, told: beard && underBeard(record, head), sways: { ...sways, hung: rods, shapes }, bun: bunned, strips, dense, shows, wide: wide1, hairs: count, all }, [place, way, like, tint, goes, others, of, roots, strips].map((b) => b.buffer));
  } catch (e) { self.postMessage({ id, error: e.message }); }
};
