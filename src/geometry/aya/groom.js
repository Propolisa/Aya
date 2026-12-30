// SPDX-License-Identifier: CC0-1.0
// A head of hair (hair.js) grown on a head: the middle line of each lock, the coil its hairs turn in about that line, and every hair from those.
// A hair is an elastic rod grown curved. Its curl opens as far as the weight below it pulls it (pulledOpen), so tight coils stand far shorter
// than they are and long waves hang straight on top. All lengths are metres.
import { DENSITY, hairTakes, inPlaits } from './hair.js';
import { framed, inPlait, packedIn, plaitsFor, pointsFor, sectionsOf, strandsOf } from './plaits.js';
import { edgeAt, fieldOf, thickAt } from './cut-read.js';
import { skinFrom } from './skull.js';
import { FILLED, insideOf, insideRead, MIDDLE, SHORTER, softened } from './scalp.js';
import { drawnTo, ropeAt, tieOf, toldEvenly, waved, woundOn } from './tied.js';

// (Pa: bending, Cosmetics 2019 6(2):24, 4.7 to 6.5 GPa; twisting, J. Cosmet. Sci. 2006, 0.6 to 1.1 GPa; how much of the room in hair that lies on hair is hair; how much of a solid beam's stiffness coils that touch keep between them, through how deep a pile; how wide half a hollow is that hair pulled over it bridges, m; how long a layered cut is at its edge beside its middle; and how soon hair on a shoulder turns down it, held by friction, a metre; and by how much more than its own end a hair below the jaw hangs, among longer ones, m)
const BENDS = 5.7e9, TWISTS = 1e9, PACKED = 0.12, SLIPS = 0.25, DEEP = 0.06, HOLLOW = 0.025, SHOULDER = 20, CARRIED = 0.05, LANDS = 0.06, HEAVY = 9.81 * DENSITY * 1000;
/** numbers a guide's point has: its place, how wide its curl is there, the way its curl begins from, and how far round it has gone (radians) */
export const POINT = 8;
export const POINTS = 32;
// (the points of hair that lies free are closer together toward its root, where it curves out of its follicle, the first ROOT m from it: point j of n lies (j / (n - 1)) ** packed along it)
const ROOT = 0.002; export const packedFor = (long, n) => max(1, Math.log(long / ROOT) / Math.log(n - 1));
// (how far a hair stands as its follicle has it before a comb and the hair on it bend it down, beside how far it would stand on its own: by a fifth, as under a hundred times its weight)
const CLAMPED = 0.22;
const { max, min, abs, sqrt, sin, cos, exp, tanh, hypot, PI } = Math;
const clamp = (v, a, b) => max(a, min(b, v)), mix = (a, b, t) => a + (b - a) * t, smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]], by = (a, k) => [a[0] * k, a[1] * k, a[2] * k], unit = (a) => by(a, 1 / (hypot(...a) || 1)), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], laidOn = (a, n) => add(a, n, -dot(a, n));
const chance = (i, k) => { const v = sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); }, bell = (i, k) => sqrt(-2 * Math.log(1e-6 + chance(i, k))) * cos(2 * PI * chance(i, k + 0.5));
// (a wander from -1 to 1 that is its own for each `i`, one bend to each whole `x`)
const wander = (i, k, x) => { const c = Math.floor(x), f = x - c, t = f * f * (3 - 2 * f); return 2 * mix(chance(i + 57 * c, k), chance(i + 57 * (c + 1), k), t) - 1; };

// (the same, through space)
const drift = (p, k) => { const c = p.map(Math.floor), t = p.map((v, e) => { const f = v - c[e]; return f * f * (3 - 2 * f); }), v = (x, y, z) => chance((c[0] + x) * 1.7 + (c[1] + y) * 57.3 + (c[2] + z) * 113.9, k), row = (y, z) => mix(v(0, y, z), v(1, y, z), t[0]); return 2 * mix(mix(row(0, 0), row(1, 0), t[1]), mix(row(0, 1), row(1, 1), t[1]), t[2]) - 1; };

// (a grid with a rim of so many cells more about it, so that what is told of a place near its edge knows it is open beyond)
function padded(at, solid, wide, rim) {
  const cell = solid[3], out = new Float32Array(4 + wide ** 3), low = [0, 1, 2].map((e) => solid[e] - rim * cell); out.set([...low, cell]); const p = [0, 0, 0]; for (let z = 0, i = 4; z < wide; z++) for (let y = 0; y < wide; y++) for (let x = 0; x < wide; x++) { p[0] = low[0] + (x + 0.5) * cell; p[1] = low[1] + (y + 0.5) * cell; p[2] = low[2] + (z + 0.5) * cell; out[i++] = at(p)[0]; } return out;
}
// (a solid with its hollows narrower than twice `r` filled: what is farther than `r` out stays so, and the skin is `r` in from that)
function closed(solid, side, r) {
  const cell = solid[3], n = side ** 3, far = new Float64Array(n), FAR = 1e12; for (let i = 0; i < n; i++) far[i] = solid[4 + i] >= r ? 0 : FAR;
  const line = new Float64Array(side), v = new Int32Array(side), z = new Float64Array(side + 1); for (const [step, a, b] of [[1, side, side * side], [side, 1, side * side], [side * side, 1, side]]) for (let i = 0; i < side; i++) for (let j = 0; j < side; j++) {
    const from = i * a + j * b; let k = 0; for (let q = 0; q < side; q++) line[q] = far[from + q * step]; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < side; q++) { let s; do { const p = v[k]; s = (line[q] + q * q - line[p] - p * p) / (2 * (q - p)); } while (s <= z[k] && --k >= 0); k = max(0, k + 1); v[k] = q; z[k] = k ? s : -Infinity; z[k + 1] = Infinity; }
    k = 0; for (let q = 0; q < side; q++) { while (z[k + 1] < q) k++; far[from + q * step] = (q - v[k]) ** 2 + line[v[k]]; }
  }
  const out = Float32Array.from(solid); for (let i = 0; i < n; i++) if (solid[4 + i] < r) out[4 + i] = min(solid[4 + i], r - cell * sqrt(far[i])); return out;
}

/** a head to grow on: `solid` its distances on a grid (low x, y, z, cell, then `side`³ of them, x fastest), `middle` of its skull, `k` its size beside a usual one, and its own ways */
export function headOf(solid, side, { middle, k = 1, hollows = 0, across = [1, 0, 0], up = [0, 1, 0], ahead = [0, 0, 1] }) {
  const cell = solid[3], reader = (solid, side) => (p) => {
    const q = [0, 1, 2].map((e) => clamp((p[e] - solid[e]) / cell - 0.5, 0, side - 1.001)), c = q.map(Math.floor), f = q.map((v, e) => v - c[e]), o = 4 + c[0] + side * (c[1] + side * c[2]), v = (x, y, z) => solid[o + x + side * (y + side * z)], past = [0, 1, 2].map((e) => (p[e] - solid[e]) / cell - 0.5 - q[e]), out = hypot(...past); 
    const row = (y, z) => [mix(v(0, y, z), v(1, y, z), f[0]), v(1, y, z) - v(0, y, z)], [a, da] = row(0, 0), [b, db] = row(1, 0), [d, dd] = row(0, 1), [e, de] = row(1, 1), lo = mix(a, b, f[1]), hi = mix(d, e, f[1]);
    if (out > 0.01) return [cell * out + max(0, mix(lo, hi, f[2])), by(past, 1 / out)];
    return [mix(lo, hi, f[2]), [mix(mix(da, db, f[1]), mix(dd, de, f[1]), f[2]) / cell, mix(b - a, e - d, f[2]) / cell, (hi - lo) / cell]];
  };
  // (hair lies over hollows, those of a head and where a neck meets its shoulders)
  const at = reader(solid, side), rim = Math.ceil((HOLLOW * k) / cell) + 1, wide = side + 2 * rim, bridged = reader(closed(padded(at, solid, wide, rim), wide, HOLLOW * k), wide); return { at, over: bridged, middle, k, hollows, across, up, ahead, own: (d) => [dot(d, across), dot(d, up), dot(d, ahead)], out: ([x, y, z]) => add(add(by(across, x), up, y), ahead, z) };
}
/** the middle of a skull from between its eyes */
export const middleOf = (eyes, k, up = [0, 1, 0], ahead = [0, 0, 1]) => add(add(eyes, up, 1e-3 * k * MIDDLE[0]), ahead, -1e-3 * k * MIDDLE[1]);

/** what one hair of a record is as a rod: its weight a metre, how it bends and twists, and the rings it is grown in */
export function rodOf(h) {
  const r = 0.5e-6 * h.thick, a = r * sqrt(h.oval), b = r / sqrt(h.oval), bends = (BENDS * PI * a * b ** 3) / 4, twists = (TWISTS * PI * (a * b) ** 3) / (a * a + b * b), angle = Math.asin(h.open), curved = 1000 * h.curl;
  return { weight: HEAVY * PI * a * b, area: PI * a * b, bends, twists, angle, curved, twisted: curved * Math.tan(angle), falls: (bends / (HEAVY * PI * a * b)) ** (1 / 3) };
}
/** how a curl stands that is pulled along by `force`, N: the angle it climbs at and its turns, radians a metre. The least of its bending, its twist and the pull */
export function pulledOpen(rod, force) {
  const { bends: B, twists: C, curved: k, twisted: t } = rod, turns = (p) => (B * k * cos(p) + C * t * sin(p)) / (B * cos(p) ** 2 + C * sin(p) ** 2), costs = (p) => { const w = turns(p); return 0.5 * B * (w * cos(p) - k) ** 2 + 0.5 * C * (w * sin(p) - t) ** 2 - force * sin(p); };
  let lo = rod.angle, hi = PI / 2; for (let i = 0; i < 34; i++) { const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3; if (costs(a) < costs(b)) hi = b; else lo = a; } const p = 0.5 * (lo + hi); return { angle: p, turns: turns(p) };
}
// (asked for at every step: told once for pulls up to `most`)
function openings(rod, most, n = 96) { const all = Array.from({ length: n + 1 }, (_, i) => { const { angle, turns } = pulledOpen(rod, most * (i / n) ** 2); return [sin(angle), cos(angle), turns]; }); return (force) => { const x = n * sqrt(clamp(force / (most || 1), 0, 1)), i = min(n - 1, Math.floor(x)); return all[i].map((v, e) => mix(v, all[i + 1][e], x - i)); }; }

/** which way hair is combed at a place `d` of a head (across, up, ahead; one long): from its whorl or its parting over the top and down the sides, and below a jaw before the shoulders or behind them */
export function combed([x, y, z], { swept, part }, before = false) {
  const front = smooth(-0.1, 0.5, z), top = smooth(mix(0.35, 0.12, front), mix(0.8, 0.42, front), y), much = smooth(0.08, 0.3, abs(part)), to = clamp((x - 0.45 * part) / 0.02, -1, 1), back = min(0, swept);
  if (y < -0.75) return [-0.6 * x, -1, before ? 0.8 : -0.8]; const flat = [mix(0.9 * x * (1 + 0.7 * back), 1.3 * to, much), -0.12, mix(1.6 * swept + 0.9 * (z + 0.62) * (1 - abs(swept)), 1.1 * swept, much)], down = [0.25 * x, -1, 0.35 * max(0, swept) * smooth(-0.3, 0.6, z) - 0.2 + 1.3 * back * smooth(-0.5, 0.3, y)]; return [0, 1, 2].map((e) => mix(down[e], flat[e], top));
}

// (where hair combed to one side meets hair combed to the other over the top, across a head)
const partingAt = ({ swept, part }) => { const much = smooth(0.08, 0.3, abs(part)), spread = 0.9 * (1 + 0.7 * min(0, swept)) * (1 - much), parts = 65 * much; return (parts * 0.45 * part) / (spread + parts); };
// (which way the hair at a place `d` goes: with the fringe, or to either side of the parting; hair within about MIXED m of where they meet goes either way, as a comb leaves it (by eye), and no lock wanders nearer the line than BESIDE of a head's radius)
const MIXED = 0.0025, BESIDE = 0.02, FRINGE = 2, goesWith = (h, d) => (h.fringe > 0 && fringeAt((abs(Math.atan2(d[0], d[2])) * 180) / PI, (Math.asin(clamp(d[1], -1, 1)) * 180) / PI) > 0.5 ? FRINGE : d[0] < partingAt(h) ? -1 : 1), fringeAt = (round, high) => smooth(66, 50, round) * smooth(62, 48, high);
// (parted hair by the hairline over the brow is combed back as much as this beside its own way (by eye), or it would lie on bare skin and fall over the face; what is rooted at the temples falls beside it)
const COMBED = 2.2;
// (the cut read off a model that a record's hair follows, as it lies over a head, swept further by its number; a hair goes with a lock of its own mind where the two sides of a parting meet)
// (how hard tied hair is pulled, times its own weight, drawn back by the fingers and brushed flat)
const PULLED = [1.5, 400], WAVE_POINTS = 9;
// (the wave that leaves in tied hair: { wide (m), turns (radians a metre) }, null where none is to be seen)
function slackOf(h, rod) { if (!(h.tied > 0) || inPlaits(h)) return null; const { angle, turns } = pulledOpen(rod, rod.weight * 1e-3 * h.long * PULLED[0] * (PULLED[1] / PULLED[0]) ** h.combed), wide = cos(angle) / turns; return wide > 2e-4 ? { wide, turns } : null; }
// (how far inside a loose lock counts, more than any hair is; within how far it turns to the way read, and to the height it lies at there, m, and how steeply it may climb to that)
const LONE = 1000, FOLLOWS = 0.006, STEERS = 0.01, CLIMBS = 2.5;
const cuts = new WeakMap(), cutIn = (h) => { if (h.from !== 'read' || !(h.read?.edge || h.read?.beard)) return null; if (!cuts.has(h.read)) cuts.set(h.read, fieldOf(h.read)); return cuts.get(h.read); }, ALIKE = 0.6;
const DOWN = [0, -1, 0], WHOLE = { bend: true, prop: true, comb: true };
/** how far inside its hairline a place `d` of a head is (across, up, ahead; one long), degrees: the line wanders; how thickly hair grows so far inside, 0 to 1: past the line only short hairs, few */
export const edgeOf = (h) => { const read = cutIn(h); if (h.read?.beard && read) { const thick = thickAt(h.read, h.line); return (d) => insideOfAs(thick(d)); } const wanders = (d) => 5 * drift(by(d, 7), 15 + h.own); if (read) return (d) => { const inside = softened(insideRead((Math.asin(clamp(d[1], -1, 1)) * 180) / PI, edgeAt(h.read.edge, (Math.atan2(d[0], d[2]) * 180) / PI)) + h.soft * wanders(d), h.soft); return inside < FILLED ? insideOfAs(smooth(-FILLED, FILLED, inside)) : inside; }; const set = { hairLine: h.line, hairTemples: h.temples, hairNape: h.nape }; return (d) => softened(insideOf((Math.atan2(d[0], d[2]) * 180) / PI, (Math.asin(clamp(d[1], -1, 1)) * 180) / PI, set) + wanders(d), h.soft); }, grownBy = (inside) => max(smooth(-FILLED, FILLED, inside), WISPS * smooth(-15, -3, inside));
// (and how far inside a hairline so much of it grows, 0 to 1)
const WISPS = 0.22, halfway = (v) => 0.5 - sin(Math.asin(1 - 2 * v) / 3), insideOfAs = (much) => (much < 0.01 ? -90 : much < 0.17 ? -15 + 12 * halfway(much / WISPS) : FILLED * (2 * halfway(min(1, much)) - 1));
/** what one hair is so far `inside` a hairline, by its chances c(0 to 3): { short (m, where it is one of the short ones; else 0), fine (how thick beside the record's), own (how far it keeps to itself, not to a lock) } */
export function hairAtEdge(inside, wisps, c) { const short = c(0) < max(1 - smooth(-5, 2, inside), 0.9 * wisps * smooth(12, 0, inside)); return { short: short ? mix(0.004, 0.012 + 0.03 * smooth(-12, 8, inside), c(1) ** 1.2) : 0, fine: short ? mix(0.35, 0.65, c(2)) : mix(0.6, 1, smooth(-6, 6, inside)), own: 1 - smooth(-2, 14, inside) }; }
/** the guides of a head of hair, one a lock, by its record: { count, points, line (POINT numbers a point), turns (along each), long, area (m² of skin each stands for, were it as thickly grown as the record says), room (m² its hairs are spread over), fine (how thick its hairs are beside the record's), near, beside (the guides hairs of its lock may stand between, and those rooted about it whichever way they go), taut (1 where it is tied), props (how much stiffer its hairs are for those they lean on), packs (its point j of n lies (j / (n - 1)) ** packs along it; 0 where it is tied, plaited or a loose lock, its points even), inside (how far inside its hairline it is rooted, degrees), held (how far along it is drawn into a tie or a plait, 0 to 1; 0 where it is not), ropes (which rope of a bun it is wound in past there, -1: none), winds (how much of that rope it goes along, m), tie (where a bun is tied, or null), light (how much of its pigment is gone at its ends, over the record's) }.
 * `points` how many each has, `stands` which of the stand-ins for hairs touching are on: { bend: a lock bends under its weight, prop: coils hold each other up, comb: what is combed close stays there }; `only` 'loose' for the loose strands of tied hair alone */
export function guidesOf(record, head, { points: told = POINTS, stands = WHOLE, lock = 1e-3 * record.lock, only = null } = {}) {
  const h = record, rod = rodOf(h), slack = slackOf(h, rod), points = inPlaits(h) ? pointsFor(h, 1e-3 * h.long, told) : slack ? max(told, Math.ceil((WAVE_POINTS * 1e-3 * h.long * slack.turns) / (2 * PI))) : told, { middle, k } = head, long = 1e-3 * h.long, open = openings(rod, rod.weight * 1.2 * max(long, h.loose ? 1e-3 * h.looseLong : 0)), read = cutIn(h), rough = 0.07 * k, sown = read || h.nape > 0.5 ? 1.96 : 1.75, want = Math.round(((sown + 2) * PI * rough ** 2) / lock ** 2), dense = 1e4 * h.dense, set = { hairLine: h.line, hairTemples: h.temples, hairNape: h.nape };
  const rooted = (d) => { const way = head.out(d), far = skinFrom(head, way), at = add(middle, way, far), n = unit(head.at(at)[1]); return { at, n, d, far, room: far ** 2 / max(0.35, dot(n, way)) }; };
  // (where each lock is rooted, and how much skin it stands for)
  const edge = edgeOf(h), roots = []; for (let i = 0; i < want; i++) {
    const c = (q) => chance(i + 7000 * h.own, q), y = 1 - (sown * (i + c(13))) / want, a = i * 2.399963 + (5 * (c(14) - 0.5)) / sqrt(want), flat = sqrt(max(0, 1 - y * y)), d = [flat * sin(a), y, flat * cos(a)], inside = edge(d), grows = grownBy(inside); if (grows < 0.02) continue;
    const r = rooted(d); roots.push({ ...r, i, round: abs((Math.atan2(d[0], d[2]) * 180) / PI), high: (Math.asin(y) * 180) / PI, inside, fine: 1, grows, room: ((sown * 2 * PI) / want) * r.room });
  }
  // (locks that touch nest in each other's curls, so they turn together over some curls' width; how far the crown's own hair hangs is where a level cut goes)
  const [, C0, turns0] = open(0), nests = 3 * max(lock, C0 / turns0), grow = (r, long, cut = -Infinity, keep = null, points = told) => {
    const c = (q) => chance(r.i + 7000 * h.own, q), goes = goesWith(h, r.d), way = goes === FRINGE ? { swept: 1, part: 0 } : h, before = r.d[2] > 0.1, lift = r.lift ?? (read ? clamp(read(r.d).lift + h.lift - h.read.lift, 0, 90) : h.lift), raised = read ? sin((PI / 180) * max(0, h.lift - h.read.lift)) : 0, whorls = 0.03 + 0.5 * exp(-((r.d[0] ** 2 + (r.d[2] + 0.62) ** 2) / 0.05)), aside = [11, 12].map((q) => whorls * (c(q) - 0.5)), line = partingAt(h), across = (x) => (goes === FRINGE || y0 < 0.3 ? x : goes < 0 ? min(x, line - BESIDE) : max(x, line + BESIDE)), y0 = r.d[1], kept = goes === FRINGE || h.swept > 0 || abs(h.part) < 0.05 ? 0 : COMBED, ends = read && !keep && !r.comb ? 0.5 : 0, comb = r.comb ?? ((o) => { if (read) return head.out(add(read(o).way, [aside[0], 0, aside[1] + h.swept])); const [x, y, z] = o, d = combed([across(x + aside[0]), y, z + aside[1]], way, before); return head.out(kept && z > 0 && y > -0.35 ? add(d, [0, 0, -1], kept * hypot(...d) * smooth(14, 3, edge(o)) * smooth(0.52, 0.32, abs(x))) : d); });
    const [S1, C1, turns1] = open(rod.weight * long), rings = max(1e-5, (C1 / turns1) * smooth(0, 1, (long * turns1) / (4 * PI))), props = stands.prop && !r.comb && !r.body ? SLIPS * C1 ** 4 * tanh((PI * rings ** 2) / lock ** 2) * ((S1 * long) / (1 + (S1 * long) / DEEP) / rings) ** 2 : 0, close = stands.comb ? 1 - lift / 90 : 0, falls = rod.falls ** 3 * (1 + props);
    const rises0 = (PI / 180) * lift, first = unit(laidOn(comb(r.d), r.n)), rises = add(by(first, cos(rises0)), r.n, sin(rises0)); let d = unit(rises), p = add(r.at, r.n, -0.0008), side = unit(laidOn(cross(d, [0.31, 0.2, 0.93]), d)), turned = 2 * PI * drift(by(r.at, 1 / nests), 8 + h.own), on = 0; const opening = r.curl ? openings(rodOf({ ...h, curl: r.curl }), rod.weight * 1.2 * long) : open; const rank = c(3), pack = keep && !(r.body || r.tail || r.long) ? packedFor(long, points) : 0, gone = (j) => long * (pack ? (j / (points - 1)) ** pack : j / (points - 1)), clamped = pack ? CLAMPED * rod.falls : 0, own = exp(0.7 * h.uneven * 0.5 * bell(r.i, 5));
    for (let j = 0; j < points; j++) {
      const s = gone(j), ds = gone(j + 1) - s, rest = long - s, pull = rod.weight * rest * max(0, dot(d, DOWN)), [, C, turns] = opening(pull), w = turns * own * exp(0.5 * h.uneven * wander(r.i, 6, (s * turns) / 12)), pressed = (close ** 2 * smooth(0.04, 0.01, head.over(p)[0]) * C) / (w * 0.004), grown = (C * smooth(0, 1, (s * w) / 5)) / (1 + pressed), wide = grown / w, S = sqrt(1 - grown ** 2), hand = tanh(5 * (wander(r.i, 7, (s * turns) / 16) + 1.3 - 1.1 * h.uneven));
      if (keep) keep.set([...p, wide, ...side, turned], j * POINT); if (p[1] < cut || (ends && s > 0.004 && read(head.own(unit(add(p, middle, -1)))).lies < ends)) return { p, long: s, turned, props, pack }; turned += hand * w * ds;
      // (a comb lays it along the skin and the hair rooted before it, and presses its curls as flat; from a straight root the curl widens as the hair goes round, and it climbs by what is left; it bends as a rod held at its root does under the weight still to come, but over what it lies on it is a line pulled taut, turned only by its weight beside that pull; and it lies on the skin and on the hair rooted before it)
      // (in longer steps past the jaw where it is let hang after: hang.js)
      const most = max(1, Math.ceil((S * ds) / (pack && dot(add(p, middle, -1), head.up) < -0.11 * k ? 0.012 : 0.004))); for (let q = 0; q < most; q++) {
        const step = (S * ds) / most, follows = read && !r.comb, skin = follows ? head.at : head.over, [off, slope] = skin(p), n = unit(slope), low = follows ? 0.0006 + rank ** 0.35 * k * read(head.own(unit(add(p, middle, -1)))).off * smooth(0, 0.015, s) * min(1, h.lift / h.read.lift) + s * raised : 0.0012 + wide * 0.8 + rank * ((r.comb ? 0 : dense) * on * rod.area) / (S * PACKED) + 0.002 * rank + (r.free ?? 0) * k * smooth(0, 0.03, s);
        const held = follows ? (1 - exp(-step / FOLLOWS)) * smooth(0, clamped, s + (q / most) * ds) : stands.comb && off < low + 0.004 + 0.03 * close ? ((1 - exp((-step * (0.3 + close)) / 0.03)) / (1 + props)) * (clamped ? smooth(0, clamped, s + (q / most) * ds) : 1) : 0; if (held > 0) { const o = head.own(unit(add(p, middle, -1))); d = unit(add(by(d, 1 - held), unit(add(unit(laidOn(comb(o), n)), n, follows ? clamp((low - off) / STEERS, -1, CLIMBS) : (-close * max(0, off - low)) / 0.02)), held)); on += step; }
        const lies = off < low + 0.004 + (held > 0 && dot(add(p, middle, -1), head.up) < -0.11 * k ? 0.02 : 0), below = dot(add(p, middle, -1), head.up) < -0.11 * k, taut = below ? SHOULDER : 1 / max(rest, 1e-3), hangs = (rest + (below && !r.comb ? CARRIED : 0)) ** 2 / (2 * falls), lean = Math.acos(clamp(dot(d, DOWN), -1, 1)); if (stands.bend && lean > 1e-4 && !follows) { const less = 2 * Math.atan(Math.tan(lean / 2) * exp(-step * (lies ? min(taut, hangs) : hangs))), t = unit(laidOn(DOWN, d)); d = add(by(d, cos(lean - less)), t, sin(lean - less)); }
        const near = s < 0.01 ? low * smooth(0, 0.01, s) : low, to = add(p, d, step), [there] = skin(to), into = dot(d, n), steep = sqrt((2 * max(0, off - near)) / LANDS); if (there < near && into < 0) d = unit(add(d, n, -into)); else if (s > LANDS && into < -steep) d = unit(add(d, n, -into - steep)); p = add(p, d, step); const [now, up] = skin(p); if (now < near) p = add(p, unit(up), min(near - now, 0.5 * step + (pack ? 0.1 * step : 0.0004)));
      }
      side = unit(laidOn(side, d));
    }
    return { p, long, turned, props, pack };
  };
  const margin = (r) => smooth(0, 24, r.inside), top = (r) => { const front = smooth(-0.1, 0.5, r.d[2]); return smooth(mix(18, 8, front), mix(48, 30, front), r.high); }, cut = h.level > 0.01 ? min(...roots.slice(0, 12).map((r) => grow(r, long).p[1])) : 0;
  if (only === 'loose') roots.length = 0; roots.push(...looseRoots(h, rooted, set)); const whole = roots.length - Math.round(h.loose);
  let tail1 = null;
  // (which locks are tied, from the top down; short hairs of the hairline that do not reach the tie lie back toward it or stand)
  const byHeight = h.tied > 0 ? roots.slice(0, whole).map((r) => r.high).sort((a, b) => b - a) : null, down = byHeight?.[Math.min(whole - 1, Math.floor(h.tied * whole))] ?? Infinity, isTied = (r) => !!byHeight && !r.comb && (h.tied >= 1 || r.high + 12 * (chance(r.i, 27) - 0.5) > down), tie = byHeight && tieOf(h, head, rooted, 1e4 * h.dense * roots.reduce((s, r) => s + (isTied(r) ? r.grows * r.room : 0), 0), rod.area, long);
  const ropes = new Int8Array(roots.length).fill(-1), winds = new Float32Array(roots.length), tiedUp = (r, i, c, keep) => {
    const long1 = long * mix(0.92, 1.05, c(4)) * mix(0.75, 1, margin(r)), came = drawnTo(tie, r, head, long1, c(3)); let line = came.line; if (came.there && long1 - came.gone > 0.01) { const rest = long1 - came.gone; if (h.wound > 0.05) { if (h.wound > 0.95) { ropes[i] = ropeAt(tie, line.at(-1)); winds[i] = rest; } line = line.concat(woundOn(tie, line.at(-1), rest * h.wound, c, 1 - h.combed)); } if (h.wound < 0.95) { if (plaits) { tail1 ??= bundle(add(tie.at, tie.n, 0.6 * tie.band), tie.n, head.own(unit(add(tie.at, middle, -1))), 0.9 * (long - 0.1 * k), 70001); line = line.concat(inPlait(h, tail1, wideOf(tie.all / rod.area), Math.floor(c(28) * strandsOf(h)), rest * (1 - h.wound), c).line.slice(3)); } else line = line.concat(tailOf(r, line.at(-1), rest * (1 - h.wound))); } held[i] = max(0.01, came.gone / long1); }
    // (drawn back slackly a hair keeps much of its own wave, brushed flat next to none: pulled by so many times what it weighs. Locks beside each other wave together)
    const nest = by(r.d, 5); if (slack) line = waved(line, slack, came.gone, (p, past) => (past ? unit(add(p, add(tie.at, tie.n, 0.92 * tie.ball), -1)) : unit(head.at(p)[1])), 4 * drift(nest, 61 + h.own) + 0.2 * bell(i, 62), (s) => 3 * h.uneven * drift(by(r.d, 3 + 8 * s), 63 + h.own));
    return { long: toldEvenly(line, points, keep, r.n, slack ? 0.35 * told : undefined), turned: plaits ? 2 * PI * 9 : 0.35 * 2 * PI * told };
  };
  // (a tail: grown on from the tie, out along the skin's way and then as its weight has it)
  const tailOf = (r, from, rest) => { const tail = new Float32Array(points * POINT); grow({ ...r, at: add(from, tie.n, 0.001), n: tie.n, d: head.own(unit(add(from, middle, -1))), lift: 80, comb: () => add(by(tie.up, -1), unit(add(from, tie.at, -1)), 0.5), tail: true }, rest, -Infinity, tail); return Array.from({ length: points - 1 }, (_, j) => Array.from(tail.subarray((j + 1) * POINT, (j + 1) * POINT + 3))); };
  // (plaits: each section's own line hangs from its middle as one lock would, its hairs' curls bound in it; a braided tail has one, from the tie)
  const bundle = (from, out, d, rest, i, comb) => { const n = POINTS, lead = new Float32Array(n * POINT); grow({ i, at: from, n: out, d, lift: mix(20, 50, h.lift / 90), inside: LONE, round: 90, high: 45, curl: 0.002, body: true, ...(comb && { comb }) }, rest, -Infinity, lead, n); return framed(Array.from({ length: n }, (_, j) => Array.from(lead.subarray(j * POINT, j * POINT + 3))), out); };
  const plaits = inPlaits(h) && whole > 0 && only !== 'loose', parted = plaits && !tie ? sectionsOf(roots.slice(0, whole), plaitsFor(h, 1e4 * h.dense * rod.area * roots.slice(0, whole).reduce((s, r) => s + r.grows * r.room, 0))) : null, bodies = parted?.mids.map((m) => { const r = roots[m]; return bundle(r.at, r.n, r.d, 0.86 * long, 70001 + m, r.d[2] > 0.35 && abs(r.d[0]) < 0.55 ? asideOf(r.d[0] < 0.45 * h.part ? -1 : 1) : null); }), wideOf = (hairs) => sqrt((hairs * rod.area) / (packedIn(h) * (PI / 4)));
  const held = new Float32Array(roots.length), plaitedUp = (r, i, c, keep) => {
    const n = parted.of[i], mid = roots[parted.mids[n]], long1 = long * mix(0.92, 1.04, c(4)), came = drawnTo({ at: mid.at, band: 0.3e-3 * h.plaitWide, all: 1e4 * h.dense * rod.area * 4e-4 }, r, head, long1, c(3)), strand = Math.floor(((Math.atan2(r.at[1] - mid.at[1], r.at[0] - mid.at[0]) / (2 * PI) + 1) % 1) * strandsOf(h)), rest = inPlait(h, bodies[n], 1e-3 * h.plaitWide, strand, long1 - came.gone, c);
    held[i] = max(0.01, came.gone / long1); return { long: toldEvenly(came.line.concat(rest.line.slice(4)), points, keep, r.n), turned: rest.turns * 2 * PI };
  };
  const lines = new Float32Array(roots.length * points * POINT), longs = new Float32Array(roots.length), turns = new Float32Array(roots.length), props = new Float32Array(roots.length), packs = new Float32Array(roots.length); roots.forEach((r, i) => {
    const c = chance(r.i + 7000 * h.own, 4), layered = (read ? (k * read(r.d).long * h.long) / h.read.long : long) * h.sides ** (1 - top(r)) * mix(read ? 1 : SHORTER, 1, margin(r)) * mix(0.92, 1.05, c), keep = lines.subarray(i * points * POINT, (i + 1) * points * POINT); let l = r.long ?? layered; if (read && !r.long) l = min(l, grow(r, l).long); if (!r.long) {
    if (h.level > 0.01) l = mix(layered, max(0.004, grow(r, 1.4 * long, cut + 0.004 * (c - 0.5)).long), h.level); if (goesWith(h, r.d) === FRINGE) l = 1e-3 * h.fringe; }
    const got = isTied(r) ? tiedUp(r, i, (q) => chance(r.i + 7000 * h.own, q), keep) : parted && i < whole ? plaitedUp(r, i, (q) => chance(r.i + 7000 * h.own, q), keep) : grow(r, max(8e-4, l), -Infinity, keep, points); longs[i] = isTied(r) || (parted && i < whole) ? got.long : max(8e-4, l); props[i] = got.props ?? 0; packs[i] = got.pack ?? 0; if (tie && r.from) longs[i] += sweptIn(keep, points, r, r.from * k); turns[i] = abs(got.turned) / (2 * PI);
  });
  return { count: roots.length, points, line: lines, long: longs, turns, props, packs, area: Float32Array.from(roots, (r) => r.grows * r.room), room: Float32Array.from(roots, (r) => r.room), fine: Float32Array.from(roots, (r) => r.fine), ...nearOf(lines, roots.length, points, whole), taut: Uint8Array.from(roots, (r) => +isTied(r)), inside: Float32Array.from(roots, (r) => r.inside), held, ropes, winds, tie: ropes.some((k) => k >= 0) ? tie : null, light: Float32Array.from(roots, (r) => r.light ?? 0), ball: tie && h.wound > 0.95 ? add(tie.at, tie.n, 0.92 * tie.ball) : null, wound: tie?.ball ?? 0 };
}
// (a loose lock comes out of the hair drawn to the tie, `from` m behind where it falls: along the skin and round in an arc; how much longer it is so)
function sweptIn(keep, points, { at, n }, from) {
  const back = unit(laidOn([0, 0.25, -1], n)), told = Array.from({ length: points }, (_, j) => Array.from(keep.subarray(j * POINT, (j + 1) * POINT))), before = Array.from({ length: 8 }, (_, q) => { const s = from * (1 - q / 8); return [...add(add(at, back, s), n, 0.0012 * smooth(0, 0.02, s) - s ** 2 / 0.18), 0, ...told[0].slice(4)]; }), line = before.concat(told);
  for (let q = 0; q < 4; q++) for (let j = 1; j < line.length - 1; j++) for (let e = 0; e < 3; e++) line[j][e] = 0.25 * (line[j - 1][e] + line[j + 1][e]) + 0.5 * line[j][e];
  const far = [0]; for (let j = 1; j < line.length; j++) far.push(far[j - 1] + hypot(...[0, 1, 2].map((e) => line[j][e] - line[j - 1][e]))); let i = 0;
  for (let j = 0; j < points; j++) { const s = (far.at(-1) * j) / (points - 1); while (i < line.length - 2 && far[i + 1] < s) i++; const t = clamp((s - far[i]) / (far[i + 1] - far[i] || 1), 0, 1); keep.set(line[i].map((v, e) => mix(v, line[i + 1][e], t)), j * POINT); }
  return from;
}
// (thin locks left out of tied hair: rooted at the hairline beside its middle, at the temples, before the ears and at the nape, no two as long, a few dozen hairs each;
// those over the brow are parted outward where they are rooted, so they fall beside the eyes; a third of them stand a little off the skin before they do, and one in nine curls)
// (out to a side over the brow, and down once it is past the eyes)
const asideOf = (side) => ([x]) => { const out = smooth(0.5, 0.78, abs(x)); return [side * mix(2, 0.3, out), -1, 0.1]; };
function looseRoots(h, rooted, set) {
  const lead = h.looseLead, all = Array.from({ length: Math.round(h.loose) }, (_, n) => { const c = (q) => chance(n + 90001 + 7000 * h.own, q), at = (n + c(1)) / h.loose; return { n, c, side: n % 2 ? 1 : -1, middle: at < h.looseMiddle, nape: at > 1 - h.looseNape, hairs: 40 + 90 * c(4) ** 1.2 }; });
  // (one or two of a side lead, and never as many or the same on the other; what hair they have more the others have less)
  const more = chance(7000 * h.own, 91) < 0.5 ? 1 : -1, leads = new Set([1, -1].flatMap((side) => all.filter((s) => s.side === side && !s.nape).sort((a, b) => a.c(41) - b.c(41)).slice(0, side === more ? 2 : 1))), sum = (of) => of.reduce((s, q) => s + q.hairs, 0), had = sum([...leads]), rest = clamp(1 - (2 * lead * had) / (sum(all) - had || 1), 0.15, 1);
  return all.map((s) => {
    const { n, c, side, nape } = s, leading = lead > 0 && leads.has(s) ? lead : 0, middle = s.middle || leading > 0.5, there = middle ? mix(16, 30, c(2)) : nape ? mix(135, 178, c(2)) : mix(36, 80, c(2)), round = leading ? mix(there, mix(18, 27, c(2)), leading) : there, high = mix(0.5, 5, c(3)) - insideOf(round, 0, set) - 2 * leading, [a, e] = [round, high].map((v) => (v * PI) / 180);
    const comb = middle ? asideOf(side) : nape ? () => [side * 0.12, -1, -0.25] : () => [side * 0.12, -1, 0.14], free = leading ? 0.004 + 0.003 * leading : !nape && n % 3 === 0 ? 0.006 : 0, curl = !nape && !leading && n % 9 === 4 ? 0.11 : null, room = 9e-6 * (1 + 0.9 * leading) ** 2, hairs = s.hairs * (leading ? 1 + 4 * leading : rest);
    return { ...rooted([side * cos(e) * sin(a), sin(e), cos(e) * cos(a)]), i: 90001 + n, round, high, inside: LONE, fine: mix(0.75, 0.95, c(5)), lift: middle || free ? mix(22, 38, c(6)) : mix(12, 30, c(6)), free, curl, comb, from: nape ? 0 : 0.02 + 0.01 * leading, light: 0.55 * leading, long: 1e-3 * h.looseLong * (1 - h.looseUneven * 0.8 * c(7) ** 0.8 * (1 - 0.7 * leading)), grows: hairs / (1e4 * max(1, h.dense)) / room, room };
  });
}
/** the parts of each guide's hairs that can be seen, as shares of it: all of it, but in a bun only what lies under fewer than DEEP layers of hair */
export function seenOf(groom, record, thick = 1e-6 * record.thick) {
  const { count, points, line, held, ball } = groom, whole = Array.from({ length: count }, () => [[0, 1]]); if (!ball) return whole; const CELL = 0.002, WIDE = 128, DEEP = 4, cells = new Float32Array(WIDE ** 3), at = (q, j) => [0, 1, 2].map((e) => line[(q * points + j) * POINT + e]);
  const cell = (p) => { const [x, y, z] = p.map((v, e) => Math.floor((v - ball[e]) / CELL) + WIDE / 2); return [x, y, z].some((v) => v < 0 || v >= WIDE) ? -1 : x + WIDE * (y + WIDE * z); }, tied = whole.map((_, q) => q).filter((q) => groom.taut[q] && held[q] > 0), first = (q) => Math.ceil(held[q] * (points - 1));
  for (const q of tied) for (let j = first(q) + 1; j < points; j++) { const a = at(q, j - 1), b = at(q, j), l = hypot(...add(b, a, -1)), n = max(1, Math.ceil((2 * l) / CELL)); for (let s = 0; s < n; s++) { const c = cell(add(a, add(b, a, -1), (s + 0.5) / n)); if (c >= 0) cells[c] += (1e4 * record.dense * groom.area[q] * thick * l) / n / CELL ** 3; } }
  const bare = (p) => { const way = unit(add(p, ball, -1)); let over = 0; for (let k = 1; over < DEEP; k++) { const c = cell(add(p, way, k * CELL)); if (c < 0) return true; over += cells[c] * CELL; } return false; };
  for (const q of tied) { const from = first(q) + 1, runs = [[0, from]]; for (let j = from; j < points; j++) if (bare(at(q, j))) { const last = runs.at(-1); if (last[1] >= j - 1) last[1] = min(points - 1, j + 1); else runs.push([j - 1, min(points - 1, j + 1)]); } whole[q] = runs.map((r) => r.map((j) => j / (points - 1))); }
  return whole;
}
// (how many points a part of a hair is told by: its guide's own, and for each turn of a curl as many as keep it within OFF m of round, never more than `perTurn`)
const OFF = 1e-4, toldBy = (groom, g, part, [a, b], { perTurn, least, most }) => { let wide = 0; for (let j = 0; j < groom.points; j++) wide += groom.line[(g * groom.points + j) * POINT + 3] / groom.points; const turning = Math.ceil(min(perTurn, PI * sqrt(wide / (2 * OFF))) * groom.turns[g] * part), lone = groom.inside[g] === LONE; return a > 0 || b < 1 ? max(a > 0 ? 3 : least, Math.ceil((groom.points - 1) * (b - a)) + 1) : clamp(turning, lone ? 40 : least, most); };
/** where along its points a guide is, `t` along it (0 to 1) */
export const pointAt = (groom, g, t) => (groom.points - 1) * (groom.packs[g] ? t ** (1 / groom.packs[g]) : t);
// (hair that lies free has its points where it bends: how many it needs up to each of its guide's, one for each BENT radians its line or its curl turns by)
// (and one drawn `wide`, m, over BROAD may cut its bends by as much more: a chord is as far off as its turn squared)
const BENT = 0.3, BROAD = 0.84e-3;
function needsOf(groom, g, { perTurn, wide: drawn = 0 }) {
  const { points: n, line } = groom, bent = BENT * sqrt(max(1, drawn / BROAD)), at = (j) => { const o = (g * n + j) * POINT; return [line[o], line[o + 1], line[o + 2]]; }, needs = new Float64Array(n); let was = null;
  let wide = 0; for (let j = 0; j < n; j++) wide += line[(g * n + j) * POINT + 3] / n; const each = min(perTurn, PI * sqrt(wide / (2 * OFF))) / (2 * PI);
  for (let j = 1; j < n; j++) { const d = unit(add(at(j), at(j - 1), -1)), turns = was ? Math.acos(clamp(dot(d, was), -1, 1)) / bent : 1, o = (g * n + j) * POINT; needs[j] = needs[j - 1] + max(turns, each * abs(line[o + 7] - line[o + 7 - POINT]), 0.15); was = d; } return needs;
}
/** how many points one of its hairs takes, on average */
export function pointsOf(groom, seen, told = {}) {
  const how = { ...TOLD, ...told }; let sum = 0, all = 0; for (let g = 0; g < groom.count; g++) { all += groom.area[g]; sum += groom.area[g] * (groom.packs[g] ? Math.ceil(needsOf(groom, g, how).at(-1)) + 1 : seen[g].reduce((s, r) => s + toldBy(groom, g, 1, r, how), 0)); } return sum / (all || 1);
}
const TOLD = { perTurn: 10, least: 12, most: 220 };
/** as many hairs as a head's record has it grow */
export const hairsIn = (groom, record) => Math.round(1e4 * record.dense * groom.area.reduce((s, a) => s + a, 0));
/** the hairs of a face but its head's, by what grows at each place: `grows(place)` tells it (hair-areas.js hairAt), `lines` where nose and mouth are, mm from between the `eyes`; as hairsOf has them, and `thick` for each, µm. `share` of them all, `rises` how cold the skin is, 0 to 1 */
export function faceHairsOf(grows, head, eyes, lines, { share = 1, points = 7, rises = 0, own = 1, tries = 400 } = {}) {
  const { middle, k } = head, sizes = [], at = [], takes = [], along = [], thick = [], STEPS = 260, wide = (1.75 * 2 * PI) / (STEPS * STEPS);
  for (let i = 0; i < STEPS * STEPS; i++) {
    const y = 1 - (1.98 * (i + 0.5)) / (STEPS * STEPS), a = i * 2.399963, flat = sqrt(max(0, 1 - y * y)), way = head.out([flat * sin(a), y, flat * cos(a)]), far = skinFrom(head, way); if (!(far > 0.02)) continue;
    const root = add(middle, way, far), n = unit(head.at(root)[1]), seen = head.own(add(root, eyes, -1)).map((v) => (1000 * v) / k), area = (wide * far ** 2) / max(0.35, dot(n, way)); for (const g of grows({ on: 'face', at: seen, lines, normal: head.own(n) })) {
      const much = min(tries, 1e4 * area * g.perCm2 * share); for (let q = 0; q < Math.floor(much) + (chance(i, 40) < much % 1 ? 1 : 0); q++) {
        const c = (e) => chance(i + 7000 * own + 991 * q, 41 + e + g.area.length), b = (e) => bell(i + 991 * q + 7000 * own, 60 + e + g.area.length), east = unit(cross(n, [0.31, 0.2, 0.93])), spot = sqrt(area), from = add(add(root, east, spot * (c(0) - 0.5)), cross(n, east), spot * (c(1) - 0.5)), long = 1e-3 * g.long * k * mix(0.6, 1.1, c(2)), runs = unit(add(unit(laidOn(head.out(g.way), n)), east, 0.18 * b(0))), lift = (PI / 180) * mix(g.lift, max(g.lift, g.raise), rises) * mix(0.75, 1.25, c(3)), bend = 1000 * g.curl * long, turns = 6.283 * c(4), aside = cross(runs, n);
        const [d0, s0] = head.at(from), base = add(from, unit(s0), -d0 - 2e-4); let p = base; for (let j = 0; j < points; j++) { const t = j / (points - 1); if (j) { const up = lift * (1 - 0.55 * t) + 0.3 * bend * t * cos(turns), over = 0.6 * bend * t * sin(turns); p = add(p, unit(add(add(by(runs, cos(up)), n, sin(up)), aside, over)), long / (points - 1)); const [d, s] = head.at(p); if (d < 2e-4) p = add(p, unit(s), 2e-4 - d); } at.push(...p); along.push(t); takes.push(...g.takes); } sizes.push(points); thick.push(g.thick * mix(0.8, 1.2, c(5)));
      }
    }
  }
  return { sizes: Int32Array.from(sizes), at: Float32Array.from(at), takes: Float32Array.from(takes), along: Float32Array.from(along), thick: Float32Array.from(thick) };
}
// (for each guide, up to six about it that run beside it all along, never more than PARTS m further apart than at their roots: hairs stand between those, and none is strung between two that part at a shoulder)
const PARTS = 0.03;
export function nearOf(line, all, points, count = all) {
  const at = (i, j) => { const o = (i * points + j) * POINT; return [line[o], line[o + 1], line[o + 2]]; }, CELL = 0.012, cells = new Map(), key = (p) => p.map((v) => Math.floor(v / CELL)), named = (c) => c.join(); for (let i = 0; i < count; i++) { const n = named(key(at(i, 0))); if (!cells.has(n)) cells.set(n, []); cells.get(n).push(i); }
  const together = (i, q, apart) => [0.25, 0.5, 0.75, 1].every((t) => { const j = Math.round(t * (points - 1)); return hypot(...add(at(q, j), at(i, j), -1)) < apart + PARTS; }), near = new Int32Array(6 * all).fill(-1), beside = new Int32Array(8 * all).fill(-1);
  for (let i = 0; i < count; i++) { const c = key(at(i, 0)), root = at(i, 0), tip = at(i, points - 1), found = [], about = []; for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) for (const q of cells.get(named([c[0] + x, c[1] + y, c[2] + z])) ?? []) { if (q === i) continue; const apart = hypot(...add(at(q, 0), root, -1)); about.push([apart, q]); if (together(i, q, apart)) found.push([apart + 0.3 * hypot(...add(at(q, points - 1), tip, -1)), q, apart]); } for (const [list, into, n] of [[found, near, 6], [about, beside, 8]]) list.sort((a, b) => a[0] - b[0]).slice(0, n).forEach(([, q], e) => { into[n * i + e] = q; }); }
  return { near, beside };
}
// (a place along a guide, on a curve through its points and not on the straight between two: a lock that hangs alone shows its corners)
function curved(line, points, g, t) {
  const x = t * (points - 1), j = min(points - 2, Math.floor(x)), f = x - j, at = (i, e) => line[(g * points + clamp(i, 0, points - 1)) * POINT + e];
  return [0, 1, 2].map((e) => { const [a, b, c, d] = [-1, 0, 1, 2].map((k) => at(j + k, e)); return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))); });
}
// (a loose lock is a few small strands, wider than deep, that turn slowly together, or they would cross as a twisted wire does, and part at the tip; most hairs keep close to the middle of theirs, fewer the further out, and one in five keeps to none and lies between them; a leading lock is three such bands that cross, and a stray or two: where a hair of it lies across it, t along)
// (how much of the way to the middle of its lock a hair goes at most)
const GATHERED = 0.7;
const LOCK = { wide: 0.0017, close: 0.0013, leads: { wide: 0.002, close: 0.0019, apart: 0.0045 } };
// (so wide at the Clumping and Lock Width it was measured at; how much of a Frizz and of Flyaways lies in that already, and how far each takes a hair out of it by the tip, m (by eye, beside photos of dry loose strands))
const AS = { clump: 0.4, lock: 5, frizz: 0.15, stray: 0.03 }, SPREADS = 3, FRAYS = 0.022, FLIES = 0.02, lockOf = (groom, g, record) => { const { wide, close, apart = 0 } = groom.light[g] > 0 ? LOCK.leads : LOCK, k = Math.exp(SPREADS * (AS.clump - record.clump)); return { wide: (k * wide * record.lock) / AS.lock, close: k * close, apart, frays: FRAYS * max(0, record.frizz - AS.frizz), flies: max(0, record.stray - AS.stray) }; };
/** how wide a loose lock is, m, and how many hairs it has */
export const lockTold = (groom, record, g) => { const { wide, close, apart } = lockOf(groom, g, record); return { wide: 2 * (wide + close + apart), hairs: 1e4 * record.dense * groom.area[g] }; };
function inLock(groom, g, c, record) {
  const leads = groom.light[g] > 0, strands = leads ? 9 : 4, { wide, close, apart, frays, flies } = lockOf(groom, g, record), FLAT = 0.5, own = Math.floor(c(40) * strands), s = (q) => chance(100 * g + own, q), at = (2 * PI * own) / strands + 0.4 * bell(100 * g + own, 41), big = wide * sqrt(s(50)), round = 2 * PI * c(42), free = c(46) < 0.2, out = (free ? 1.5 * wide : close) * min(2.2, 0.62 * sqrt(-2 * Math.log(1 - 0.98 * c(43)))), stray = c(44) < 0.06 + flies ? (0.0045 + (flies && FLIES)) * c(45) : 0, winds = ((2 * PI * groom.long[g]) / 0.11) * (mix(0.15, 0.4, chance(g, 58)) + 0.03 * bell(100 * g + own, 51)), waves = mix(1, 2.5, s(52)), tilt = 0.5 * bell(g, 53), part = (2 * PI * (own % 3)) / 3 + 2 * PI * chance(g, 59), fray = [60, 61].map((q) => frays * (0.3 + 1.4 * c(q) ** 2)), wanders = [62, 63].map((q) => mix(0.7, 2.6, c(q))), from = [64, 65].map((q) => 2 * PI * c(q));
  return (t) => {
    const gone = smooth(0, 0.12, t), far = big * (1.9 - gone) * (1 - 0.5 * smooth(0.5, 0.95, t)) * (1 + 0.35 * sin(2 * PI * (t * waves + s(54)))), near = out * (1.5 - 0.5 * gone) * (1 - 0.3 * smooth(0.35, 0.8, t) + 0.35 * smooth(0.8, 1, t)) + stray * t * t, a = at + winds * t, off = free ? 0.35 : 1, x = near * cos(round), y = FLAT * near * sin(round), turn = tilt + 1.1 * t, over = part + 2 * PI * 1.2 * t, [u, v] = leads ? [apart * sin(over), 0.0015 * cos(2 * over)].map((e) => e * smooth(0.02, 0.25, t)) : [0, 0];
    // (a frizzy hair goes its own way out of its lock, the more the nearer its tip)
    const [p, q] = frays ? fray.map((e, k) => e * t ** 1.5 * sin(2 * PI * wanders[k] * t + from[k])) : [0, 0];
    return [off * far * cos(a) + (x + u) * sin(turn) + (y + v) * cos(turn) + p, off * far * sin(a) + (x + u) * cos(turn) - (y + v) * sin(turn) + q];
  };
}
// (a list that only grows, at a place between its entries, and the place where it is so much)
const whereIn = (list, x) => { const j = min(list.length - 2, Math.floor(x)); return mix(list[j], list[j + 1], x - j); }, countIn = (list, v) => { let j = 0; while (j < list.length - 2 && list[j + 1] < v) j++; return j + (v - list[j]) / (list[j + 1] - list[j]); };
// (how often one that stands off by itself turns on its way, and the points each turn takes)
const windsOf = (long) => 3 + long / 0.03, WINDS = 3;
/** what `airy` says of a hair that is with no others */
export const ALONE = 2;
/** `count` hairs of a groom, as lines: { sizes (points of each), fine (how thick each is beside the record's), of (its guide), reach (how far along that it goes, 0 to 1), airy (1 where it stands thinly over the skin, ALONE apart from the others), at (x, y, z of each point), takes (what each point takes a radius, red, green, blue), along (0 to 1) }: `perTurn` points a turn, no more than `most`, and where they are few closer together by the root, where a long step would cut under the skin */
export function hairsOf(groom, record, head, count, { seen = seenOf(groom, record), ...told } = {}) {
  const how = { ...TOLD, ...told };
  const h = record, { line, points, near } = groom, sums = []; groom.area.reduce((s, a, i) => (sums[i] = s + a), 0); const sizes = [], fine = [], of = [], reach = [], airy = [], total = sums.at(-1) ?? 0; if (!total) return { sizes: new Int32Array(0), fine: new Float32Array(0), of: new Int32Array(0), reach: new Float32Array(0), airy: new Uint8Array(0), at: new Float32Array(0), takes: new Float32Array(0), along: new Float32Array(0) };
  let room = 24 * count, at = new Float32Array(3 * room), takes = new Float32Array(3 * room), along = new Float32Array(room), o = 0; const more = (v) => { const w = new Float32Array(2 * v.length); w.set(v); return w; };
  // (how far aside a hair can bend by so long from its root: the shorter it is beside how far it holds itself up, the less)
  const { falls } = rodOf(h), bendsBy = (s) => s * min(1, s / falls);
  const needed = []; const edge = edgeOf(h), { middle } = head, rootOf = (q) => [0, 1, 2].map((e) => line[q * points * POINT + e]), goesOf = (p) => goesWith(h, head.own(unit(add(p, middle, -1))));
  for (let i = 0; i < count; i++) {
    const c = (q) => chance(i + 31 * h.own, q), want = ((i + c(0)) / count) * total; let lo = 0, hi = sums.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (sums[m] < want) lo = m + 1; else hi = m; }
    // (rooted anywhere about a lock, each at a hairline by where it is rooted itself; and then of the lock nearest there)
    const lone = groom.inside[lo] === LONE, from = rootOf(lo), skin = unit(head.at(from)[1]), east = unit(cross(skin, [0.31, 0.2, 0.93])), north = cross(skin, east), top = grownBy(groom.inside[lo] + 7); let spot = from, inside = 90, g = lo;
    for (let q = 0; q < 8; q++) { const off = 6.283 * c(7 + 40 * q), out = (lone ? 0.7 : 1.15) * sqrt(groom.room[lo] * c(8 + 40 * q)); spot = add(add(from, east, out * cos(off)), north, out * sin(off)); if (lone) break; inside = edge(head.own(unit(add(spot, middle, -1)))); if (c(30 + 40 * q) * top < grownBy(inside)) break; }
    if (!lone) { let least = hypot(...add(spot, from, -1)); const goes = goesOf(add(add(spot, east, MIXED * bell(i, 47)), north, MIXED * bell(i, 48))), free = groom.packs[lo] > 0, read = cutIn(h), ownWay = read?.(head.own(unit(add(spot, middle, -1)))).way, alike = (p) => (read ? ownWay.reduce((s, v, e) => s + v * read(head.own(unit(add(p, middle, -1)))).way[e], 0) > ALIKE : goesOf(p) === goes); if (free && !alike(from)) least = Infinity; for (const q of groom.beside.subarray(8 * lo, 8 * lo + 8)) { if (q < 0) break; const far = hypot(...add(spot, rootOf(q), -1)); if (far < least && (!free || alike(rootOf(q)))) { least = far; g = q; } } }
    const others = Array.from(near.subarray(6 * g, 6 * g + 6)).filter((q) => q >= 0), [a, b] = [1, 2].map((q) => others[Math.floor(c(q) * others.length)] ?? g), [root, rootA, rootB] = [g, a, b].map(rootOf), place = add(spot, root, -1), apart = GATHERED * hypot(...place) || 1;
    const { short, fine: thin, own } = lone ? { short: 0, fine: groom.fine[g], own: 0 } : hairAtEdge(inside, groom.taut[g] ? h.wisps : 0.25, (q) => c(31 + q)), u = sqrt(c(3)), w = [1 - 0.75 * u, 0.75 * u * c(4)], loose = c(5) < h.stray, clump = loose ? 0 : h.clump * (1 - own) * (groom.taut[g] ? 1 - 0.8 * h.combed : 1), frizz = max(h.frizz, loose ? 0.6 : 0.5 * own), long = min(short || Infinity, groom.long[g] * (1 - 0.3 * (1 - h.level) * c(6) ** 3)), part = long / groom.long[g], stands = short ? 0.7 * long * c(34) ** 3 : 0, lies = lone ? inLock(groom, g, c, h) : null;
    const phase = 0.5 * bell(i, 9) * (0.4 + 2 * frizz), drift = 1 + 0.12 * frizz * bell(i, 10), wide = max(0.3, 1 + 0.3 * (0.2 + frizz) * bell(i, 11)), strays = [12, 13, 14].map((q) => (loose ? 0.05 * min(long, 0.2) : 0.012 * frizz * min(long, 0.1)) * bell(i, q)), is = { grey: c(15), streak: chance(g + 31 * h.own, 16) }; const paler = groom.light[g] > 0 ? { ...h, ends: max(h.ends, 0.75), endsBleach: max(h.ends > 0 ? h.endsBleach : 0, groom.light[g]) } : h;
    const told = (q, t) => { const x = pointAt(groom, q, t), j = min(points - 2, Math.floor(x)), f = x - j, o = (q * points + j) * POINT; return (e) => mix(line[o + e], line[o + POINT + e], f); };
    for (const run of short ? [[0, 1]] : seen[g]) {
     if (run[0] >= part) break; const free = groom.packs[g] > 0, needs = free ? (needed[g] ??= needsOf(groom, g, how)) : null, upTo = free ? whereIn(needs, pointAt(groom, g, part)) : 0, n = free ? max(4, Math.ceil(upTo) + 1, loose && !lone ? Math.ceil(WINDS * windsOf(long)) + 1 : 0) : toldBy(groom, g, part, short ? [0, 1] : run, how), close = n > 2 * how.least || run[0] > 0 ? 1 : 1.7, [a0, b0] = run.map((v) => (short ? v : min(1, v / part))); sizes.push(n); of.push(g); reach.push(part); airy.push(loose && !lone ? ALONE : +(short > 0 || own > 0.5)); fine.push(thin * mix(0.8, 1.2, c(17))); while (o + n > room) { room *= 2; [at, takes, along] = [at, takes, along].map(more); }
     for (let j = 0; j < n; j++) {
      const share = !free ? mix(a0, b0, (j / (n - 1)) ** close) : j === n - 1 ? 1 : (countIn(needs, (j / (n - 1)) * upTo) / (points - 1)) ** groom.packs[g] / part, t = share * part, [G, A, D] = [told(g, t), told(a, t), told(b, t)], drawn = groom.held[g], gathers = clump * smooth(0.05, 0.9, share), hold = drawn > 0 ? max(gathers, (loose ? 0.8 : 0.97) * smooth(0.3 * drawn, drawn, t)) : min(gathers, bendsBy(share * long) / apart), mid = [0, 1, 2].map((e) => mix(root[e] + w[0] * (G(e) - root[e]) + w[1] * (A(e) - rootA[e]) + (1 - w[0] - w[1]) * (D(e) - rootB[e]), G(e), hold)), e2 = free ? min(0.02, 0.002 + 0.25 * t) : 0.02, F = told(g, min(1, t + e2)), Q = told(g, max(0, t - e2)), way = unit([0, 1, 2].map((e) => F(e) - Q(e))), side = unit(laidOn([G(4), G(5), G(6)], way)), up = cross(way, side), turn = G(7) * drift + phase, r = G(3) * wide, spread = drawn > 0 ? 1 - 0.9 * hold : 1 - GATHERED * hold;
      let p = [0, 1, 2].map((e) => mid[e] + r * cos(turn) * side[e] + r * sin(turn) * up[e] + spread * place[e] + stands * share * skin[e] + strays[e] * share * (0.5 + wander(i, 20 + e, share * windsOf(long)))); if (lone) { const [a, b] = lies(t), C = curved(line, points, g, t); p = [0, 1, 2].map((e) => C[e] + (G(3) * cos(G(7)) + a) * side[e] + (G(3) * sin(G(7)) + b) * up[e]); } const [d, s] = head.at(p); if (share === 0 || d < 4e-4) p = add(p, unit(s), (share ? 4e-4 : -5e-4) - d);
      at.set(p, 3 * o); takes.set(hairTakes(paler, is, 1000 * share * long, 1000 * long), 3 * o); along[o++] = share;
     }
    }
  }
  return { sizes, fine, of, reach, airy, at: at.slice(0, 3 * o), takes: takes.slice(0, 3 * o), along: along.slice(0, o) };
}
