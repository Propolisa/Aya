// A head of hair as strands that swing: which of its guides are solved, what they weigh and how they bend, and which of
// them each other guide goes along with. Their centre lines alone are solved: a curl's give is in how its line bends and stretches.
import { hungRods, setRods } from '../cloth/rods.js';
import { edgeOf, lockTold, packedFor, POINT, pointAt, rodOf } from './groom.js';
import { gluedOf } from './hair.js';
import { ropesOf, TWIST } from './tied.js';

const { atan2, cos, floor, hypot, max, min, PI, sin, sqrt } = Math, GRAVITY = 9.81;
/** how many hairs a strand stands for: they slide on each other, so it bends as they do by themselves, that many times as hard as one */
const HAIRS = 50;
// (hairs that slide bend as many do, glued into one body as many times as that again)
const stiffOf = (record) => 1 + (HAIRS - 1) * gluedOf(record);
// (what hairs rubbing on those about them take of a whole head's speed a second, by eye; a loose lock has none about it, and the air alone stops it)
const RUBS = 1;
// (how much of each the air or water reaches: in a whole head by eye; of a lock no more than would reach one solid thing as wide, going GOES m/s past air of AIR m²/s, each drawn at as kernels.js drag has it)
const OPEN = 0.2, GOES = 0.5, AIR = 1.5e-5, drawn = (wide) => wide * (1 + 10 * ((GOES * wide) / AIR) ** (-2 / 3)), openOf = ({ wide, hairs }, fibre) => min(1, drawn(wide) / (hairs * drawn(fibre)));
// (how little hair stretches: as many times its own weight as it bears for its whole length again)
const TIGHT = 150, SHORTEST = 0.03;
// (how far a lock lying on the hair under it gives as it bears its own weight there, m, and how deep that hair is)
const GIVES = 0.0001, DEEP = 0.035, HOLDS = 0.5 * (GRAVITY / GIVES);
// (how far off a skin a loose lock keeps, and a lock of a whole head, on the hair under it, m)
const OFF = { loose: 0.002, whole: 0.01 };
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], smooth = (a, b, x) => { const t = max(0, min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** what a hair of a rod wound in rings `wide` m in radius, `turns` radians a metre of its line, is as a straight one: its weight, N/m, bending, N m², and stretch, N, and how many times as long it can get */
export function coilOf({ weight, bends, twists }, wide, turns) {
  const climbs = atan2(1, wide * turns), s = sin(climbs), c = cos(climbs), slack = (wide ** 2 * (c * c / twists + s * s / bends)) / s;
  return { weight: weight / s, bends: s / ((1 + s * s) / (2 * bends) + (c * c) / (2 * twists)), stretch: slack > 0 ? 1 / slack : Infinity, opens: 1 / s };
}

/** the strands of a groom to solve, at most `most` of `points` points: { count, points, line (x, y, z a point), weight (kg/m), bends, stretch (one a strand), fibre (how thick one hair is, m, what it weighs, kg/m, and how open it stands on average), opens (how open each strand's do beside that), rubs (what rubbing takes of their speed, 1/s), off (how far they keep off a skin, m), reach (the furthest any goes from the middle of the head, m), rests (a point: how hard the hair it lies on holds it in place, 1/s²; it is on that within its hairline), packs (a strand's points, as a guide's), and for each guide `leads` (the strand it goes along with, -1 where it stays with the head), keeps (how much of the bend it was combed in each point keeps at rest: none below the jaw, where hair only lies as it fell, and of a lock left out of tied hair only as far as hair holds itself up from where that lets it go) } */
export function strandsOf(groom, record, head, { most = 256, points = 16 } = {}) {
  const { count: all, points: n, line } = groom, rod = rodOf(record), at = (g, t) => { const x = pointAt(groom, g, t), i = min(n - 2, floor(x)), f = x - i, o = POINT * (g * n + i); return [0, 1, 2].map((e) => line[o + e] + f * (line[o + POINT + e] - line[o + e])); };
  const free = Array.from({ length: all }, (_, g) => g).filter((g) => !groom.taut[g] && groom.long[g] > SHORTEST), marks = new Map(free.map((g) => [g, [0, 0.3, 0.6, 1].flatMap((t) => at(g, t))])), apart = (a, b) => { const p = marks.get(a), q = marks.get(b); let s = 0; for (let e = 0; e < 12; e++) s += (p[e] - q[e]) ** 2; return sqrt(s); };
  // (each next the one furthest from those chosen)
  const stiff = stiffOf(record), chosen = [], off = new Map(free.map((g) => [g, Infinity])); while (chosen.length < min(most, free.length)) { let next = free[0], far = -1; for (const [g, d] of off) if (d > far) { far = d; next = g; } chosen.push(next); for (const g of free) off.set(g, min(off.get(g), apart(g, next))); }
  // (each goes with one, the nearest as they lie: between two that part before and behind a shoulder its hairs would be strung over it)
  const leads = new Int32Array(all).fill(-1); for (const g of free) { let least = Infinity; chosen.forEach((q, s) => { const d = apart(g, q); if (d < least) { least = d; leads[g] = s; } }); }
  const out = { count: chosen.length, points, line: new Float64Array(3 * chosen.length * points), weight: [], bends: [], stretch: [], off: record.tied > 0.5 ? OFF.loose : OFF.whole, reach: 0, rests: new Float32Array(chosen.length * points), keeps: new Float32Array(chosen.length * points), leads, packs: chosen.map((g) => (groom.packs[g] ? packedFor(groom.long[g], points) : 1)) }, edge = edgeOf(record), { middle } = head;
  const lone = record.tied > 0.5, wide = 1e-6 * record.thick; out.rubs = lone ? 0 : RUBS; const open = chosen.map((g) => (lone ? openOf(lockTold(groom, record, g), wide) : OPEN)), mean = open.reduce((s, v) => s + v, 0) / (open.length || 1); out.fibre = [wide, rod.weight / GRAVITY, mean]; out.opens = open.map((v) => v / mean);
  // (all it weighs pulls no coil longer than its hair)
  chosen.forEach((g, s) => { const p = Array.from({ length: n }, (_, i) => at(g, i / (n - 1))), d = [0]; for (let i = 1; i < n; i++) d.push(d[i - 1] + hypot(...p[i].map((v, e) => v - p[i - 1][e]))); const long = d[n - 1]; for (let i = 0; i < points; i++) out.line.set(at(g, (i / (points - 1)) ** out.packs[s]), 3 * (s * points + i)); const ring = line[POINT * (g * n + (n >> 1)) + 3], coil = coilOf(rod, ring, (groom.turns[g] * 2 * PI) / max(long, 1e-3)); out.weight.push((HAIRS * coil.weight) / GRAVITY); out.bends.push(HAIRS * coil.bends * stiff * (1 + groom.props[g])); const whole = coil.weight * long; out.stretch.push(HAIRS * min(max(coil.stretch, whole / max(coil.opens - 1, 1e-9)), TIGHT * whole)); });
  for (let i = 0; i < out.rests.length; i++) { const p = Array.from(out.line.subarray(3 * i, 3 * i + 3)), d = p.map((v, e) => v - middle[e]), l = hypot(...d); out.rests[i] = (GRAVITY / GIVES) * smooth(-4, 3, edge(head.own(d.map((v) => v / l)))) * smooth(DEEP, 0.6 * DEEP, head.over(p)[0]); const s = floor(i / points), gone = groom.long[chosen[s]] * ((i % points) / (points - 1)) ** out.packs[s]; out.keeps[i] = record.sets * (lone ? smooth(2 * rod.falls, rod.falls, gone) : smooth(-0.13, -0.09, dot3(d, head.up) / head.k)); out.reach = max(out.reach, l); }
  return out;
}
// (how hard a tie holds each point of a bun where it is wound, 1/s²; how many points a rope of it is told by; how far off a skin its middle keeps, of its half width)
const WOUND = 4000, ROPE = 24, ASIDE = 0.8;
/** how far along its bun's rope the place `t` of lock `g` is, m; under 0 it has not come to the tie. (It twists about the rope, so it is longer than what it goes along) */
export const alongRope = ({ winds, held, long }, g, t) => { const drawnIn = (held[g] * winds[g]) / (1 - held[g]); return ((t * long[g] - drawnIn) / (long[g] - drawnIn)) * winds[g]; };
/** a bun as the ropes it is wound of, strands as strandsOf's: at rest as they are wound, so without a tie they fall from that as a tail that keeps some of it; `rests` is what the tie holds each point with, `at` and `n` where that is and its way out of the skin, `shut` how much of what goes by its ropes meet while they are wound (as the ball they make, not each for itself), `twists` how far its hairs go about a rope a metre along it (radians, right-handed), `past` how much hair hangs from it (kg). Null where none is wound */
export function bunOf(groom, record) {
  const { tie, winds } = groom; if (!tie) return null; const rod = rodOf(record), rests = winds.filter((m) => m > 0), rest = max(...rests), lines = ropesOf(tie, rest, 1 - record.combed, ROPE), hairs = tie.all / rod.area / lines.length, wide = 1e-6 * record.thick, kg = (hairs * rod.weight) / GRAVITY, half = sqrt((hairs * rod.area) / (0.5 * PI));
  const line = Float64Array.from(lines.flat(2)), all = lines.length * ROPE, bent = Float64Array.from(line, (v, i) => { const j = floor(i / 3) % ROPE; if (!j || j === ROPE - 1) return 0; const way = (q) => { const w = [0, 1, 2].map((e) => line[3 * (q + 1) + e] - line[3 * q + e]), l = hypot(...w); return w[i % 3] / l; }, p = floor(i / 3); return way(p) - way(p - 1); }), one = (v) => lines.map(() => v);
  return { count: lines.length, points: ROPE, line, bent, weight: one(kg), bends: one(hairs * rod.bends * stiffOf(record)), stretch: one(TIGHT * kg * GRAVITY * rest), off: ASIDE * half, reach: 0, rests: new Float32Array(all).fill(WOUND), keeps: new Float32Array(all).fill(1), leads: null, packs: one(0), rubs: 6, fibre: [wide, rod.weight / GRAVITY, min(1, drawn(2 * half) / (hairs * drawn(wide)))], opens: one(1), shut: min(1, (PI * tie.ball ** 2) / (lines.length * rest * 2 * half)), twists: (-2 * PI) / TWIST, rest, at: tie.at, n: tie.n, band: tie.band, ball: tie.ball, tension: record.tieTension, wound: record.tieWound, tieWide: record.tieWide, tieThick: record.tieThick, tieColour: record.tieColour, past: kg * lines.length * (rests.reduce((s, v) => s + v, 0) / rests.length) };
}
/** strands that were let hang (hang.js) as rods, at rest as bent as their hair keeps, in a space that is `flip` (-1) times theirs across */
export const setOn = ({ line, points, weight, bends, stretch, bent, opens }, flip = 1) => { const across = (v, i) => (i % 3 ? v : flip * v); return setRods(line.map(across), points, bent.map(across), (s) => ({ weight: weight[s], bends: bends[s], stretch: stretch[s], open: opens[s] })); };
/** strands laid out as rods that hang as they lie on a body (cloth/rods.js), `near(place)` how far off it and the way out, in a space that is `flip` (-1) times theirs across */
export function hungOn(sways, near, flip = 1) {
  const { line, points, rests, off, weight, bends, stretch } = sways, out = ([x, y, z]) => [flip * x, y, z];
  return hungRods(line.map((v, i) => (i % 3 ? v : flip * v)), points, (s) => ({ weight: weight[s], bends: bends[s], stretch: stretch[s] }), 2, (i) => { if (rests[i] > HOLDS) return true; if (!near) return null; const [d, way] = near(Array.from(line.subarray(3 * i, 3 * i + 3))), l = hypot(...way); return d < off && l > 0 ? out(way.map((v) => v / l)) : null; });
}
