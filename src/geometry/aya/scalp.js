// SPDX-License-Identifier: CC0-1.0
// Where hair grows on a head and how it stands, by the numbers a complexion has for it; creator/lashes.js grows it.
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
/** the middle of a head from between its eyes, millimetres up and back */
export const MIDDLE = [25, 82];
// (how high over that its hair begins, degrees, by how far round from the front it is: brow, temple, before the ear, over it, behind it and the nape)
const LINE = [[0, 27], [28, 27], [46, 24], [62, 14], [74, -14], [82, -20], [89, -8], [105, -8], [112, -26], [150, -38], [180, -42]];
// (what its hairline, its temples and its nape add to that, by their numbers)
const BROW = [34, 0.5], TEMPLE = [38, 0.3], NAPE = [-40, 0.5];
/** how high its hair begins, as creator/skin-shade.js works it out of a float `a`, how far round, and `at` the names of its hairline, temples and nape there */
export const lineCode = (a, [line, temples, nape], num) => `${num(LINE[0][1])}${LINE.slice(1).map(([r, h], i) => (h === LINE[i][1] ? '' : ` + ${num(h - LINE[i][1])} * clamp((${a} - ${num(LINE[i][0])}) / ${num(r - LINE[i][0])}, 0.0, 1.0)`)).join('')} + ${num(BROW[0])} * (${line} - ${num(BROW[1])}) * (1.0 - smoothstep(40.0, 75.0, ${a})) + ${num(TEMPLE[0])} * (${temples} - ${num(TEMPLE[1])}) * smoothstep(14.0, 34.0, ${a}) * (1.0 - smoothstep(50.0, 70.0, ${a})) + ${num(NAPE[0])} * (${nape} - ${num(NAPE[1])}) * smoothstep(94.0, 122.0, ${a})`;
/** where a place is on a head, from between its `eyes` (creator/eye-shade.js's lines), millimetres: how far round from the front, and how high, degrees */
export function roundOf([x, y, z], [, ey, ez, k], mx) { const d = [x - mx, y - ey - k * MIDDLE[0], z - ez + k * MIDDLE[1]]; return { round: (Math.atan2(d[0], d[2]) * 180) / Math.PI, high: (Math.asin(d[1] / (Math.hypot(...d) || 1)) * 180) / Math.PI }; }
/** how far inside its hairline a place is, degrees: `round` from the front, either side alike, and `high` over the middle of the head */
export function insideOf(round, high, { hairLine, hairTemples, hairNape = NAPE[1] }) {
  const a = Math.min(180, Math.abs(round)), i = Math.max(1, LINE.findIndex(([r]) => r >= a)), [[r0, h0], [r1, h1]] = [LINE[i - 1], LINE[i]]; return alongSkin(high) - alongSkin(mix(h0, h1, (a - r0) / (r1 - r0)) + BROW[0] * (hairLine - BROW[1]) * (1 - smooth(40, 75, a)) + TEMPLE[0] * (hairTemples - TEMPLE[1]) * smooth(14, 34, a) * (1 - smooth(50, 70, a)) + NAPE[0] * (hairNape - NAPE[1]) * smooth(94, 122, a));
}
/** how far inside a usual hairline hair is full, degrees */
export const FILLED = 7;
// (how much sooner at a sharp one, full at the line itself; a height on a head as far along its skin as a degree is on its skull: down a neck, 0.6 as wide, a degree is longer)
const SHARP = 3, NECK = (0.6 * 180) / Math.PI, UNDER = 39, STEEP = Math.tan((UNDER * Math.PI) / 180), alongSkin = (high) => (high > -UNDER ? high : -UNDER - NECK * (Math.tan((-high * Math.PI) / 180) - STEEP));
/** how far `inside` a hairline counts for how thickly hair grows there, by how `soft` it is: 0 full at the line itself, 1 half as thick there and full FILLED within; and the same as creator/skin-shade.js works it out */
export const softened = (inside, soft) => (1 - soft) * FILLED + mix(SHARP, 1, soft) * inside, softenedCode = (inside, soft, num) => `(1.0 - ${soft}) * ${num(FILLED)} + mix(${num(SHARP)}, 1.0, ${soft}) * (${inside})`;
/** how far inside a hairline read off hair a place `high` is, where that line lies at `line`, both degrees; and the same as creator/skin-shade.js works it out */
export const insideRead = (high, line) => alongSkin(high) - alongSkin(line);
export const insideReadCode = (high, line, num) => { const along = (v) => `(max(${v}, ${num(-UNDER)}) - ${num(NECK)} * (tan(clamp(-0.0174533 * ${v}, ${num((UNDER * Math.PI) / 180)}, 1.5)) - ${num(STEEP)}))`; return `${along(high)} - ${along(line)}`; };
/** how thickly hair grows at a place there, 0 to 1 */
export const grownAt = (round, high, at) => smooth(-1.5, 4, insideOf(round, high, at));
/** how long hair is, metres, by its number: from shaven to a hand's breadth; and the number that has it so */
export const hairLong = (v) => 0.0012 + 0.06 * v ** 2, longBy = (l) => Math.sqrt(Math.max(0, Math.min(1, (l - 0.0012) / 0.06)));
/** the hairline and temples that part `places` { round, high, hair } best, those with hair from those without, by tenths and then finer */
export function lineIn(places) {
  const off = (hairLine, hairTemples) => places.reduce((s, q) => s + Math.abs(grownAt(q.round, q.high, { hairLine, hairTemples }) - (q.hair ? 1 : 0)), 0) + 0.02 * places.length * ((hairLine - 0.5) ** 2 + (hairTemples - 0.3) ** 2);
  let best = { hairLine: 0.5, hairTemples: 0.3, off: Infinity }; for (const [step, about] of [[0.1, null], [0.02, 0.1]]) { const { hairLine: a, hairTemples: b } = best, [a0, a1, b0, b1] = about ? [a - about, a + about, b - about, b + about] : [0, 1, 0, 1]; for (let x = a0; x <= a1 + 1e-6; x += step) for (let y = b0; y <= b1 + 1e-6; y += step) { if (x < 0 || x > 1 || y < 0 || y > 1) continue; const o = off(x, y); if (o < best.off) best = { hairLine: +x.toFixed(2), hairTemples: +y.toFixed(2), off: o }; } } return best;
}
/** the whorl hair grows round, seen from the middle of a head: across, up, ahead */
export const WHORL = [0, 0.78, -0.62];
/** how long a hair at the very hairline is beside those behind it */
export const SHORTER = 0.45;
/** how hair of a record (hair.js) covers the skin it grows on: { a mm, how much of it the hairs over it cover for each millimetre they come from; from, where they start (0 its hairline, as tied; 1 its parting; 2 its whorl; 3 its whorl, but over the brow its hairline, as combed back); part; along, how far along the skin a hair of the top lies, mm, and sides, those of the sides beside it; line, temples, nape; soft; edge, its hairline all round where it is read off hair (cut-read.js) } */
export const coverOf = (h) => ({ mm: h.dense * h.thick * 1e-5, from: h.tied > 0.5 ? 0 : Math.abs(h.part) > 0.1 ? 1 : 2, part: h.part, ...(h.tied > 0.5 ? { along: h.long, sides: 1 } : { along: h.long * Math.cos((h.lift * Math.PI) / 180), sides: h.sides }), line: h.line, temples: h.temples, nape: h.nape, soft: h.soft, edge: (h.from === 'read' && h.read?.edge) || null });
/** which way hair is combed at a place `d` of a head (across to its left or right, up, ahead; one long), not yet laid along it */
export function combedAt([x, y, z], { hairSwept, hairPart }) {
  const front = smooth(-0.1, 0.5, z), top = smooth(mix(0.35, 0.12, front), mix(0.8, 0.42, front), y), whorl = WHORL, away = [x - whorl[0], y - whorl[1], z - whorl[2]], swept = 2 * hairSwept - 1, side = 2 * hairPart - 1, much = smooth(0.08, 0.3, Math.abs(side)), over = 0.45 * side, to = Math.max(-1, Math.min(1, (x - over) / 0.05));
  const flat = [mix(0.9 * away[0], 1.3 * to, much), -0.12, mix(1.6 * swept, 0.35 * swept, much)], down = [0.25 * x, -1, 0.35 * swept * smooth(-0.3, 0.6, z) - 0.25]; return [0, 1, 2].map((e) => mix(down[e], flat[e], top));
}
/** how wide its curls are, metres, and how many turns a strand that `long` makes */
export const curled = (v, long) => (v < 0.02 ? [0, 0] : [Math.min(0.3 * long, mix(0.012, 0.0012, v ** 0.5)), Math.min(2.2, long / (6.283 * mix(0.012, 0.0012, v ** 0.5)))]);
