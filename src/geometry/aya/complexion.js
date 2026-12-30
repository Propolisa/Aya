// SPDX-License-Identifier: CC0-1.0
// What a skin is made of, as a person would set it, and the colour that comes to: light goes in through the epidermis, where melanin
// takes some, is scattered back by the dermis, where blood takes some, and comes out through the epidermis again. So any
// setting is a skin someone could have. The same few lines colour a body in the view (creator/skin-shade.js).

import { AREAS, areaOf, overOf } from './areas.js';

/** each number of a complexion, 0 to 1 but for warmth: { label, describe, ends, at (where it starts), low, high } */
export const COMPLEXION = {
  vibrancy: { label: 'Vibrancy', describe: 'How strong all its colours are, from grey to vivid; lightness stays', ends: ['Muted', 'Vivid'], at: 0.5 },
  vibrantSkin: { label: 'Skin Vibrancy', describe: 'How strong the colours of its skin are, over the rest', ends: ['Muted', 'Vivid'], at: 0.5 },
  vibrantLips: { label: 'Lip Vibrancy', describe: 'How strong the colour of its lips is, over the rest', ends: ['Muted', 'Vivid'], at: 0.5 },
  vibrantEyes: { label: 'Eye Vibrancy', describe: 'How strong the colours of its eyes are, over the rest', ends: ['Muted', 'Vivid'], at: 0.5 },
  vibrantHair: { label: 'Hair Vibrancy', describe: 'How strong the colour of its brows and lashes is, over the rest', ends: ['Muted', 'Vivid'], at: 0.5 },
  tone: { label: 'Tone', describe: 'How much melanin the skin holds, from the lightest skin to the deepest', ends: ['Light', 'Deep'], at: 0.47 },
  warmth: { label: 'Warmth', describe: 'How much of the yellow pigments it holds, as carotene: cool and rosy, or golden', ends: ['Cool', 'Golden'], at: 0, low: -1, high: 1 },
  flush: { label: 'Flush', describe: 'How much blood shows through, most in cheeks, nose, ears, lips and knuckles', ends: ['Pale', 'Flushed'], at: 0.5 },
  uneven: { label: 'Imperfection', describe: 'How far it departs from an even, matched face: colour that wanders, fine veins, small marks, stray hairs, one side unlike the other', ends: ['Flawless', 'Lived In'], at: 0.45 },
  detail: { label: "Its Model's Detail", describe: "How much of the fine marks of its model's own skin it has: freckles, pores, blemishes, hairs; all of them in the middle, brought out past it. Its tone and areas stay yours", ends: ['None', 'Strong'], at: 1, high: 2 },
  modelColour: { label: "Its Model's Colour", describe: "How far its skin takes its model's own colour, shade painted into it and all, in place of its tone and areas", ends: ['Its Own', "Its Model's"], at: 0 },
  modelRelief: { label: "Its Model's Relief", describe: "How far its pores and fine lines are its model's own relief, in place of those made for it", ends: ['Its Own', "Its Model's"], at: 0 },
  modelShine: { label: "Its Model's Shine", describe: "How far it is matte and shiny where its model is: Shine still makes all of it more or less so", ends: ['Its Own', "Its Model's"], at: 0 },
  freckles: { label: 'Freckles', describe: 'Freckles where the sun falls: nose, cheeks, shoulders and arms', ends: ['None', 'Many'], at: 0 },
  moles: { label: 'Moles', describe: 'A few darker marks, here and there', ends: ['None', 'Several'], at: 0.15 },
  pores: { label: 'Pores', describe: 'How deep its pores and the fine net of lines between them are', ends: ['Smooth', 'Rough'], at: 0.45 },
  creases: { label: 'Expression Creases', describe: 'How deeply a forehead folds as its brows rise, and between them as they draw together: skin at rest shows none of it', ends: ['Smooth', 'Deep'], at: 0.4 },
  lines: { label: 'Fine Lines', describe: 'Lines about the eyes, the brow and the mouth, as skin gets with years', ends: ['None', 'Many'], at: 0.1 },
  fuzz: { label: 'Fine Hair', describe: 'The down on skin, too fine to see one by one: it softens the edge of a face and catches a light behind it', ends: ['None', 'Downy'], at: 0.35 },
  fold: { label: 'Lid Fold', describe: 'The fold an upper lid opens into: many people have none', ends: ['None', 'Deep'], at: 0.5 },
  shine: { label: 'Shine', describe: 'How oily or damp it is, most on brow, nose and chin', ends: ['Matte', 'Shiny'], at: 0.4 },
  iris: { label: 'Eye Colour', describe: 'How much melanin the iris holds: none is blue, a little green or hazel, more brown', ends: ['Blue', 'Dark'], at: 0.6 },
  irisWide: { label: 'Iris Size', describe: 'How much of the eye its iris takes, the clear bulge over it with it', ends: ['Small', 'Large'], at: 0.5 },
  irisAside: { label: 'Iris Outward', describe: 'How far to the side of its eye its iris sits: in towards the nose, or out', ends: ['In', 'Out'], at: 0, low: -1, high: 1 },
  irisUp: { label: 'Iris Height', describe: 'How high in its eye its iris sits', ends: ['Low', 'High'], at: 0, low: -1, high: 1 },
  whites: { label: 'Eye Whites', describe: 'How bright the whites of its eyes are', ends: ['Dull', 'Bright'], at: 0.5 },
  pupil: { label: 'Pupil', describe: 'How open its pupil is: small in bright light, wide in the dark', ends: ['Small', 'Wide'], at: 0.3 },
  amber: { label: 'Amber', describe: 'A golden ring about the pupil, as many green and hazel eyes have', ends: ['None', 'Strong'], at: 0.3 },
  lashes: { label: 'Lashes', describe: 'How long, thick and many its lashes are', ends: ['None', 'Long'], at: 0.5 },
  lashLine: { label: 'Lash Line', describe: 'The dark line along the edges of its lids, where lashes grow close or eyes are made up', ends: ['None', 'Drawn'], at: 0.25 },
  brows: { label: 'Brows', describe: 'How full its brows are', ends: ['None', 'Full'], at: 0.5 },
  browLift: { label: 'Brow Height', describe: 'How far over the eyes its brows sit', ends: ['Low', 'High'], at: 0.5 },
  browArch: { label: 'Brow Arch', describe: 'How much its brows rise and fall along their length', ends: ['Flat', 'Arched'], at: 0.5 },
  browWide: { label: 'Brow Thickness', describe: 'How broad its brows are from top to bottom', ends: ['Thin', 'Thick'], at: 0.35 },
  hair: { label: 'Hair Colour', describe: 'How much melanin its hair, brows and lashes hold: flaxen, brown or black', ends: ['Fair', 'Black'], at: 0.7 },
  red: { label: 'Hair Red', describe: 'How much of its melanin is the red kind: chestnut, auburn and ginger', ends: ['Ash', 'Ginger'], at: 0.15 },
  scalp: { label: 'Head Hair', describe: 'How thickly hair grows on its head', ends: ['Bald', 'Thick'], at: 0 },
  hairLong: { label: 'Hair Length', describe: 'How long the hair on its head is', ends: ['Shaven', 'Long'], at: 0.35 },
  hairCurl: { label: 'Hair Curl', describe: 'How tightly the hair on its head curls', ends: ['Straight', 'Coiled'], at: 0.2 },
  hairLine: { label: 'Hairline', describe: 'How far up its brow its hair begins', ends: ['Low', 'High'], at: 0.5 },
  hairTemples: { label: 'Temples', describe: 'How far its hair has drawn back at the temples', ends: ['Full', 'Drawn Back'], at: 0.3 },
  hairLie: { label: 'Hair Lies', describe: 'How close to its head its hair lies: standing up, or combed down', ends: ['Upright', 'Flat'], at: 0.35 },
  hairSwept: { label: 'Hair Swept', describe: 'Which way its hair is combed over the top', ends: ['Back', 'Forward'], at: 0.6 },
  hairPart: { label: 'Parting', describe: 'Where its hair parts to either side; in the middle of the slider, not at all', ends: ['Right', 'Left'], at: 0.5 },
  stubble: { label: 'Beard Shadow', describe: 'Shaved hair showing through on lip, chin, jaw and throat', ends: ['None', 'Heavy'], at: 0 },
  lipOver: { label: 'Upper Lip Line', describe: 'How far up the colour of the upper lip goes', ends: ['Thin', 'Full'], at: 0.375 },
  lipUnder: { label: 'Lower Lip Line', describe: 'How far down the colour of the lower lip goes', ends: ['Thin', 'Full'], at: 0.375 },
  lipBow: { label: "Cupid's Bow", describe: 'How deep the upper line dips in its middle', ends: ['None', 'Deep'], at: 0.5 },
  lipEdge: { label: 'Lip Edge', describe: 'How sharply the colour of the lips ends', ends: ['Soft', 'Drawn'], at: 0.7 },
  lips: { label: 'Lip Colour', describe: 'How far its lips stand out from the skin about them', ends: ['Pale', 'Deep'], at: 0.5 },
};
/** what may be any colour at all in place of its natural run: { label, describe, of: the number it stands in for }, each '#rrggbb' or null */
export const COLOURS = {
  skinColour: { label: 'Any Skin Colour', describe: 'A skin of any colour: its freckles, flush and shading stay', of: 'tone' },
  irisColour: { label: 'Any Eye Colour', describe: 'An iris of any colour: its strands, depth and amber stay', of: 'iris' },
  irisEdge: { label: 'Eye Colour at the Edge', describe: 'The outer part of the iris of another colour than the inner, as blue or grey about brown is', of: 'irisWide' },
  whiteColour: { label: 'Any Eye White', describe: 'The whites of its eyes of any colour, their shade by the lids still to come', of: 'whites' },
  whiteRim: { label: "Eye White's Rim", describe: 'What the whites redden to at the corners and far under the lids', of: 'whites' },
  lashColour: { label: 'Any Lash Colour', describe: 'Lashes of any colour, as mascara gives; else a darker shade of the hair', of: 'lashes' },
  hairColour: { label: 'Any Hair Colour', describe: 'Hair and brows of any colour', of: 'hair' },
  scalpColour: { label: 'Head Hair Colour', describe: 'The hair on its head of another colour than its brows, as grey hair is', of: 'scalp' },
  scalpEnds: { label: 'Head Hair Ends', describe: 'The ends and streaks of the hair on its head, as sun or dye has them; else as the rest of it', of: 'scalp' },
  beardColour: { label: 'Beard Colour', describe: 'A beard of another colour than dark hair leaves: grey, white or dyed', of: 'stubble' },
  lipColour: { label: 'Any Lip Colour', describe: 'Lips of any colour, as paint gives', of: 'lips' },
};
/** how much of its strength a colour of `part` (Skin, Lips, Eyes, Hair) keeps: 1 at the middle of both sliders, none at an end; and a linear colour with so much of it */
export const vibrantOf = (c, part) => { const by = (v) => (v < 0.5 ? 2 * v : 1 + 1.6 * (v - 0.5)); return by(c.vibrancy) * by(c[`vibrant${part}`]); }, vibrant = (c, k) => { const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; return c.map((v) => Math.max(0, y + k * (v - y))); };
/** a '#rrggbb' as linear red, green and blue */
export const linear = (hex) => [1, 3, 5].map((k) => { const v = parseInt(hex.slice(k, k + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
/** how much of an eye's ball its iris spans, and of the iris its pupil, at either end of those numbers; how far an iris turns aside or up at most, degrees; and how bright its white is beside a natural one */
export const IRIS_SHARE = [0.303, 0.707], PUPIL_SHARE = [0.15, 0.65], IRIS_TURN = 12, WHITES = [0.4, 1.6], between = ([low, high], v) => low + (high - low) * v;
/** a complexion whole, each thing it does not say as it starts; `lipLine` is the outline of its lips where one was traced (lips.js); `areas` what areas of its face have over the rest (areas.js); `own` is a number that makes its chances its own: where its marks, strands and stray hairs fall */
export const whole = (c = {}) => Object.fromEntries(Object.entries(COMPLEXION).map(([k, { at }]) => [k, c?.[k] ?? at]).concat(Object.keys(COLOURS).map((k) => [k, c?.[k] ?? null]), [...['worn', 'bearded'].flatMap((k) => (c?.[k] ? [[k, c[k]]] : [])), ['browsFrom', c?.browsFrom ?? 'grown'], ['lashesFrom', c?.lashesFrom ?? 'grown'], ['own', c?.own ?? 1], ['lipLine', c?.lipLine ?? null], ['areas', c?.areas ?? null], ['sides', c?.sides ?? null]]));
/** where its brows come from: made for it by its numbers, or each hair read off the brows its model has painted */
export const BROWS_FROM = { grown: 'Grown', model: "Its Model's" };
/** what the two sides of a face may each have their own of, in a complexion's `sides` { right, left }; and a complexion whole as one side has it */
export const SIDED = ['iris', 'irisColour', 'irisWide', 'irisAside', 'irisUp', 'pupil', 'amber', 'whites', 'lashes', 'lashColour', 'lashLine', 'brows', 'browLift', 'browArch', 'browWide', 'areas'], sideOf = (c, side) => ({ ...whole(c), ...(c?.sides?.[side] ?? {}), areas: Object.fromEntries(Object.keys(AREAS).map((k) => [k, areaOf(c, k, side)])) });
/** complexions to begin from, evenly over the skins people have, each as flushed and as golden as measured skins of its tone are (research/skin-tones) */
export const COMPLEXIONS = {
  'Very Light': { tone: 0.2, warmth: -0.08, iris: 0.2, hair: 0.45 }, Freckled: { tone: 0.24, warmth: -0.05, freckles: 0.8, iris: 0.3, amber: 0.7, hair: 0.4, red: 0.6 }, Light: { tone: 0.32, warmth: 0, iris: 0.5, hair: 0.7 }, Medium: { tone: 0.44, warmth: 0.06, iris: 0.75, hair: 0.9 },
  Tan: { tone: 0.55, warmth: 0.17, iris: 0.85, hair: 0.95 }, Brown: { tone: 0.66, warmth: 0.35, iris: 0.9, hair: 1 }, Deep: { tone: 0.77, warmth: 0.35, flush: 0.55, iris: 0.95, hair: 1 }, 'Very Deep': { tone: 0.88, warmth: -0.3, iris: 1, hair: 1 },
};
// (red, green and blue: what melanin takes per mm; what blood, the yellow pigments and bare dermis take beside what the dermis scatters; and what melanin sends back itself.
// Begun from the spectra of each, then fitted to 15,254 measurements of 2,113 people of eight groups, each group counting alike: research/skin-tones)
export const EUMELANIN = [37.44, 45.89, 56.82], BLOOD = [0.22, 4.348, 3.728], YELLOW = [0, 0.0359, 0.8237], DERMIS = [0.0064, 0.00424, 0.00457], TOP = [0.0278, 0.0108, 0.0055];
// (mm of epidermis; the share of it melanin is at the lightest and the deepest; how much blood, pale and flushed; and yellow, cool and golden)
export const DEEP = 0.055, MELANIN = [0.02, 1], BLOODIED = [0.003, 0.05], GOLDEN = [0.02, 0.6], INNER = 4.709;
/** how much of its flush a skin shows where nothing stands out; and how much more lips have, from the palest to the deepest */
export const BARE = 1, LIPS = [0.05, 0.55];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** how much melanin a tone has, how much of it is the warm kind, and how much blood a flush has */
export const melaninOf = (tone) => MELANIN[0] * (MELANIN[1] / MELANIN[0]) ** clamp(tone, 0, 1.1), warmOf = (warmth) => 0.5 + 0.5 * clamp(warmth, -1, 2), bloodOf = (flush) => BLOODIED[0] * (BLOODIED[1] / BLOODIED[0]) ** clamp(flush, 0, 1.45);
/** the colour of a skin of so much melanin, so warm (0 to 1, and past it), and with so much blood: linear red, green and blue */
export function skinColour(melanin, warm, blood) {
  const yellow = GOLDEN[0] * (GOLDEN[1] / GOLDEN[0]) ** warm; return [0, 1, 2].map((c) => { const over = Math.exp(-2 * DEEP * melanin * EUMELANIN[c]), a = 1 / (1 + DERMIS[c] + yellow * YELLOW[c] + blood * BLOOD[c]), s = Math.sqrt(3 * (1 - a)); return 0.5 * a * (1 + Math.exp((-4 / 3) * INNER * s)) * Math.exp(-s) * over + TOP[c] * (1 - over); });
}
/** the colour a complexion has where nothing stands out, linear */
export const toneOf = (c) => { const { tone, warmth, flush } = whole(c); return skinColour(melaninOf(tone), warmOf(warmth), bloodOf(BARE * flush)); };
/** the colour its lips have, linear */
export const lipToneOf = (c) => { const { tone, warmth, flush, lips } = whole(c), [t, w, f] = overOf(c, 'lips'); return skinColour(melaninOf(tone - 0.06 + t), warmOf(warmth + w), bloodOf(BARE * flush + LIPS[0] + LIPS[1] * lips + f)); };
