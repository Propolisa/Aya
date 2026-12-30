// SPDX-License-Identifier: CC0-1.0
// A head of hair as one record: what is in each hair, how thick and curled it is, how it is cut and lies. Every number is physical, in its own
// unit; what follows from it (how far a curl springs up, how dark a thick hair is) is computed, here and in groom.js. Sources: research/hair.
import { linear } from './complexion.js';

const share = (label, describe, ends, at, more = {}) => ({ label, describe, ends, at, low: 0, high: 1, unit: '%', ...more });
/** each number of a head of hair: { group, label, describe, ends, at, low, high, unit, bend (how much finer its slider is at the low end), reads (how it is said, where not as it is) } */
export const HAIR = {
  melanin: { group: 'Colour', label: 'Melanin', describe: 'How much pigment each hair holds, in millionths of a gram a thousandth: next to none is platinum, 2 blonde, 10 brown, 25 black', ends: ['Platinum', 'Black'], at: 12, low: 0, high: 30, unit: 'µg/mg', bend: 3 },
  red: share('Red Pigment', 'How far its pigment goes from that of dark hair to that of red hair, which hardly takes red light', ['Ash', 'Ginger'], 0.04, { group: 'Colour' }),
  core: share('Ashiness', 'How much white light the air inside each hair scatters back past its pigment: none is warm and clear, much is ashy and dull', ['Warm', 'Ashy'], 0.15, { group: 'Colour' }),
  grey: share('Grey Hairs', 'How many of the hairs have no pigment left: each is white, and among dark ones they look grey', ['None', 'All'], 0, { group: 'Colour' }),
  bleach: share('Bleached', 'How much of its own pigment has been taken out: a dye shows only as far as this lets it', ['Not', 'Wholly'], 0, { group: 'Colour' }),
  roots: { group: 'Colour', label: 'Grown Out', describe: 'How long the untouched hair at the roots is since it was bleached or dyed', ends: ['Fresh', 'Months'], at: 0, low: 0, high: 150, unit: 'mm', bend: 2 },
  ends: share('Ends', 'How far up from the tips a second bleach and dye reaches, fading in', ['None', 'To the Roots'], 0, { group: 'Colour' }),
  endsBleach: share('Ends Bleached', 'How much pigment is taken out of the ends', ['Not', 'Wholly'], 0.8, { group: 'Colour', of: 'ends' }),
  streaks: share('Streaks', 'How many of the locks have a bleach and dye of their own', ['None', 'Most'], 0, { group: 'Colour', high: 0.7 }),
  streaksBleach: share('Streaks Bleached', 'How much pigment is taken out of the streaks', ['Not', 'Wholly'], 0.8, { group: 'Colour', of: 'streaks' }),
  long: { group: 'Shape', label: 'Length', describe: 'How long the hair on top is, pulled straight: curls stand shorter, by as much as they curl', ends: ['Shaven', 'Long'], at: 60, low: 1, high: 600, unit: 'mm', bend: 2.5 },
  sides: share('Sides', 'How long the sides and nape are cut beside the top', ['Shaved', 'As the Top'], 1, { group: 'Shape', low: 0.02 }),
  level: share('Cut Level', 'Cut in layers, each hair as long as the next, or level, all ends at one height, as a bob', ['Layered', 'Level'], 0, { group: 'Shape' }),
  fringe: { group: 'Shape', label: 'Fringe', describe: 'How long the hair combed down over the brow is; none leaves it with the rest', ends: ['None', 'To the Eyes'], at: 0, low: 0, high: 120, unit: 'mm' },
  curl: { group: 'Shape', label: 'Curl', describe: 'How tightly each hair is grown to bend, as one over the radius of its curl: straight hair 0.03, waves 0.06, curls 0.15, coils 0.3, tight coils 0.5 and over', ends: ['Straight', 'Tight Coils'], at: 0.03, low: 0.002, high: 0.8, unit: '/mm', bend: 3, reads: (v) => `${(2 / v).toFixed(v > 0.1 ? 1 : 0)} mm` },
  open: share('Curl Openness', 'How far along a curl goes as it turns, at rest: rings close on each other, or a long drawn wave', ['Springs', 'Waves'], 0.6, { group: 'Shape', low: 0.15, high: 0.95 }),
  uneven: share('Curl Unevenness', 'How much its curl changes along a hair, and turns back the other way', ['Even', 'Wandering'], 0.35, { group: 'Shape' }),
  lift: { group: 'Shape', label: 'Lift', describe: 'How steeply it leaves the skin: combed flat, or standing', ends: ['Flat', 'Upright'], at: 25, low: 0, high: 90, unit: '°' },
  sets: share('Set', 'How much of the shape it is combed and dried in each hair keeps, as a fringe or a bob does; the rest falls by its weight', ['Falls Free', 'Holds'], 1, { group: 'Shape' }),
  swept: { group: 'Shape', label: 'Swept', describe: 'Which way it is combed over the top', ends: ['Back', 'Forward'], at: 0.2, low: -1, high: 1 },
  part: { group: 'Shape', label: 'Parting', describe: 'Where it parts to either side; in the middle of the slider, not at all', ends: ['Right', 'Left'], at: 0, low: -1, high: 1 },
  tied: share('Tied', 'How much of the hair is tied, from the top of the head down: half is half up, all is all of it', ['Loose', 'All'], 0, { group: 'Tied' }),
  tieHigh: share('Tie Height', 'Where at the back of the head it is tied', ['Nape', 'Crown'], 0.55, { group: 'Tied', of: 'tied' }),
  combed: share('Combed Back', 'How smooth the hair lies on its way to the tie: drawn back by the fingers in locks, or brushed flat', ['By Fingers', 'Brushed'], 1, { group: 'Tied', of: 'tied' }),
  wound: share('Wound', 'How much of what is past the tie is wound into a bun, as wide as its hair makes it; the rest hangs from it as a tail', ['Tail', 'Bun'], 1, { group: 'Tied', of: 'tied' }),
  wisps: share('Short Hairs', 'How many short fine hairs at the hairline do not reach the tie: most lie back, some stand', ['None', 'Many'], 0.5, { group: 'Tied', of: 'tied' }),
  loose: { group: 'Tied', label: 'Loose Strands', describe: 'How many thin locks are left out of tied hair, about the face and at the nape', ends: ['None', 'Many'], at: 0, low: 0, high: 60, unit: 'locks', of: 'tied' },
  looseLong: { group: 'Tied', label: 'Strand Length', describe: 'How long the longest of them are: 120 reaches the cheekbone, 200 the jaw, 300 the collarbone', ends: ['Short', 'Long'], at: 240, low: 40, high: 450, unit: 'mm', of: 'loose' },
  looseUneven: share('Uneven Lengths', 'How much shorter than the longest the others are: no two alike, or all of one length', ['Even', 'Uneven'], 0.6, { group: 'Tied', of: 'loose' }),
  looseLead: share('Leading Strands', 'How far one or two a side stand out among them: fuller, broader, from farther forward, ahead of the face before they fall, and lighter at their ends; the rest are thinner by as much', ['Alike', 'Leading'], 0, { group: 'Tied', of: 'loose' }),
  looseMiddle: share('Beside the Middle', 'How many of them fall from the hairline over the brow, to either side of its middle', ['None', 'Most'], 0.35, { group: 'Tied', of: 'loose' }),
  looseNape: share('At the Nape', 'How many of them hang at the nape; the rest fall from the temples and before the ears', ['None', 'Most'], 0.15, { group: 'Tied', of: 'loose' }),
  plaited: { group: 'Tied', label: 'Strands', describe: 'How many strands each plait is wound of: two a twist, three a braid; one, and it hangs free, unless it is matted into locs', ends: ['Free', 'Braid'], at: 1, low: 1, high: 3, unit: 'strands', step: 1 },
  matted: share('Matted', 'How far the hairs of a lock have grown into one body, as locs have', ['Free', 'Locs'], 0, { group: 'Tied' }),
  plaitWide: { group: 'Tied', label: 'Plait Width', describe: 'How wide each is. How many there are and how large the sections they are parted in follow from how much hair that takes', ends: ['Fine', 'Broad'], at: 9, low: 4, high: 40, unit: 'mm', bend: 2, of: 'plaits' },
  plaitTurn: share('Tightness', 'How soon its strands go round each other', ['Drawn Out', 'Tight'], 0.6, { group: 'Tied', of: 'plaits' }),
  line: { group: 'Shape', label: 'Hairline', describe: 'How far up the brow it begins', ends: ['Low', 'High'], at: 0.5, low: 0, high: 1 },
  temples: { group: 'Shape', label: 'Temples', describe: 'How far it has drawn back at the temples', ends: ['Full', 'Drawn Back'], at: 0.3, low: 0, high: 1 },
  nape: { group: 'Shape', label: 'Nape', describe: 'How far down the neck it grows behind', ends: ['High', 'Low'], at: 0.5, low: 0, high: 1 },
  soft: share('Soft Hairline', 'How gradually it begins: sharp as a fresh cut, or with finer, shorter hairs ever thicker over a finger\'s breadth', ['Sharp', 'Soft'], 1, { group: 'Shape' }),
  thick: { group: 'Strands', label: 'Thickness', describe: 'How thick each hair is. A thicker one is stiffer, heavier and, with the same pigment, darker', ends: ['Fine', 'Coarse'], at: 72, low: 40, high: 120, unit: 'µm' },
  oval: { group: 'Strands', label: 'Cross-Section', describe: 'How much wider each hair is one way than the other: a flat one bends more easily', ends: ['Round', 'Flat'], at: 1.4, low: 1, high: 2.2, unit: '×' },
  dense: { group: 'Strands', label: 'Density', describe: 'How many hairs grow on each square centimetre: most heads have 150 to 230', ends: ['Bald', 'Dense'], at: 190, low: 0, high: 300, unit: '/cm²' },
  lock: { group: 'Strands', label: 'Lock Width', describe: 'How wide the locks are that hairs gather in and curl together', ends: ['Fine', 'Broad'], at: 5, low: 2, high: 16, unit: 'mm' },
  clump: share('Clumping', 'How closely the hairs of a lock keep together toward its tip', ['Loose', 'Drawn Together'], 0.4, { group: 'Strands' }),
  frizz: share('Frizz', 'How far each hair goes its own way out of the curl of its lock', ['Smooth', 'Frizzy'], 0.15, { group: 'Strands' }),
  stray: share('Flyaways', 'How many hairs keep to no lock at all', ['None', 'Many'], 0.02, { group: 'Strands', high: 0.25 }),
  tieTension: { group: 'Devices', label: 'Tie Tension', describe: 'How hard its elastic is stretched, all turns together. What it grips with is a little over twice that; a harder pull, as of a dive, slips it off', ends: ['Worn Out', 'Tight'], at: 4, low: 0.5, high: 12, unit: 'N', of: 'tied' },
  tieWound: share('Winding', 'How tightly its bun was wound. Calm swimming never undoes it; what goes over its hold, as a sprint, a dive or a sharp turn, loosens it by so much each time, and a loosened bun holds less. All of it holds twice as much as half', ['Slack', 'Tight'], 1, { group: 'Devices', of: 'tied', low: 0.1 }),
  tieWide: { group: 'Devices', label: 'Tie Width', describe: 'How much of the hair it covers along', ends: ['Thin', 'Broad'], at: 6, low: 2, high: 30, unit: 'mm', of: 'tied' },
  tieThick: { group: 'Devices', label: 'Tie Thickness', describe: 'How far it stands off the hair', ends: ['Flat', 'Thick'], at: 2.5, low: 1, high: 12, unit: 'mm', of: 'tied' },
  gel: share('Gel', 'How much gel has dried in it: hairs glued together along their length, so its locks are drawn together, smooth, stiff and glossy', ['None', 'Slicked'], 0, { group: 'Products' }),
  spray: share('Hair Spray', 'How much spray has dried on it: hairs glued where they cross, so it holds its shape and flyaways lie down, hardly changing how it shines', ['None', 'Firm'], 0, { group: 'Products' }),
  wet: share('Wetness', 'How wet it is: a film of water makes it darker and glossier and draws its loose locks together', ['Dry', 'Soaked'], 0, { group: 'Wet' }),
  dried: share('Dried After a Swim', 'How far it has dried since it was wet, and has not been combed', ['Combed', 'Dried'], 0, { group: 'Wet' }),
  clings: share('Clinging When Wet', 'How closely the hairs of a lock are drawn together by water', ['Loose', 'Drawn Together'], 0.7, { group: 'Wet' }),
  messy: share('Dries Messy', 'How far it keeps its wet locks and springs out of place once it has dried uncombed', ['Falls Back', 'Tousled'], 0.5, { group: 'Wet' }),
  salt: share('Salt', 'How salty the water was that it dried after', ['Fresh', 'The Sea'], 0, { group: 'Wet' }),
  salty: share('Salt Shows', 'How much wider, rougher and duller it dries after salt water than after fresh', ['Hardly', 'Wild'], 0.5, { group: 'Wet' }),
  along: { group: 'Shine', label: 'Roughness Along', describe: 'How far a highlight spreads along the hair: clean smooth scales keep it a sharp band, 5 to 10 degrees', ends: ['Glossy', 'Matt'], at: 9, low: 4, high: 25, unit: '°' },
  round: { group: 'Shine', label: 'Roughness Round', describe: 'How far light spreads round the hair: narrow lets it glint, broad makes a soft sheen', ends: ['Glinting', 'Soft'], at: 38, low: 15, high: 80, unit: '°' },
  tilt: { group: 'Shine', label: 'Scale Tilt', describe: 'How far the scales of a hair stand off it: this moves its highlight toward the root and its coloured one toward the tip', ends: ['Flat', 'Raised'], at: 2.6, low: 0, high: 6, unit: '°' },
};
/** dyes: any colour, or null for none; `with` the number that says how much of it there is */
export const DYES = {
  dye: { group: 'Colour', label: 'Dye', describe: 'The colour bleached white hair would take from its dye: over its own pigment it shows as far as that lets it' },
  endsDye: { group: 'Colour', label: 'Dye of the Ends', describe: 'A dye for the ends', with: 'ends' },
  streaksDye: { group: 'Colour', label: 'Dye of the Streaks', describe: 'A dye for the streaks', with: 'streaks' },
  tieColour: { group: 'Devices', label: 'Tie Colour', describe: 'The colour of its hair tie: without one, black', with: 'tied', starts: '#262322' },
};
/** where the hair on a head comes from */
export const FROM = { model: 'Its Model', read: 'Grown Like Its Model', grown: 'Grown', imported: 'Imported' };
export const GROUPS = ['Colour', 'Shape', 'Tied', 'Strands', 'Shine', 'Devices', 'Products', 'Wet'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** whether a record's hair is grown, by its numbers alone or by the cut read off its model as well (cut-read.js; `read`) */
export const isGrown = (h) => h?.from === 'grown' || h?.from === 'read';
/** a head of hair whole, each thing it does not say as it starts, a number out of its range brought into it */
export const wholeHair = (h = {}) => ({ from: Object.hasOwn(FROM, h?.from) && (h.from !== 'read' || h.read?.edge || h.read?.beard) ? h.from : 'grown', ...(h?.read?.at && { read: h.read }), ...Object.fromEntries(Object.entries(HAIR).map(([k, { at, low, high }]) => [k, Number.isFinite(h?.[k]) ? clamp(h[k], low, high) : at])), ...Object.fromEntries(Object.keys(DYES).map((k) => [k, h?.[k] ?? null])), own: h?.own ?? 1 });
/** what of a record only changes how its hair is drawn: it grows the same without */
export const DRAWN = Object.keys(HAIR).filter((k) => ['Shine', 'Wet', 'Devices'].includes(HAIR[k].group)).concat('tieColour');
/** how far the hairs of a strand are one body, 0 to 1, by what has dried in it */
export const gluedOf = ({ gel = 0, spray = 0 }) => 1 - (1 - 0.8 * gel) * (1 - 0.3 * spray);
/** a record with what its products do to it done: `gel` and `spray` as other numbers of the same hair (by eye, as is how far each glues) */
export function styled(h) {
  if (!h.gel && !h.spray) return h; const { gel, spray } = h, to = (k, v, by) => h[k] + (v - h[k]) * by;
  return { ...h, clump: to('clump', Math.max(h.clump, 0.95), 0.85 * gel), frizz: h.frizz * (1 - 0.9 * gel) * (1 - 0.3 * spray), stray: h.stray * (1 - 0.95 * gel) * (1 - 0.7 * spray), along: to('along', Math.min(h.along, 5), gel), round: to('round', Math.min(h.round, 24), gel), sets: to('sets', 1, gluedOf(h)),
    // (a film of it bends light much as one of water does, and draws the same locks together)
    lock: h.lock * (1 + 0.8 * gel), lift: h.lift * (1 - 0.4 * gel), wet: Math.max(h.wet ?? 0, 0.7 * gel), clings: to('clings', 1, gel) };
}
/** whether a head's hair is in plaits or locs */
export const inPlaits = (h) => h.plaited > 1.5 || h.matted > 0.05;
/** what of a record is its colour, its cut and its shine: each row of presets sets its own and leaves the others */
export const KEYS = { shade: [...Object.keys(HAIR).filter((k) => HAIR[k].group === 'Colour'), ...Object.keys(DYES).filter((k) => DYES[k].group === 'Colour')], cut: Object.keys(HAIR).filter((k) => ['Shape', 'Strands', 'Tied'].includes(HAIR[k].group)), finish: Object.keys(HAIR).filter((k) => HAIR[k].group === 'Shine') };

// (a hair's density, mg/mm³; and what a milligram of dark and of red melanin takes, mm², at 610, 545 and 460 nm: as much at 500 nm as 101 µg/mg an absorbance has it, falling to 0.29 and to 0.12 of that at 650 nm, Ozeki 1996)
const AT_500 = (100 * Math.LN10) / 0.101, falling = (share) => [610, 545, 460].map((nm) => AT_500 * (500 / nm) ** (Math.log(share) / Math.log(500 / 650)));
export const DENSITY = 1.32, DARK = falling(0.29), RED = falling(0.12);
/** how light a mass of hairs looks that each take `t` a radius, and how much each takes that so look: Chiang 2016, equation 9, at an azimuthal roughness */
const ROUGH = 0.5, SPREAD = 5.969 - 0.215 * ROUGH + 2.532 * ROUGH ** 2 - 10.73 * ROUGH ** 3 + 5.574 * ROUGH ** 4 + 0.245 * ROUGH ** 5;
export const seenOf = (takes) => takes.map((t) => Math.exp(-SPREAD * Math.sqrt(t))), takenBy = (colour) => colour.map((c) => (Math.log(clamp(c, 1e-6, 0.98)) / SPREAD) ** 2);
// (how much light a hair full of air sends back before its pigment has it, and how much pigment that passes: set so that dark and fair hair at the middle of the slider's natural part
// come to the middle of measured dark and fair hair, research/hair)
const AIRY = 0.044, PASSES = 0.25;
/** what a hair takes that has so much air in it, white light scattered back off that: as much as leaves it looking as it does, for no lobe of the shading is the core's own */
export const airyTakes = (takes, core) => { const seen = seenOf(takes); return core > 0 ? takenBy(seen.map((v, k) => v + AIRY * core * Math.exp(-PASSES * takes[k]))) : takes; };
/** what a hair of so much melanin (µg/mg), so much of it red, takes for each radius (thick, µm) of it that light goes through: red, green, blue */
export const takesOf = (melanin, red, thick) => DARK.map((d, k) => melanin * 1e-3 * DENSITY * (d + red * (RED[k] - d)) * thick * 0.5e-3);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a || 1e-9), 0, 1); return t * t * (3 - 2 * t); };
/** what a hair of a head takes `at` mm from its root of its `long` mm: `is` its chances { grey, streak }, each 0 to 1 */
export function hairTakes(h, is, at, long) {
  const treated = h.roots > 0 ? smooth(0.7 * h.roots, 1.3 * h.roots, at) : 1, streaked = is.streak < h.streaks, end = h.ends > 0 ? smooth(1 - h.ends, 1 - 0.4 * h.ends, at / long) : 0;
  const left = (1 - treated * Math.max(h.bleach, streaked ? h.streaksBleach : 0)) * (1 - end * h.endsBleach), own = takesOf(is.grey < h.grey ? 0 : h.melanin * left, h.red, h.thick);
  const dyes = [[streaked && h.streaksDye ? h.streaksDye : h.dye, treated * (h.endsDye ? 1 - end : 1)], [h.endsDye, end]].map(([d, much]) => (d && much > 0 ? takenBy(linear(d)).map((t) => t * much) : [0, 0, 0]));
  return airyTakes(own.map((t, k) => t + dyes[0][k] + dyes[1][k]), h.core);
}
/** the colour a head's hair has as it grows, linear: its brows' too, no dye in it */
export const grownColour = (h) => seenOf(airyTakes(takesOf(h.melanin, h.red, h.thick), h.core));
/** the pigment whose hair, so thick, looks nearest a colour (linear): { melanin, red } */
export function pigmentLike(colour, thick) { const h = wholeHair({ thick }); let best = null, least = Infinity; for (let i = 0; i <= 60; i++) for (let j = 0; j <= 20; j++) { const melanin = 30 * (i / 60) ** 2, red = j / 20, off = grownColour({ ...h, melanin, red }).reduce((s, v, k) => s + (Math.cbrt(v) - Math.cbrt(colour[k])) ** 2, 0) + 1e-5 * red; if (off < least) { least = off; best = { melanin: Math.round(100 * melanin) / 100, red }; } } return best; }
/** the colour its hair has at the skin, linear: dye, grown out roots and all, its grey hairs and its others by their shares */
export const rootColour = (h) => { const [grey, others] = [0, 1].map((c) => seenOf(hairTakes(h, { grey: c, streak: 1 }, 0, h.long))); return others.map((v, k) => v + (grey[k] - v) * h.grey); };
// (Chiang 2016, equations 7 and 8, turned about: a renderer's own 0 to 1 for a spread in degrees)
const turnedAbout = (made, want) => { let lo = 0, hi = 1; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (made(m) < want) lo = m; else hi = m; } return (lo + hi) / 2; }, RADIANS = Math.PI / 180;
/** the roughness along and round a hair as Chiang's shading has them, 0 to 1 */
export const wideAlong = (degrees) => turnedAbout((b) => 0.726 * b + 0.812 * b ** 2 + 3.7 * b ** 20, degrees * RADIANS), wideRound = (degrees) => turnedAbout((b) => Math.sqrt(Math.PI / 8) * (0.265 * b + 1.194 * b ** 2 + 5.372 * b ** 22), (degrees * RADIANS * Math.sqrt(3)) / Math.PI);

/** cuts and types to begin from, by their look: each sets the whole of a hair's shape and strands, and nothing of its colour or shine */
export const CUTS = {
  'Buzz Cut': { long: 6, lift: 60, thick: 75, lock: 3, clump: 0.05 },
  'Short Crop': { long: 28, sides: 0.35, lift: 48, swept: 0.5, thick: 78, lock: 5, clump: 0.7, uneven: 0.7, curl: 0.05, frizz: 0.3 },
  'High Fade': { long: 34, sides: 0.05, lift: 58, swept: 0.2, thick: 78, lock: 5, clump: 0.45, stray: 0.03 },
  'Side Part': { long: 95, sides: 0.35, lift: 18, part: -0.55, swept: -0.25, thick: 74, lock: 6, clump: 0.45 },
  'Slicked Back': { long: 130, sides: 0.55, lift: 6, swept: -1, thick: 74, lock: 5, clump: 0.7, frizz: 0.04, stray: 0.004 },
  Pixie: { long: 75, sides: 0.5, lift: 20, part: 0.5, swept: 0.5, fringe: 55, thick: 62, lock: 5, clump: 0.5 },
  'Straight Bob': { long: 250, level: 1, part: 0.15, swept: -0.45, lift: 12, thick: 78, dense: 200, lock: 5, clump: 0.25, frizz: 0.05, stray: 0.008, curl: 0.02 },
  'Bob with Fringe': { long: 250, level: 1, part: 0.12, swept: -0.45, lift: 12, fringe: 72, thick: 84, dense: 200, lock: 5, clump: 0.2, frizz: 0.04, stray: 0.006, curl: 0.015, oval: 1.3 },
  'Layered Medium': { long: 230, sides: 0.75, part: -0.4, swept: -0.5, lift: 26, thick: 70, lock: 8, clump: 0.55, curl: 0.045 },
  'Long Straight Fine': { long: 430, level: 0.5, part: 0.12, swept: -0.5, lift: 10, thick: 55, dense: 210, lock: 4, clump: 0.3, frizz: 0.1, stray: 0.02, curl: 0.025 },
  'Long Straight Thick': { long: 480, level: 0.6, part: 0.12, swept: -0.5, lift: 14, thick: 95, dense: 190, lock: 6, clump: 0.25, frizz: 0.04, stray: 0.008, curl: 0.015, oval: 1.25 },
  'Short Wavy': { long: 100, sides: 0.5, swept: 0.35, part: -0.3, lift: 35, thick: 68, curl: 0.085, open: 0.6, uneven: 0.5, lock: 7, clump: 0.6 },
  'Wavy Fine': { long: 330, level: 0.4, part: 0.2, swept: -0.5, lift: 22, thick: 56, curl: 0.075, open: 0.75, uneven: 0.6, lock: 9, clump: 0.6, frizz: 0.2 },
  'Wavy Thick': { long: 400, level: 0.4, part: -0.3, swept: -0.5, lift: 28, thick: 88, curl: 0.06, open: 0.75, uneven: 0.55, lock: 12, clump: 0.6, stray: 0.008 },
  'Curly Fine': { long: 260, part: 0.25, swept: -0.4, lift: 35, thick: 56, oval: 1.5, curl: 0.15, open: 0.5, uneven: 0.45, lock: 7, clump: 0.7, frizz: 0.35, stray: 0.04 },
  'Curly Thick': { long: 420, part: -0.25, swept: -0.4, lift: 40, thick: 88, oval: 1.5, curl: 0.13, open: 0.5, uneven: 0.3, lock: 9, clump: 0.92, frizz: 0.1, stray: 0.02 },
  'Curly Top': { long: 130, sides: 0.12, swept: 0.6, lift: 45, thick: 76, oval: 1.5, curl: 0.16, open: 0.42, uneven: 0.4, lock: 8, clump: 0.75, frizz: 0.2 },
  'Loose Bun': { long: 420, sides: 0.9, thick: 66, lock: 5, clump: 0.4, curl: 0.04, open: 0.75, uneven: 0.6, frizz: 0.12, stray: 0.03, tied: 1, tieHigh: 0.62, wound: 1, wisps: 0.6, loose: 22, looseLong: 300, looseUneven: 0.75, looseLead: 0.8 },
  Ponytail: { long: 440, sides: 0.95, thick: 74, lock: 5, clump: 0.45, curl: 0.03, uneven: 0.4, frizz: 0.08, stray: 0.015, tied: 1, tieHigh: 0.55, wound: 0, wisps: 0.4 },
  Braids: { long: 420, part: 0.12, swept: -0.5, lift: 30, thick: 74, oval: 1.6, dense: 185, curl: 0.1, frizz: 0.1, stray: 0.01, lock: 4, plaited: 3, plaitWide: 6.5, plaitTurn: 0.7 },
  Twists: { long: 300, part: -0.15, swept: -0.4, lift: 45, thick: 74, oval: 1.6, dense: 180, curl: 0.3, open: 0.35, frizz: 0.3, stray: 0.02, lock: 4, plaited: 2, plaitWide: 6.5, plaitTurn: 0.8 },
  Locs: { long: 380, part: 0.2, swept: -0.4, lift: 40, thick: 74, oval: 1.6, dense: 180, curl: 0.4, open: 0.3, frizz: 0.6, stray: 0.04, lock: 4, matted: 1, plaitWide: 7.5, plaitTurn: 0.6 },
  'One Braid': { long: 560, sides: 0.95, thick: 74, lock: 5, clump: 0.4, curl: 0.03, frizz: 0.1, stray: 0.015, tied: 1, tieHigh: 0.25, wound: 0, wisps: 0.5, plaited: 3, plaitTurn: 0.55 },
  'Coily Fine': { long: 230, swept: -0.3, lift: 70, thick: 58, oval: 1.6, dense: 170, curl: 0.3, open: 0.35, uneven: 0.4, lock: 5, clump: 0.75, frizz: 0.35, stray: 0.03 },
  'Coily Thick': { long: 260, swept: -0.3, lift: 70, thick: 88, oval: 1.6, dense: 170, curl: 0.27, open: 0.35, uneven: 0.35, lock: 6, clump: 0.85, frizz: 0.15, stray: 0.02 },
  'Coily Long': { long: 480, part: 0.3, swept: -0.4, lift: 35, thick: 82, oval: 1.6, dense: 170, curl: 0.25, open: 0.4, uneven: 0.35, lock: 7, clump: 0.85, frizz: 0.2, stray: 0.02 },
  'Tight Coils Cropped': { long: 45, sides: 0.6, lift: 85, thick: 74, oval: 1.65, dense: 165, curl: 0.55, open: 0.28, uneven: 0.4, lock: 3, clump: 0.7, frizz: 0.3 },
  'Tight Coils Rounded Fine': { long: 340, lift: 88, thick: 56, oval: 1.65, dense: 165, curl: 0.5, open: 0.3, uneven: 0.8, lock: 3, clump: 0.1, frizz: 1, stray: 0.12 },
  'Tight Coils Rounded Thick': { long: 260, lift: 88, thick: 86, oval: 1.65, dense: 165, curl: 0.5, open: 0.3, uneven: 0.4, lock: 4, clump: 0.65, frizz: 0.45, stray: 0.03 },
  'Tapered Coils': { long: 150, sides: 0.12, lift: 85, thick: 76, oval: 1.65, dense: 165, curl: 0.48, open: 0.3, uneven: 0.4, lock: 4, clump: 0.75, frizz: 0.3 },
};
/** shades to begin from: how much melanin, how much of it red, how many hairs have lost it, and what was bleached out and dyed in */
export const SHADES = {
  Black: { melanin: 27, red: 0, core: 0.06 }, 'Dark Brown': { melanin: 17, core: 0.08 }, Brown: { melanin: 11.5, red: 0.06 }, 'Light Brown': { melanin: 7, red: 0.06 }, 'Ash Brown': { melanin: 13, red: 0, core: 0.5 },
  Auburn: { melanin: 12, red: 0.8 }, Ginger: { melanin: 9, red: 0.95 }, 'Dark Blonde': { melanin: 4.2, red: 0.02, core: 0.3 }, Blonde: { melanin: 2.4, red: 0.02, core: 0.35 }, Platinum: { melanin: 0.35, red: 0.04 },
  'Salt and Pepper': { melanin: 16, red: 0.02, grey: 0.4 }, Grey: { melanin: 12, red: 0.02, grey: 0.75 }, White: { melanin: 8, grey: 0.99 },
  'Dark Roots': { melanin: 11, bleach: 0.92, roots: 45 }, 'Light Ends': { melanin: 9, red: 0.06, ends: 0.6, endsBleach: 0.88 }, Streaks: { melanin: 7, red: 0.06, streaks: 0.35, streaksBleach: 0.8 },
  'Copper Dye': { melanin: 6, bleach: 0.85, dye: '#d06a35' }, 'Burgundy Dye': { melanin: 9, bleach: 0.7, dye: '#9c3048' }, 'Blue Dye': { melanin: 12, bleach: 0.95, dye: '#3f78c8' }, 'Pink Dye': { melanin: 4, bleach: 0.97, dye: '#eb8fb4' },
};
/** finishes: how smooth the scales of a hair lie */
export const FINISHES = { Matt: { along: 20, round: 62, tilt: 3.6 }, Natural: {}, Glossy: { along: 5, round: 26, tilt: 2.4 } };
/** what a preset of a row sets: all that row is of, so none of the last one stays */
export const presetOf = (row, name) => { const all = wholeHair(), set = { cut: CUTS, shade: SHADES, finish: FINISHES }[row]?.[name]; return set && Object.fromEntries(KEYS[row].map((k) => [k, set[k] ?? all[k]])); };
