// SPDX-License-Identifier: CC0-1.0
// Where the colour of lips ends: an outline, traced off a face (colouring.js) or a natural one, and what a person's sliders make of it. The skin's shader draws it (creator/skin-shade.js).
import { listed } from './match.js';
import { shapesOf } from './settle.js';

const mix = (a, b, t) => a + (b - a) * t, wave = (list, x) => { const i = Math.max(0, Math.min(list.length - 2, Math.floor(x))), t = x - i, at = (k) => list[Math.max(0, Math.min(list.length - 1, k))], [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]; return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))); };
/** how far a line is taken from where its lip has it, from none of its slider to all; how soft its edge is, mm; how many places across a mouth an outline has, and how many it is drawn by */
export const LINE = [0.4, 2], EDGE = [4, 0.15], STATIONS = 25, DRAWN = 49;
// (an upper lip from its middle to its corner, of its shape's height: two peaks a little way out, and a cleft between)
const UPPER = [0.86, 0.95, 1, 0.94, 0.8, 0.62, 0.42, 0.21, 0], place = (k, n) => (2 * k) / (n - 1) - 1;
/** how high the line lips meet in lies over their corners, `k` of the way from the middle to one */
export const meetsAt = (k, rise) => rise * (1 - k * k);
const natural = (over, under, rise) => ({ over: Array.from({ length: STATIONS }, (_, i) => { const k = Math.abs(place(i, STATIONS)); return meetsAt(k, rise) + over * wave(UPPER, 8 * k); }), under: Array.from({ length: STATIONS }, (_, i) => { const k = Math.abs(place(i, STATIONS)); return meetsAt(k, rise) - under * (1 - k ** 2.3); }) });
// (a line drawn taut over another, as a band over its peaks)
const taut = (line) => { const top = []; line.forEach((v, i) => { while (top.length > 1) { const [a, b] = top.slice(-2); if ((b[1] - a[1]) * (i - a[0]) <= (v - a[1]) * (b[0] - a[0])) top.pop(); else break; } top.push([i, v]); }); let k = 0; return line.map((_, i) => { while (top[k + 1] && top[k + 1][0] < i) k++; const [a, b] = [top[k], top[k + 1] ?? top[k]]; return a[0] === b[0] ? a[1] : mix(a[1], b[1], (i - a[0]) / (b[0] - a[0])); }); };
/** the outline drawn, DRAWN places from corner to corner: { over, under }, mm over the corners, of `lips` (lipsOf, mm) as a complexion has them: its lipLine traced off a face, or a natural one */
export function outlineOf(lips, { lipLine, lipOver, lipUnder, lipBow }) {
  const [wide, over, under, rise] = lips.slice(12), base = lipLine ?? natural(over, under, rise), meet = base.over.map((_, i) => meetsAt(place(i, STATIONS), rise)), band = taut(base.over);
  // (a cleft as it was traced at the middle of its slider: none at one end, and deeper by a natural one at the other)
  const high = base.over.map((v, i) => { const u = place(i, STATIONS) * wide, dip = (band[i] - v) * Math.min(1, 2 * lipBow) + 2 * Math.max(0, 2 * lipBow - 1) * Math.exp(-u * u / 14); return meet[i] + (band[i] - dip - meet[i]) * mix(...LINE, lipOver); }), low = base.under.map((v, i) => meet[i] + (v - meet[i]) * mix(...LINE, lipUnder));
  const drawn = (line) => Array.from({ length: DRAWN }, (_, i) => wave(line, (i * (STATIONS - 1)) / (DRAWN - 1))); return { over: drawn(high), under: drawn(low) };
}
// (how much higher the line lips meet in is in its middle than at its corners, along `up`: the head's, as lips themselves are tilted)
const openingIn = (n) => (n.name === 'Mouth Opening' ? n : (n.children ?? []).reduce((f, c) => f ?? openingIn(c), null)), lineRise = (scene, up) => { const [over, under] = openingIn(scene)?.edges ?? []; if (!over) return 0; const at = (k) => over[k].reduce((t, v, e) => t + ((v + under[k][e]) / 2) * up[e], 0); return at(over.length >> 1) - (at(0) + at(over.length - 1)) / 2; };
/** where a body's lips lie, metres: the way across, up and ahead of its mouth, each with how far along it that is; then half its width, how high the upper lip's shape stands and the lower's, and how much the line between them rises; null without lips */
export function lipsOf(scene) {
  const by = new Map(shapesOf(scene).map((n) => [n.name, n])), [above, below, ends] = ['Upper Lip', 'Lower Lip', 'Mouth Opening Corners'].map((n) => by.get(n)); if (above?.op !== 'sdCappedTorus' || !below || !ends) return null;
  const A = listed(above).args, L = listed(below).args, at = (w, p) => [...w, w[0] * p[0] + w[1] * p[1] + w[2] * p[2]], [x, y, z] = A, l = Math.hypot(-y * x, 1 - y * y, -y * z), up = [(-y * x) / l, (1 - y * y) / l, (-y * z) / l], ahead = [y * up[2] - z * up[1], z * up[0] - x * up[2], x * up[1] - y * up[0]], way = Math.sign(ahead.reduce((t, v, e) => t + v * A[4 + e], 0)) || 1; return [...at([x, y, z], ends.args.a), ...at(up, ends.args.a), ...at(ahead.map((v) => way * v), ends.args.a), ends.args.r, 1.25 * A[13], 1.75 * L[13], lineRise(scene, up)];
}
