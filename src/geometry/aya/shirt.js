// SPDX-License-Identifier: CC0-1.0
// The undershirt a body wears in the Body workspace, as an artist cuts it: how its neckline falls, how far apart its straps stand and how wide they are.
// Its edges are worked out from the base of the throat at each pixel (creator/skin-shade.js), so a cut changes no shape.

/** each number of its cut, 0 to 1: { label, describe, ends, at (where it starts) } */
export const SHIRT = {
  deep: { label: 'Neckline', describe: 'How far under the base of the throat its neckline falls', ends: ['High', 'Low'], at: 0.35 },
  apart: { label: 'Width', describe: 'How far apart its straps stand', ends: ['Close', 'Wide'], at: 0.45 },
  strap: { label: 'Straps', describe: 'How wide its straps are, from a thin one to a sleeveless shirt', ends: ['Thin', 'Broad'], at: 0.5 },
};
/** and its colour (complexion.js COLOURS) */
export const NAVY = '#303440';
export const SHIRT_COLOURS = { shirtColour: { label: 'Colour', describe: 'The colour of the undershirt and shorts', starts: NAVY } };
export const wholeShirt = (s = {}) => Object.fromEntries(Object.entries(SHIRT).map(([k, { at }]) => [k, s?.[k] ?? at]).concat([['shirtColour', s?.shirtColour ?? null]]));
/** its cut in millimetres from the base of the throat: how far under it the neckline falls, and how far out its straps begin and end */
export const cutOf = (s) => { const { deep, apart, strap } = wholeShirt(s), inner = 52 + 60 * apart; return [12 + 75 * deep, inner, inner + 14 + 52 * strap]; };
