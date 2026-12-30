// SPDX-License-Identifier: CC0-1.0
// Hair in plaits: the scalp in sections, each as large as the hairs its plait is as wide as; each section's locks drawn together and wound
// about one line that hangs, two strands as a twist, three as a braid, or all in one body as a loc.
const { max, min, sqrt, sin, cos, hypot, PI, ceil } = Math, clamp = (v, a, b) => max(a, min(b, v)), mix = (a, b, t) => a + (b - a) * t, smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]], by = (a, k) => [a[0] * k, a[1] * k, a[2] * k], unit = (a) => by(a, 1 / (hypot(...a) || 1)), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], laidOn = (a, n) => add(a, n, -dot(a, n));
// (how much of the room in a plait is hair: loose in one just made, closer in a loc; and how much shorter hair is for being wound in it, m between places along a lock)
const MADE = 0.3, MATTED = 0.45, STEP = 0.002;
export const packedIn = (h) => mix(MADE, MATTED, h.matted), strandsOf = (h) => Math.round(h.plaited);
/** how many plaits so wide the hairs of a head make, for all their cross-sections together, m² */
export const plaitsFor = (h, all) => max(1, Math.round(all / (packedIn(h) * (PI / 4) * (1e-3 * h.plaitWide) ** 2)));
/** the sections of a head: `count` middles as far from each other as may be among `roots`, and which each root is of */
export function sectionsOf(roots, count) {
  const far = new Float64Array(roots.length).fill(Infinity), of = new Int32Array(roots.length), mids = []; let next = roots.reduce((b, r, i) => (r.high > roots[b].high ? i : b), 0);
  for (let n = 0; n < min(count, roots.length); n++) { mids.push(next); let most = -1; const at = roots[next].at; roots.forEach((r, i) => { const d = hypot(r.at[0] - at[0], r.at[1] - at[1], r.at[2] - at[2]); if (d < far[i]) { far[i] = d; of[i] = n; } if (far[i] > most) { most = far[i]; next = i; } }); }
  // (each middle moved to the middle of its own)
  for (let k = 0; k < 3; k++) { const sum = mids.map(() => [0, 0, 0, 0]); roots.forEach((r, i) => { const s = sum[of[i]]; s[0] += r.at[0]; s[1] += r.at[1]; s[2] += r.at[2]; s[3]++; }); const at = sum.map((s) => by(s, 1 / (s[3] || 1))); roots.forEach((r, i) => { let least = Infinity; at.forEach((p, n) => { const d = hypot(r.at[0] - p[0], r.at[1] - p[1], r.at[2] - p[2]); if (d < least) { least = d; of[i] = n; } }); }); at.forEach((p, n) => { let least = Infinity; roots.forEach((r, i) => { const d = hypot(r.at[0] - p[0], r.at[1] - p[1], r.at[2] - p[2]); if (of[i] === n && d < least) { least = d; mids[n] = i; } }); }); }
  return { mids, of };
}
/** a line that hangs, with how far along each place is and its frame: across it, lying on what it hangs over, and out */
export function framed(line, out) { const far = [0]; let side = unit(cross(out, unit(add(line[1], line[0], -1)))); const sides = line.map((p, i) => { if (i) far.push(far[i - 1] + hypot(...add(p, line[i - 1], -1))); const way = unit(add(line[min(i + 1, line.length - 1)], line[max(0, i - 1)], -1)); side = unit(laidOn(side, way)); return [side, cross(way, side)]; }); return { line, far, sides, long: far.at(-1) }; }
/** a lock's way in a plait `wide` (m) about a hanging line, for `long` of the lock: `c` its chances. In a loc it goes round in the one body, in a twist or a braid it keeps to its strand and that to its turn */
export function inPlait(h, body, wide, strand, long, c) {
  const n = strandsOf(h), pitch = wide * mix(6, 2.2, h.plaitTurn), r = wide / 2, own = n === 1 ? r : n === 2 ? 0.5 * r : 0.46 * r, at = own * 0.92 * sqrt(c(20)), turn = 2 * PI * c(21), out = []; let i = 0, gone = 0, s = 0, last = null;
  while (gone < long && s < body.long) {
    while (i < body.line.length - 2 && body.far[i + 1] < s) i++; const t = clamp((s - body.far[i]) / (body.far[i + 1] - body.far[i] || 1), 0, 1), p = add(by(body.line[i], 1 - t), body.line[i + 1], t), [a, b] = [0, 1].map((e) => unit(add(by(body.sides[i][e], 1 - t), body.sides[i + 1][e], t))), phase = (2 * PI * s) / pitch + (2 * PI * strand) / n, end = mix(1, 0.45, smooth(0.75, 1, s / body.long));
    let x = 0, y = 0; if (n === 2) { x = 0.5 * r * cos(phase); y = 0.5 * r * sin(phase); } else if (n === 3) { x = 0.56 * r * sin(phase); y = 0.34 * r * sin(2 * phase); }
    const w = turn + (n === 1 ? 1.4 * h.matted + 0.6 : 1) * phase * (n === 1 ? (c(22) < 0.5 ? 1 : -1) : 0.5); p.forEach((v, e) => { p[e] = v + end * ((x + at * cos(w)) * a[e] + (y + at * sin(w)) * b[e]); }); if (last) gone += hypot(...add(p, last, -1)); last = p; out.push(p); s += STEP;
  }
  return { line: out, turns: s / pitch };
}
/** how many places a guide needs, that each turn of its plait is told by enough of them */
export const pointsFor = (h, long, points) => (strandsOf(h) === 1 && !(h.matted > 0) ? points : clamp(ceil((long / (1e-3 * h.plaitWide * mix(6, 2.2, h.plaitTurn))) * 12), points, 160));
