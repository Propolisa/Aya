// SPDX-License-Identifier: CC0-1.0
// Hair wherever it grows: each area of skin has a record as a head has (hair.js), and here is where it lies, how it thins out and which way
// it grows there. hairAt() is the one answer to what grows at a place: hairs are sampled from it and skin is shaded by it, so near and far agree.
import { combed } from './groom.js';
import { airyTakes, takesOf, wholeHair } from './hair.js';
import { BROW_RUNS, browBand, browRise } from './brows.js';
import { grownAt } from './scalp.js';

const { max, min, abs, exp, hypot } = Math, clamp = (v) => max(0, min(1, v)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, geo = (a, b, t) => a * (b / a) ** t;
/** down as it is anywhere: what an area's `grown` begins from. (long and thick as is usually said of vellus hair, assumed: research/hair) */
export const DOWN = { long: 1.5, thick: 20, melanin: 0.6, curl: 0.02, oval: 1.2 };
/** what an area has over a head's numbers: how far along from down to its own full hair, and how far a hair there can rise as skin goes cold */
export const OF_AREA = { grown: { label: 'Grown', describe: 'From down too fine to see one by one to the full hair of that place: longer, thicker and darker together', ends: ['Down', 'Full'], at: 1, low: 0, high: 1, unit: '%' }, raise: { label: 'Rises When Cold', describe: 'How far its hairs can stand up from the skin as it goes cold', ends: ['Not', 'On End'], at: 0, low: 0, high: 90, unit: '°' } };
// (patches of skin: on a face from a line of it, `at` aside, up and ahead, mm, and `wide` how far they go that way; on a limb between two shares of its length, `side` the way that has most)
/** what a number says on a beard, where that is other than on a head */
export const ON_BEARD = { line: { label: 'Cheek Line', describe: 'How far up the cheeks it begins', ends: ['Low', 'High'] }, long: { label: 'Length', describe: 'How long it is let grow: a millimetre or less is shaved, and seen in the skin alone', ends: ['Shaved', 'Long'] }, dense: { label: 'Density', describe: 'How many hairs grow on each square centimetre where it is full: a short beard needs more to hide the skin than a long one', ends: ['None', 'Dense'], high: 150 } };
const face = (from, at, wide, much = 1) => ({ on: 'face', from, at, wide, much }), limb = (on, along, much = 1, side = null) => ({ on, along, much, side }), both = (name, ...of) => ['Left', 'Right'].map((s) => limb(`${s} ${name}`, ...of));
// (arrows hair runs along, aside, up and ahead: outward is to its own side)
const runs = (from, at, way, reach = 18) => ({ on: 'face', from, at, way, reach }), down = (on, way = [0, -1, 0]) => ({ on, way });
/** each area: { label, at: what its full hair is where a Body does not say, lies, streams, only: which controls mean something there, asked: there is none unless a Body says so } */
export const HAIR_AREAS = {
  head: { label: 'Head', at: {} },
  brows: { label: 'Brows', at: { long: 9, thick: 60, dense: 280, lift: 14, curl: 0.03, clump: 0.2, lock: 3, stray: 0.05 }, only: ['long', 'dense', 'thick', 'curl', 'lift', 'stray'] },
  lashes: { label: 'Lashes', at: { long: 9, thick: 75, dense: 60, lift: 60, curl: 0.09, clump: 0.5, lock: 2 }, only: ['long', 'dense', 'thick', 'curl', 'clump'] },
  beard: { label: 'Beard', asked: true, only: ['melanin', 'red', 'core', 'grey', 'bleach', 'long', 'line', 'lift', 'curl', 'open', 'uneven', 'thick', 'dense', 'lock', 'clump', 'frizz', 'stray', 'along', 'round', 'tilt'], at: { long: 12, thick: 100, oval: 1.7, dense: 60, curl: 0.22, open: 0.6, uneven: 0.6, frizz: 0.35, stray: 0.01, lift: 40, clump: 0.25, lock: 4 }, raise: 0,
    lies: [face('mouth', [13, 15, 28], [17, 5.5, 20]), face('mouth', [0, 14, 30], [12, 5, 18], 0.6), face('mouth', [31, -4, 12], [11, 18, 22], 0.85), face('mouth', [0, -36, 18], [30, 24, 34]), face('mouth', [0, -15, 28], [6, 6, 16], 0.7), face('mouth', [44, -24, -4], [24, 17, 28]), face('mouth', [62, 0, -34], [14, 24, 20], 0.9), face('mouth', [66, 32, -52], [10, 18, 14], 0.8), face('mouth', [30, -52, -20], [34, 14, 30], 0.7), face('mouth', [0, -60, -14], [46, 12, 26], 0.7)],
    streams: [runs('mouth', [10, 16, 30], [0.75, -0.65, 0]), runs('mouth', [28, -2, 16], [0.15, -1, 0]), runs('mouth', [0, -32, 20], [0, -1, 0.1]), runs('mouth', [46, -26, -4], [-0.1, -1, 0.25]), runs('mouth', [62, 8, -36], [0, -1, 0.15]), runs('mouth', [30, -56, -24], [0.2, 0.5, 0.6], 26)] },
  down: { label: 'Down of the Face', at: { grown: 0, dense: 290, lift: 25, clump: 0, lock: 2, stray: 0 }, raise: 40,
    lies: [face('eye', [0, 48, 0], [66, 30, 40]), face('eye', [44, -34, 0], [34, 34, 36], 0.45), face('mouth', [0, 14, 30], [30, 8, 20], 0.6), face('mouth', [30, -30, 0], [44, 26, 40], 0.35), face('eye', [68, -14, -40], [12, 36, 20], 0.6), face('nose', [0, 14, 40], [14, 24, 24], 0.5)],
    streams: [runs('eye', [0, 34, 20], [0, 1, 0], 24), runs('eye', [34, 46, 0], [0.8, 0.45, -0.3], 24), runs('eye', [58, 20, -24], [0.35, -0.75, -0.6], 24), runs('eye', [34, -30, 14], [0.65, -0.75, -0.2], 24), runs('eye', [66, -20, -36], [0, -1, -0.15], 24), runs('mouth', [10, 14, 32], [0.7, -0.7, 0], 12), runs('mouth', [0, -28, 24], [0, -1, 0], 20), runs('mouth', [44, -26, -6], [0.25, -0.9, -0.35], 24), runs('nose', [0, 14, 44], [0, -1, 0.3], 16)] },
  nape: { label: 'Nape', at: { grown: 0.25, dense: 60, long: 12, thick: 55, lift: 20 }, raise: 40, lies: [face('mouth', [0, -10, -130], [40, 36, 40])], streams: [runs('mouth', [24, -10, -130], [-0.7, -0.7, 0], 30)] },
  arms: { label: 'Arms', at: { grown: 0.35, dense: 18, long: 14, thick: 55, lift: 20, curl: 0.04 }, raise: 60, lies: [...both('Forearm', [0.05, 0.97], 1, [0, 0, -1]), ...both('Upper Arm', [0.15, 0.95], 0.45, [0, 0, -1])], streams: [...both('Forearm').map(({ on }) => down(on, [0.75, -0.65, 0])), ...both('Upper Arm').map(({ on }) => down(on, [0.45, -0.9, 0]))] },
  legs: { label: 'Legs', at: { grown: 0.35, dense: 16, long: 18, thick: 65, lift: 25, curl: 0.05 }, raise: 60, lies: [...both('Shin', [0.05, 0.95], 1), ...both('Thigh', [0.4, 0.95], 0.6)], streams: [...both('Shin').map(({ on }) => down(on, [0.25, -0.97, 0])), ...both('Thigh').map(({ on }) => down(on, [0.35, -0.94, 0]))] },
  chest: { label: 'Chest', asked: true, at: { grown: 0.2, dense: 22, long: 22, thick: 60, lift: 30, curl: 0.09, open: 0.5 }, raise: 50, lies: [limb('Chest', [0.35, 1], 1, [0, 0, 1])], streams: [down('Chest', [-0.55, -0.6, 0])] },
  back: { label: 'Back', at: { grown: 0.05, dense: 29, long: 16, thick: 50, lift: 25 }, raise: 50, lies: [limb('Back', [0.2, 1], 1, [0, 0, -1])], streams: [down('Back', [-0.4, -0.9, 0])] },
};
/** the hair of an area, whole: what a Body says of it, over the area's own, its pigment the head's where it has none; `side` 'right' or 'left' has what that side says over both */
export function areaHair(hair, area, side = null) {
  const own = hair?.[area] ?? {}, head = area === 'head' ? {} : wholeHair(hair?.head), { at, raise = 0 } = HAIR_AREAS[area], full = { ...at, ...(area !== 'head' && { melanin: head.melanin, red: head.red, core: head.core, grey: head.grey, swept: 0, part: 0 }), ...own, ...(own.sides?.[side] ?? {}) }, h = wholeHair({ own: hair?.own, ...full }), grown = full.grown ?? 1;
  return { ...h, grown, raise: full.raise ?? raise, ...(grown < 1 && Object.fromEntries(Object.entries(DOWN).map(([k, v]) => [k, geo(k === 'melanin' ? min(v, max(1e-3, h[k])) : v, max(1e-3, h[k]), grown)]))) };
}
const lineOf = (place, from) => (from === 'eye' ? [0, 0] : place.lines[from]);
// (how much of a patch a place is in, 1 in its middle and soft to its edge)
function within(lie, place) {
  if (lie.on !== place.on) return 0; if (lie.on === 'face') { const [y, z] = lineOf(place, lie.from), [ax, ay, az] = lie.at, [wx, wy, wz] = lie.wide; return lie.much * smooth(1.15, 0.6, hypot((abs(place.at[0]) - ax) / wx, (place.at[1] - y - ay) / wy, (place.at[2] - z - az) / wz)); }
  const [a, b] = lie.along, n = place.normal, facing = lie.side && n ? 0.35 + 0.65 * smooth(-0.6, 0.6, n[0] * lie.side[0] + n[1] * lie.side[1] + n[2] * lie.side[2]) : 1; return lie.much * facing * smooth(a - 0.08, a + 0.08, place.along) * smooth(b + 0.08, b - 0.08, place.along);
}
// (the arrows about a place blended by how near they are, each side its mirror)
function streamed(streams, place) {
  const way = [0, 0, 0], side = place.on === 'face' ? Math.sign(place.at[0]) || 1 : /^Left/.test(place.on) ? 1 : -1; for (const s of streams) { if (s.on !== place.on) continue; let much = 1; if (s.on === 'face') { const [y, z] = lineOf(place, s.from); much = exp(-((abs(place.at[0]) - s.at[0]) ** 2 + (place.at[1] - y - s.at[1]) ** 2 + (place.at[2] - z - s.at[2]) ** 2) / (2 * s.reach ** 2)) + 1e-9; } way[0] += much * side * s.way[0]; way[1] += much * s.way[1]; way[2] += much * s.way[2]; }
  const n = place.normal, d = n ? way[0] * n[0] + way[1] * n[1] + way[2] * n[2] : 0, laid = n ? way.map((v, e) => v - d * n[e]) : way, l = hypot(...laid) || 1; return laid.map((v) => v / l);
}
// (a brow by its complexion's numbers: `set` { browLift, browArch, browWide }: upright by the nose, lying down along the arch, and falling toward the ear as it thins to a point, its hairs finer and shorter there)
function browed(place, { browLift = 0.5, browArch = 0.5, browWide = 0.35 } = {}) {
  const across = abs(place.at[0]) - 31, t = (across - BROW_RUNS[0]) / (BROW_RUNS[1] - BROW_RUNS[0]), falls = 7 * smooth(0.55, 1.05, t), high = place.at[1] - browRise(t, browLift, browArch) + falls - 1, v = high / (0.5 * browBand(clamp(t), browWide) * (1 - 0.4 * smooth(0.5, 1, t))), side = Math.sign(place.at[0]) || 1, lean = 1.15 * smooth(0.4, -0.02, t) + (v > 0 ? -0.35 : 0.35) * smooth(0, 0.35, t) - 0.6 * smooth(0.5, 1, t); return { fine: 1 - 0.3 * smooth(0.35, 1, t), much: (0.55 + 0.45 * smooth(0, 0.3, t)) * (1 - 0.2 * smooth(0.6, 1, t)) * smooth(-60, -30, place.at[2]) * smooth(-0.06, 0.05, t) * smooth(1.06, 0.8, t) * smooth(1.25, 0.6, abs(v)), way: [side * Math.cos(lean), Math.sin(lean), -0.35 * t] };
}
/** all that grows at a place of a body's skin, an entry an area: { area, perCm2, long (mm), thick (µm), melanin (µg/mg), red, core, takes (what it takes a radius, red, green, blue), curl (/mm), way (across to its left, up, ahead; along the skin where `normal` is told), lift, raise (degrees) }.
 * `place` is { on: 'face', at: [aside, up, ahead] from between its eyes in mm on a usual head, lines: { nose, mouth } each [up, ahead], normal } or { on: a bone's name, along: 0 to 1, normal }; `brow` how its brows run */
export function hairAt(hair, place, { brow, areas = Object.keys(HAIR_AREAS) } = {}) {
  const side = place.at ? (place.at[0] < 0 ? 'right' : 'left') : null; return areas.flatMap((area) => {
    const { lies, streams, asked } = HAIR_AREAS[area]; if (area === 'lashes' || ((asked || area === 'head') && !hair?.[area])) return []; let much = 0, fine = 1, way = [0, -1, 0];
    if (area === 'head') { if (place.on !== 'face') return []; const [x, y, z] = [place.at[0], place.at[1] - 25, place.at[2] + 82], h = wholeHair(hair.head); way = combed([x, y, z].map((v) => v / (hypot(x, y, z) || 1)), h); much = grownAt((Math.atan2(x, z) * 180) / Math.PI, (Math.asin(y / (hypot(x, y, z) || 1)) * 180) / Math.PI, { hairLine: h.line, hairTemples: h.temples }); }
    else if (area === 'brows') { if (place.on !== 'face') return []; ({ much, fine, way } = browed(place, brow)); } else { much = clamp(lies.reduce((most, l) => max(most, within(l, place)), 0)); way = much > 0 ? streamed(streams, place) : way; }
    if (much < 0.01) return []; const h = areaHair(hair, area, side); return [{ area, perCm2: h.dense * much, long: h.long * fine * (0.6 + 0.4 * much), thick: h.thick * fine, melanin: h.melanin, red: h.red, core: h.core, way, lift: h.lift, raise: h.raise, curl: h.curl, takes: airyTakes(takesOf(h.melanin, h.red, h.thick * fine), h.core) }];
  });
}
