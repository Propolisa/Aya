// SPDX-License-Identifier: CC0-1.0
// How brows and lashes lie by the numbers a complexion has for them: what grows them (creator/lashes.js) and what reads them off a face (colouring.js) both go by it.
const mix = (a, b, t) => a + (b - a) * t, soft = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** how many places along a lid's edge its line is told by */
export const LID_RUN = 24;
// (millimetres over the eye's middle a brow runs at, t of the way out from the nose, and how broad it is there; and how much of its full length a lash has)
export const BROW_RUNS = [-14.5, 28.5], browRise = (t, lift, arch) => 20.4 + 24 * (lift - 0.5) + 2 * arch * (mix(17.6, 23.6, soft(-0.1, 0.62, t)) - 6.6 * soft(0.58, 1.12, t) - 20.4), browBand = (t, wide) => (0.62 + 1.1 * wide) * mix(7.6, mix(1.2, 4, wide), soft(0.3, 1, t)) * mix(0.75, 1, soft(0, 0.12, t)), LASH = 8.4, lashLong = (much) => mix(0.2, 1.35, much);
