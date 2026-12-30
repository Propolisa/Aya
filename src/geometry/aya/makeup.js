// SPDX-License-Identifier: CC0-1.0
// Makeup: layers laid over the skin one on another, each a colour, how much of the skin it covers and how it shines, over the areas of a face
// (areas.js). The skin's pores and marks go on under it, as far as it lets them through.

/** each layer in the order it goes on: { label, describe, colour: what it begins with, on: how much of it each area takes, over: 'skin' darkens or lightens what is there instead of covering it, gloss: how much shinier it leaves the skin, from -1 to 1 } */
export const LAYERS = {
  foundation: { label: 'Foundation', describe: 'Evens the skin out in its own tone: marks and redness show less', colour: null, gloss: -0.3, on: { forehead: 1, temples: 1, glabella: 1, underEyes: 1, bridge: 1, tip: 1, wings: 1, beside: 1, cheeks: 1, outer: 1, over: 1, under: 1, corners: 1, chin: 1, jaw: 1, neck: 0.4 } },
  contour: { label: 'Contour', describe: 'A cool shade under the cheekbones, at the temples, along the jaw and beside the nose', colour: '#8a6a58', over: 'skin', gloss: -0.2, on: { temples: 0.6, outer: 0.7, jaw: 0.7, wings: 0.35 } },
  blush: { label: 'Blush', describe: 'Colour in the cheeks', colour: '#d9766f', over: 'skin', gloss: 0, on: { cheeks: 1, outer: 0.35, tip: 0.12 } },
  highlighter: { label: 'Highlighter', describe: 'A light sheen where light would fall first: nose, inner eyes, over the lip', colour: '#f6ddc8', gloss: 0.8, on: { bridge: 0.7, inner: 0.8, over: 0.35, underEyes: 0.2, glabella: 0.25 } },
  shadow: { label: 'Eye Shadow', describe: 'Colour on the lids', colour: '#8c5f52', gloss: 0.1, on: { lids: 1, inner: 0.25, lower: 0.35 } },
  lipstick: { label: 'Lipstick', describe: 'Colour on the lips, inside their line', colour: '#a8323a', gloss: 0.3, on: { lips: 1, lowerLip: 1 } },
};
/** what a person sets a layer to: { much: 0 to 1, colour: '#rrggbb' or null for its own, suits: whether that colour is made to suit the skin, as a layer's own always is, finish: 0 matte to 1 glossy, half as the layer comes } */
export const worn = (makeup, layer) => ({ much: 0, colour: null, suits: false, finish: 0.5, ...makeup?.[layer] });
const linear = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v < 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)), clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), WHITE = 0.62, lightOf = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
// (colours here are said as they are on a light skin, so much light; on a deeper one the same look is deeper with it)
const SAID_ON = 0.35, suited = (paint, skin) => { const k = Math.min(1.1, lightOf(skin) / SAID_ON); return paint.map((v) => v * k); };
/** what lies on an `area` over a skin of so much light (linear): { colour, cover: 0 bare to 1, tint: what the skin's own light is multiplied by, gloss }; nothing worn leaves cover 0, tint 1 and gloss 0 */
export function laidOn(makeup, area, skin) {
  let colour = [...skin], cover = 0, tint = [1, 1, 1], gloss = 0;
  for (const [name, { on, colour: own, over, gloss: shines }] of Object.entries(LAYERS)) {
    const { much, colour: chosen, suits, finish } = worn(makeup, name), a = clamp(much * (on[area] ?? 0)); if (!a) continue; const hue = chosen ?? own, said = hue ? linear(hue) : skin, paint = hue && (suits || !chosen) && over !== 'skin' ? suited(said, skin) : said;
    if (over === 'skin') tint = tint.map((t, k) => t * (1 - a + a * Math.min(1, paint[k] / WHITE))); else { const all = a + cover * (1 - a); colour = colour.map((c, k) => (paint[k] * a + c * cover * (1 - a)) / all); cover = all; }
    gloss += a * (shines + 2 * (finish - 0.5));
  }
  return { colour, cover, tint, gloss: clamp(gloss, -1, 1) };
}
/** looks to begin from, each layer's settings */
export const LOOKS = {
  None: {}, Natural: { foundation: { much: 0.35 }, blush: { much: 0.25 }, lipstick: { much: 0.35, colour: '#b8656a', suits: true } },
  Everyday: { foundation: { much: 0.5 }, contour: { much: 0.3 }, blush: { much: 0.35 }, shadow: { much: 0.4 }, lipstick: { much: 0.6, colour: '#b0525a', suits: true } },
  'Smoky Eyes': { foundation: { much: 0.6 }, contour: { much: 0.45 }, blush: { much: 0.2 }, shadow: { much: 0.85, colour: '#2e2629', suits: true, finish: 0.35 }, lipstick: { much: 0.5, colour: '#b98078', suits: true } },
  'Red Lips': { foundation: { much: 0.6 }, contour: { much: 0.3 }, blush: { much: 0.2 }, highlighter: { much: 0.4 }, lipstick: { much: 0.95, colour: '#a01522', suits: true, finish: 0.6 } },
  Dewy: { foundation: { much: 0.3, finish: 0.8 }, blush: { much: 0.35, colour: '#e08a80', suits: true }, highlighter: { much: 0.7 }, lipstick: { much: 0.45, colour: '#c8767a', suits: true, finish: 0.95 } },
};
