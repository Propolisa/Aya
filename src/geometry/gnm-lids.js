// How wide a GNM head holds its eyes at rest: the same shape for everyone is a guess, and a person's own is part of their look. Told by GNM's own ways of closing an eye and of
// raising its lid (gnm-motion.js; GNM Head, Google LLC, Apache 2.0).
import { amountsOf, movedBy } from './gnm-motion.js';

/** how open an eye rests, as a slider has it: 0 as its head was guessed, up to wide, down to all but shut */
export const OPEN = { label: 'Eye Opening', describe: 'How wide the eyes are held at rest', ends: ['Nearly Shut', 'Wide'], at: 0, low: -1, high: 1 };
// (how much of an eye's own opening nearly shuts it, and how much of GNM's raising is wide; and GNM's landmarks at the middle of each upper lid and of the lower under it)
const CLOSES = 0.8, WIDENS = 0.8, SIDES = { right: 'r', left: 'l' }, MIDDLES = [[170, 179], [541, 550]];
const taken = (P, motion, by) => { const Q = P.slice(); for (let v = 0; v < motion.vertices; v++) { const d = movedBy(motion, by, v), at = 3 * motion.of[v]; for (let e = 0; e < 3; e++) Q[at + e] += d[e]; } return Q; };
// (how large an expression a face at rest may seem to have, since what is its own and what it does cannot be told apart in one picture; and past which it is making one)
const CALM = [9, 14];
/** what of the `expression` read off a picture is the person's own: all of a calm one, none of a smile */
export function calmOf(expression) { const size = Math.hypot(...expression), u = Math.max(0, Math.min(1, (size - CALM[0]) / (CALM[1] - CALM[0]))), much = 1 - u * u * (3 - 2 * u); return much > 0.01 ? Array.from(expression, (v) => +(much * v).toFixed(3)) : null; }
/** a head's points `P` as wide everywhere as `calm` has it: its mouth above all. How it opens and shuts is left out, for lips pressed together would go through each other; and what lies about one of its `eyes` goes round it, not into it */
export function restingAs(P, motion, calm, eyes) {
  if (!calm) return P; const Q = taken(P, motion, amountsOf(motion, { expression: calm })), balls = ballsIn(P, eyes), own = new Set(eyes);
  for (let i = 0; i < Q.length; i += 3) {
    Q[i + 1] = P[i + 1]; Q[i + 2] = P[i + 2]; if (own.has(i / 3) || Q[i] === P[i]) continue;
    for (const { at, r } of balls) { const off = (A) => Math.hypot(A[i] - at[0], A[i + 1] - at[1], A[i + 2] - at[2]), was = off(P), near = Math.max(0, Math.min(1, (2 * r - was) / (0.6 * r))); if (near > 0) { const k = 1 + near * (was / off(Q) - 1); for (let e = 0; e < 3; e++) Q[i + e] = at[e] + k * (Q[i + e] - at[e]); } }
  }
  return Q;
}
// (each eyeball of a head's points `P`, `eyes` its corners: a ball but for its cornea, which stands out in front)
function ballsIn(P, eyes) { const all = [...new Set(eyes)]; return [1, -1].map((side) => { const mine = all.filter((v) => side * P[3 * v] > 0), ends = (e) => mine.reduce(([a, b], v) => [Math.min(a, P[3 * v + e]), Math.max(b, P[3 * v + e])], [Infinity, -Infinity]), [x, y, z] = [0, 1, 2].map(ends), r = (y[1] - y[0]) / 2; return { at: [(x[0] + x[1]) / 2, (y[0] + y[1]) / 2, z[0] + r], r }; }); }
// (which of MIDDLES each side's eye is)
const sideAt = (P, motion, marks) => { const Q = taken(P, motion, amountsOf(motion, { actions: { eyes_closed_r: 1 } })), goes = MIDDLES.map(([u]) => Math.abs(Q[3 * marks[u] + 1] - P[3 * marks[u] + 1])), right = goes[0] > goes[1] ? 0 : 1; return { right, left: 1 - right }; };
/** how much of GNM's closing just shuts each eye of a head's points `P`, { right, left }: it goes as far on everyone, and eyes are not as wide open on everyone; `marks` its landmarks' vertices */
export function shutsAt(P, motion, marks) {
  const gap = (A, [u, l]) => A[3 * marks[u] + 1] - A[3 * marks[l] + 1];
  return Object.fromEntries(Object.entries(SIDES).map(([side, s]) => { const Q = taken(P, motion, amountsOf(motion, { actions: { [`eyes_closed_${s}`]: 1 } })), [was, goes] = MIDDLES.map((m) => [gap(P, m), gap(P, m) - gap(Q, m)]).reduce((a, b) => (b[1] > a[1] ? b : a)); return [side, goes > 1e-4 ? Math.max(0, Math.min(2, was / goes)) : 1]; }));
}
/** how wide a picture has a head's eyes open, as OPEN tells it: `P` the head as guessed, `marks` its landmarks' vertices, `found` where those lie in the picture. Both eyes alike, for one picture tells their lids no finer */
export function openIn(P, marks, found) {
  const told = (at) => { const [r, l] = MIDDLES.map(([u, d]) => [at(u), at(d)]), far = (a, b) => Math.hypot(...a.map((v, e) => v - b[e])), mid = ([a, b]) => a.map((v, e) => (v + b[e]) / 2); return (far(...r) + far(...l)) / 2 / far(mid(r), mid(l)); };
  const share = told((m) => [found[2 * m], found[2 * m + 1]]) / told((m) => [P[3 * marks[m]], P[3 * marks[m] + 1]]), v = Math.round(100 * (share < 1 ? (share - 1) / CLOSES : (share - 1) / 0.3)) / 100, open = Math.max(-0.7, Math.min(0.5, v)); return { right: open, left: open };
}
/** a head's points `from` (GNM's own, as personOf has them; its landmarks' vertices `marks`, its eyeballs' `eyes`) with its eyes as open as `lids` { right, left } has them, and as wide as a calm picture has it (restingAs) */
export function heldOpen(from, motion, { marks, eyes }, lids, calm = null) {
  const P = restingAs(from, motion, calm, eyes); if (!lids?.right && !lids?.left) return P;
  // (closed from under first: a guessed head's lower lids hang low, and an eye half shut from over alone looks asleep)
  const gap = (A, [u, l]) => A[3 * marks[u] + 1] - A[3 * marks[l] + 1], both = (name, by) => amountsOf(motion, { actions: Object.fromEntries(Object.entries(SIDES).map(([side, s]) => [`${name}_${s}`, by(side)])) }), rises = taken(P, motion, both('lid_tightener', () => 1)), of = Object.fromEntries(Object.keys(SIDES).map((side) => [side, MIDDLES[sideAt(P, motion, marks)[side]]])), under = Object.fromEntries(Object.keys(SIDES).map((side) => { const less = CLOSES * Math.max(0, -(lids[side] ?? 0)) * gap(P, of[side]); return [side, Math.min(1, less / Math.max(1e-4, gap(P, of[side]) - gap(rises, of[side])))]; }));
  const Q = taken(P, motion, both('lid_tightener', (side) => under[side])), shut = shutsAt(Q, motion, marks);
  return taken(taken(Q, motion, both('eyes_closed', (side) => { const left = 1 - ((1 - CLOSES * Math.max(0, -(lids[side] ?? 0))) * gap(P, of[side])) / gap(Q, of[side]); return Math.max(0, left) * shut[side]; })), motion, both('upper_lid_raiser', (side) => WIDENS * Math.max(0, lids[side] ?? 0)));
}
/** what a face is asked for (face-motion.js) with each blink going as far as that eye has to close, by `shut` as shutsAt has it */
export const blinking = ({ asked, ...rest }, shut) => ({ ...rest, asked: { ...asked, actions: asked.actions && Object.fromEntries(Object.entries(asked.actions).map(([n, v]) => [n, v * (shut[Object.keys(SIDES).find((k) => n === `eyes_closed_${SIDES[k]}`)] ?? 1)])) } });
