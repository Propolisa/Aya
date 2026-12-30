// A beard is hair of a head told about a middle in the jaw (groom.js), and grows where a field says and as thickly: one read off a model (cut-read.js cutOf), or
// the one here, from where beards grow (hair-areas.js). Its record is a head's (hair.js). Cut to a millimetre or less it is not grown: the skin shows it.
import { cellsOf, fieldOf, foldedCode, keptOf, thickAt } from './cut-read.js';
import { rootColour } from './hair.js';
import { areaHair, HAIR_AREAS, hairAt } from './hair-areas.js';
import { skinFrom } from './skull.js';

/** where the middle of a beard is from between the eyes, up and ahead, mm on a usual head */
export const JAW = [-50, -61];
/** shorter than this, mm, a beard is seen in the skin alone */
export const SHAVED = 1.5;
/** beards to begin from: none, those seen in the skin alone, and grown ones */
export const BEARDS = { None: { dense: 0 }, 'Faint Shadow': { long: 1, dense: 15 }, Shadow: { long: 1, dense: 30 }, 'Heavy Shadow': { long: 1, dense: 54 }, Stubble: { long: 3, lift: 50 }, Short: { long: 7 }, Full: { long: 16 }, Long: { long: 70, lift: 30, curl: 0.12 } };
/** a beard to begin from as what a record takes on: how long and full it is, its colour and the rest as they were */
export const beardAs = (name) => { const { long, dense, lift, curl } = HAIR_AREAS.beard.at; return BEARDS[name] && { long, dense, lift, curl, ...BEARDS[name] }; };
/** whether a beard's record is one that grows, and not none or shaved */
export const isLetGrow = (h) => !!h && h.dense >= 1 && h.long >= SHAVED;
/** how many places a side the skin is told of it by */
export const TOLD = 40;
/** how many hairs a cm² a beard has that is full */
export const FULL = HAIR_AREAS.beard.at.dense;
const round = (v) => Math.round(1000 * v) / 1000, clamp = (v) => Math.max(0, Math.min(1, v)), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// (its patches meet: each is as full as it gets well before its own middle)
const MEETS = 1.8;
/** the middle of a beard, from between its `eyes` */
export const jawOf = (eyes, k, up = [0, 1, 0], ahead = [0, 0, 1]) => eyes.map((v, e) => v + 1e-3 * k * (JAW[0] * up[e] + JAW[1] * ahead[e]));
// (how far behind the skin over it the areas have a mouth, mm)
const BEHIND = 30;
/** the field of a beard where a face grows one, on a `head` about its jaw (groom.js headOf), its mouth `low` mm under the middle between its `eyes` */
export function grownField(head, eyes, low) {
  const { middle, up, ahead, k } = head, from = middle.map((v, e) => v + up[e] * dot(eyes.map((q, a) => q - 1e-3 * k * low * up[a] - middle[a]), up)), skin = from.map((v, e) => v + ahead[e] * skinFrom({ ...head, middle: from }, ahead)), lines = { mouth: [-low, (1000 * dot(skin.map((v, e) => v - eyes[e]), ahead)) / k - BEHIND] };
  const { long, lift } = areaHair({ beard: {} }, 'beard'), cells = cellsOf().map((d) => { const far = head.out(d), at = head.middle.map((v, e) => v + skinFrom(head, far) * far[e]), n = head.own(head.at(at)[1]), l = Math.hypot(...n) || 1, place = { on: 'face', at: head.own(at.map((v, e) => v - eyes[e])).map((v) => (1000 * v) / head.k), lines, normal: n.map((v) => v / l) }, [hair] = hairAt({ beard: {} }, place, { areas: ['beard'] }); return hair ? { way: hair.way, off: 1e-3 * long * Math.sin((lift * Math.PI) / 180), long: 1e-3 * hair.long, lift, grows: Math.min(1, (MEETS * hair.perCm2) / FULL), lies: 1 } : { way: [0, 0, 0], off: 0, long: 0, lift: 0, grows: 0, lies: 0 }; });
  return { ...keptOf(cells), beard: true, long, lift };
}
// (how high the red of a lip is over and under its mouth, mm, and how far past it a beard begins, a share of that)
const RED = 9, CLEAR = 1.5;
/** a beard's field without what of it would grow on the lips of a mouth `low` mm under the middle between the `eyes`, as `wide` to a side, or on the `ears`, balls [x, y, z, r] */
export function offLips(read, head, eyes, { low, wide, ears = [] }) {
  const field = fieldOf(read); return { ...read, ...keptOf(cellsOf(read.side).map((d) => { const q = field(d), far = head.out(d), at = head.middle.map((v, e) => v + skinFrom(head, far) * far[e] - eyes[e]), [aside, up, ahead] = [head.across, head.up, head.ahead].map((v) => (1000 * dot(at, v)) / head.k), t = clamp((Math.hypot(aside / wide, (up + low) / RED) - 1) / (CLEAR - 1)); if (q.grows && ears.some(([x, y, z, r]) => Math.hypot(at[0] + eyes[0] - x, at[1] + eyes[1] - y, at[2] + eyes[2] - z) < r)) return { ...q, grows: 0 }; return ahead < -20 ? q : { ...q, grows: q.grows * t * t * (3 - 2 * t) }; })) };
}
// (in how many places along a hair it is asked what is rooted there)
const STEPS = 8;
// (how much of a full pile lies over each place of a `head`: what is rooted up to a hair's length `mm` against the way it lies)
const piled = (thick, field, mm, head) => (d) => { const { way } = field(d), far = skinFrom(head, head.out(d)); let sum = 0; for (let k = 0; k < STEPS; k++) { const from = d.map((v, e) => v * far - (1e-3 * head.k * way[e] * mm * (k + 0.5)) / STEPS), l = Math.hypot(...from) || 1; sum += thick(from.map((v) => v / l)); } return sum / STEPS; };
// (a card hides all the skin under it but where it is see-through: HIDES of it; and no beard has more than so many a cm²)
const HIDES = 0.9, DENSEST = 140;
/** how many hairs a cm² hide as much of the skin as a model's cards do: hairs `long` mm and `thick` µm lie over each other at random, so a pile lets by e to the minus of how often it would cover all */
export const denseAsCards = ({ long, thick, lift }) => Math.min(DENSEST, Math.round((-1e5 * Math.log(1 - HIDES)) / (thick * long * Math.cos((lift * Math.PI) / 180))));
/** what the skin of a `head` is told of the beard on it: { mm (of hair over each mm, where it is full), along (how much of a hair lies over the skin, mm), colour, at (TOLD a side, the skin's whole mm from the middle of the jaw, and behind the point how much light the hair over it takes, in and out, of what is rooted up to a hair's length against the way it lies: that, and no amount of hair, is even between two places) } */
export function underBeard(h, head) {
  const lies = h.long * Math.cos((h.lift * Math.PI) / 180), over = piled(thickAt(h.read, h.line), fieldOf(h.read), lies, head);
  const mm = h.dense * h.thick * 1e-5; return { mm, along: lies, colour: rootColour(h), at: cellsOf(TOLD).map((d) => Math.round((1000 * skinFrom(head, head.out(d))) / head.k) + 0.999 * round(1 - Math.exp(-2 * mm * lies * over(d)))) };
}
/** how much light it takes from a place, told by that table, in a shader: `d` from the middle of the jaw, mm; a cell speaks for the skin a hair `along` of it reaches, wholly up to half of that */
export const thickCode = (d, table, along) => foldedCode(d, table, TOLD, (v) => `(fract(${v}) * clamp(2.0 - 2.0 * abs(length(${d}) - floor(${v})) / max(1.0, ${along}), 0.0, 1.0))`);
