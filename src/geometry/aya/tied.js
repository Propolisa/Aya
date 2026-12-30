// SPDX-License-Identifier: CC0-1.0
// Hair tied up: each lock drawn taut over the head to the tie, as thick there as the hairs that have come together, and from the tie wound about
// itself into a bun, whose size is that of its hair, or let fall as a tail.
const { max, min, sqrt, sin, cos, hypot, PI } = Math, clamp = (v, a, b) => max(a, min(b, v)), mix = (a, b, t) => a + (b - a) * t, smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]], by = (a, k) => [a[0] * k, a[1] * k, a[2] * k], unit = (a) => by(a, 1 / (hypot(...a) || 1)), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], laidOn = (a, n) => add(a, n, -dot(a, n));
// (how much of the room in hair drawn taut, in a tie and wound in a bun is hair; m between places along a lock; the ropes of a bun, m along one to a turn of its twist, and how many of its widths it climbs a turn)
const TAUT = 0.35, BOUND = 0.6, WOUND = 0.5, STEP = 0.003, ROPES = 3, CLIMBS = 3.2;
/** how far along a rope its hairs go once about it, m */
export const TWIST = 0.09;
// (how much of its wave a hair keeps twisted in among others)
const TWISTED = 0.25;

/** where a head's hair is tied: { at, n (out of the skin), across, up, band (how wide the tie), ball (how wide the bun is), hairs, area } for so many hairs of an `area` (m²) each `long` */
export function tieOf(h, head, rooted, hairs, area, long) {
  const high = mix(-0.42, 1.25, h.tieHigh), r = rooted([0, sin(high), -cos(high)]), across = head.across, all = hairs * area, spare = max(0.02, long - 0.13 * head.k); return { ...r, across, up: unit(cross(r.n, across)), all, band: sqrt(all / (PI * BOUND)), ball: ((3 * all * spare) / (4 * PI * WOUND)) ** (1 / 3) };
}
/** a lock from its root to the tie, laid on the skin over what is drawn there before it, `rank` how high in that it lies, 0 to 1; as places STEP apart, no longer than `long`, and whether it came there */
export function drawnTo(tie, r, head, long, rank) {
  const line = [add(r.at, r.n, -0.0008)]; let p = line[0], gone = 0; while (gone < long) {
    const to = add(tie.at, p, -1), far = hypot(...to); if (far < tie.band + STEP) return { line, there: true, gone }; const [off, slope] = head.over(p), n = unit(slope), pile = tie.all / (2 * PI * max(tie.band, far) * TAUT), low = 0.0008 + rank * min(pile, 0.03) * smooth(0, 0.03, gone), d = unit(add(unit(laidOn(to, n)), n, clamp((low - off) / 0.006, -0.8, 0.8)));
    p = add(p, d, STEP); const [now, up] = head.at(p); if (now < 0.0006 && gone > 0.004) p = add(p, unit(up), 0.0006 - now); line.push(p); gone += STEP;
  }
  return { line, there: false, gone };
}
// (one rope of a bun, `k`: how it is wound, a step at a time, so many as are asked for. A place on it is on its ball, `out` from the middle, going `along`)
function* wound(tie, k, slack) {
  const wide = sqrt(tie.all / (ROPES * PI * WOUND)), R = tie.ball - wide, mid = add(tie.at, tie.n, 0.92 * tie.ball), leans = 0.1 + 0.2 * slack, axis = unit(add(add(tie.n, tie.across, leans * cos(2.1 * k + 0.8)), tie.up, leans * sin(2.1 * k + 0.8))), u = unit(laidOn(tie.across, axis)), v = cross(axis, u);
  for (let a = (2 * PI * k) / ROPES - PI, b = -0.95; ; ) { const ring = max(0.3, cos(b)), out = add(by(add(by(u, cos(a)), v, sin(a)), ring), axis, sin(b)); yield { a, wide, out, along: unit(add(by(u, -sin(a)), v, cos(a))), at: add(mid, out, R) }; a += STEP / (R * ring); b = min(1.15, b + (CLIMBS * wide * STEP) / (2 * PI * R * ring * R)); }
}
/** the middle of each rope of a bun with `rest` m past its tie, `points` places from the tie on as far apart along it: what its hairs go with as it swings and comes undone */
export const ropesOf = (tie, rest, slack, points) => Array.from({ length: ROPES }, (_, k) => { const line = [], rope = wound(tie, k, slack); for (let gone = 0; gone < rest; gone += STEP) line.push(rope.next().value.at); return Array.from({ length: points }, (_, j) => { const x = (j / (points - 1)) * (line.length - 1), i = min(line.length - 2, Math.floor(x)); return add(by(line[i], 1 - (x - i)), line[i + 1], x - i); }); });
/** which rope of a bun a lock is of that comes to its tie at `from` */
export const ropeAt = (tie, from) => { const rel = add(from, tie.at, -1); return Math.floor(((Math.atan2(dot(rel, tie.up), dot(rel, tie.across)) + PI) / (2 * PI)) * ROPES) % ROPES; };
/** the rest of a lock wound in a bun from where it came to the tie. What is past the tie is ROPES ropes, each twisted on itself and wound round the way out of the skin, up from the tie and in at the
 * top; a lock keeps its place in its rope. Wound slackly (`slack`, 0 to 1) the ropes cross more, some locks stand out of them in loops and some ends come out */
export function woundOn(tie, from, rest, c, slack = 0) {
  const k = ropeAt(tie, from), depth = sqrt(c(20)), round = 2 * PI * c(21), loops = c(22) < 0.16 * slack ? { from: rest * (0.15 + 0.6 * c(23)), long: 0.03 + 0.04 * c(24), high: 0.004 + 0.009 * c(25) } : null, comes = c(26) < 0.45 * slack ? 0.012 + 0.025 * c(27) : 0, line = [], rope = wound(tie, k, slack);
  for (let gone = STEP; gone < rest; gone += STEP) {
    const { a, wide, out, along, at: middle } = rope.next().value, side = cross(along, out), turn = round + (2 * PI * gone) / TWIST, swells = 1 + 0.18 * slack * sin(2.3 * a + 1.9 * k), loop = loops ? loops.high * sin(PI * clamp((gone - loops.from) / loops.long, 0, 1)) : 0, free = comes ? smooth(rest - comes, rest, gone) : 0, off = wide * depth * swells, t = smooth(0, 0.03, gone);
    line.push(add(by(from, 1 - t), add(add(middle, out, off * sin(turn) + loop + 0.6 * comes * free), side, off * cos(turn)), t));
  }
  return line;
}
/** a tied lock's line with the wave its hairs still want, as far as it is not pulled out of them: `wave` { wide (m, how far to a side), turns (radians a metre) }, from its root, but where the band
 * holds it, `tied` m along, and on again in what is past that. `outOf(p, past)` says which way is out of what it lies on: it waves along that and stands off it, never in; `at` its phase, `strays(s)` how that wanders */
export function waved(line, { wide, turns }, tied, outOf, at, strays) {
  let s = 0; return line.map((p, i) => { const next = line[min(line.length - 1, i + 1)], last = line[max(0, i - 1)]; if (i) s += hypot(...add(p, last, -1)); const free = smooth(0.004, 0.03, s) * smooth(0.002, 0.03, Math.abs(s - tied)) * (s > tied ? TWISTED : 1); if (!free) return p;
    const way = unit(add(next, last, -1)), out = outOf(p, s > tied), side = unit(cross(way, out)), turn = at + turns * s + strays(s); return add(add(p, side, free * wide * sin(turn)), out, 0.35 * free * wide * (1 + cos(turn))); });
}
/** a line of places evenly told by `points` of them, each with the way its frame begins from: as POINT numbers of groom.js, its curl drawn out */
export function toldEvenly(line, points, keep, n, turned = 0.35 * points) {
  const far = [0]; for (let i = 1; i < line.length; i++) far.push(far[i - 1] + hypot(...add(line[i], line[i - 1], -1))); const whole = far.at(-1); let i = 0, side = n;
  for (let j = 0; j < points; j++) { const s = (whole * j) / (points - 1); while (i < line.length - 2 && far[i + 1] < s) i++; const t = clamp((s - far[i]) / (far[i + 1] - far[i] || 1), 0, 1), p = line.length > 1 ? add(by(line[i], 1 - t), line[i + 1], t) : line[0], way = line.length > 1 ? unit(add(line[i + 1], line[i], -1)) : n, laid = laidOn(side, way); side = hypot(...laid) > 1e-6 ? unit(laid) : unit(laidOn([0.31, 0.2, 0.93], way)); keep.set([...p, 0.0004, ...side, (6.283 * turned * j) / points], 8 * j); }
  return whole;
}
