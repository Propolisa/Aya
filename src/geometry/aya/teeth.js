// SPDX-License-Identifier: CC0-1.0
// Teeth as an artist sets them, and where each stands: fourteen to a jaw, each of its own kind and size, side by side along the arch from the middle out. Their
// shapes and their gums' are worked out from these numbers alone (creator/teeth-card.js), and so is their colour (creator/mouth-shade.js).

/** each number of a set of teeth, 0 to 1: { label, describe, ends, at (where it starts), look: whether it is colour alone } */
export const TEETH = {
  size: { label: 'Size', describe: 'How broad and thick they are', ends: ['Small', 'Large'], at: 0.5 },
  long: { label: 'Length', describe: 'How far they stand out of the gums: worn short with years, or long', ends: ['Worn', 'Long'], at: 0.5 },
  gap: { label: 'Spacing', describe: 'How much room is between them, most between the two at the front', ends: ['Tight', 'Gapped'], at: 0.08 },
  crooked: { label: 'Crookedness', describe: 'How far each turns, leans and stands out of line', ends: ['Straight', 'Crooked'], at: 0.25 },
  canines: { label: 'Canines', describe: 'How long and pointed the four eye teeth are', ends: ['Flat', 'Fangs'], at: 0.35 },
  square: { label: 'Corners', describe: 'How rounded or square their edges are', ends: ['Rounded', 'Square'], at: 0.45 },
  bite: { label: 'Overbite', describe: 'How far the upper front teeth come down over the lower with the jaw shut: some 3 mm in most people', ends: ['Edge to Edge', 'Deep'], at: 0.5 },
  gum: { label: 'Gum Line', describe: 'How far down the teeth the gums come', ends: ['Drawn Back', 'Full'], at: 0.5 },
  shade: { label: 'Shade', describe: 'From bleached, by way of natural ivory, to yellow and brown', ends: ['White', 'Yellow'], at: 0.35, look: true },
  clear: { label: 'Clear Edges', describe: 'How far light goes through their biting edges: young teeth look blue and glassy there', ends: ['Opaque', 'Glassy'], at: 0.5, look: true },
  stains: { label: 'Stains', describe: 'Brown that gathers between them and along the gums', ends: ['None', 'Heavy'], at: 0.12, look: true },
  gums: { label: 'Gum Colour', describe: 'From pale pink to deep brown', ends: ['Pale', 'Deep'], at: 0.3, look: true },
  wet: { label: 'Wetness', describe: 'How wet and glossy they are', ends: ['Dry', 'Wet'], at: 0.65, look: true },
};
/** what may be any colour at all in place of its natural run (complexion.js COLOURS) */
export const TEETH_COLOURS = { toothColour: { label: 'Any Tooth Colour', describe: 'Teeth of any colour: gold, black or blue; their depth and shine stay', of: 'shade' }, gumColour: { label: 'Any Gum Colour', describe: 'Gums of any colour', of: 'gums' } };
export const wholeTeeth = (t = {}) => Object.fromEntries(Object.entries(TEETH).map(([k, { at }]) => [k, t?.[k] ?? at]).concat(Object.keys(TEETH_COLOURS).map((k) => [k, t?.[k] ?? null]), [['own', t?.own ?? 1]]));
/** teeth to begin from */
export const TEETH_SETS = {
  Natural: {}, 'Film Star': { shade: 0.04, crooked: 0, gap: 0, stains: 0, square: 0.6, long: 0.58, clear: 0.35 }, Child: { size: 0.3, long: 0.3, gap: 0.45, square: 0.25, shade: 0.12, clear: 0.7, canines: 0.15 }, Gapped: { gap: 0.8, crooked: 0.35 }, Crooked: { crooked: 1, shade: 0.45, stains: 0.3 },
  Worn: { long: 0.12, shade: 0.72, stains: 0.6, gum: 0.12, square: 0.85, crooked: 0.45, clear: 0.15 }, Smoker: { shade: 0.85, stains: 0.95, gums: 0.55, gum: 0.35 }, Fangs: { canines: 1, long: 0.65, shade: 0.2 },
};
// (from the middle out, millimetres of a grown person's: how broad, how high out of the gum and how deep, how much shorter than the front one its edge comes, and its kind: 0 an incisor, 1 a canine, 2 a premolar, 3 a molar)
const KINDS = {
  upper: [[8.6, 10.4, 7.1, 0, 0], [6.6, 9.2, 6.2, 0.8, 0], [7.6, 10, 8, 0.1, 1], [7, 8.4, 9.2, 0.9, 2], [6.7, 7.9, 9, 1.1, 2], [10.3, 7.4, 11.2, 1.5, 3], [9.8, 6.9, 11, 1.9, 3]],
  lower: [[5.2, 8.9, 6, 0, 0], [5.8, 9.1, 6.3, 0.1, 0], [6.8, 10.3, 7.7, -0.5, 1], [7, 8.6, 7.8, 0.3, 2], [7.1, 8, 8.3, 0.6, 2], [11.2, 7.5, 10.4, 0.9, 3], [10.6, 7, 10.2, 1, 3]],
};
const LEAN = { upper: 0.16, lower: 0.12 }, OVERBITE = { upper: 4.4, lower: 1.6 }; // (radians the front ones lean out; millimetres past where the two jaws meet, at the deepest bite)
const chance = (own, k) => { const v = Math.sin(12.9898 * k + 78.233 * own) * 43758.5453; return 2 * (v - Math.floor(v)) - 1; };
const sub = (a, b) => a.map((v, e) => v - b[e]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** where each tooth of a `jaw` stands: `arch` the outer edge of its bite from the head's right to its left (metres), `up` the head's way up; each { at (on the gum line, in its middle), across, tall (toward its edge), out, line (the way out of the arch, not its own), size: [broad, high, deep] in metres, kind, shade, tip, seed }, for a head of a `size` beside a grown one */
export function teethOf(jaw, arch, up, settings = {}, size = 1) {
  const t = wholeTeeth(settings), way = jaw === 'upper' ? up.map((v) => -v) : up, kinds = KINDS[jaw], lengths = [0]; for (let k = 1; k < arch.length; k++) lengths.push(lengths[k - 1] + Math.hypot(...sub(arch[k], arch[k - 1])));
  const all = lengths.at(-1), at = (s) => { const q = Math.max(0, Math.min(all, s)); let k = 1; while (k < arch.length - 1 && lengths[k] < q) k++; const u = (q - lengths[k - 1]) / (lengths[k] - lengths[k - 1] || 1); return arch[k - 1].map((v, e) => v + u * (arch[k][e] - v)); };
  // (no broader than the arch has room for)
  const mm = Math.min(0.001 * size, (0.49 * all) / kinds.reduce((s, [w]) => s + w, 0)), broad = 0.86 + 0.28 * t.size, gap = (k) => mm * t.gap * (k === 0 ? 2.4 : k < 4 ? 1.1 : 0.4), out = [];
  for (const side of [-1, 1]) { let s = 0; kinds.forEach(([w, h, d, short, kind], k) => {
    const n = (jaw === 'upper' ? 0 : 40) + (side > 0 ? 20 : 0) + k, by = (j) => chance(t.own, 7 * n + j), own = mm * w * broad, front = kind < 2 ? 1 : 0.35; s += gap(k) / (k ? 1 : 2) + own / 2; const place = (q) => at(all / 2 + side * q), here = place(s), along = unit(sub(place(s + 0.3 * own), place(s - 0.3 * own))).map((v) => v * side); s += own / 2;
    const level = unit(along.map((v, e) => v - dot(along, way) * way[e])), facing = unit(cross(level, up)), turn = 0.36 * t.crooked * front * by(1), tilt = 0.16 * t.crooked * front * by(2), lean = (kind < 2 ? LEAN[jaw] : -0.05) + 0.2 * t.crooked * front * by(3), mix = (a, b, r) => a.map((v, e) => v * Math.cos(r) + b[e] * Math.sin(r));
    const across0 = mix(level, facing, turn), out0 = mix(facing, level.map((v) => -v), turn), tall1 = mix(way, out0, lean), out1 = mix(out0, way.map((v) => -v), lean), tall = mix(tall1, across0, tilt), across = mix(across0, tall1.map((v) => -v), tilt);
    const fang = kind === 1 ? 6 * Math.max(0, t.canines - 0.35) : 0, high = mm * (h * (0.72 + 0.56 * t.long) + fang + 0.6 * t.crooked * front * by(4)), deep = mm * d * (0.92 + 0.16 * t.size), edge = here.map((v, e) => v + mm * (OVERBITE[jaw] * t.bite * (kind < 2 ? 1 : 0) - short + 0.7 * (0.56 * h * (t.long - 0.5)) + fang) * way[e] + 1.2 * mm * t.crooked * front * by(5) * facing[e]);
    out.push({ at: edge.map((v, e) => v - high * tall[e] - (kind < 2 ? 0.16 : 0.42) * deep * out1[e]), across, tall, out: out1, size: [own, high, deep], kind, side, line: facing, shade: 0.5 + 0.5 * by(6), tip: t.canines, seed: n });
  }); } return out;
}
