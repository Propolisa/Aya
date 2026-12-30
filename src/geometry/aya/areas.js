// SPDX-License-Identifier: CC0-1.0
// The areas of a face whose skin differs from the rest of it: redder about the nose, darker in the lids, yellower along the jaw. Each has a
// tone, a warmth and a flush over the skin's own, and one runs into the next.
import { shapesOf } from './settle.js';

/** what an area may have over the skin's own: { label, describe, ends, at, low, high } */
export const OF_AREA = {
  tone: { label: 'Tone', describe: 'How much more melanin or shade it holds than the rest of the skin', ends: ['Lighter', 'Darker'], at: 0, low: -0.6, high: 0.6 },
  warmth: { label: 'Warmth', describe: 'Cooler and rosier, or more golden, than the rest of the skin', ends: ['Cool', 'Golden'], at: 0, low: -1.5, high: 1.5 },
  flush: { label: 'Flush', describe: 'How much more blood shows through than in the rest of the skin', ends: ['Paler', 'Redder'], at: 0, low: -1, high: 1 },
  shine: { label: 'Shine', describe: 'More matte, or more oily and wet, than the rest of the skin', ends: ['Matte', 'Shiny'], at: 0, low: -1, high: 1 },
};
/** each area: { label, from: what its height is taken from, at: how far aside, up and ahead of the eyes, wide: how far it goes aside and up, natural: what it has over the skin's own in anyone of a usual flush: nose tip, neck, forehead and chin as measured over people of eight groups (research/skin-tones), the lids and wings by eye }, millimetres on a grown face; lips lie within their own line (lips.js), and what a lower lip has is over what both have */
export const AREAS = {
  forehead: { label: 'Forehead', from: 'eye', at: [22, 48, 8], wide: [22, 20], natural: { tone: 0.02 } }, temples: { label: 'Temples', from: 'eye', at: [58, 18, -24], wide: [14, 18] }, glabella: { label: 'Between Brows', from: 'eye', at: [0, 17, 20], wide: [10, 11] },
  lids: { label: 'Upper Lids', from: 'eye', at: [32, 8, 12], wide: [13, 4.5], natural: { flush: 0.1 } }, inner: { label: 'Inner Eye Corners', from: 'eye', at: [15, -2, 12], wide: [5, 8] }, lower: { label: 'Lower Lids', from: 'eye', at: [27, -8, 12], wide: [13, 3.5], natural: { tone: 0.04, flush: 0.1 } }, underEyes: { label: 'Under Eyes', from: 'eye', at: [27, -17, 12], wide: [14, 6], natural: { tone: 0.05, flush: 0.05 } },
  bridge: { label: 'Nose Bridge', from: 'eye', at: [0, -14, 30], wide: [7, 13] }, tip: { label: 'Nose Tip', from: 'nose', at: [0, 13, 52], wide: [9, 9], natural: { tone: -0.04, warmth: 0.17, flush: 0.1 } }, wings: { label: 'Nose Wings', from: 'nose', at: [17, 6, 28], wide: [5, 8], natural: { flush: 0.08 } }, beside: { label: 'Beside Nose', from: 'nose', at: [27, -2, 20], wide: [6, 11] },
  cheeks: { label: 'Cheeks', from: 'nose', at: [44, 10, 6], wide: [13, 12] }, outer: { label: 'Outer Cheeks', from: 'mouth', at: [60, 12, -28], wide: [16, 20] }, over: { label: 'Over Lips', from: 'mouth', at: [9, 14, 32], wide: [12, 5] }, lips: { label: 'Lips' }, lowerLip: { label: 'Lower Lip' }, under: { label: 'Under Lips', from: 'mouth', at: [0, -17, 28], wide: [14, 5] }, corners: { label: 'Mouth Corners', from: 'mouth', at: [31, -2, 18], wide: [7, 8] },
  chin: { label: 'Chin', from: 'mouth', at: [0, -31, 22], wide: [17, 9], natural: { flush: 0.02 } }, jaw: { label: 'Jaw', from: 'mouth', at: [44, -24, -8], wide: [18, 14] }, ears: { label: 'Ears', from: 'eye', at: [76, -12, -82], wide: [14, 24] }, neck: { label: 'Neck', from: 'mouth', at: [28, -80, -40], wide: [34, 32], natural: { tone: 0.05, warmth: 0.13, flush: -0.2 } },
};
const USUAL = 0.5, placed = Object.entries(AREAS).filter(([, a]) => a.at), each = Object.keys(OF_AREA);
/** what of an area is its colour */
export const COLOURED = ['tone', 'warmth', 'flush'];
/** how many spots a face's areas are (spotsOf), and how much the skin's own counts beside them */
export const SPOTS = placed.reduce((n, [, a]) => n + (a.at[0] ? 2 : 1), 0), REST = 0.12;
/** what a person set an area to, on one `side` or both: { tone, warmth, flush } */
export const areaOf = (c, key, side) => Object.fromEntries(each.map((k) => [k, c?.sides?.[side]?.areas?.[key]?.[k] ?? c?.areas?.[key]?.[k] ?? 0]));
/** what an area has over the skin's own, with what it has in anyone: [tone, warmth, flush] */
export const overOf = (c, key, side) => { const set = areaOf(c, key, side); return COLOURED.map((k) => set[k] + (AREAS[key].natural?.[k] ?? 0) * (k === 'flush' ? (c?.flush ?? USUAL) / USUAL : 1)); };
// (how shiny each area is over the rest of a face, where nothing else is said: the middle of three painted characters, not measured people. One is 0.6 of the roughness)
const SHINY = {forehead: -0.11, temples: -0.06, glabella: -0.13, lids: -0.29, inner: 0.12, lower: 0.44, underEyes: 0.44, bridge: 0.32, tip: 0.34, wings: 0.08, cheeks: 0.18, outer: 0.08, over: -0.15, under: -0.1, chin: -0.11, neck: -0.37};
/** what an area's roughness is over the skin's own; `natural` how much of what it has in anyone counts, none where a model's own shine is taken */
export const roughOf = (c, key, side, natural = 1) => 0.6 ** (areaOf(c, key, side).shine + natural * (SHINY[key] ?? 0));
/** areas with some of their numbers set anew, the rest as they were */
export const joined = (was, set) => (set ? { ...was, ...Object.fromEntries(Object.entries(set).map(([k, v]) => [k, { ...was?.[k], ...v }])) } : was ?? null);
/** areas without the numbers `set` has: what is left of a side's own once both are set */
export const without = (was, set) => (was && set ? Object.fromEntries(Object.entries(was).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).filter(([n]) => !(n in (set[k] ?? {}))))])) : was);
/** every spot of a face's areas, millimetres at rest: { key, side: 'right', 'left' or none, at, wide: one over how far it goes aside, up and ahead }; none without eyes, a nose and a mouth */
export function spotsOf(scene) {
  const by = new Map(shapesOf(scene).map((n) => [n.name, n.args])), [r, l] = ['Right', 'Left'].map((s) => by.get(`${s} Eye`)?.a), mouth = by.get('Mouth Opening Corners'), nose = by.get('Nose Tip'); if (!r || !l || !mouth?.b || !nose?.b) return [];
  const mid = r.map((v, e) => 500 * (v + l[e])), k = (500 * Math.abs(l[0] - r[0])) / 30.4, from = { eye: mid[1], mouth: 1000 * mouth.b[1], nose: 500 * (nose.a[1] + nose.b[1]) - 3 * k }, right = Math.sign(r[0] - l[0]);
  return placed.flatMap(([key, { from: of, at: [x, y, z], wide: [w, h] }]) => (x ? [['right', right], ['left', -right]] : [[undefined, 0]]).map(([side, way]) => ({ key, side, at: [mid[0] + way * k * x, from[of] + k * y, mid[2] + k * z], wide: [1 / (k * w), 1 / (k * h), 0.6 / (k * Math.max(w, 14))] })));
}
/** how much of each spot a place has, millimetres at rest: with what is left to the skin's own they add up to one */
export function sharesAt(spots, p) { const w = spots.map(({ at, wide }) => Math.exp(-0.5 * at.reduce((s, v, e) => s + ((p[e] - v) * wide[e]) ** 2, 0))), all = REST + w.reduce((s, v) => s + v, 0); return w.map((v) => v / all); }
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** how much of a beard grows at a place, millimetres at rest, 0 to 1, and what a full one leaves of the skin's colour (creator/skin-shade.js draws it) */
export function beardAt([x, y, z], { eyes, mouth }) { const [wide, my, , mx] = mouth, bx = Math.abs(x - mx), by = y - my, top = 11 - 15 * smooth(0.75 * wide, 1.25 * wide, bx) + 46 * smooth(1.3 * wide, 3 * wide, bx); return 0.75 * (1 - smooth(-6, 5, by - top)) * smooth(-105, -62, by) * smooth(-40, 5, z - eyes[2] + 95); }
export const BEARDED = [0.5, 0.55, 0.62];
