// The body as the Body workspace draws it: its surface meshed once, fine where a face and hands are, then slid onto the body as that
// changes, so a drag or a fit is seen as it happens; and once it is settled, brought onto the model it is fitted to (aya/likeness.js).
// Coloured by the shape each vertex is of.
import { keptOf } from './told-apart.js';
import { neckedMeshes } from '../build.js';
import { compile } from '@propolisa/sdf';
import { sideOf, whole } from '../aya/complexion.js';
import { TEETH, teethOf, wholeTeeth } from '../aya/teeth.js';
import { restCopies, restSkin } from '../collider-rest.js';
import { DRAWN } from '../aya/drawn.js';
import { fleshOf, goneWith } from '../aya/expression.js';
import { faceAsked, loadFaceMotion } from '../aya/face-motion.js';
import { turnedHead } from '../aya/controls.js';
import { sizeOf } from '../aya/head.js';
import { drawnFace, expressedScene, isBodyMesh, lineOf, rodsOf, mouthed, ownShare, shapesOf, tuned } from '../aya/index.js';
import { FEW, loadGnm, meshOf as gnmMesh, personOf } from '../gnm.js';
import { fitGnm, laidOut } from '../gnm-card.js';
import { blinking, heldOpen, shutsAt } from '../gnm-lids.js';
import { mouthSize, seated } from '../gnm-mouth.js';
import { amountsOf, gathered, gatheredBy, loadGnmMotion, movedBy } from '../gnm-motion.js';
import { reaching } from '../aya/settle.js';
import { modelOf } from '../colliders.commands.js';
import { isFitting } from '../geometry.js';
import { viewHere } from '@/viewport/instances.js';
import { viewport } from '@/viewport/stage.js';
import { cardOf, doubledOnCard, drawable as drawnFrom, gappedByCard, hosted, hostedSkin, letGoOf, read, readyToSlide, slidByCard, tintedByCard, xyz } from './card.js';
import { likedOnce, meshed, slid, worn } from './jobs.js';
import { keptOnce, partOnce, roughly, slidOnce, teethOnce } from './kept-parts.js';
import { marked, namesOf, paletteOf } from './paint.js';
import { zonesOf } from './flesh.js';
import { developed } from './light-room.js';
import { MOUTH_IS, MOUTH_LIES, mouthMaterial, ringOf } from './mouth-shade.js';
import { paintOf, textureOf } from '../eye-texture.js';
import { eyeMaterial, eyesOf, linesOf } from './eye-shade.js';
import { gripOf, letGoOfGrip } from './carry.js';
import { drawnAs, MUSCLES as RELIEVED } from '../aya/muscle-relief.js';
import { loadMuscleStrength, workedOn, workOf } from '../aya/muscle-work.js';
import { partNamed, GAME_SKELETON } from '../../motion/bones.js';
import { closedBy, reached } from '../aya/creases.js';
import { creasedInto, creasesOn, creasesWith, NONE } from './creases.js';
import { raisedInto, reliefOn } from './muscle-relief.js';
import { coarser } from './coarser.js';
import { faceSkin, lipsApart } from './face-skin.js';
import { holdsNear, holdsOf, lookingScene, movedAs, bendOf, movesOf, nodded, nodOf, posedScene, restingOf, stood, takenBy } from './stance.js';
import { exactOf, fieldLight } from './field-light.js';
import { bodyLight } from './handed-body.js';
import { bodyId, creator } from './creator.js';
import { hairMaterial, STRAND } from './hair-shade.js';
import { beardCarried } from './groomed.js';
import { framed, grownInto, haired, regrown, shorn, strandsOf, styled } from './lashes.js';
import { bareOf } from './model-brows.js';
import { loadMuscleMotion, muscled, wholeMuscles } from '../aya/muscles.js';
import { browsHere, lashesHere } from './model-colours.js';
import { withoutEyes } from './model-eyes.js';
import { IS, LIES, RESTS, PAINTED, skinMaterial } from './skin-shade.js';
import { skinOn } from './skin.js';
import { drawable, leftOut, patiently, waits } from '@/viewport/programs.js';

const B = () => globalThis.BABYLON, HEAD = { points: 96, fine: 288, r: 0.165, all: 0.006 }, FACE = { points: 128, fine: 288, r: 0.07 }, MOUTH = { points: 80, fine: 288, r: 0.034 }, EAR = { points: 64, fine: 224, r: 0.056 }, EYES = { points: 96, fine: 224, r: 0.055 }, NECK = { points: 96, fine: 256, r: 0.185 }, HAND = { points: 72, fine: 224, r: 0.125 }, FOOT = { points: 96, fine: 288, r: 0.125, all: 0.006 }, TRUNK = { points: 72, fine: 256, r: 0.3 }, LIMB = { points: 64, fine: 224, r: 0.27 }, ARM = { points: 72, fine: 256, r: 0.325, inwards: 0.03 }, BODY = { points: 190 }, WITHIN = 0.93, ABOVE = ['mouth', 'face', 'leftEar', 'rightEar', 'head'], FINER = { face: ['mouth'], head: ABOVE.slice(0, 4), neck: ABOVE, chest: [...ABOVE, 'neck'], hips: ['chest'], ...Object.fromEntries(['left', 'right'].flatMap((s) => [[`${s}Arm`, [s, 'chest', 'neck']], [`${s}Thigh`, ['hips', s === 'left' ? 'none' : 'leftThigh', s]], [`${s}Shin`, [`${s}Thigh`, `${s}Foot`, s === 'left' ? 'none' : 'leftShin']], [`${s}Foot`, s === 'left' ? [] : ['leftFoot']]])) };
// what is drawn of a body: its skin, its shut mouth's lips meeting and nothing behind them, and its eyes, a surface of their own
const NOT_SKIN = /hair|lash|brow|beard/i, cut = (n, about) => ({ ...n, children: (n.children ?? []).filter((c) => !about.test(c.name ?? '')).map((c) => cut(c, about)) }), found = (n, name) => (n.name === name ? n : (n.children ?? []).reduce((f, c) => f ?? found(c, name), null));
// (its skin has no mouth in it, as a model's is matched: its lips are parted by a cut of their own as it is meshed)
// (how far past where a skin ends its likeness lets go, metres: under a garment, whose own shapes stand further out; lids and lips end at once. So a part answers to its neighbours' skin as far off as that)
const HEM = 0.045, OPEN = /^(face|mouth|eyes|leftEar|rightEar)$/;
const PARTED = 0.0026, sealed = (scene) => cut(scene, /^(Eyes|Mouth|Mouth Opening|Cavity)$/), surfaces = (scene) => ({ skin: sealed(scene), eyes: found(scene, 'Eyes') });
// (the line lips meet in, and how they are parted to be meshed)
const meeting = (scene, aya) => { if (aya?.likeness === 'gnm' && aya.gnm?.line) return aya.gnm.line; const [over, under] = found(scene, 'Mouth Opening')?.edges ?? []; return over?.map((p, k) => p.map((v, e) => (v + under[k][e]) / 2)) ?? null; }, apartIn = ({ scene, aya }) => { const line = meeting(scene, aya); return line && aya?.head ? lipsApart(line, aya.head.frame, PARTED) : null; };
let tiles = [], made = null, wanted = null, own = 1, face = null, busy = false, building = false, painted = null;
const middle = (scene, about) => { const s = shapesOf(scene).filter((n) => about.test(n.name ?? '')).map(lineOf).filter((l) => l.a); if (!s.length) return null; const all = s.flatMap((l) => [l.a, l.b]), [lo, hi] = [Math.min, Math.max].map((f) => [0, 1, 2].map((e) => all.reduce((v, p) => f(v, p[e]), all[0][e]))); return lo.map((v, e) => (v + hi[e]) / 2); };
// (how far shapes reach from a place)
const reachOf = (scene, about, at) => Math.max(...shapesOf(scene).filter((n) => about.test(n.name ?? '')).flatMap(rodsOf).filter((l) => l.a).flatMap(({ a, b, r1 = 0, r2 = r1 }) => [Math.hypot(...a.map((v, e) => v - at[e])) + r1, b ? Math.hypot(...b.map((v, e) => v - at[e])) + r2 : 0]));
const MIDDLES = { face: /Eye$|^Philtrum$|^Nose Tip$/, head: /Cranium|Wedge|Chin|Cornea/, hips: /^(Left|Right) (Pelvis|Abdomen)$/ };
// a body's regions meshed apart: a head and hands fine, the rest coarser with those left out
// (an arm's reaches well into the chest's and the hand's: a strip between them would be left to the coarse body, which wears no likeness, and stand off from both)
const CHEST = /^(Left|Right) (Chest|Ribs)$/, nearer = (p, to, by) => { const d = to?.map((v, e) => v - p[e]), l = d && Math.hypot(...d); return l ? p.map((v, e) => v + (by * d[e]) / l) : p; };
function planned(scene) {
  const fine = [['face', MIDDLES.face, FACE], ['mouth', /^Mouth Opening Corners$/, MOUTH], ['head', MIDDLES.head, HEAD], ['leftEar', /^Left Ear/, EAR], ['rightEar', /^Right Ear/, EAR], ['neck', /^Neck$/, NECK], ['left', /^Left (Palm|Thumb|Index|Middle|Ring|Pinky|Finger)/, HAND], ['right', /^Right (Palm|Thumb|Index|Middle|Ring|Pinky|Finger)/, HAND], ['chest', CHEST, TRUNK], ['hips', MIDDLES.hips, TRUNK], ...['Left', 'Right'].flatMap((side) => [['Arm', 'Upper Arm|Biceps|Triceps|Forearm|Radius|Ulna'], ['Thigh', 'Thigh|Quadriceps|Hamstrings'], ['Shin', 'Shin|Calf'], ['Foot', 'Foot Sole|Foot Toes|Heel|Instep']].map(([n, all]) => [`${side.toLowerCase()}${n}`, new RegExp(`^${side} (${all})$`), { Foot: FOOT, Arm: ARM }[n] ?? LIMB]))].flatMap(([name, about, { r, all, inwards, ...grid }]) => { const own = middle(scene, about), at = own && inwards ? nearer(own, middle(scene, CHEST), inwards) : own; return at ? [{ name, of: 'skin', ...grid, region: [...at, all ? Math.max(r, (reachOf(scene, about, at) + all) / WITHIN) : r] }] : []; }), named = (n) => fine.find((t) => t.name === n)?.region, eyes = middle(scene, /(Right|Left) Eye$/); for (const t of fine) { t.without = (FINER[t.name] ?? []).map(named).filter(Boolean); if (!OPEN.test(t.name)) { t.fade = HEM; t.beside = (FINER[t.name] ?? []).flatMap((n) => { const [x, y, z, r] = named(n) ?? []; return r ? [[x, y, z, OPEN.test(n) ? r : r - HEM]] : []; }); } } for (const t of fine) if (t.fade) t.meets = fine.filter((o) => o.fade && o !== t && (FINER[t.name]?.includes(o.name) || FINER[o.name]?.includes(t.name))).map((o) => o.region); return [...fine, ...(eyes ? [{ name: 'eyes', of: 'eyes', points: EYES.points, fine: EYES.fine, region: [...eyes, EYES.r] }] : []), { name: 'body', of: 'skin', ...BODY, region: Array.from(compile(scene).bound), without: fine.map((t) => t.region) }];
}
// ---- a part as it is drawn: from the card's own buffers on a WebGPU view, else from the host's, handed over as they change; and where there is no card, by hand, of its shapes alone
const vertexOf = (kind, values, size) => new (B().VertexBuffer)(viewport.scene.getEngine(), values, kind, true, false, size);
async function heldBy(t) {
  const V = B().VertexBuffer, engine = viewport.scene.getEngine(), kinds = [V.PositionKind, V.NormalKind, V.ColorKind]; if (!t.part) return { vertices: [vertexOf(kinds[0], t.hand.positions, 3), vertexOf(kinds[1], t.hand.normals, 3), vertexOf(kinds[2], new Float32Array(4 * t.hand.ids.length), 4)], indices: t.hand.indices };
  const { at, colours, rest, lies, index } = t.part, over = (b, kind, size, stride = 16, offset = 0) => new V(engine, new (B().Buffer)(engine, b.held.getBuffer(), false), kind, { updatable: false, stride, offset, size, useBytes: true }); if (at[0].held) return { vertices: [over(at[0], kinds[0], 3), over(at[1], kinds[1], 3), over(colours, kinds[2], 4), over(rest, RESTS, 4), over(lies, LIES, 4, 32), over(lies, IS, 4, 32, 16)], index: index.held.getBuffer() };
  const [h, [still, like]] = await Promise.all([hosted(t.part), hostedSkin(t.part)]), half = (k) => Float32Array.from({ length: like.length / 2 }, (_, i) => like[8 * (i >> 2) + k + (i % 4)]); t.host = h; return { vertices: [vertexOf(kinds[0], h.positions, 3), vertexOf(kinds[1], h.normals, 3), vertexOf(kinds[2], h.colours, 4), vertexOf(RESTS, still, 4), vertexOf(LIES, half(0), 4), vertexOf(IS, half(4), 4)], indices: h.indices };
}
const countOf = (t) => t.part?.count ?? t.hand.ids.length;
function meshOf(name, t, material, indices = null) {
  const b = B(), mesh = new b.Mesh(name, viewport.scene), n = countOf(t); new b.Geometry(name, viewport.scene, null, false, mesh); t.held.vertices.forEach((v) => mesh.setVerticesBuffer(v, false, n)); if (indices || !t.held.index) mesh.setIndices(indices ?? t.held.indices, n); else mesh.setIndexBuffer(t.held.index, n, 3 * t.part.triangles, true);
  return Object.assign(mesh, { material, isPickable: false, alwaysSelectAsActiveMesh: true, doNotSyncBoundingInfo: true, receiveShadows: false });
}
const clayOf = () => (painted ??= developed(Object.assign(new (B().PBRMaterial)('aya', viewport.scene), { metallic: 0, roughness: 0.7, albedoColor: new (B().Color3)(0.78, 0.78, 0.78), backFaceCulling: false, fogEnabled: false })));
// (teeth, gums and a tongue: in their own colours, under spit)
let spit = null; const wet = () => (spit ??= mouthMaterial('aya mouth', viewport.scene));
// (Aya's own skin, one material for the whole body)
let flesh = null, fleshed = null, sight = null, comb = null, kept = null; const combed = () => (comb ??= patiently(hairMaterial('aya hair', viewport.scene))); const skinned = () => (flesh ??= patiently(skinMaterial('aya skin', viewport.scene))), fleshes = new Map(), skinLike = (paint) => { if (!paint) return skinned(); if (!fleshes.has(paint)) { const skin = patiently(skinMaterial('aya skin', viewport.scene, paint)); skin.tell(fleshed); fleshes.set(paint, skin); } return fleshes.get(paint); }, sighted = () => (sight ??= patiently(eyeMaterial('aya eyes', viewport.scene)));
const drawn = (t) => Object.assign(meshOf(`aya ${t.name}`, t, clayOf()), { useVertexColors: true, isVisible: false });
// (handed over again, where the view does not draw from the card)
async function handed(t, colours = false) { if (t.part?.at[0].held) return; if (t.part) t.host = await hosted(t.part); const { vertices } = t.held, from = t.host ?? t.hand; if (!t.part || !colours) { vertices[0].update(from.positions); vertices[1].update(from.normals); } if (t.part && colours) vertices[2].update(from.colours); }
// (a part as it shows: its own, or where a drawn face is more of it than its own is, that face's)
// (handed over again as it has grown, where the view does not draw from the card)
async function combedOut(hair) { if (hair.gone || hair.strand[0].held) return; const got = await strandsOf(hair); if (!hair.gone) got.forEach((v, i) => hair.vertices[i].update(i < 2 ? xyz(v) : v)); }
const growAgain = (hair, taken = null) => { regrown(hair, taken); return combedOut(hair); };
// (a face's lashes and brows, theirs with it: grown with it, kept on it, gone with it)
async function hairOf(scene, layer, region, head = false) {
  const set = whole(kept); if (head && !(set.scalp > 0.01)) return null; if (!head) { await Promise.all([set.browsFrom === 'model' && browsHere({ scene: made ?? wanted }), set.lashesFrom === 'model' && lashesHere({ scene: made ?? wanted })]); if (set.browsFrom === 'model') lightAgain(); } const hair = await haired(scene, layer, region, eyesOf(made ?? wanted), set, head); if (!hair) return null; await strung(hair); return Object.assign(hair, { chances: chancesOf(set, head) });
}
// (a hair's strands as a mesh)
async function strung(hair) {
  const b = B(), V = b.VertexBuffer, engine = viewport.scene.getEngine(), kinds = [[V.PositionKind, 3], [V.NormalKind, 3], [STRAND, 4]], mesh = new b.Mesh('aya hair', viewport.scene); new b.Geometry('aya hair', viewport.scene, null, false, mesh);
  const vertices = hair.strand.map((s, i) => (s.held ? new V(engine, new b.Buffer(engine, s.held.getBuffer(), false), kinds[i][0], { updatable: false, stride: 16, size: kinds[i][1], useBytes: true }) : vertexOf(kinds[i][0], new Float32Array(kinds[i][1] * hair.count), kinds[i][1])));
  vertices.forEach((v) => mesh.setVerticesBuffer(v, false, hair.count)); if (hair.index.held) mesh.setIndexBuffer(hair.index.held.getBuffer(), hair.count, 3 * hair.triangles, true); else { mesh.setIndices(hair.strips, hair.count); await combedOut(Object.assign(hair, { vertices })); } return Object.assign(hair, { vertices, mesh: Object.assign(mesh, { material: combed(), isPickable: false, alwaysSelectAsActiveMesh: true, doNotSyncBoundingInfo: true, isVisible: false }) });
}
// (grown anew only where its chances are others)
function combing(t, set) {
  if (!t.hairOn || (!t.hair && !(set.scalp > 0.01))) return; if (t.hair?.chances === chancesOf(set, t.name === 'head')) { if (styled(t.hair, set)) { combedOut(t.hair).catch(failed); lightAgain(); } return; } if (t.combing) return; t.combing = true;
  hairOf(...t.hairOn).then((hair) => { if (!here(t) || !hair) return cutOff(hair); cutOff(t.hair); t.hair = hair; Object.assign(t, { behind: true }); place(); lightAgain(); follow().catch(failed); }).catch((e) => console.error('the hair could not be grown:', e.message)).finally(() => { t.combing = false; });
}
const chancesOf = (c, head) => JSON.stringify(head ? [c.own, c.hairLong, c.hairCurl, c.hairLine, c.hairTemples, c.hairLie, c.hairSwept, c.hairPart] : ['right', 'left'].map((side) => { const { own, uneven, browLift, browArch, browWide, browsFrom, lashesFrom } = sideOf(c, side); return [own, uneven, browLift, browArch, browWide, browsFrom, lashesFrom]; })), cutOff = (hair) => { if (!hair) return; hair.mesh.dispose(); hair.vertices.forEach((v) => v.dispose()); shorn(hair); };
const every = () => tiles.flatMap((t) => (t.drawn ? [t, t.drawn] : [t])), live = () => tiles.map((t) => (t.drawn && t.drawn.face === face?.name && (face.first || face.share > own) ? t.drawn : t)), here = (t) => every().includes(t);
// (what is wound as a body's own surface stands mirrored in the world, which a placed mesh is not told; where a model's skin is worn it is wound for it, in wearing)
const ownWound = (t) => [...meshesOf(t), ...(t.wears ?? []).filter((w) => w.bare).map((w) => w.mesh)];
function place() { const skin = restSkin(); if (!skin) return; const m = B().Matrix.FromArray(skin, 0), { ClockWiseSideOrientation: turned, CounterClockWiseSideOrientation: plain } = B().Material; for (const t of every()) { meshesOf(t).forEach((q) => q.freezeWorldMatrix(m)); ownWound(t).forEach((q) => { q.sideOrientation = m.determinant() < 0 ? turned : plain; }); t.hair?.mesh.freezeWorldMatrix(m); t.wears?.forEach((w) => w.mesh.freezeWorldMatrix(m)); } }
const dropped = (t) => { uncopied(t); t.mesh.exact?.free?.(); if (t.drawn) dropped(t.drawn); shedFar(t); cutOff(t.hair); t.relief?.free(); t.relief = null; t.wears?.forEach((w) => w.mesh.dispose()); t.mesh.dispose(); t.held.vertices.forEach((v) => v.dispose()); t.photoOn?.dispose(); letGoOf(t.part); t.skin?.free(); };
function disposed() { tiles.forEach(dropped); tiles = []; made = within = null; }
// ---- a figure in its model's own materials: each triangle as the nearest of the model's skin has it, kept as the figure changes
const onOf = (tile) => tile.on ?? tiles.find((t) => t.on && t.of === tile.of && (!tile.face || t.name === tile.name))?.on;
// (told by where they lie: a skin cut where clothes hide it has other numbers than the whole one it is worn from)
const cornerAt = (P, v) => `${Math.round(1e5 * P[3 * v])} ${Math.round(1e5 * P[3 * v + 1])} ${Math.round(1e5 * P[3 * v + 2])}`, cornersOf = (P, indices) => new Set(Array.from(indices, (v) => cornerAt(P, v)));
function among(corners, P, indices) { const on = Array.from({ length: P.length / 3 }, (_, v) => corners.has(cornerAt(P, v))), out = []; for (let i = 0; i < indices.length; i += 3) if (on[indices[i]] && on[indices[i + 1]] && on[indices[i + 2]]) out.push(indices[i], indices[i + 1], indices[i + 2]); return Uint32Array.from(out); }
async function wearing(tile) {
  const on = onOf(tile), partOn = (c) => on?.find((o) => c.name === `${o.name} (rest)`); tile.wears?.forEach((w) => w.mesh.dispose()); tile.wears = []; tile.wornOn = on; const b = B(), K = b.VertexBuffer, eyes = /eye(?!.*(lash|brow|lid))/i, seeing = tile.of !== 'eyes' && FACED.test(tile.name) && eyesOf(made ?? wanted)?.map((e) => e.at.slice(0, 3)), skins = restCopies().filter((c) => c.isVerticesDataPresent(K.UVKind)), balls = skins.filter((c) => eyes.test(c.name)), all = on?.length ? skins.filter((c) => partOn(c)) : tile.of === 'eyes' && balls.length ? balls : skins.filter(isBodyMesh), sources = all.map((c) => ({ positions: Float32Array.from(c.getVerticesData(K.PositionKind)), normals: Float32Array.from(c.getVerticesData(K.NormalKind)), uvs: Float32Array.from(c.getVerticesData(K.UVKind)), indices: partOn(c) ? among(partOn(c).corners, c.getVerticesData(K.PositionKind), c.getIndices()) : Uint32Array.from(c.getIndices()) })).map((s) => (seeing ? { ...s, indices: withoutEyes(s, seeing) } : s)), whole = await hosted(tile.part, true), { of, uvs, turned } = await worn({ ...whole, ...tile.fitted, sources }); if (!here(tile) || tile.wornOn !== on) return;
  // (a model's eyes may be of its body's own mesh; and what of it the model has no skin for is in clay)
  // (and it stands mirrored where its place in the world is, which a placed mesh is not told)
  const mirrored = b.Matrix.FromArray(restSkin(), 0).determinant() < 0, back = turned !== mirrored, n = tile.part.count, uv = Array(2 * n).fill(NaN), more = [], chain = Array(n).fill(-1);
  // (a vertex where two of the model's seams meet is doubled, a uv each, so all its meshes read the same vertices)
  const put = (v, x, y) => { let k = v; for (;;) { if (Number.isNaN(uv[2 * k])) { uv[2 * k] = x; uv[2 * k + 1] = y; return k; } if (Math.abs(uv[2 * k] - x) + Math.abs(uv[2 * k + 1] - y) < 1e-4) return k; if (chain[k] < 0) break; k = chain[k]; } chain[k] = n + more.length; chain.push(-1); more.push(v); uv.push(x, y); return n + more.length - 1; };
  const lists = [null, ...all].map((c, i) => { const out = []; of.forEach((o, t) => { if (o === i - 1) for (const k of back && c ? [0, 2, 1] : [0, 1, 2]) out.push(c ? put(whole.indices[3 * t + k], uvs[6 * t + 2 * k], uvs[6 * t + 2 * k + 1]) : whole.indices[3 * t + k]); }); return out; });
  await doubled(tile, more); if (!here(tile) || tile.wornOn !== on) return; const uvBuffer = vertexOf(K.UVKind, Float32Array.from(uv, (v) => (Number.isNaN(v) ? 0 : v)), 2), paint = Float32Array.from({ length: 2 * uv.length }, (_, i) => (i % 4 > 1 ? [1, -99][(i % 4) - 2] : uv[2 * (i >> 2) + (i % 4)] || 0)), paintBuffer = vertexOf(PAINTED, paint, 4);
  tile.wears = [null, ...all].flatMap((c, i) => { if (!lists[i].length) return []; const mesh = meshOf(`aya ${tile.name} as ${c?.name ?? 'clay'}`, tile, c?.material ?? clayOf(), lists[i]); Object.assign(mesh, { useVertexColors: !c, isVisible: false }); if (c) { mesh.setVerticesBuffer(uvBuffer, false); mesh.setVerticesBuffer(paintBuffer, false); } return [{ mesh, bare: !c, own: mesh.material, coloured: mesh.useVertexColors, paint: c ? paintOf(c.material) : null }]; }); place(); await ending(tile, { of, indices: whole.indices, paint, more });
}
// (where a model's skin ends, under clothes it was made in, ours takes over little by little: a point takes its colour by how far it lies from there, over all parts alike. What ends in a face are holes for its eyes and mouth)
const FADES = 0.03;
async function ending(tile, { of, indices, paint, more }) {
  tile.ends = tile.taking = null; if (tile.of !== 'skin' || !of.some((o) => o >= 0)) return; const [rest] = await hostedSkin(tile.part), at = (v) => [rest[4 * v], rest[4 * v + 1], rest[4 * v + 2]], bare = new Set(), worn = new Set(); of.forEach((o, t) => { for (let k = 0; k < 3; k++) (o < 0 ? bare : worn).add(indices[3 * t + k]); });
  tile.taking = { paint, points: Array.from({ length: paint.length / 4 }, (_, v) => at(v < tile.part.count ? v : more[v - tile.part.count])) }; const had = tile.endsAt ?? ''; tile.ends = /^(face|mouth|leftEar|rightEar)$/.test(tile.name) ? [] : [...bare].filter((v) => worn.has(v)).map(at);
  // (the ends each place may be near, by its cell; the other parts are asked again only where this one's ends are others than they were)
  const cell = (x) => Math.floor(x / FADES), key = (x, y, z) => ((x + 512) * 1024 + y + 512) * 1024 + z + 512, close = new Map(); tile.endsAt = tile.ends.join();
  for (const p of tiles.flatMap((t) => t.ends ?? [])) { const [x, y, z] = p.map(cell); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) { const c = key(x + i, y + j, z + k), there = close.get(c); if (there) there.push(p); else close.set(c, [p]); } }
  for (const t of tile.endsAt === had ? [tile] : tiles.filter((t) => t.taking && t.wears?.length)) {
    const { paint: P, points } = t.taking; let changed = false;
    points.forEach((p, v) => {
      let near = FADES; for (const q of close.get(key(cell(p[0]), cell(p[1]), cell(p[2]))) ?? []) near = Math.min(near, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
      const u = near / FADES, much = u * u * (3 - 2 * u); if (Math.abs(P[4 * v + 2] - much) > 1e-3) { P[4 * v + 2] = much; changed = true; }
    });
    if (changed) { const buffer = vertexOf(PAINTED, P, 4); t.wears.forEach((w) => !w.bare && w.mesh.setVerticesBuffer(buffer, false)); }
  }
}
// (a lid is folded away in a photo of an open eye, and what shows over it is lashes and glare: how far off its ball one lies, metres)
const LIDS = [0.0025, 0.0055];
// (a part of a head made from a photo, by where the photo shows it: as much as it faces the camera there, up to where hair begins and down to the chin)
const SHOWN = ['face', 'mouth', 'head'], pictures = (t) => t.of === 'skin' && t.face === 'gnm' && t.name !== 'chest' && t.name !== 'neck'; // (which parts show it: first all at once, for marks on one alone stand out)
async function pictured(t, photo) {
  t.photo = photo; const [{ normals }, [rest]] = await Promise.all([hosted(t.part, true), hostedSkin(t.part)]), on = new Float32Array(4 * t.part.count); if (!here(t) || t.photo !== photo) return; const lidless = (p) => (rested ?? []).reduce((k, { at: [x, y, z, r] }) => k * Math.max(0, Math.min(1, (Math.hypot(p[0] - x, p[1] - y, p[2] - z) - r - LIDS[0]) / (LIDS[1] - LIDS[0]))), 1);
  for (let v = 0; v < t.part.count; v++) { const p = [rest[4 * v], rest[4 * v + 1], rest[4 * v + 2]], [x, y] = photo.at(p), k = lined.eyes[3], high = (1000 * p[1] - lined.eyes[1]) / k, aside = Math.abs(1000 * p[0] - lined.mouth[3]) / k, low = (1000 * p[1] - lined.mouth[1]) / k, clear = (v) => Math.max(0, Math.min(1, v)), under = clear((46 - 0.55 * Math.max(0, aside - 22) - high) / 10) * clear((low + 50) / 10), n = [normals[3 * v], normals[3 * v + 1], normals[3 * v + 2]], much = x > 0 && y > 0 && x < 1 && y < 1 ? Math.max(0, Math.min(1, (photo.faces(p, n) - 0.25) / 0.3)) * under * lidless(p) : 0; on.set([x, y, much, much && much * photo.beard(p, n)], 4 * v); }
  t.photoOn = vertexOf(PAINTED, on, 4); const drawn = meshesOf(t); drawn.forEach((m) => m.setVerticesBuffer(t.photoOn, false)); await Promise.all(drawn.map((m) => skinLike(photo.texture).forceCompilationAsync(m))); if (t.photo === photo) t.pictured = photo;
}
// (from further off a part is drawn in fewer triangles, those of cells this wide, so that none is much under a pixel and all is shaded about once)
const CELLS = [0.0008, 0.0018, 0.004], PIXELS = 1.5, meshesOf = (t) => [t.mesh, ...(t.far ?? []).map((f) => f.mesh)], shedFar = (t) => { t.far?.forEach((f) => { f.mesh.dispose(); f.index.free(); }); t.far = null; };
const farther = (t) => (t.far ? Promise.resolve() : making(lessened(t)));
async function lessened(t) { if (t.far || t.of !== 'skin' || !t.part?.at[0].held) return; const { part } = t, far = (t.far = []); for (const size of CELLS) { const less = await coarser(part, size); if (!less) continue; if (!here(t) || t.far !== far || t.part !== part) { less.index.free(); return; } far.push({ size, index: less.index, mesh: Object.assign(meshOf(`aya ${t.name} (${1000 * size} mm)`, { ...t, held: { ...t.held, index: less.index.held.getBuffer() }, part: { ...t.part, triangles: less.triangles } }, t.mesh.material), { isVisible: false, useVertexColors: t.mesh.useVertexColors }) }); if (t.photoOn) far.at(-1).mesh.setVerticesBuffer(t.photoOn, false); } place(); }
const seenAs = (t) => { if (creator.exact || creator.still != null || !t.far?.length) return t.mesh; const cam = viewport.camera, [x, y, z, r] = t.region, at = B().Vector3.TransformCoordinates(new (B().Vector3)(x, y, z), t.mesh.getWorldMatrix()), pixel = (cam.mode ? cam.orthoTop - cam.orthoBottom : 2 * Math.tan(cam.fov / 2) * Math.max(0.02, B().Vector3.Distance(cam.globalPosition, at) - 0.7 * r)) / viewport.scene.getEngine().getRenderHeight(); return t.far.findLast((f) => f.size < PIXELS * pixel)?.mesh ?? t.mesh; };
// (what is made beside the parts' own turns, counted while it goes on)
let makings = 0; const making = (p) => { makings++; return p.finally(() => { makings--; }); };
const still = async () => { while (building || busy) await new Promise((r) => setTimeout(r, 15)); };
// (some of a part's vertices again, after the rest)
async function doubled(t, more) {
  if (!more.length) return; await still(); if (!here(t)) return; busy = true;
  try { const n = t.part.count, was = { ...t }; t.part = await doubledOnCard(was.part, [...Array(n).keys(), ...more]); if (t.fitted) for (const k of ['positions', 'normals']) { const out = new Float32Array(3 * (n + more.length)); out.set(t.fitted[k]); more.forEach((v, i) => out.set(t.fitted[k].subarray(3 * v, 3 * v + 3), 3 * (n + i))); t.fitted[k] = out; } uncopied(t); t.held = await heldBy(t); const seen = meshesOf(t).some((m) => m.isVisible); shedFar(t); t.mesh = drawn(t); t.mesh.isVisible = seen; if (was.mesh.as === 'skin') Object.assign(t.mesh, { material: was.mesh.material, useVertexColors: false, as: 'skin' }); was.mesh.dispose(); was.held.vertices.forEach((v) => v.dispose()); letGoOf(was.part); place(); } finally { busy = false; glowSoon(); }
}
// (a part of its surface: coarse and at once by a worker, for where there is no card or till its likeness is made)
async function handmade(scene, t) { const m = await meshed({ scene: marked(scene), points: t.points, region: t.region }), whole = WHOLE.test(t.name), inside = (v, [x, y, z, r]) => Math.hypot(m.positions[3 * v] - x, m.positions[3 * v + 1] - y, m.positions[3 * v + 2] - z) < WITHIN * r, kept = []; for (let k = 0; k < m.indices.length; k += 3) { const v = [m.indices[k], m.indices[k + 1], m.indices[k + 2]]; if ((whole || v.some((q) => inside(q, t.region))) && !t.without?.some((b) => v.every((q) => inside(q, b)))) kept.push(...v); } return { hand: { ...m, indices: Uint32Array.from(kept) } }; }
const tileOf = async ({ name, of, region, on = null, part = null, hand = null, ...more }) => { const t = { name, of, region, on, part, hand, ...more }; t.held = await heldBy(t); return Object.assign(t, { mesh: drawn(t) }); };
// (how the body is painted now, and what that was worked out for)
let paint = null, rested = null, lined = null;
const WHOLE = /^(body|eyes)$/;
async function build(settings) {
  const { scene } = settings; building = true; const { palette, key } = paint, parts = surfaces(scene), apart = apartIn(settings), plan = planned(scene), card = await cardOf(); lightUp(scene, scene).catch((e) => console.error('its light could not be marched:', e.message));
  try { const all = (await Promise.all(plan.map(async (t) => { if (!card) return { ...t, ...(await handmade(parts[t.of], t)) }; const part = await partOnce(`${bodyId()}-rough-${t.name}`, null, marked(parts[t.of]), null, { points: t.points, region: t.region, without: t.without, whole: WHOLE.test(t.name), palette, zones: zonesOf(scene), apart: t.of === 'skin' ? apart : null }); if (!part) return null; return { ...t, part, holds: holdsOf(parts[t.of]), tint: key }; }))).filter(Boolean), fresh = await Promise.all(all.map(tileOf)), seen = () => live().some((t) => meshesOf(t).some((m) => m.isVisible)); if (seen()) await Promise.all(fresh.map(readied)); const shown = seen(); disposed(); tiles = fresh; made = scene; settle(scene); place(); if (shown) for (const t of fresh) { t.mesh.isVisible = true; t.seen = t.mesh; } } finally { building = false; }
}
// ---- the body's field as light meets it: filled as it is built, again with its face's likeness, and once more each time it comes to rest changed
let field = null, refill = 0, taken = null, bonesTaken = null, onBody = null; // (the body its largest volume was filled for: a face alone leaves that as it is)
async function lightUp(scene, body = made) { field ??= await fieldLight(); if (!field) return; await field.fill(litBy(scene, body)); onBody = creator.stance ? null : body; stirs++; glowing().catch(failed); }
// ---- light handed on over her head, teeth and gums (handed-body.js): made ready behind what is drawn once her face is laid, and worked out before each frame in which a lamp or she stands otherwise
let glow = null, shining = false, stirs = 0, litIn = null;
// (its light under the skin is begun once nothing else is at work on it, whenever that is)
const glowSoon = () => { if (kept && creator.live && !glow && field && made && !building && !busy) glowing().catch(failed); };
async function glowing() {
  const under = creator.live && field && shownAs?.aya?.head ? await faceUnder(shownAs) : null; if (!under || under.gone) return;
  if (glow?.under !== under) { dimmed(); const mine = (glow = { under, body: null }), body = await bodyLight(viewport.scene, under, field, { named: bodyId(), up: shownAs.aya.head.frame.up }); if (glow !== mine) { body?.free(); return; } mine.body = body; }
  const { body } = glow; if (!body) return; if (litIn !== viewport.scene) { litIn = viewport.scene; litIn.onBeforeRenderObservable.add(shine); } await body.faced(live().filter((t) => t.of === 'skin' && t.part && FACED.test(t.name)), (t) => [...meshesOf(t), ...(t.wears ?? []).map((w) => w.mesh)]); await body.jaws(under.teeth);
}
function dimmed() { const was = glow; glow = null; tellShining(false); was?.body?.free(); }
function tellShining(on) { if (on === shining) return; shining = on; for (const q of [skinned(), ...fleshes.values(), wet()]) q.tell({ handed: on }); if (fleshed) fleshed.handed = on; }
function shine() { if (glow?.under.gone) dimmed(); const rest = restSkin(); tellShining(!!(creator.live && rest && glow?.body?.step({ rest, taken, moved: stirs, seats: Object.fromEntries(viewport.scene.meshes.filter((m) => m.mouthOf).map((m) => [m.mouthOf, m])), lips: () => { const { lips, ahead } = glow.under.lips(taken); return [lips, ahead]; } }))); }
// (the cube a body stands in, however it does, and a little air about it)
function about(scene) {
  const lines = holdsOf(scene), [lo, hi] = [Math.min, Math.max].map((f, side) => [0, 1, 2].map((e) => lines.reduce((v, { a, b, r1, r2 }) => f(v, a[e] + (side ? r1 : -r1), b[e] + (side ? r2 : -r2)), side ? -Infinity : Infinity)));
  return [...lo.map((v, e) => (v + hi[e]) / 2), Math.max(...lo.map((v, e) => hi[e] - v)) / 2 + 0.06];
}
function litBy(scene, body = made) {
  // (lips tied to a face's own open the volumes by where they are drawn; the shapes' round cut would lie beside them. Raised muscles stand off their shapes: the light is told where, or they would throw no shade)
  const skins = live().filter((t) => t.of === 'skin' && t.part && FACED.test(t.name)).map((t) => t.part), skin = skins.some((p) => p.ties) ? sealed(scene) : cut(scene, /^(Eyes|Mouth)$/), at = (n) => middle(scene, MIDDLES[n]);
  return [at('face') && { scene: skin, skins, hair: live().find((t) => t.name === 'face')?.hair, region: [...at('face').slice(0, 3), 0.085] }, at('head') && { scene: skin, skins, region: [...at('head').slice(0, 3), 0.21] }, onBody !== body || creator.stance || raised ? { scene: skin, skins: raised ? live().filter((t) => t.relief).map((t) => t.part) : null, region: about(scene) } : null];
}
// (each part's own shapes, where its pixels ask those; an eye asks the face's, for its lids)
let asked = null;
function exactly(on) {
  if (on && asked === made && live().every((t) => t.mesh.exact)) return; for (const t of every()) { t.mesh.exact?.free?.(); t.mesh.exact = null; } asked = on ? made : null; if (!on) return; const { skin } = surfaces(made), shown = live(), face = shown.find((t) => t.name === 'face');
  for (const t of shown) if (t.of === 'skin') t.mesh.exact = exactOf(skin, t.layer ?? null, t.region.length > 3 ? t.region : [...t.region, 1]); for (const t of shown) if (t.of === 'eyes' && face) t.mesh.exact = { bind: (e) => face.mesh.exact?.bind(e) };
}
// (as it moves, as often as the card can; `lit` when it last came to rest)
let lit = 0, lighting = null; const lightAgain = () => { clearTimeout(refill); refill = setTimeout(async () => { refill = 0; if (lighting) { lightAgain(); return; } if (!made) return; lit = performance.now(); lighting = lightUp(struck?.posed ?? made).catch(failed); await lighting; lighting = null; }, Math.max(0, 120 - (performance.now() - lit))); };
/** the light as the body now stands, for pictures */
export async function lightHere() { clearTimeout(refill); refill = 0; while (lighting) await lighting; if (!made) return; lighting = lightUp(struck?.posed ?? made).catch(failed); await lighting; lighting = null; }
// ---- a likeness: once a body rests as it was fitted, what its shapes cannot bend to is laid over them, a part at a time
// (once what is worn is fitted, for a body is seen without what its clothes hide: the same skin however fast they come)
const dressed = async () => { const till = performance.now() + 20000; while (isFitting(viewHere()?.followed()?.bound) && performance.now() < till) await new Promise((r) => setTimeout(r, 50)); };
// (a neck its Body has been given the muscles of is the model's as that is built, as in Play: laid on them as one with the shoulders)
const skins = async (settings) => { await dressed(); const model = modelOf(viewHere()?.followed()), made = model?.meshes.map(({ name, positions, normals, indices }) => ({ name, positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices: Uint32Array.from(indices) })).filter((m) => m.positions.length && m.normals.length && !NOT_SKIN.test(m.name ?? '')); return made ? keptOf(settings ? await neckedMeshes(settings, made) : made) : null; };
const OF_FACE = ['face', 'mouth', 'eyes', 'leftEar', 'rightEar'], HEADED = [...OF_FACE, 'head'], OTHERS = [...HEADED, 'neck', 'chest']; let likened = null;
// (how much of its likeness a part keeps, and its shapes there told as one, by which a change is known)
const shareOf = (t) => (t.name === 'body' ? 1 : t.face ? face?.share ?? 0 : own), keyOf = (t, now) => `${shareOf(t)} ${JSON.stringify(reaching(now[t.of], t.region))}`, keptOn = (share, scene, t) => `${share} ${JSON.stringify(roughly(reaching(scene, t.region)))}`;
// (what goes with a part's skin: its lashes and brows, and a beard)
const withSkin = (t) => [t.part, t.hair?.roots, t.name === 'face' && beardCarried()?.roots].filter(Boolean);
// (a head's shapes take its skin along as they change, as a pose's do: pressed onto shapes that have gone far, a face would tear. Where none near it changed it stays as it was made)
const STAYS = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], slidOf = (t, scene) => { if (!t.holds || !(BENT.test(t.name) || t.of === 'eyes')) return null; const moves = movesOf(t.holds, scene); return holdsNear(t.holds, t.region).some((i) => STAYS.some((v, k) => Math.abs(moves[12 * i + k] - v) > 1e-5)) ? (t.madeAs && BENT.test(t.name) ? bendOf(t.holds, moves, bendAbout(t), shownAs?.aya?.head?.frame.up ?? [0, 1, 0]) : moves) : null; };
// (a head finished as a model's, or a drawn face's, bends as one: all its parts by the same)
const BENT = /^(face|mouth|head|leftEar|rightEar)$/, bendAbout = (t) => { const [x, y, z] = tiles.find((q) => q.name === 'head')?.region ?? t.region; return [x, y, z, 0.2]; };
const slides = (t, now) => { const slid = slidOf(t, now[t.of]); return withSkin(t).map((part) => ({ scene: now[t.of], part, own: shareOf(t), slid })); }, gripped = (all) => Promise.all(all.flatMap((t) => (t.holds && (BENT.test(t.name) || t.of === 'eyes') ? withSkin(t).map((p) => gripOf(p, t.holds)) : [])));
// (a part takes another's place only once it can be drawn: what draws it is made ready first, which takes a while the first time)
async function readied(t) { if (!t.part || !kept) return; const material = t.of === 'eyes' ? sighted() : skinned(); Object.assign(t.mesh, { material, useVertexColors: false, as: 'skin' }); place(); t.mesh.computeWorldMatrix(true); await Promise.race([material.forceCompilationAsync(t.mesh), new Promise((done) => setTimeout(done, 8000))]).catch(() => {}); if (t.hair) await Promise.race([combed().forceCompilationAsync(t.hair.mesh), new Promise((done) => setTimeout(done, 8000))]).catch(() => {}); }
// (a new part takes its place on the body as that stands now, before it is ever shown; while a fit goes on a body may be without what the part is of)
async function joined(t) { let on = null; while (on !== made || !made) { const now = made && surfaces(made); if (!now?.[t.of]) { await new Promise((r) => setTimeout(r, 50)); continue; } on = made; const key = keyOf(t, now); const as = t.madeAs && keptOn(shareOf(t), now[t.of], t); if (!as) { await gripped([t]); await slidByCard(slides(t, now)); } else if (as !== t.madeAs) await slidOnce(`${bodyId()}${t.face ? `-${t.face}` : ''}-${t.name}`, `${as} ${t.hair?.chances ?? ''}`, slides(t, now)); if (t.hair) await growAgain(t.hair); Object.assign(t, { key, behind: false }); } await handed(t); await readied(t); return t; }
// (a part is seen from when the one it stands in for is not, whenever the view is next told)
function handOver(from, to) { const all = (t) => [...meshesOf(t), ...(t.wears ?? []).map((w) => w.mesh)], seen = all(from).some((m) => m.isVisible), combed = !!from.hair?.mesh.isVisible; if (!seen) return; to.mesh.isVisible = true; to.seen = to.mesh; if (to.hair) to.hair.mesh.isVisible = combed; all(from).forEach((m) => { m.isVisible = false; }); if (from.hair) from.hair.mesh.isVisible = false; }
// (a part made anew as a likeness, shaded as the skin it is of)
// (a leg's skin where it goes into a shoe is shaped by that: a likeness lets go from HEM over the ankle down to it)
const shoeOf = ({ sole, head, frame }, { name }) => { const side = sole && /^(left|right)(Shin|Foot)$/.exec(name)?.[1], up = head.frame.up, at = side && frame.joints[`${side[0].toUpperCase()}${side.slice(1)}Ankle`]; return at ? { ebb: [...up, up.reduce((s, v, e) => s + v * at[e], 0) + HEM, HEM] } : {}; };
// (nor is its colour and relief worn from there down)
const outOf = (ebb, P, indices) => { if (!ebb) return indices; const over = (v) => ebb[0] * P[3 * v] + ebb[1] * P[3 * v + 1] + ebb[2] * P[3 * v + 2] > ebb[3], out = []; for (let i = 0; i < indices.length; i += 3) if (over(indices[i]) && over(indices[i + 1]) && over(indices[i + 2])) out.push(indices[i], indices[i + 1], indices[i + 2]); return Uint32Array.from(out); };
// (a skin no place of which is matched, as one under trousers, shades nothing either)
async function likeTile(settings, t, { layer, laid, ebb, made: from }, zones, more) {
  const scene = surfaces(settings.scene)[t.of], apart = t.of === 'skin' ? apartIn(settings) : null; const { palette, key } = paint, skin = skinOn(await cardOf(), laid, ebb), part = await partOnce(`${bodyId()}${t.face ? `-${t.face}` : ''}-${t.name}`, from, marked(scene), layer, { points: t.fine, region: t.region, without: t.without, whole: t.name === 'eyes', skin: layer.cells.length ? skin : null, palette, zones, apart }); if (!part) { skin.free(); return null; }
  return tileOf({ ...t, part, skin, layer, madeAs: keptOn(1, scene, t), holds: holdsOf(scene), tint: key, behind: true, hairOn: /^(face|head)$/.test(t.name) ? [sealed(settings.scene), layer, t.region, t.name === 'head'] : null, hair: /^(face|head)$/.test(t.name) ? await hairOf(sealed(settings.scene), layer, t.region, t.name === 'head') : null, ...more });
}
// (what a first pose, a first face and a first slider need made ready behind the view: her face's motion and teeth, then her body struck once as it rests, then what slides each part)
let shownAs = null;
async function warmed(scene, stale) {
  await still(); const body = shownAs, posed = () => creator.stance || creator.face; if (body?.aya?.head && !posed()) { const under = await faceUnder(body); if (under) { toothed(under, body); await toothing; } await still(); if (!stale() && shownAs === body && !posed()) await strike(body, null, { actions: {} }); }
  const now = surfaces(scene); for (const t of live()) if (t.part && !stale()) await readyToSlide(now[t.of], t.part.region);
}
/** the Body `body`'s `settings` (as fitted, under no controls) brought onto its model's own skin; again only once it is another */
export const liken = (...of) => making(likenedTo(...of));
async function likenedTo(body, settings) {
  if (!(await cardOf())) return; const another = settings.aya.likeness === 'gnm' && !!settings.aya.gnm?.another, key = JSON.stringify([settings.scene, settings.aya.parts ?? null, another]); if (likened === key) return; likened = key; const sources = await skins(settings); if (likened !== key) return; if (!sources?.length) { likened = null; return; }
  const whole = mouthed(settings), { scene } = whole, { eyes } = surfaces(scene), skin = sealed(scene), plan = planned(scene), face = plan.find((t) => t.name === 'face')?.region; if (!face || !eyes) return;
  // (the face first, its parts taking the quick ones' places as each is made, the rest of the body at once: a fine neck beside a quick chest leaves a gap; of a body that wears another's head, not what that covers)
  const zones = zonesOf(scene), stale = () => likened !== key, first = (t) => ['face', 'mouth', 'eyes', 'leftEar', 'rightEar', 'head', 'neck', 'left', 'right', 'chest'].indexOf(t.name);
  const takes = ([t, tile]) => {
    const at = tiles.findIndex((k) => k.name === t.name); if (stale() || at < 0) return dropped(tile); const was = tiles[at]; Object.assign(tile, { drawn: was.drawn, facedAs: was.facedAs }); was.drawn = null; tiles[at] = tile; settle(scene); if (!tile.drawn) handOver(was, tile); dropped(was); place(); if (tile.hair) lightAgain();
  };
  const coming = plan.filter((t) => t.name !== 'body' && !(another && OTHERS.includes(t.name))).sort((a, b) => first(b) - first(a)).map(async (t) => {
    const got = await likedOnce(`${body}-${t.name}`, { of: t.of, skin, eyes, sources, face, region: t.region, without: t.beside ?? t.without ?? [], ...(t.meets && { meets: t.meets }), fade: t.fade, ...shoeOf(settings.aya, t), ahead: settings.aya.head.frame.forward }, stale); if (!got || stale()) return; const tile = await likeTile(whole, t, got, zones, { on: got.on.map(({ mesh, indices }) => ({ name: sources[mesh].name, corners: cornersOf(sources[mesh].positions, outOf(shoeOf(settings.aya, t).ebb, sources[mesh].positions, indices)) })) }); if (!tile) return;
    await joined(tile); if (!OF_FACE.includes(t.name)) return [t, tile]; await still(); takes([t, tile]);
  });
  const rest = (await Promise.all(coming)).filter(Boolean); await still(); rest.forEach(takes);
  // (the light met by the whole of it, whichever part came last)
  if (stale()) return; lightAgain(); warmed(scene, stale).catch(failed);
}
// ---- a drawn face: its own GNM head laid on this body, and each part meshed anew as the likeness of that
let facing = null, laidFace = null;
// (all of GNM's directions, or the strongest alone where the card or the line is slight, or the whole will not load)
const headsOf = async () => { const card = await cardOf(), slight = !card || card.limits.maxStorageBufferBindingSize < 5e7 || (navigator.deviceMemory ?? 8) <= 4 || navigator.connection?.saveData; return slight ? loadGnm(FEW) : loadGnm().catch(() => loadGnm(FEW)); };
/** which face a body shows in place of its own: a drawn one it is turned to, or GNM's likeness of its model; { name, share, first } or null */
export const faceOf = (aya) => (!aya?.head ? null : drawnFace(aya) ?? (aya.likeness === 'gnm' && aya.gnm ? { name: 'gnm', share: ownShare(aya), first: true } : null));
// (a GNM head brought onto a skin, from where a head's own frame says it is)
async function gnmOn(card, skin, { frame: f, place }) { const size = place.tall / 0.2027; return fitGnm(card, await headsOf(), skin, { pose: { size, turn: [0, 1, 2].map((e) => [-f.right[e], f.up[e], f.forward[e]]), at: [0, 1, 2].map((e) => f.at[e] + (place.chin - 0.2039 * size) * f.up[e] + (place.ear - 0.0389 * size) * f.forward[e]) }, weigh: (_x, y) => (y > 0.19 ? 1 : 0) }); }
// ---- GNM's head under the face as it is drawn, whose own motion the skin goes by: laid again where the face is another
// (how far her eyes as drawn stand out over their shapes, in front: lids lie on what is seen)
async function proudest(part, forward) { if (!part) return 0; const P = new Float32Array(await read(part.device, part.home[0], 16 * part.count)), N = new Float32Array(await read(part.device, part.home[1], 16 * part.count)), out = []; for (let i = 0; i < P.length; i += 4) if (N[i] * forward[0] + N[i + 1] * forward[1] + N[i + 2] * forward[2] > 0.5) out.push(P[i + 3]); out.sort((a, b) => a - b); return Math.max(0, Math.min(0.002, out[Math.floor(0.995 * out.length)] ?? 0)); }
const ballsOf = (scene, proud) => ['Left', 'Right'].flatMap((side) => ['Eye', 'Cornea'].map((n) => { const s = found(scene, `${side} ${n}`)?.args; return s ? [...s.a, s.r1 + proud] : [0, 0, 0, 0]; }));
const FACED = /^(face|mouth|head|neck|leftEar|rightEar)$/; let underFace = null;
// (what it draws goes from the view before what that is drawn from is let go)
function letGoFace(u) { if (!u) return; if (within === u) within = null; u.gone = true; const mine = [u.inside, ...Object.values(u.teeth ?? {})]; viewport.scene.meshes.filter((m) => m.mouthOf && mine.includes(m.made)).forEach((m) => m.dispose()); u.free(); }
function faceUnder({ scene, aya }) {
  const { head: { frame, place }, gnm: gnmKnown } = aya;
  const face = live().find((t) => t.name === 'face'); if (!face?.part) return null; if (underFace?.part === face.part) return underFace.made; underFace?.made.then(letGoFace, () => {}); const { part } = face;
  underFace = { part, made: (async () => { const card = await cardOf(), [motion, proud] = await Promise.all([loadGnmMotion(), proudest(live().find((t) => t.name === 'eyes')?.part, frame.forward)]);
    // (laid once on the very face it is under: all of GNM's heads are read for that alone)
    const lay = async () => { if (part.gone) throw new Error('its face was replaced meanwhile'); const [{ positions, indices }, gnm] = await Promise.all([hosted(part, true), headsOf()]), fit = gnmKnown ?? await gnmOn(card, { positions, indices }, { frame, place }); if (!Number.isFinite(fit.size)) throw new Error('GNM could not be laid on this face'); const round = ringOf(motion.edges[2]), held = heldOpen(personOf(gnm, fit.by), motion, gnm, fit.lids, fit.calm), own = seated(held, gnm.mean, motion, round), P = laidOut(own, fit); return { fit, laid: Float32Array.from({ length: 3 * motion.vertices }, (_, k) => P[3 * motion.of[Math.floor(k / 3)] + (k % 3)]), shut: shutsAt(own, motion, gnm.marks), mouth: mouthSize(held, gnm.mean, motion, round) }; };
    const { fit, laid, shut, mouth } = await (part.uid ? keptOnce(`heads/${bodyId()}`, { face: part.uid, frame, place, gnm: gnmKnown ?? null }, lay) : lay()), balls = ballsOf(scene, proud);
    return Object.assign(await faceSkin(card, motion, laid, fit, meeting(scene, aya), frame, { balls, blend: found(scene, 'Eyes').args.k }), { proud, balls, shut, mouth }); })().catch((e) => { if (part.gone) return null; throw e; }) }; return underFace.made; // (laid on a face replaced meanwhile, it is of no use, and no fault)
}
/** the GNM head nearest the followed model's own skin, for `settings` as fitted: { by, turn, size, at } */
export async function gnmFor({ aya: { head: { frame: f, place } } }) {
  const card = await cardOf(), on = tiles.find((t) => t.name === 'face')?.on?.[0], of = (await skins())?.find((s) => s.name === on?.name); if (!card) throw new Error('GNM is fitted on a graphics card with WebGPU'); if (!of) throw new Error("its own likeness is still being made: try again once it is up");
  const low = f.at[1] - 0.06, indices = []; for (let t = 0; t < on.indices.length; t += 3) if (of.positions[3 * on.indices[t] + 1] > low) indices.push(on.indices[t], on.indices[t + 1], on.indices[t + 2]);
  const short = (v, d) => +v.toFixed(d), got = await gnmOn(card, { positions: of.positions, indices }, { frame: f, place }); return { by: got.by.map((v) => short(v, 4)), turn: got.turn.map((r) => r.map((v) => short(v, 6))), size: short(got.size, 5), at: got.at.map((v) => short(v, 5)) };
}
// (a photo's head down to where it is joined to its body: GNM's own shoulders under that are nobody's)
const overCut = (Q, I, cut) => { const out = []; for (let t = 0; t < I.length; t += 3) if (Q[3 * I[t] + 1] + Q[3 * I[t + 1] + 1] + Q[3 * I[t + 2] + 1] >= 3 * cut) out.push(I[t], I[t + 1], I[t + 2]); return out; };
async function faceOn(settings, name) {
  const whole = mouthed(name === 'gnm' ? settings : tuned(settings, { [name]: 1 })), { scene, aya } = whole, { frame: f, place } = aya.head, gnm = await headsOf(), P = personOf(gnm, (name === 'gnm' ? aya.gnm : DRAWN[name]).by), Q = name === 'gnm' ? laidOut(aya.gnm.lids || aya.gnm.calm ? heldOpen(P, await loadGnmMotion(), gnm, aya.gnm.lids, aya.gnm.calm) : P, aya.gnm) : new Float32Array(P.length);
  if (name !== 'gnm') { const { into, wide, deep } = DRAWN[name]; for (let v = 0; v < P.length; v += 3) { const [x, y, z] = into.map((r) => r[0] * P[v] + r[1] * P[v + 1] + r[2] * P[v + 2] + r[3]), a = [x * wide * place.tall, place.chin + y * place.tall, place.ear + z * deep * place.tall]; for (let e = 0; e < 3; e++) Q[v + e] = f.at[e] + a[0] * f.right[e] + a[1] * f.up[e] + a[2] * f.forward[e]; } }
  // (it lets go from under its chin down: all the way by where a photo's head is joined, for the body under that is its own)
  const under = f.at.reduce((s, v, e) => s + v * f.up[e], 0) + place.chin - 0.04 * place.tall;
  return { settings: whole, parts: { skin: sealed(scene), eyes: surfaces(scene).eyes }, zones: zonesOf(scene), plan: planned(scene), ahead: f.forward, ebb: [...f.up, under, aya.gnm?.cut && name === 'gnm' ? Math.max(0.02, under - aya.gnm.cut) : 0.3 * place.tall], sources: [gnmMesh(Q, name === 'gnm' && aya.gnm.cut ? overCut(Q, gnm.skin, aya.gnm.cut) : gnm.skin), gnmMesh(Q, gnm.eyes)] };
}
/** the Body `body`'s parts as the drawn face `name` has them too, `fitted()` its settings under no controls; each once, as each is up */
export const likenFace = (...of) => making(facedTo(...of));
async function facedTo(body, fitted, name, sum = '', lids = '') {
  // (a head that is another person's brings its neck, and the chest that meets it)
  const others = name !== 'gnm' ? ['neck'] : fitted().aya.gnm?.another ? OTHERS.slice(HEADED.length) : [];
  const most = `${likened} ${name} ${sum}`, want = `${most} ${lids}`, asOf = (t) => (t.name === 'face' ? want : most), todo = tiles.filter((t) => t.part && t.facedAs !== asOf(t) && [...HEADED, ...others].includes(t.name)); if (!todo.length) return; for (const t of todo) t.facedAs = asOf(t); // (how open its eyes are is the face's alone)
  const mine = mouthed(fitted()); if (facing?.want !== want) { facing = { want, most }; laidFace = faceOn(mine, name); } const staleOf = (t) => () => (t.name === 'face' ? facing.want !== want : facing.most !== most), { settings: faced, parts, zones, plan, ahead, sources, ebb } = await laidFace, face0 = plan.find((t) => t.name === 'face')?.region; if (!face0) return;
  await Promise.all(todo.map(async (t) => {
    const stale = staleOf(t); if (stale()) return; const p = plan.find((q) => q.name === t.name), got = await likedOnce(`${body}-${name}-${t.name}`, { of: t.of, skin: parts.skin, eyes: parts.eyes, sources, face: face0, region: p.region, without: p.beside ?? p.without ?? [], fade: p.fade, easy: name === 'gnm' && !!faced.aya.gnm?.another && p.fade > 0, ahead, ebb }, stale); if (!got || stale()) return; const tile = await likeTile(faced, p, got, zones, { face: name }); if (!tile) return;
    // (where its places lie on the face it was fitted to, for that model's materials)
    await slidByCard([{ scene: surfaces(mine.scene)[t.of], part: tile.part, own: 0 }]); const { positions, normals } = await hosted(tile.part); tile.fitted = { positions, normals }; await joined(tile); await still(); const under = tiles.find((q) => q.name === t.name); if (stale() || !under) return dropped(tile); handOver(under.drawn ?? under, tile); if (under.drawn) dropped(under.drawn); under.drawn = tile; place(); lightAgain();
  }));
}
// the mesh slid onto the newest body asked for, one at a time
async function follow() {
  const showing = live(); if (busy || building || !wanted || (wanted === made && !showing.some((t) => t.behind))) return; busy = true; const scene = wanted, now = surfaces(scene);
  // (a part none of whose shapes changed stays as it is)
  try {
    const moved = showing.map((t) => ({ t, key: keyOf(t, now) })).filter(({ t, key }) => t.behind || t.key !== key), on = moved.filter(({ t }) => t.part), rest = moved.filter(({ t }) => !t.part);
    const [, slow] = await Promise.all([on.length ? gripped(on.map(({ t }) => t)).then(() => slidByCard(on.flatMap(({ t }) => slides(t, now)))).then(() => Promise.all(on.map(({ t }) => t.hair && growAgain(t.hair)))) : null, Promise.all(rest.map(({ t }) => slid({ scene: now[t.of], positions: t.hand.positions.slice() })))]);
    rest.forEach(({ t }, i) => Object.assign(t.hand, slow[i])); await Promise.all(moved.map(async ({ t, key }) => { Object.assign(t, { key, behind: false, moved: (t.moved ?? 0) + 1 }); await handed(t); })); made = scene; stirs++; lightAgain();
  } finally { busy = false; glowSoon(); }
  if (wanted !== made) follow().catch(failed);
}
// (where each lid's edge runs once a face acts, for the shade and the wet it lays on its eye: as at rest, and as far round the ball as GNM's own edge there has gone)
function lidsGone(eyes, lids, { motion, rest, fit: { turn, size } }, asked) {
  if (!eyes || !lids?.every(Boolean)) return lids; const amounts = amountsOf(motion, asked), at = (v) => [0, 1, 2].map((e) => rest[3 * v + e]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], balls = framed(eyes);
  return lids.map((lid, i) => {
    const e = balls[i], seen = (p) => { const d = p.map((v, k) => v - e.at[k]), l = Math.hypot(...d); return [Math.atan2(dot(d, e.out), dot(d, e.way)), Math.asin(dot(d, e.up) / l)]; }, off = ({ upper }) => Math.hypot(...at(upper[upper.length >> 1]).map((v, k) => v - e.at[k])), mine = motion.edges.slice(0, 2).reduce((a, b) => (off(b) < off(a) ? b : a));
    const gone = [mine.lower, mine.upper].map((row) => row.map((v) => { const p = at(v), d = movedBy(motion, amounts, v), was = seen(p), now = seen(p.map((q, k) => q + size * dot(turn[k], d))); return [was[0], now[1] - was[1]]; }).sort((a, b) => a[0] - b[0]));
    const by = (row, round) => { let k = 1; while (k < row.length - 1 && row[k][0] < round) k++; const [a, b] = [row[k - 1], row[k]], u = Math.max(0, Math.min(1, (round - a[0]) / (b[0] - a[0] || 1))); return a[1] + u * (b[1] - a[1]); };
    return { ...lid, run: lid.run.map(([low, high], k) => { const round = lid.from + (k / (lid.run.length - 1)) * (lid.to - lid.from), l = low + by(gone[0], round); return [l, Math.max(l, high + by(gone[1], round))]; }) };
  });
}
// ---- the body standing as `turns` have it ({ a joint: degrees about x, y and z }): its shapes go with their joints, its skin is carried by them and settles
let struck = null, asking = null, within = null, lidded = null, looking = null; // (where its eyes turn, where that is not ahead)
// (a face's shapes gone with the flesh about them, its lids and lips parted just where GNM's are, and what they want besides)
function numbersOf(under, asked, corrects, { scene, aya }) {
  const { motion, rest, fit: { turn, size } } = under, { frame: f, place } = aya.head, axes = [f.right, f.up, f.forward], into = (p) => axes.map((a) => a[0] * p[0] + a[1] * p[1] + a[2] * p[2]), kept = (map, v, make) => map.get(v) ?? map.set(v, make()).get(v), at = (v) => kept((under.places ??= new Map()), v, () => into([0, 1, 2].map((e) => rest[3 * v + e] - f.at[e])));
  if (under.fleshOf !== scene) Object.assign(under, { fleshOf: scene, sums: null, flesh: fleshOf(turnedHead(null, aya, aya.controls).shapes.map((q) => ({ ...q, name: q.name.replace(/^(Left|Right) /, ''), a: into(q.a.map((v, e) => v - f.at[e])), b: into(q.b.map((v, e) => v - f.at[e])) })), at, { skin: Array.from(motion.outer.keys()).filter((v) => motion.outer[v] && at(v)[2] > place.ear - 0.01), ...Object.fromEntries([['teeth', 'lower_teeth_and_gums'], ['tongue', 'tongue']].map(([k, n]) => [k, Array.from({ length: motion.groups[n][1] - motion.groups[n][0] }, (_, i) => motion.groups[n][0] + i)])) }) });
  under.sums ??= gathered(motion, under.flesh.map((f) => f.by)); const amounts = amountsOf(motion, asked), through = (d) => into(turn.map((r) => size * (r[0] * d[0] + r[1] * d[1] + r[2] * d[2]))), gone = new Map(), x = goneWith(under.flesh, motion.edges, at, (v) => kept(gone, v, () => through(movedBy(motion, amounts, v))), place, sizeOf(place), (i) => through(gatheredBy(under.sums, amounts, i))); return x.map((v, k) => v + corrects[k]);
}
// (the teeth and gums an artist has chosen, made again only when their shape is another; the last ones stand until the new are up)
let toothing = null;
function toothed(under, settings) {
  const t = wholeTeeth(creator.teeth ?? settings.aya?.teeth), key = JSON.stringify(Object.entries(t).filter(([k]) => TEETH[k] ? !TEETH[k].look : k === 'own')); wet().tell({ teeth: t }); if (toothing || under.teethOf === key) return; const { up } = settings.aya.head.frame;
  toothing = cardOf().then((card) => Promise.all(['upper', 'lower'].map((jaw) => { const { arch, size, lean } = under.arch(jaw); return teethOnce(`${bodyId()}-${jaw}`, card, teethOf(jaw, arch, up, t, size * under.mouth), { ...t, lean }, up, jaw === 'upper'); }))).then(([upper, lower]) => { const was = Object.values(under.teeth ?? {}); Object.assign(under, { teethOf: key, teeth: { upper, lower } }); viewport.scene.meshes.filter((m) => was.includes(m.made)).forEach((m) => m.dispose()); was.forEach((q) => q?.free()); }, (e) => { under.teethOf = key; console.error('its teeth could not be made:', e.message); }).finally(() => { toothing = null; glowing().catch(failed); });
}
// (the mouth's insides of the face that acts, drawn while one does: its tongue and lining as they are sent, its teeth as one move each)
function mouthful(settings) {
  const b = B(), V = b.VertexBuffer, engine = viewport.scene.getEngine(), made = within ? { inside: within.inside, ...within.teeth } : {}, all = viewport.scene.meshes.filter((m) => m.mouthOf); if (within) toothed(within, settings);
  for (const m of all) if (made[m.mouthOf] !== m.made) m.dispose(); return Object.entries(made).flatMap(([name, d]) => { if (!d?.at[0].held) return []; let mesh = all.find((m) => m.made === d); if (!mesh) {
    mesh = new b.Mesh(`aya mouth ${name}`, viewport.scene); new b.Geometry(mesh.name, viewport.scene, null, false, mesh); [[d.at[0], V.PositionKind, 3], [d.at[1], V.NormalKind, 3], [d.is, MOUTH_IS, 4], [d.lies, MOUTH_LIES, 4]].forEach(([q, kind, size]) => mesh.setVerticesBuffer(new V(engine, new b.Buffer(engine, q.held.getBuffer(), false), kind, { updatable: false, stride: 16, size, useBytes: true }), false, d.count)); d.index.held.getBuffer().references++; mesh.setIndexBuffer(d.index.held.getBuffer(), d.count, d.indices, true); // (its own still, once this mesh goes)
    Object.assign(mesh, { mouthOf: name, made: d, material: wet(), isPickable: false, alwaysSelectAsActiveMesh: true, doNotSyncBoundingInfo: true }); }
    seat(mesh); return [mesh]; });
}
// (a jaw's teeth where the skull has them, the lower by its bite; the rest is sent there already)
function seat(mesh) {
  const M = B().Matrix, rest = M.FromArray(restSkin(), 0), turned = taken && mesh.mouthOf !== 'inside' ? M.FromArray(taken).multiply(rest) : rest; mesh.freezeWorldMatrix(mesh.mouthOf === 'lower' && within?.bite ? M.FromArray(within.bite).multiply(turned) : turned);
}
// (as posed now, each frame: what draws the character comes by seldom while it is not seen)
let posedIn = null;
// (whether it stands otherwise than as it was made: in a stance, with a face, or with its muscles raised)
const posed = () => !!(creator.stance || creator.face || wholeMuscles(creator.muscles ?? shownAs?.aya?.muscles).relief > 0);
function keepPosed() {
  if (posedIn === viewport.scene) return; posedIn = viewport.scene;
  viewport.scene.onBeforeRenderObservable.add(() => { if (shownAs && tiles.length && !busy && !building && (posed() || raised)) strike(shownAs, creator.stance, creator.face).catch(failed); });
}
// ---- its muscles seen through its skin: a relief baked once for a body, its parts and its controls (creator/muscle-relief.js)
// (past MOST_BENT times what a bend adds, a tall muscle would fold over its own foot)
// (the relief's joints go by Mixamo's names)
const MIXAMO = { Hips: 'Hips', Neck: 'Neck', Head: 'Head', ...Object.fromEntries(['Left', 'Right'].flatMap((s) => Object.entries({ Collar: 'Shoulder', Shoulder: 'Arm', Elbow: 'ForeArm', Wrist: 'Hand', Hip: 'UpLeg', Knee: 'Leg', Ankle: 'Foot', Toe: 'ToeBase' }).map(([a, b]) => [s + a, s + b]))) }; let laidAs = '', laying = false, raised = false;
function lay(settings, all, joints, { breast }) {
  // (the last one stays until the next is there; a change made meanwhile is seen at the next frame)
  const controls = settings.aya?.controls, key = [...all.map((t) => `${t.name} ${t.part.count}`), drawnAs(controls, breast)].join(); if (laying || key === laidAs) return; laying = creator.laying = true;
  const { names } = byName(joints), at = Object.fromEntries([shortly, (_, i) => MIXAMO[names[i]]].flatMap((called) => joints.names.map((n, i) => [called(n, i), Array.from(joints.at[i])]))), size = Math.hypot(...at.LeftForeArm.map((v, e) => v - at.LeftArm[e])) / UPPER_ARM;
  reliefOn(all, at, { controls, breast, size }).then((made) => { for (const [t, r] of made) { t.relief?.free(); t.relief = here(t) ? r : (r?.free(), null); } }, (e) => console.error('its muscles could not be laid on it:', e.message)).finally(() => { laidAs = key; laying = creator.laying = false; });
}
// (how hard each muscle works: as told, else as the pose asks of it, and the body's own Effort on top)
const UPPER_ARM = 0.237, MOST_BENT = 1.25, shortly = (n) => n.split(':').at(-1), called = new WeakMap(), byName = (joints) => { if (!called.has(joints)) { const own = { names: joints.names, parents: joints.parent }, parts = GAME_SKELETON.names, names = own.names.map((n) => (parts.includes(n) ? '' : n)); for (const n of parts) { const i = partNamed(own, n); if (i >= 0) names[i] = n; } called.set(joints, { names, parents: joints.parent, at: joints.at }); } return called.get(joints); };
const workingOf = ({ effort }, joints, moves, { up, forward }, strong) => { const { loads } = creator; return loads ? Object.fromEntries(['Left', 'Right'].map((s) => [s, { ...loads[s]?.effort, ...loads.trunk?.[s] }])) : workedOn(workOf(byName(joints), moves, { up, forward }, strong, { presses: holding(byName(joints), moves) }), RELIEVED, effort); };
// (what its hands hold, kg, hangs from them)
const holding = ({ names, at }, moves) => Object.entries(creator.holds ?? {}).flatMap(([side, kg]) => { const bone = names.indexOf(`${side}Wrist`), M = moves[bone], p = at[bone]; return kg > 0 && p ? [{ bone, at: M ? [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]) : p, force: [0, -9.81 * kg, 0] }] : []; });
const bentOf = (turns, joints) => ['LeftElbow', 'RightElbow', 'LeftKnee', 'RightKnee'].map((n) => { const q = turns?.[joints.names[byName(joints).names.indexOf(n)]] ?? [0, 0, 0], t = Math.max(0, Math.min(1, ((/Elbow/.test(n) ? Math.hypot(q[1], q[2]) : Math.abs(q[0])) - 20) / 95)); return t * t * (3 - 2 * t); });
// ---- its skin where a joint folds it onto itself (creator/creases.js), worked out for its parts as they were made
const CREASED = /^(?!face|mouth|leftEar|rightEar)/; let creases = NONE, folded = [], folding = null;
function fold(all, joints) {
  if (folding) return; const { names, at } = byName(joints), rests = Object.fromEntries(names.map((n, j) => [n, Array.from(at[j])])), { LeftShoulder: a, LeftElbow: b } = rests; if (!a || !b) return;
  const size = Math.hypot(...b.map((v, e) => v - a[e])) / UPPER_ARM, parts = all.filter((t) => t.of === 'skin' && CREASED.test(t.name) && (t.name === 'body' || reached(t.region, rests, size))).map((t) => t.part); if (parts.length === folded.length && parts.every((p, i) => p === folded[i])) return;
  const mine = (folding = { parts, made: null }); creasesOn(parts, rests, size).catch((e) => { if (!parts.some((p) => p.gone)) console.error('its creases could not be worked out:', e.message); return NONE; }).then((made) => { mine.made = made; });
}
// (what was worked out meanwhile is taken up between two poses, for one under way still reads the last)
function takeUpCreases() {
  const drop = () => { creases.free(); creases = NONE; }; if (folding?.made) { drop(); ({ made: creases, parts: folded } = folding); folding = null; } if (creases.creases.some((c) => c.parts.some((p) => p.gone))) drop();
}
async function strike(settings, turns, acts) {
  const { scene, bones } = settings, works = wholeMuscles(creator.muscles ?? settings.aya?.muscles), relief = works.relief > 0, worked = `${Object.values(works)} ${relief ? JSON.stringify([creator.loads, creator.holds]) + laidAs : ''}${folding?.made ? 'creased' : ''}`; asking = settings; const all = live().filter((t) => t.part); if (busy || building || !all.length || all.every((t) => t.stood === turns && t.acted === acts && t.stoodOn === scene && t.worked === worked)) return; const joints = modelOf(viewHere()?.followed())?.skeleton; if (!joints) return; if (relief) lay(settings, all, joints, works); takeUpCreases(); fold(all, joints); busy = true;
  try {
    // (seen as a relief, its muscles swell by that alone)
    const muscles = works.response && !relief && settings.aya?.frame ? await loadMuscleMotion() : null;
    const strong = relief ? await loadMuscleStrength() : null; raised = relief && all.some((t) => t.relief);
    const [headId, neckId] = ['Chin', 'Neck'].map((n) => bones[found(scene, n)?.id]), nods = [headId, neckId].some((n) => turns?.[n]), [motion, under] = settings.aya?.head && (acts || nods) ? await Promise.all([loadFaceMotion(), faceUnder(settings)]) : [], began = performance.now(), M = stood(joints, turns ?? {}), at = new Map(joints.names.map((n, j) => [n, M[j]])), matrixOf = (n) => at.get(bones[n.id]) ?? null, { asked: askedOf, corrects } = under ? blinking(faceAsked(motion, acts ?? {}), under.shut) : {}, moving = under ? expressedScene(settings, numbersOf(under, askedOf, corrects, settings)) : scene, gazing = acts?.look ? lookingScene(moving, acts.look) : moving, acting = muscles ? muscled(gazing, { bones, frame: settings.aya.frame }, joints, (n) => at.get(n) ?? null, muscles, works) : gazing, byFace = (t) => !!under && t.of === 'skin' && FACED.test(t.name), nod = neckId && headId ? nodOf(joints, M, joints.names.indexOf(neckId), joints.names.indexOf(headId)) : null, posed = posedScene(acting, matrixOf, (n) => (under && nod && n.args.b && bones[n.id] === neckId && !n.modifiers?.length ? [n.args.a, n.args.b].map((p, k) => nodded(nod, under.bornAt(p, k ? n.args.r2 ?? n.args.r : n.args.r1 ?? n.args.r), p)) : null)), rests = surfaces(scene), was = surfaces(acting), now = surfaces(posed), programs = { skin: compile(now.skin), eyes: now.eyes && compile(now.eyes) }, sent = new Map(), movesFor = (t) => { if (!sent.has(t)) sent.set(t, movesOf(restingOf(t.holds, rests[t.of]), byFace(t) ? null : was[t.of], matrixOf)); return sent.get(t); };
    await Promise.all(all.flatMap((t) => withSkin(t).map((p) => gripOf(p, t.holds)))); if (under) under.looks(ballsOf(acting, under.proud)); looking = acts?.look ?? null; if (under) all.filter(byFace).forEach((t) => withSkin(t).forEach((p) => under.tie(p))); if (under) { under.nods((p, byHead) => nodded(nod, byHead ? [1, 0] : [0, 0], p)); if (!under.teeth) { toothed(under, settings); await toothing; } } const eye = shapesOf(scene).find((n) => /Eye$/.test(n.name ?? '')), skull = eye ? matrixOf(eye) : null, filled = await under?.filling(sealed(posed), [...(middle(posed, /^Cavity$/) ?? [0, 1.6, 0]), 0.08]), light = await field?.readied(litBy(posed)), made1 = performance.now();
    // (a part none of whose shapes went anywhere since stays as it stands)
    const moved = all.filter((t) => { t.near ??= holdsNear(t.holds, t.name === 'body' ? [0, 0, 0, 9] : t.region); const as = `${shareOf(t)} ${movedAs(movesFor(t), t.near)} ${byFace(t) ? JSON.stringify(askedOf) : ''} ${t.relief ? worked : ''}`; if (t.stoodOn === scene && t.stoodAs === as) { Object.assign(t, { stood: turns, acted: acts, worked }); return false; } t.stoodAs = as; return true; });
    const { names, at: rest } = byName(joints), closed = creases.creases.length ? closedBy((n) => { const j = names.indexOf(n); return M[j] ? takenBy(M[j], rest[j]) : rest[j]; }) : null, { due, parts: carried } = creasesWith(creases.creases, moved.map((t) => t.part), closed), going = all.filter((t) => carried.has(t.part));
    await slidByCard(going.flatMap((t) => slides(t, now).map((a) => ({ ...a, moves: movesFor(t), rest: { scene, on: () => rests[t.of], slid: slidOf(t, rests[t.of]) }, program: programs[t.of], nod, ...(byFace(t) && { face: under, asked: askedOf }) }))), (e) => {
      taken = skull; bonesTaken = at; within = under && !under.gone ? under : null; creasedInto(e, creases, due, closed); if (relief) raisedInto(e, going.map((t) => t.relief), works.relief, workingOf(works, joints, M, settings.aya.frame, strong), bentOf(turns, joints).map((b) => b * Math.min(MOST_BENT, works.response))); const spent = filled?.(e, taken), combs = going.filter((t) => t.hair && !t.hair.gone).map((t) => grownInto(e, t.hair, taken)).concat(going.some((t) => t.name === 'face') ? beardCarried()?.into(e, taken) ?? [] : []), lit = light?.write(e); if (under) { under.bite = under.jaw(); wet().tell({ ...under.lips(taken), parted: under.parted(under.bite) }); } lidded = under ? lidsGone(eyesOf(scene), lidsHere(), under, askedOf) : null; sighted().tell({ taken, look: looking, ...(lidded && { lids: lidded }) }); viewport.scene.meshes.filter((m) => m.mouthOf && m.made && Object.values({ inside: within?.inside, ...within?.teeth }).includes(m.made)).forEach(seat); stirs++; return () => { spent?.(); combs.forEach((f) => f()); lit?.(); };
    }); await Promise.all(going.map(async (t) => { if (t.hair) await combedOut(t.hair); Object.assign(t, { stood: turns, acted: acts, worked, stoodOn: scene, moved: (t.moved ?? 0) + 1 }); await handed(t); }));
    struck = { posed, host: made1 - began, card: performance.now() - made1, points: going.reduce((n, t) => n + t.part.count, 0) }; if (light) onBody = null; else lightAgain();
  } finally { busy = false; glowSoon(); }
  if ((creator.stance || creator.face) && (creator.stance !== turns || creator.face !== acts) && settings === asking) strike(settings, creator.stance, creator.face).catch(failed);
}
function relaxed() { struck = taken = bonesTaken = within = lidded = looking = null; for (const t of every()) Object.assign(t, { behind: true, stood: null, acted: null, stoodOn: null }); }
/** the parts whose skin goes by GNM's motion, as they are and were made, and GNM's triangles under them, for checks */
export const facedParts = async () => ({ under: await underFace?.made, parts: live().filter((t) => t.part?.ties).map((t) => ({ name: t.name, part: t.part })) });
/** whether every part's face is as `acts` have it, for checks */
export const standsAs = (acts) => !busy && live().filter((t) => t.part).every((t) => JSON.stringify(t.acted ?? null) === JSON.stringify(acts));
/** what the last stance took, in milliseconds: the host's share and the card's, for checks */
export const struckIn = () => struck && { host: struck.host, card: struck.card, points: struck.points, posed: struck.posed };
const failed = (e) => console.error('the body could not be followed:', e.stack ?? e);
// (each part's colours again where what they are for has changed: its shapes', or its gap to its model's skin)
function coloured(gap) {
  for (const t of live()) {
    const by = gap && t.part ? tiles.find((q) => q.name === t.name)?.skin : null, { key, palette } = paint, now = by ? `gap ${t.moved ?? 0}` : key; if (t.tint === now || t.tinting) continue; t.tinting = true;
    (async () => { if (by) await gappedByCard(t.part, by); else if (t.part) await tintedByCard(t.part, palette); else t.held.vertices[2].update(Float32Array.from({ length: 4 * t.hand.ids.length }, (_, i) => (i % 4 === 3 ? 1 : palette[12 * t.hand.ids[i >> 2] + (i % 4)] ** 2.2))); if (t.part && here(t)) await handed(t, true); t.tint = now; })().catch((e) => console.error('it could not be coloured:', e.message)).finally(() => { t.tinting = false; });
  }
}
// (where the eyes and the face's lines lie on parts as they were meshed, of `scene`)
// (whether a skin takes anything of its model's own: its marks or its colour)
const inked = (c) => { const { detail, modelColour, modelRelief, modelShine } = whole(c); return detail > 0 || modelColour > 0 || modelRelief > 0 || modelShine > 0; };
const settle = (scene) => { rested = eyesOf(scene); lined = linesOf(scene); };
/** the body `settings` drawn, meshed anew where `fresh`: its colours by its shapes (paint.js), and over(name), [r, g, b, how much of it] or null, laid on them again as `key` changes; or `clothed` in
 * its model's own materials, or painted by its `gap` to it, or as skin of a `complexion` (aya/complexion.js); whether it is up yet */
export function drawFigure(settings, over, key, { shown = true, clothed = false, haired = false, gap = false, complexion = null } = {}) {
  if (!settings) { if (tiles.length) disposed(); return false; } const body = (shownAs = mouthed(settings)), { scene } = body, like = (n) => shapesOf(n).length, count = like(scene); if (paint?.key !== key || paint.count !== count) paint = { key, count, palette: paletteOf(namesOf(scene), over) }; if (!building && (!tiles.length || count !== like(made))) build(body).catch((e) => console.error('the body could not be meshed:', e.message));
  if (complexion) { const exact = creator.exact && !!field && !!made; if (tiles.length && (exact || asked)) exactly(exact); const lids = lidsHere(); fleshed = { complexion, shirt: creator.shirt ?? settings.aya?.shirt, face: lined, eyes: rested, lids, field, exact, handed: shining }; for (const q of [skinned(), ...fleshes.values()]) q.tell(fleshed); skinned().needDepthPrePass = exact; sighted().tell({ exact }); sighted().tell({ complexion, field, taken, eyes: rested, look: looking, lids: lidded ?? lids }); combed().tell({ complexion, field }); kept = complexion; glowSoon(); } wanted = scene; own = settings.aya?.head ? ownShare(settings.aya) : 1; face = faceOf(settings.aya); if (posed()) keepPosed(); else { if (struck) relaxed(); follow().catch(failed); } for (const m of mouthful(settings)) m.isVisible = shown && !clothed; if (tiles.length) { place(); coloured(gap); const showing = new Set(live()); for (const t of every()) { const on = shown && showing.has(t); const next = seenAs(t), now = !t.seen || t.seen === next || t.seen.isDisposed() || !meshesOf(t).includes(t.seen) || drawable(next) ? next : t.seen, asModel = !!complexion && !settings.aya?.gnm?.another && !clothed && !gap && !creator.exact && t.of === 'skin' && t.skin && inked(complexion), detailed = asModel && now === t.mesh; if (on && (clothed || asModel) && t.skin && !t.wearing && (!t.wears || t.wornOn !== onOf(t))) { t.wearing = true; wearing(t).catch((e) => console.error('its model could not be read:', e.message)).finally(() => { t.wearing = false; }); } t.wears?.forEach((w) => { const material = detailed ? skinLike(whole(complexion).browsFrom === 'model' ? bareOf(w.paint) : w.paint) : w.own; if (w.mesh.material !== material) Object.assign(w.mesh, { material, useVertexColors: !detailed && w.coloured }); });
    // (what it wears takes its place once it can be drawn)
    const dressed = (clothed || detailed) && !gap && t.wears?.length > 0 && t.wears.every((w) => drawable(w.mesh) || (w.mesh.isVisible && t.dressed)), asSkin = !!(complexion && !gap && t.part); if (on) farther(t).catch((e) => console.error('a part could not be made coarser:', e.message)); const photo = asSkin && pictures(t) && lined && !creator.exact && settings.aya?.gnm?.another && inked(complexion) && creator.photo?.of === settings.aya.gnm.by.slice(0, 24).join() ? creator.photo : null; if (on && photo && t.photo !== photo) pictured(t, photo).catch((e) => console.error('the photo could not be laid on:', e.message)); for (const q of meshesOf(t)) { const as = !asSkin ? 'clay' : photo && t.pictured === photo && (photo.whole ||= SHOWN.every((n) => live().find((o) => o.name === n)?.pictured === photo)) ? photo : 'skin'; if (q.as !== as) Object.assign(q, { material: as === 'clay' ? clayOf() : t.of === 'eyes' ? sighted() : as === 'skin' ? skinned() : skinLike(photo.texture), useVertexColors: !asSkin, as }); q.isVisible = on && !dressed && (q === now || (q === next && waits(q))); } t.dressed = dressed; t.seen = now; if (t.hair) t.hair.mesh.isVisible = on && asSkin && !haired; if (asSkin) combing(t, whole(complexion)); t.wears?.forEach((w) => { w.mesh.isVisible = on && (dressed || ((clothed || detailed) && !gap && waits(w.mesh))); }); } } return tiles.length > 0;
}
/** whether anything of the body is still being made: its parts, their likeness, light, colours and lighter ones for afar */
export const underWay = () => !tiles.length || building || busy || makings > 0 || !!refill || !!lighting || wanted !== made || live().some((t) => t.behind || t.tinting || (t.of === 'skin' && t.part && !drawable(t.mesh)));
/** the parts now shown, for checks */
export const liveParts = () => live();
/** where a head has gone from rest, as it is posed: 4 by 4, or null */
export const headGone = () => taken;
// (told once for each head it is turned to)
let turned = {};
/** how the finished head has been bent since it was made (stance.js bendOf), or null: the same one as long as it stays so */
export function headBend() { const t = live().find((q) => q.name === 'head'); if (!t || !made) return null; if (turned.t !== t || turned.made !== made) { const slid = slidOf(t, surfaces(made)[t.of]); turned = { t, made, bend: slid?.told ? slid : null, scene: made }; } return turned.bend; }
/** where each bone of the body as posed takes what it bears, by its name (a matrix, or null where it stays) */
/** whether every part stands as the stance asked last */
export const stoodHere = () => liveParts().length > 0 && liveParts().every((t) => t.stood === creator.stance);
export const bonesGone = () => bonesTaken;
/** how many parts have the likeness of the body's own model, for checks */
export const likeUp = () => tiles.filter((t) => t.skin).length;
/** how many parts have the likeness of the drawn face `name`, for checks */
/** where each lid meets its eye as drawn (lashes.js), or null */
export const lidsHere = () => live().find((t) => t.name === 'face')?.hair?.lids ?? null;
export const facesUp = (name) => tiles.filter((t) => t.drawn?.face === name).length;
export const dropFigure = () => { wanted = null; disposed(); };
// ---- small pictures off the very body in the view: its parts again, bent to where a slider would have them, in the same skin, brows and light, before a camera of their own
const APART = 0x20000000, copies = new Map(); let lens = null, dark = null, taking = Promise.resolve();
// (what a copy reads of the part itself is counted as used once more, for it lets go of all it was drawn from)
const shared = (b) => { if (b) b.references++; return b; };
const again = (part) => Object.defineProperty({ ...part, at: part.at.map(() => drawnFrom(part.device, 16 * part.count)), grip: null, ties: null }, 'gone', { get: () => part.gone });
const shedCopy = (c) => { c.meshes.forEach((m) => m.dispose()); c.held.vertices.slice(0, 2).forEach((v) => v.dispose()); c.part.at.forEach((b) => b.free()); letGoOfGrip(c.part); if (!c.hair) return; letGoOfGrip(c.hair.roots); c.hair.mesh.dispose(); c.hair.vertices.forEach((v) => v.dispose()); [...c.hair.roots.at, ...c.hair.strand].forEach((b) => b.free()); };
// (a part's copy goes before what it reads of the part does)
function uncopied(t) { const c = copies.get(t); if (c) { copies.delete(t); shedCopy(c); } }
// (and its looks, each once more, so that a picture is told its own light and eyes and the view keeps its)
const looks = new Map(), lookLike = (m) => { const kind = m === sight ? () => eyeMaterial('aya picture eyes', viewport.scene) : m === comb ? () => hairMaterial('aya picture hair', viewport.scene) : m === flesh ? () => skinMaterial('aya picture skin', viewport.scene) : null, paint = kind ? null : [...fleshes].find(([, q]) => q === m)?.[0]; if (!kind && !paint) return m; if (!looks.has(m)) looks.set(m, patiently(kind ? kind() : skinMaterial('aya picture skin', viewport.scene, paint))); return looks.get(m); };
// (a mesh of the view again, on another's places and ways)
function twinOf(mesh, held) {
  const V = B().VertexBuffer, twin = new (B().Mesh)('aya picture', viewport.scene), n = mesh.getTotalVertices(); new (B().Geometry)('aya picture', viewport.scene, null, false, twin);
  for (const kind of mesh.getVerticesDataKinds()) twin.setVerticesBuffer(kind === V.PositionKind ? held.vertices[0] : kind === V.NormalKind ? held.vertices[1] : mesh.getVertexBuffer(kind), false, n);
  if (held.index && !mesh.getIndices()?.length) twin.setIndexBuffer(shared(held.index), n, mesh.getTotalIndices(), true); else twin.setIndices(mesh.getIndices(), n);
  return Object.assign(twin, { material: lookLike(mesh.material), useVertexColors: mesh.useVertexColors, sideOrientation: mesh.sideOrientation, layerMask: APART, isPickable: false, alwaysSelectAsActiveMesh: true, doNotSyncBoundingInfo: true });
}
async function copyOf(t) {
  const shown = t.dressed ? t.wears.map((w) => w.mesh) : [t.mesh], had = copies.get(t); if (had && had.of === t.part && had.from.length === shown.length && had.from.every((m, i) => m === shown[i] && lookLike(m.material) === had.meshes[i].material) && had.strung === t.hair) return had;
  uncopied(t); const part = again(t.part), held = await heldBy({ ...t, part }); held.vertices.slice(2).forEach((v) => shared(v.getBuffer())); const hair = t.hair ? { ...t.hair, roots: again(t.hair.roots), strand: t.hair.strand.map(() => drawnFrom(part.device, 16 * t.hair.count)) } : null;
  if (hair) { shared(hair.index.held.getBuffer()); await strung(hair); Object.assign(hair.mesh, { material: lookLike(combed()), layerMask: APART, isVisible: true }); } const c = { of: t.part, from: shown, strung: t.hair, part, held, hair, meshes: shown.map((m) => twinOf(m, held)) }; copies.set(t, c); return c;
}
async function photographed(scene, { at, tall, frame, turn = 0, width, height }) {
  const wide = 0.6 * Math.max(tall, (tall * width) / height), parts = live().filter(({ part, region: [x, y, z, r] }) => part?.at[0].held && Math.hypot(x - at[0], y - at[1], z - at[2]) < r + 1.2 * wide), skin = restSkin(); if (coming() || !skin || !kept || !made || !parts.length) return null;
  for (const t of copies.keys()) if (!here(t)) uncopied(t);
  // (a part finished or taken away meanwhile: begun again)
  const all = await Promise.all(parts.map(copyOf)), allThere = () => all.every((c, i) => copies.get(parts[i]) === c && parts[i].part === c.of), anew = () => photographed(scene, { at, tall, frame, turn, width, height }), now = surfaces(scene), V = B().Vector3, m = B().Matrix.FromArray(skin, 0), { scene: stage } = viewport;
  await Promise.all(all.flatMap((c, i) => (parts[i].holds ? [c.part, c.hair?.roots].filter(Boolean).map((p) => gripOf(p, parts[i].holds)) : []))); await slidByCard(all.flatMap((c, i) => { const slid = slidOf(parts[i], now[parts[i].of]); return [c.part, c.hair?.roots].filter(Boolean).map((part) => ({ scene: now[parts[i].of], part, own: shareOf(parts[i]), slid })); })); if (!allThere()) return anew(); for (const c of all) if (c.hair) regrown(c.hair);
  // (in light of its own: the view's is worked out for the body as it stands there)
  dark ??= await fieldLight(); const skins = all.flatMap((c, i) => (parts[i].of === 'skin' && FACED.test(parts[i].name) ? [c.part] : [])), mid = middle(scene, MIDDLES.head), nose = middle(scene, MIDDLES.face), near = tall < 0.8; await dark?.fill([near && nose && { scene: now.skin, skins, region: [...nose.slice(0, 3), 0.11] }, near && mid && { scene: now.skin, skins, region: [...mid.slice(0, 3), 0.28] }, { scene: now.skin, skins: null, region: about(scene) }]); if (!allThere()) return anew(); const seen = all.flatMap((c) => [...c.meshes, ...(c.hair ? [c.hair.mesh] : [])]); seen.forEach((q) => q.freezeWorldMatrix(m));
  const light = dark ?? field; for (const [of, m] of looks) m.tell(of === sight ? { complexion: kept, field: light, taken: null, eyes: rested, look: null, lids: lidsHere(), exact: false } : of === comb ? { complexion: kept, field: light } : { ...fleshed, field: light, exact: false, handed: false });
  lens ??= Object.assign(new (B().FreeCamera)('aya picture', V.Zero(), stage, false), { layerMask: APART, minZ: 0.01, maxZ: 6, mode: 1 }); const ahead = [0, 1, 2].map((e) => frame.forward[e] * Math.cos(turn) + frame.right[e] * Math.sin(turn)), stood = V.TransformCoordinates(V.FromArray(at), m);
  Object.assign(lens, { orthoTop: tall / 2, orthoBottom: -tall / 2, orthoRight: (tall * width) / height / 2, orthoLeft: -(tall * width) / height / 2, upVector: V.TransformNormal(V.FromArray(frame.up), m).normalize() }); lens.position.copyFrom(stood.add(V.TransformNormal(V.FromArray(ahead), m).normalize().scale(2.5))); lens.setTarget(stood);
  const target = Object.assign(new (B().RenderTargetTexture)('aya picture', { width, height }, stage, false, true), { activeCamera: lens, renderList: seen, clearColor: new (B().Color4)(0, 0, 0, 0), refreshRate: 0 }); target.samples = 4;
  try {
    for (let tries = 0; ; tries++) { const before = leftOut(); while (!target.isReadyForRendering() && tries++ < 400) await new Promise((r) => requestAnimationFrame(r)); if (!allThere()) return anew(); target.render(); if (leftOut() === before || tries > 400) break; await new Promise((r) => requestAnimationFrame(r)); }
    const px = await target.readPixels(), data = new Uint8ClampedArray(4 * width * height); for (let y = 0; y < height; y++) data.set(px.subarray(4 * width * (height - 1 - y), 4 * width * (height - y)), 4 * width * y); return { data, width, height };
  } finally { target.dispose(); }
}
/** whether a body's parts are still being made: a picture waits for them all, or a face would be missing from it */
export const coming = () => building || makings > 0 || (!tiles.length && !!wanted);
/** a body's `scene` as a slider would have it, in small, as its skin truly looks: { data, width, height }, eight bits a channel, or null while its fine parts are not up */
export const pictureOff = (scene, view) => (taking = taking.catch(() => {}).then(() => photographed(scene, view)));
/** the body as it is shown now, as a fit has it */
export const shownNow = () => shownAs;
