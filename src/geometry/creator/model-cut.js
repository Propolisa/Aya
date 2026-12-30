// The haircut of the model a body was fitted to, read from its hair's geometry (aya/cut-read.js) onto the body's own head.
import { denseAsCards } from '../aya/beard.js';
import { headOf } from '../aya/groom.js';
import { HAIR, pigmentLike } from '../aya/hair.js';
import { lit } from '../aya/colouring.js';
import { cutOf } from '../aya/cut-read.js';
import { KIND, those } from '../aya/apart.js';
import { restCopies } from '../collider-rest.js';
import { sampler } from '../eye-texture.js';
import { headSolid } from './groomed.js';
import { kindsHere } from './told-apart.js';

const HAIRY = { head: /hair/i, beard: /beard|moustache|mustache|goatee/i }, NOT_HEAD = /lash|brow|beard|moustache|mustache|goatee/i, HAS = { head: 'hair', beard: 'beard' }, usual = (list) => list.toSorted((a, b) => a - b)[list.length >> 1];
// (a head is made anew after some changes, which takes a moment, ms)
const WAITS = 20000;
// (its shape as read and no more: what the sliders then add starts at none)
const PLAIN = { along: HAIR.along.at, round: HAIR.round.at, tilt: HAIR.tilt.at, curl: HAIR.curl.at, frizz: HAIR.frizz.at, level: 0, fringe: 0, sides: 1, swept: 0, part: 0, sets: 1, tied: 0, loose: 0, plaited: 1, matted: 0 };
/** what a record of hair takes on to grow like its model's: { set, told (cutOf's) }, or { why } it cannot, said plainly */
export async function cutHere(settings, thick, area = 'head') {
  const beard = area === 'beard';
  const K = globalThis.BABYLON.VertexBuffer, kinds = await kindsHere(), meshes = (await Promise.all(restCopies().map(async (c) => { const name = c.name.replace(/ \(rest\)$/, ''), k = kinds.get(name), named = [name, c.material?.name ?? ''], own = named.some((n) => HAIRY[area].test(n)) && (beard || !named.some((n) => NOT_HEAD.test(n))), indices = own ? c.getIndices() : k && !beard ? those(c.getIndices(), k, (q) => q === KIND.hair) : []; if (indices.length <= 300) return null; const paint = c.material?.albedoTexture ?? c.material?.diffuseTexture, read = paint && await sampler(paint), solid = read && (c.material.needAlphaTesting?.() || c.material.needAlphaBlending?.()) ? read.solid : undefined; return { read, solid, positions: c.getVerticesData(K.PositionKind), uvs: c.isVerticesDataPresent(K.UVKind) ? c.getVerticesData(K.UVKind) : null, indices }; }))).filter(Boolean);
  if (!meshes.length) return { why: `This model has no ${HAS[area]} of its own to grow like` }; let on = null; for (const till = performance.now() + WAITS; !(on = await headSolid(settings.scene, area)) && performance.now() < till;) await new Promise((r) => setTimeout(r, 200)); if (!on) return { why: `This body has no head to grow a ${beard ? 'beard' : 'cut'} on yet` };
  const { cut, line, temples, told, why } = cutOf(meshes, headOf(on.solid, on.side, on.frame), beard); if (why) return { why, told };
  // (one colour, the middle of what shows where its lines run, told as pigment)
  const shown = told.rows.filter((r) => r.mesh.read).flatMap(({ mesh, uv }) => (mesh.solid?.(uv) === false ? [] : [mesh.read(uv).map(lit)])), pigment = shown.length > 20 ? pigmentLike([0, 1, 2].map((e) => usual(shown.map((c) => c[e]))), thick) : {}; const long = Math.round(1000 * usual(told.rows.map((r) => r.long)));
  return { set: { ...(beard ? {} : PLAIN), ...pigment, dye: null, bleach: 0, grey: 0, ends: 0, streaks: 0, ...(beard ? { line: 0.5 } : { line, temples }), long, lift: 20, read: { ...cut, long, lift: 20 }, ...(beard && { dense: denseAsCards({ long, thick, lift: 20 }) }) }, told };
}
