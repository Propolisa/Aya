// The parts of a body as the project keeps them (its derived area): each made once on the card, named by all it is made from, and put there again as it was. So an edit makes again what it reaches, and nothing else.
import { derivedArea } from '@/store/storage.js';
import { uid } from '@/core/uid.js';
import { digested, packed, unpacked } from '@/wearables/kept.js';
import { asMade, madeByCard, reachOf, slidByCard, standing, stoodAt, takenFrom } from './card.js';
import { teethByCard, teethOnCard, teethTaken } from './teeth-card.js';

// (raised when a part is made otherwise of the same)
const MADE_BY = 10;
/** a file kept in an area in place of any other whose name begins so: written before those go, so what is cut short loses nothing */
export async function keptAlone(area, folder, name, bytes) { await area.write(name, bytes); for (const f of await area.list()) if (f.name.startsWith(folder) && f.name !== name && f.name.length === name.length) await area.remove(f.name); }
/** shapes told to a ten thousandth of a millimetre, by which a change is known: what sliders turned and turned back leave in the last digits is none */
export const roughly = (v) => (typeof v === 'number' ? Math.round(v * 1e7) / 1e7 + 0 : Array.isArray(v) ? v.map(roughly) : v && typeof v === 'object' && !ArrayBuffer.isView(v) ? Object.fromEntries(Object.entries(v).map(([k, q]) => [k, roughly(q)])) : v);
let keeping = Promise.resolve();
const unkept = (e) => console.warn('a part of the body could not be kept:', e.message);
/** what a kept file that cannot be read is told as, and made again */
export const unread = (name) => (e) => { console.warn(`${name}, kept in the project, could not be read and is made again:`, e.message); return null; };
/** what `make` works out, from the project where it keeps the same: `named` a folder and what it is, the newest alone kept; `from` all it is made from. `taken` and `put` where it is kept otherwise than it is used */
export async function keptOnce(named, from, make, { taken = async (v) => v, put = async (v) => v } = {}) {
  const area = derivedArea(); if (!area) return make();
  const name = `${named}-${await digested(packed({ from: roughly(from), MADE_BY }))}.bin`, had = await area.read(name).then(unpacked).catch(unread(name)); if (had) return put(had);
  const made = await make(); if (made) { const now = taken(made); keeping = keeping.then(async () => { const kept = await now; if (kept) await keptAlone(area, `${named}-`, name, packed(kept)); }).catch(unkept); } return made;
}
/** teethByCard's teeth of a jaw, kept so */
export const teethOnce = (named, card, all, { square, gum, lean }, up, upper) => keptOnce(`teeth/${named}`, { all, square, gum, lean, up, upper }, () => teethByCard(card, all, { square, gum, lean }, up, upper), { taken: (d) => teethTaken(card, d), put: (k) => teethOnCard(card, k) });
/** madeByCard's part, from the project where it keeps one of the same: `named` which part it is, the newest alone kept; `from` what its layer and its skin were made from, by name */
export async function partOnce(named, from, scene, layer, options) {
  const area = derivedArea(); if (!area || (layer && !from)) return madeByCard(scene, layer, options);
  const { palette, skin, ...told } = options, folder = `parts/${named}-`, name = `${folder}${await digested(packed({ scene: roughly(reachOf(scene, options.region)), from, told: roughly(told), MADE_BY }))}.bin`, had = await area.read(name).then(unpacked).catch(unread(name)); if (had) return Object.assign(await asMade(had, palette), { uid: had.uid });
  const part = await madeByCard(scene, layer, options); if (part) part.uid = uid(); if (part) keeping = keeping.then(async () => { const taken = await takenFrom(part); if (!taken) return; await keptAlone(area, folder, name, packed({ ...taken, uid: part.uid })); }).catch(unkept); return part;
}
// (the very part, not what it was made from: made again of the same, its points come in another order)
/** parts slid onto a body's shapes as slidByCard's `all` has them, from the project where it keeps where they came to stand: `named` which part of the body, `as` the shapes by which a change is known */
export async function slidOnce(named, as, all) {
  const area = derivedArea(), parts = all.map((a) => a.part), from = parts[0]?.uid; if (!area || !from) return slidByCard(all);
  const folder = `stands/${named}-`, name = `${folder}${await digested(packed({ from, as, MADE_BY }))}.bin`, had = await area.read(name).then(unpacked).catch(unread(name)); if (had?.all.length === parts.length && had.all.every((h, i) => h.places.length === 4 * parts[i].count)) return stoodAt(parts, had.all);
  await slidByCard(all); const now = standing(parts); keeping = keeping.then(async () => { const stands = await now; if (stands) await keptAlone(area, folder, name, packed({ all: stands })); }).catch(unkept);
}
