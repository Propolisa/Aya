// The Body creator's workers: a few for pictures and meshes, the newest asked for first and a mesh before any picture, as many for likenesses, and one for a fit, stopped by ending it.
import { derivedArea } from '@/store/storage.js';
import { digested, packed, unpacked } from '@/wearables/kept.js';
import { MADE_BY } from '../aya/likeness.js';
import { bakedByCard } from './bake.js';
import { cardOf } from './card.js';
import { keptAlone, roughly, unread } from './kept-parts.js';

const make = () => new Worker(new URL('./creator.worker.js', import.meta.url), { type: 'module' });
const MOST = Math.min(4, Math.max(1, (globalThis.navigator?.hardwareConcurrency ?? 4) >> 2));
function pool() {
  let next = 0, made = 0; const idle = [], waiting = [];
  const begin = () => {
    while (waiting.length && (idle.length || made < MOST)) {
      const { input, kind, done, fail, stale } = waiting.splice(Math.max(waiting.findLastIndex((w) => w.kind !== 'portrait'), waiting.some((w) => w.kind !== 'portrait') ? 0 : waiting.length - 1), 1)[0]; if (stale()) { done(null); continue; }
      const w = idle.pop() ?? (made++, make()); w.onmessage = ({ data: { error, ...out } }) => { idle.push(w); if (error) fail(new Error(error)); else done(out); begin(); }; w.postMessage({ id: next++, kind, ...input });
    }
  };
  return (kind) => (input, stale = () => false) => new Promise((done, fail) => { waiting.push({ kind, input, done, fail, stale }); begin(); });
}
const asked = pool(), slowly = pool();
/** a picture of settings under controls as seen by `view`; null once `stale()` says it is no longer wanted */
export const pictured = asked('portrait');
/** the scene of settings under controls */
export const turnedTo = asked('turn');
/** a part of a scene's surface as a mesh { positions, normals, ids, indices }; and its vertices slid onto another scene's */
export const meshed = asked('mesh'), slid = asked('slide');
/** a mesh's triangles matched to a model's own skin: { of, uvs } */
export const worn = asked('wear');
/** many frames of a still face as one finer picture (still-frames.js): { data, width, height } */
export const finer = slowly('finer');
/** the tables of a head's part for light handed on over it, and what is drawn of it tied to them (handed-lists.js), as one file: { bytes } */
export const listed = slowly('lists'), tied = slowly('ties');
/** the creases of a body (aya/creases.js): { all } */
export const creased = slowly('creases');
const ready = slowly('ready');
// (one made on the card at a time, the newest asked for first)
const due = []; let baking = false;
async function bakeAll() { if (baking) return; baking = true; while (due.length) { const { make, done, fail } = due.pop(); await make().then(done, fail); } baking = false; }
const baked = (make) => new Promise((done, fail) => { due.push({ make, done, fail }); bakeAll(); });
/** the corrections that make part of a body the likeness of a model, and that model's skin about it: { layer (detail.js, packed), laid (aya/likeness.js skinGrid), on (which of `sources` it is) }. The layer is as the
 * project keeps it (its derived area), else made on the card and kept: by all it is made from, the newest alone for each part, `named` */
export async function likedOnce(named, { sources, ...input }, stale) {
  const area = derivedArea(), name = `likeness/${named}-${await digested(packed({ input: roughly(input), sources, MADE_BY }))}.bin`, had = await area?.read(name).then(unpacked).catch(unread(name)); if (had?.laid) return stale() ? null : { ...had, made: name, ebb: input.ebb }; const got = await ready({ sources, ...input, bake: true }, stale); if (!got?.laid || stale()) return null;
  const layer = await baked(async () => (stale() ? null : bakedByCard(await cardOf(), got.scene, got.laid))); if (!layer) return null;
  if (area) keptAlone(area, `likeness/${named}-`, name, packed({ layer, laid: { ...got.laid, around: null }, on: got.on })).catch((e) => console.warn('a likeness could not be kept:', e.message));
  return { ...got, made: name, ebb: input.ebb, layer };
}
/** a body fitted to a model in a worker, `watched` each step of the way; { done, stop() } */
export function fitting(input, watched) {
  const w = make(); let stop; const done = new Promise((yes, no) => { stop = () => { w.terminate(); yes(null); }; w.onmessage = ({ data }) => { if (data.step) return watched(data.step); w.terminate(); if (data.error) no(new Error(data.error)); else yes(data.settings); }; w.onerror = (e) => { w.terminate(); no(new Error(e.message ?? 'the fit stopped')); }; });
  w.postMessage({ id: 0, kind: 'fit', ...input }); return { done, stop };
}
