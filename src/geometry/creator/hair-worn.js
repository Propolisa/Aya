// A Body's head hair, whichever way it is told: by its own record (aya/hair.js), or, on a Body from before there was one, by the numbers of
// its complexion, which are read as a record once something of the hair is changed and drawn as they were till then.
import { whole } from '../aya/complexion.js';
import { hexOf } from '../aya/colouring.js';
import { grownColour, rootColour, wholeHair } from '../aya/hair.js';
import { combedBack } from '../aya/cut-read.js';
import { coverOf, curled, hairLong } from '../aya/scalp.js';
import { FULL, isLetGrow } from '../aya/beard.js';
import { areaHair } from '../aya/hair-areas.js';
import { colourOf } from './hair-shade.js';

/** what of a complexion is its head's hair: this and nothing else of it goes over to a record */
export const MOVED = ['hair', 'red', 'scalp', 'hairLong', 'hairCurl', 'hairLine', 'hairTemples', 'hairLie', 'hairSwept', 'hairPart', 'scalpColour', 'scalpEnds'];
/** and what of it is its brows and its lashes */
export const OF_AREAS = { brows: ['brows', 'browLift', 'browArch', 'browWide'], lashes: ['lashes', 'lashLine'] };
/** brows and lashes to begin from */
export const AREA_PRESETS = {
  brows: { None: { brows: 0 }, Thin: { brows: 0.4, browWide: 0.08, browArch: 0.7 }, Natural: { brows: 0.5, browWide: 0.35, browArch: 0.5 }, Straight: { brows: 0.65, browWide: 0.45, browArch: 0.1 }, Arched: { brows: 0.6, browWide: 0.3, browArch: 0.95 }, Sparse: { brows: 0.22, browWide: 0.4, browArch: 0.4 }, Full: { brows: 0.85, browWide: 0.6, browArch: 0.45 }, Bushy: { brows: 1, browWide: 1, browArch: 0.3 } },
  lashes: { None: { lashes: 0, lashLine: 0 }, Sparse: { lashes: 0.2, lashLine: 0.1 }, Natural: { lashes: 0.5, lashLine: 0.25 }, Long: { lashes: 0.8, lashLine: 0.3 }, Full: { lashes: 1, lashLine: 0.6 } },
};
const DENSE = 200, round = (v, n = 100) => Math.round(v * n) / n;
// (the pigment whose hair looks nearest a colour)
function pigmentOf(colour) { let best = null, least = Infinity; for (let i = 0; i <= 40; i++) for (let j = 0; j <= 10; j++) { const melanin = 30 * (i / 40) ** 3, red = 0.05 * j, c = grownColour(wholeHair({ melanin, red })), off = c.reduce((s, v, k) => s + (Math.cbrt(v) - Math.cbrt(colour[k])) ** 2, 0) + 1e-5 * j; if (off < least) { least = off; best = { melanin: round(melanin), red }; } } return best; }
const TOLD = {
  hair: (c) => pigmentOf(colourOf({ ...c, hairColour: null })), scalp: (c) => ({ dense: Math.round(DENSE * c.scalp) }), hairLong: (c) => ({ long: round(1000 * hairLong(c.hairLong), 10) }),
  hairCurl: (c) => { const [wide] = curled(c.hairCurl, 0.06); return { curl: wide ? round(0.001 / wide, 1000) : 0.02, open: c.hairCurl > 0.4 ? 0.35 : 0.6 }; },
  hairLine: (c) => ({ line: c.hairLine }), hairTemples: (c) => ({ temples: c.hairTemples }), hairLie: (c) => ({ lift: Math.round(85 * (1 - c.hairLie)) }), hairSwept: (c) => ({ swept: round(2 * c.hairSwept - 1) }), hairPart: (c) => ({ part: round(2 * c.hairPart - 1) }),
  scalpColour: (c) => { const dye = c.scalpColour ?? c.hairColour; return { dye, bleach: dye ? 1 : 0 }; }, scalpEnds: (c) => (c.scalpEnds ? { ends: 0.8, endsBleach: 1, endsDye: c.scalpEnds } : { ends: 0 }),
};
const FED = { red: 'hair', hairColour: 'scalpColour' };
/** what of a record the numbers `keys` of a complexion come to */
export const toldBy = (complexion, keys = MOVED) => { const c = whole(complexion); return Object.assign({}, ...[...new Set(keys.map((k) => FED[k] ?? k))].map((k) => TOLD[k]?.(c))); };
/** the hair on a Body's head as a record: its own, or its complexion's read as one */
export const headHairOf = (aya) => wholeHair(aya?.hair?.head ?? { ...toldBy(aya?.complexion), own: whole(aya?.complexion).own });
/** a complexion as a head with such hair has it: none of the old hair on it but the shade of this, and its brows of the same pigment where they have no colour of their own; and under a `beard`, shaved or let grow, `told` what a grown one tells its skin (beard.js underBeard) */
export function skinUnder(complexion, h, beard = null, told = null) {
  const c = whole(complexion), bearded = isLetGrow(beard);
  return { ...c, ...(h && { scalp: 0, worn: { ...coverOf(h), ...(h.from === 'read' && h.read?.edge && combedBack(h.read) && { from: 3 }), colour: rootColour(h) }, hairColour: c.hairColour ?? hexOf(grownColour(h)) }), ...(beard && { stubble: bearded ? 0 : Math.min(1, beard.dense / FULL), beardColour: bearded ? null : beard.dye }), ...(bearded && told && { bearded: told }) };
}
/** the beard on a Body as a record, or null: its own, or its complexion's shadow of one read as one cut to nothing */
export function beardOf(aya) {
  const { stubble, beardColour } = whole(aya?.complexion), own = aya?.hair?.beard ?? (stubble > 0 ? { long: 1, dense: FULL * stubble, ...(beardColour && { dye: beardColour, bleach: 1 }) } : null);
  return own && areaHair({ head: headHairOf(aya), beard: own }, 'beard');
}
