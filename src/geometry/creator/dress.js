// How the Body workspace's view draws a body: in clay with the part pointed at lit, each part in a colour of its own, its shapes as
// wires, painted by how far it lies off its model, or in that model's materials (Viewport Overlays, Body).
import { overlays } from '@/playground/overlays.js';
import { wholeHair } from '../aya/hair.js';
import { rodsOf, shapesOf, tuned } from '../aya/index.js';
import { restCopies, restSkin, standsLower } from '../collider-rest.js';
import { bodyId, creator, entryOf, plain, shownSettings } from './creator.js';
import { drawFigure, faceOf, liken, likenFace, headGone } from './figure.js';
import { groomed } from './groomed.js';
import { isLetGrow } from '../aya/beard.js';
import { beardOf, skinUnder } from './hair-worn.js';
import { developedToo } from './light-room.js';
import { seen } from './pointing.js';
import { regionOf } from './regions.js';

const LIT = [1, 0.93, 0.82];
const PARTS = { build: [0.6, 0.6, 0.64], head: [0.55, 0.74, 0.95], eyes: [0.2, 0.42, 0.95], nose: [0.93, 0.25, 0.27], mouth: [0.95, 0.35, 0.72], cheeks: [0.98, 0.75, 0.25], jaw: [0.25, 0.72, 0.4], ears: [0.1, 0.76, 0.76], torso: [0.62, 0.5, 0.9], arms: [0.98, 0.58, 0.2], legs: [0.45, 0.78, 0.3] };
const over = (name) => { const part = regionOf(name); return overlays.bodyParts && overlays.show ? [...PARTS[part], 1] : creator.pointed === part && !creator.fit ? [...LIT, 0.14] : null; };
let settled = null;
/** the body drawn, and what is laid over the view for it placed as `scene`: its shapes as wires */
export function drawnBody(scene) {
  if (scene) seen(scene); const settings = shownSettings(), hair = creator.hair ?? settings?.aya?.hair?.head ?? null, beard = creator.beard ?? beardOf(settings?.aya), clay = overlays.show && (overlays.bodyClay || overlays.bodyParts), complexion = clay ? null : creator.skin ?? settings?.aya?.complexion ?? {}, bare = !clay && !(overlays.show && (overlays.bodySkin || overlays.bodyHair || overlays.bodyModel || overlays.bodyGap)), up = drawFigure(settings, over, `${overlays.bodyParts && overlays.show} ${creator.fit ? '' : creator.pointed}`, { shown: !(overlays.bodyModel && overlays.show), clothed: overlays.bodySkin && overlays.show, haired: overlays.bodyHair && overlays.show && restCopies().some((c) => /brow/i.test(c.name)), gap: overlays.bodyGap && overlays.show, complexion: complexion && (hair || beard) ? skinUnder(complexion, hair && wholeHair(hair), beard, creator.bearded) : complexion }); groomed('head', up && bare && hair ? wholeHair(hair) : null, settings?.scene, !!creator.hair, settings); groomed('beard', up && bare && isLetGrow(beard) ? beard : null, settings?.scene, !!creator.beard, settings);
  // (its shapes first, then what makes them its model's likeness)
  const kept = entryOf()?.settings; if (up && kept?.aya?.head && settings === kept && !creator.fit && settled !== kept) { settled = kept; liken(bodyId(), tuned(plain(kept), {})).catch((e) => console.error('the body could not be brought onto its model:', e.message)); }
  const drawn = creator.fit ? null : faceOf(settings?.aya); if (up && drawn && kept) likenFace(bodyId(), () => tuned(plain(kept), {}), drawn.name, ...(drawn.name === 'gnm' ? [JSON.stringify({ ...settings.aya.gnm, lids: null }), JSON.stringify(settings.aya.gnm.lids ?? null)] : [])).catch((e) => console.error('the drawn face could not be laid on:', e.message));
  return scene && overlays.bodyShapes && overlays.show ? shapesOf(scene).filter((n) => /^sd(RoundCone|TaperedBox)$/.test(n.op)).flatMap(rodsOf).map(({ a, b, r1, r2 }) => ({ kind: 'capsule', at: a, to: b, radii: [r1, r2], role: 'probe' })) : [];
}

// (what grows on a model's head goes where the body's has gone, seen on it)
const GROWS = /hair|lash|brow|beard/i, stood = new WeakMap();
function goWithHead(c, whole) {
  const skin = restSkin(), gone = whole || !GROWS.test(c.name) ? null : headGone(); if (!skin || (!gone && !stood.has(c))) return; const M = globalThis.BABYLON.Matrix, rest = M.FromArray(skin, 0);
  if (!gone) { c.unfreezeWorldMatrix(); stood.delete(c); return; } if (!stood.has(c)) stood.set(c, c.computeWorldMatrix(true).clone()); c.freezeWorldMatrix(stood.get(c).multiply(M.Invert(rest)).multiply(M.FromArray(gone)).multiply(rest));
}
/** the model at rest, seen only to be compared: whole, or its hair, brows and beard on the body */
export function dressModel() {
  const on = (id) => overlays[id] && overlays.show, whole = !entryOf() || on('bodyModel'); for (const c of restCopies()) { developedToo(c.material); c.applyFog = false; c.isVisible = whole || (creator.hair ?? entryOf()?.settings.aya?.hair?.head)?.from === 'model' && /hair/i.test(c.name) && !/lash|brow|beard/i.test(c.name) || ((on('bodySkin') || on('bodyHair')) && GROWS.test(c.name)); goWithHead(c, whole); }
}
standsLower(() => (restCopies().some((c) => c.isVisible) ? 0 : shownSettings()?.aya?.sole ?? 0));
