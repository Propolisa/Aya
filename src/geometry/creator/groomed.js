// The hair on the head in the Body workspace and its beard, each grown from the Body's record of it (aya/hair.js): asked of a worker whenever the record or the head
// changes, the newest alone, and few hairs while it is only shown.
import { restCopies, restSkin } from '../collider-rest.js';
import { shapesOf as sharesOf } from '../collider.js';
import { isBodyMesh } from '../aya/index.js';
import { jawOf } from '../aya/beard.js';
import { middleOf } from '../aya/groom.js';
import { markRaw } from 'vue';
import { viewport } from '@/viewport/stage.js';
import { cardOf, onField, once, pipe, read, run, uniform } from './card.js';
import { bentBy, carriedOn } from './carried-hair.js';
import { creator } from './creator.js';
import { eyesOf, linesOf } from './eye-shade.js';
import { bonesGone, headBend, headGone, liveParts, shownNow } from './figure.js';
import { DRAWN, isGrown, styled } from '../aya/hair.js';
import { bandOf } from './hair-band.js';
import { GOES, hairMaterial, OTHERS, STRAND, THIN, TINT } from './hair-shade.js';
import { mirrored, swaying } from './hair-sway.js';

const SIDE = 64, KEPT = 700000, SHOWN = 220000, B = () => globalThis.BABYLON;
const SOLID = (field) => `${field}
struct Told { low: vec4f, about: vec4f }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read_write> cube: array<f32>;
@compute @workgroup_size(64) fn filled(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= arrayLength(&cube)) { return; } let p = told.low.xyz + told.low.w * (vec3f(vec3u(i % ${SIDE}u, (i / ${SIDE}u) % ${SIDE}u, i / ${SIDE * SIDE}u)) + 0.5);
  if (told.about.w > 0.0 && distance(p, told.about.xyz) > told.about.w) { return; } cube[i] = sdf(p);
}`;
// (the two grooms: how far about its middle each is told its skin, m, and from where, up and ahead of that)
const GROOMS = { head: { called: 'aya head hair', reach: 0.2, low: 1.45, about: -0.45, middle: middleOf }, beard: { called: 'aya beard', reach: 0.1, low: 1, about: 0, middle: jawOf, hollows: 0.045 } };
for (const [area, g] of Object.entries(GROOMS)) Object.assign(g, { area, solid: null, grown: null, asked: null, due: null, combs: null });
let worker = null;
const materialsOf = (g) => (g.combs ??= [false, true].map((airy) => hairMaterial(`${g.called}${airy ? ' (airy)' : ''}`, viewport.scene, true, airy)));
// (the skin a groom is on as distances on a grid, told once for each head; where its face is a part of its own, by that)
async function solidOf(g, [scene, layer], body, face) {
  const { solid: head, reach: REACH } = g; if (head?.scene === scene && head.layer === layer && head.face === face?.[1]) return head; const eyes = eyesOf(body), device = await cardOf(); if (!eyes || !device) return null;
  const [r, l] = eyes, k = Math.abs(l.at[0] - r.at[0]) / 0.0607, between = [0, 1, 2].map((e) => (r.at[e] + l.at[e]) / 2), middle = g.middle(between, k), low = [middle[0] - REACH, middle[1] - g.low * REACH, middle[2] - REACH, (2 * REACH) / SIDE], whole = [middle[0], middle[1] + g.about * REACH, middle[2], 1.75 * REACH];
  const bytes = 4 * SIDE ** 3, out = device.createBuffer({ size: bytes, usage: 0x80 | 0x04 }), parts = [[scene, layer, whole, [0, 0, 0, 0]], ...(face ? [[...face.slice(0, 3), [...face[2].slice(0, 3), 0.9 * face[2][3]]]] : [])];
  for (const [of, over, region, about] of parts) {
    const { field, entries, free } = await onField(of, over, region), filling = await once(device, `solid ${field}`, () => pipe(device, SOLID(field), 'filled')), told = uniform(device, Float32Array.from([...low, ...about])), e = device.createCommandEncoder();
    run(device, e, filling, [[0, told], [1, out]], SIDE ** 3, entries); device.queue.submit([e.finish()]); told.destroy(); free();
  }
  const solid = new Float32Array(4 + SIDE ** 3); solid.set(low); solid.set(new Float32Array(await read(device, out, bytes)), 4); out.destroy(); return (g.solid = { scene, layer, face: face?.[1], solid, eyes: between, frame: { middle, k, hollows: k * (g.hollows ?? 0) } });
}
function drawnAs(g, { place, way, like, tint, goes, others, strips, dense, shows, wide }, called = g.called) {
  const b = B(), V = b.VertexBuffer, engine = viewport.scene.getEngine(), mesh = new b.Mesh(called, viewport.scene); new b.Geometry(called, viewport.scene, null, false, mesh);
  [[V.PositionKind, place, 3], [V.NormalKind, way, 3], [STRAND, like, 4], [TINT, tint, 3], [GOES, goes, 4], [OTHERS, others, 4]].forEach(([kind, values, size]) => mesh.setVerticesBuffer(new V(engine, values, kind, false, false, size), true, place.length / 3)); mesh.setIndices(strips, place.length / 3);
  // (its dense hairs, then those that stand apart: two parts of one mesh)
  const [solid, airy] = materialsOf(g), both = new b.MultiMaterial(called, viewport.scene); both.subMaterials = [solid, airy]; mesh.releaseSubMeshes(); const count = place.length / 3, part = (of, from, n) => { const q = new b.SubMesh(of, 0, count, from, n, mesh, undefined, false); q.setBoundingInfo(new b.BoundingInfo(new b.Vector3(-1, 0, -1), new b.Vector3(1, 3, 1))); return q; }, thick = part(0, 0, dense); part(1, dense, strips.length - dense);
  const shown = () => { const cam = viewport.camera, pixel = cam.mode ? (cam.orthoTop - cam.orthoBottom) / viewport.scene.getEngine().getRenderHeight() : (2 * Math.tan(cam.fov / 2) * Math.max(0.05, b.Vector3.Distance(cam.globalPosition, b.Vector3.TransformCoordinates(mesh.middle, mesh.getWorldMatrix())) - 0.15)) / viewport.scene.getEngine().getRenderHeight(); thick.indexCount = shows[Math.min(shows.length - 1, Math.ceil((shows.length - 1) * Math.min(1, wide / (THIN * pixel))))]; };
  return Object.assign(mesh, { home: { place, way }, material: both, shown, isPickable: false, alwaysSelectAsActiveMesh: true, doNotSyncBoundingInfo: true });
}
// (a bun: its hair, going with the ropes it is wound of)
function bunAs(g, bun, middle, settings) {
  const mesh = drawnAs(g, bun, `${g.called}, bun`); mesh.middle = middle; mesh.strands = bun.sways; mesh.sways = swaying(bun.sways, settings, viewport.scene); mesh.sways.lock = [0, 1]; return mesh;
}
/** how far the tie of the head's bun holds it, 1 as it was tied to 0: out. Less than all of it, the bun's hair is drawn whole, which is asked for the first time */
export function tieHeld(share) {
  const g = GROOMS.head, { grown } = g; if (!grown?.bun) return false; if (share === 1 && (grown.holds ?? 1) < 1) grown.bun.sways.restart(); grown.holds = share; grown.bun.sways.hold(share);
  if (share < 1 && !grown.undone) grown.undone = madeApart({ ...grown.asks, undone: true }).then((got) => { if (g.grown !== grown) return; grown.whole = Object.assign(drawnAs(g, got.bun, `${g.called}, bun undone`), { middle: grown.mesh.middle, sways: grown.bun.sways }); if (grown.bend) return bentMesh(grown.whole, grown.bend); }, (e) => console.error('the bun could not be drawn undone:', e.message)); return true;
}
/** whether the head has a bun, and how far its tie holds */
export const tieNow = () => (GROOMS.head.grown?.bun ? GROOMS.head.grown.holds ?? 1 : null);
const shed = (g) => { const { grown } = g; for (const m of [grown?.mesh, grown?.bun, grown?.whole, grown?.ring]) { m?.material?.dispose(); m?.dispose(); m?.bent?.free(); } for (const m of [grown?.mesh, grown?.bun]) m?.sways?.drop(); grown?.carried?.free(); g.grown = null; if (g === GROOMS.beard) creator.bearded = null; };
/** the time a head's hair goes by: `held`, it moves only as told, by `next` seconds at its next frame */
export const hairClock = { held: false, next: 0 };
// (by the wall's clock: the engine's tells the time since the display's last refresh, and not each is drawn)
let told = 0;
const passed = () => { const { held, next } = hairClock, now = performance.now(), gone = (now - told) / 1000; hairClock.next = 0; told = now; return held ? next : gone; };
function hired() {
  const worker = new Worker(new URL('./groom.worker.js', import.meta.url), { type: 'module' }), waits = new Map(); let next = 0;
  worker.onmessage = ({ data }) => { const { done, fail } = waits.get(data.id); waits.delete(data.id); if (data.error) fail(new Error(data.error)); else done(data); }; worker.onerror = (e) => { for (const { fail } of waits.values()) fail(new Error(e.message ?? 'the worker stopped')); waits.clear(); };
  return { ask: (message) => new Promise((done, fail) => { const id = ++next; waits.set(id, { done, fail }); worker.postMessage({ id, ...message }); }), leave: () => worker.terminate() };
}
const made = (message) => (worker ??= hired()).ask(message);
// (a bun undone takes long to groom and is asked for once: by a worker of its own, so a head that changes meanwhile does not wait for it)
async function madeApart(message) { const own = hired(); try { return await own.ask(message); } finally { own.leave(); } }
const placedAt = (mesh, { place, way }) => [['PositionKind', place], ['NormalKind', way]].forEach(([kind, values]) => { const V = B().VertexBuffer; mesh.setVerticesBuffer(new V(viewport.scene.getEngine(), values, V[kind], false, false, 3), true, place.length / 3); });
const drawnBy = (mesh, strand, count) => { const { VertexBuffer: V, Buffer } = B(), engine = viewport.scene.getEngine(); [V.PositionKind, V.NormalKind].forEach((kind, i) => mesh.setVerticesBuffer(new V(engine, new Buffer(engine, strand[i].held.getBuffer(), false), kind, { updatable: false, stride: 16, size: 3, useBytes: true }), true, count)); };
// (one of its meshes by the card; whether it could)
async function bentMesh(mesh, bend) { mesh.bent ??= await bentBy(await cardOf(), mesh.home); if (!mesh.bent) return false; if (mesh.isDisposed?.()) { mesh.bent.free(); return true; } mesh.bent.to(bend); if (!mesh.byCard) drawnBy(mesh, mesh.bent.strand, mesh.home.place.length / 3); return (mesh.byCard = true); }
// (a head bent into another takes its hair along as it does its skin: hairs, bun and tie, and the strands they swing by)
async function bentAlong(g, bend) {
  const { grown } = g, { settings, mesh, bun, whole } = grown; grown.bending = true; try {
    const drawn = (await Promise.all([mesh, bun, whole].filter(Boolean).map((m) => bentMesh(m, bend)))).every(Boolean); if (g.grown !== grown) return;
    const got = await made({ again: grown.id, bend, drawn, scene: JSON.parse(JSON.stringify(bend ? shownNow().scene : settings.scene)) }); if (g.grown !== grown) return; if (!got.sways) return;
    const swung = (m, told) => { if (!drawn) placedAt(m, told); m.strands = told.sways; if (!m.sways) return; const { lock } = m.sways; m.sways.drop(); m.sways = Object.assign(swaying(told.sways, settings, viewport.scene), lock && { lock }); };
    swung(mesh, got); grown.sways = mesh.sways; if (bun) { swung(bun, got.bun); if ((grown.holds ?? 1) < 1) bun.sways?.hold(grown.holds); if (grown.ring) grown.ring.told = null; if (grown.whole && drawn) grown.whole.sways = bun.sways; else if (grown.whole) { grown.whole.dispose(); grown.whole = grown.undone = null; } }
  } catch (e) { console.error('the hair could not go with its head:', e.message); } finally { grown.bend = bend; grown.bending = false; }
}
// (a beard goes with the skin it grows on: its places and ways are the card's)
async function carriedBy(mesh, on, got) {
  const carried = await carriedOn(on, got); if (carried) drawnBy(mesh, carried.strand, got.of.length); return carried;
}
// (what its model wears, where it is at rest: three numbers a place. A mesh that goes up past the middle of the head, `high` m, is the body's own)
const clothes = (high) => { const all = restCopies().filter(isBodyMesh).map((c) => c.getVerticesData(B().VertexBuffer.PositionKind)).filter((p) => { for (let i = 1; i < p.length; i += 3) if (p[i] > high) return false; return true; }), out = new Float32Array(all.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of all) { out.set(p, o); o += p.length; } return out; };
async function begin(g) {
  const mine = (g.asked = g.due), beard = g === GROOMS.beard; g.due = null; try {
    const on = await solidOf(g, mine.on, mine.body, mine.face); if (!on) return; const lines = beard && linesOf(mine.body);
    const asks = { solid: on.solid, side: SIDE, frame: on.frame, record: JSON.parse(JSON.stringify(mine.record)), points: mine.shown ? SHOWN : KEPT, flip: mirrored(mine.rest) ? -1 : 1, scene: beard ? null : JSON.parse(JSON.stringify(mine.settings.scene)), worn: beard ? null : clothes(on.frame.middle[1]), beard: beard && { eyes: on.eyes, low: (lines.eyes[1] - lines.mouth[1]) / on.frame.k, wide: lines.mouth[0] / on.frame.k, ears: sharesOf(mine.settings.scene).shapes.filter((n) => /\bEar (Lobe|Bowl|Plate)$/.test(n.name)).map((n) => n.sphere) } }, got = await made(asks);
    if (!viewport.scene) return; const mesh = drawnAs(g, got), carried = beard ? await carriedBy(mesh, (mine.face ?? mine.on).slice(0, 3), got) : null; shed(g); mesh.middle = B().Vector3.FromArray(on.frame.middle); mesh.strands = got.sways; mesh.rooted = { of: got.of, roots: got.roots, position: got.place, normal: got.way, [STRAND]: got.like, [TINT]: got.tint, [OTHERS]: got.others, [GOES]: got.goes }; mesh.sways = !beard && got.sways.count ? swaying(got.sways, mine.settings, viewport.scene) : null; g.grown = { ...mine, mesh, sways: mesh.sways, carried, id: got.id, bend: null, bun: got.bun && bunAs(g, got.bun, mesh.middle, mine.settings), asks: got.bun && asks }; if (beard) creator.bearded = markRaw(got.told);
  } catch (e) { console.error(`the ${beard ? 'beard' : 'head hair'} could not be grown:`, e.message); g.grown = { ...mine, mesh: { dispose() {}, freezeWorldMatrix() {} } }; } finally { g.asked = null; if (g.due) begin(g); }
}
const partsOf = () => ['head', 'face'].map((name) => liveParts().find((t) => t.name === name)?.hairOn);
/** the head of the `body` in the view (its scene) as distances on a grid, about its skull or for its `beard` about its jaw: { solid, side, frame } (groom.js headOf), or null where it is not made yet */
export async function headSolid(body, area = 'head') { const [on, face] = partsOf(), got = on && await solidOf(GROOMS[area], on, body, face); return got && { solid: got.solid, side: SIDE, frame: got.frame }; }
/** the hair of an `area` of a head, 'head' or 'beard', seen as `record` has it on a `body` (its scene), or none; `shown` where it is only tried */
export function groomed(area, told, body, shown = false, settings = null) {
  const record = told && styled(told);
  const g = GROOMS[area], [on, face] = record && restSkin() ? partsOf() : []; if (!on || !isGrown(record)) { if (g.grown) shed(g); g.due = null; return; }
  const key = JSON.stringify([record, shown], (k, v) => (DRAWN.includes(k) ? undefined : v)), same = (q) => q?.key === key && q.on[0] === on[0] && q.on[1] === on[1] && q.face?.[1] === face?.[1]; if (!same(g.grown)) { if (!same(g.asked)) { g.due = { key, record, shown, on, body, face, settings, rest: restSkin() }; if (!g.asked) begin(g); } else g.due = null; }
  if (g.grown) g.grown.record = record;
  materialsOf(g).forEach((m) => m.tell({ along: record.along, round: record.round, tilt: record.tilt, wet: record.wet, dried: record.dried, clings: record.clings, messy: record.messy, salt: record.salt, salty: record.salty })); if (carriedIn !== viewport.scene) (carriedIn = viewport.scene).onBeforeRenderObservable.add(carried);
}
/** the beard that goes with the face's skin, as its lashes and brows do: { roots, into(e, taken), gone } (carried-hair.js), or null */
export const beardCarried = () => { const c = GROOMS.beard.grown?.carried; return c && !c.gone ? c : null; };
// (with the head and on by the time gone, each time a picture is drawn: the body itself is asked after only now and then; what the skin carries has gone already)
let carriedIn = null;
function carried() {
  const dt = passed(), skin = restSkin(); if (!skin) return; const M = B().Matrix, rest = M.FromArray(skin, 0), gone = headGone(), bones = bonesGone();
  const { grown: hair } = GROOMS.head, bend = hair?.id ? headBend() : null; if (hair?.id && !hair.bending && hair.bend !== bend) bentAlong(GROOMS.head, bend);
  for (const { grown } of Object.values(GROOMS)) {
    if (!grown) continue; const { mesh, bun, whole, holds = 1 } = grown, placed = gone && !grown.carried ? M.FromArray(gone).multiply(rest) : rest;
    if (bun) { const { record } = grown, told = [record.tieWide, record.tieThick, record.tieColour].join(); if (grown.ring?.told !== told) { grown.ring?.material.dispose(); grown.ring?.dispose(); grown.ring = Object.assign(bandOf(viewport.scene, bun.strands, record), { told }); } grown.ring.setEnabled(holds > 0); grown.ring.freezeWorldMatrix(grown.ring.stands.multiply(placed)); bun.setEnabled(holds === 1 || !whole); whole?.setEnabled(holds < 1); }
    for (const m of [mesh, bun, whole]) { if (!m) continue; m.shown?.(); m.freezeWorldMatrix(placed); if (m !== whole && m.sways && dt > 0) m.sways.step(dt, skin, gone, (name) => bones?.get(name)); }
  }
}
export const grooming = () => Object.values(GROOMS).some((g) => g.asked || g.due);
