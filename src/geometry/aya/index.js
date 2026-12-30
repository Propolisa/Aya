// SPDX-License-Identifier: CC0-1.0
// Aya: a humanoid body as an SDF Editor scene of round cones, each named for the bone or muscle it is, at three levels of
// detail. Fitted to any humanoid's rig and skin, realistic or stylised, or made of its own proportions; then an artist's
// to turn by its controls or to move shape by shape. A lower level is fitted to the full one's own surface, so what was
// tuned there comes along. Free for anything (LICENSE); a character fitted is that character's, and never comes back here.
import { compile, distanceOf } from '@propolisa/sdf';
import { refined } from '../collider-refine.js';
import { add, cross, dot, len, norm, quantile, scale, sub } from './vec.js';
import { measured, ownRig } from './measure.js';
import { DETAILS, featuresOf, footSkin, massesOf } from './anatomy.js';
import { SHOE, SOLE } from './proportions.js';
import { CONTROLS, drawnFace, expressedScene, LIMITS, mouthed, ownShare, PRESETS, tuned, turnedHead } from './controls.js';
import { faceIn, mirrorOf } from './features.js';
import { cone, headAt, headNodes, headOf, paired } from './head.js';
import { necked } from './neck.js';
import { bareness, bodyOf, legsApart, lineOf, rodsOf, round, settled, shapesOf, thighsApart } from './settle.js';

export { FEET, soledBy } from './controls.js';
export { bareness, bodyOf, CONTROLS, DETAILS, drawnFace, expressedScene, LIMITS, lineOf, rodsOf, mouthed, ownShare, PRESETS, PRESETS as AYA_PRESETS, shapesOf, tuned };
export { portrait } from './portrait.js';
const COLOUR = { r: 0.45, g: 0.65, b: 0.95, a: 1 };
const rounds = (v) => (Array.isArray(v) ? v.map(round) : round(v)), boxed = ({ name, shape, args, placed }) => ({ op: shape, name, args: Object.fromEntries(Object.entries(args).map(([k, v]) => [k, rounds(v)])), material: {}, modifiers: [{ op: 'opTransform', args: { transform: placed.map((v, i) => (i > 11 ? round(v) : +v.toFixed(7))) } }] });
const nodeOf = ({ bone, a, b, r1, r2, ...s }, id) => ({ ...(s.placed ? boxed(s) : cone({ ...s, a: a.map(round), b: b.map(round), r1: round(r1), r2: round(r2) })), id, material: COLOUR });
const group = (name, k, children) => ({ op: 'opSmoothUnion', name, args: { k: round(k) }, material: {}, modifiers: [], children });
// (a region's shapes, those `firm` with each other melted together only so far first, so a flat they share stays flat)
const joined = (name, shapes, k, node) => { const firm = shapes.filter((s) => s.firm); return [...(firm.length ? [group(`${name} Base`, firm[0].firm, firm.map(node))] : []), ...paired(shapes.filter((s) => !s.firm), k, node)]; };
/** a region of shapes (anatomy.js) as a scene's group, its shapes numbered by `ids` in order, then its groups */
export function regionOf({ name, k, shapes }, tall, ids) {
  const left = [...ids], node = (s) => nodeOf(s, left.shift()), made = group(name, k * tall, joined(name, shapes, round(k * tall), node)); for (const c of made.children) if (c.children) c.id = left.shift(); return made;
}

// ---- the scene, as the SDF Editor has it: a group a region, an id for every node, each shape's bone by its id
function sceneOf(m, { regions = [], features = [], head = null, detail = 'full' }) {
  let next = 0; const bones = {}, node = (s) => { bones[++next] = m.name(s.bone); return nodeOf(s, next); };
  const named = (n) => { n.id = ++next; (n.children ?? []).forEach((c) => c.children && named(c)); return n; }, t = m.tall, region = (name, k, shapes) => (shapes.length ? [group(name, k, joined(name, shapes, round(k), node))] : []), [soft, crisp] = [true, false].map((is) => features.filter((s) => s.soft === is));
  const children = regions.flatMap(({ name, k, shapes }) => (name === 'Torso' ? [...region(name, k, [...shapes, ...soft]), ...region('Torso Features', 0.013 * t, crisp)] : region(name, k, shapes)));
  return { scene: named(group('Aya', 0.012 * t, [...(head ? [headNodes(headAt(head.shapes, detail), head.size, node, { ahead: m.face.forward, up: m.face.up, right: m.face.right }, [head.neck], head.traits?.soft)] : []), ...legsApart(children, round(0.012 * t))])), bones, hinges: (head?.hinges ?? []).map(({ part, at, axis }) => ({ part, at: at.map(round), axis: axis.map(round) })) };
}

// ---- a skin's points: by the bone each follows most, and spread evenly with their normals
const boneAt = ({ joints: J, weights: W }, v) => { let c = 0; for (let k = 1; k < 4; k++) if (W[4 * v + k] > W[4 * v + c]) c = k; return W[4 * v + c] < 0.5 ? null : J[4 * v + c]; };
function evenly(meshes, each, on = () => true) {
  const out = []; let owed = 0, n = 0;
  for (const mesh of meshes) { const { positions: P, normals: N, indices: I } = mesh; for (let t = 0; t < I.length; t += 3) {
    const c = [I[t], I[t + 1], I[t + 2]]; if (!on(mesh, c)) continue; const of = (A) => c.map((v) => [A[3 * v], A[3 * v + 1], A[3 * v + 2]]), [a, b, d] = of(P), face = cross(sub(b, a), sub(d, a)), facing = N ? of(N) : null;
    for (owed += len(face) / 2 / each; owed >= 1; owed--) { n++; let u = (n * 0.7548776662) % 1, v = (n * 0.569840291) % 1; if (u + v > 1) [u, v] = [1 - u, 1 - v]; const mixed = ([x, y, z]) => add(scale(x, 1 - u - v), add(scale(y, u), scale(z, v))); out.push([...mixed([a, b, d]), ...norm(facing ? mixed(facing) : face)]); }
  } }
  return out;
}
function byBone(meshes, on = () => true) {
  const out = new Map(), put = (j, p) => (out.get(j) ?? out.set(j, []).get(j)).push(p);
  for (const mesh of meshes) for (let v = 0; v < mesh.positions.length / 3; v++) { if (mesh.left && !mesh.left.has(v)) continue; const j = boneAt(mesh, v); const p = [mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]]; if (j != null && on(p)) put(j, p); }
  return out;
}
// the front of an eye's middle, from its eyes' own mesh; or, from its lashes', no more than how high and far out it is
function eyeIn(meshes, m) {
  for (const [about, flat] of [[/eye(?!.*(lash|brow|lid))/i, false], [/lash/i, true]]) for (const { name, positions: P } of meshes) {
    if (!about.test(name ?? '')) continue; const ps = []; for (let v = 0; v < P.length; v += 3) { const p = [P[v], P[v + 1], P[v + 2]], d = sub(p, m.place(m.head)); if (m.face.right.reduce((s, x, e) => s + x * d[e], 0) > 0) ps.push(p); }
    if (ps.length < 8) continue; const [lo, hi] = [Math.min, Math.max].map((f) => [0, 1, 2].map((e) => ps.reduce((s, p) => f(s, p[e]), ps[0][e]))), at = [0, 1].map((e) => (lo[e] + hi[e]) / 2); return [...at, hi[2], ...(flat ? ['flat'] : [])];
  }
  return null;
}
// what hangs behind a neck and is no back, as a hood does: above its blades a back comes in to its nape, and what stands
// behind that line is worn; or null where nothing much does. A hood may hang over the blades too, which stand out hardly further than the back right under them
const BLADES = [0.72, 0.84], BELOW = 0.6, SWELLS = 0.003, SLACK = 0.012, HOODED = 0.04;
function hoodOf(m, alone, points) {
  const root = m.place(m.neck), hips = m.place(m.hips), up = sub(root, hips), l = dot(up, up), high = (p) => dot(sub(p, hips), up) / l, back = (p) => dot(sub(p, add(hips, scale(up, Math.min(1, high(p))))), scale(m.forward, -1)), most = (ps) => ps.map(back).sort((a, b) => a - b)[Math.floor(0.95 * ps.length)];
  const blades = points.filter((p) => high(p) > BLADES[0] && high(p) < BLADES[1]), nape = alone.around(m.neck, m.head).filter((p) => high(p) < 1.3); if (blades.length < 30 || nape.length < 30) return null; const under = points.filter((p) => high(p) > BELOW && high(p) < BLADES[0]), from = Math.min(most(blades), under.length < 30 ? Infinity : most(under) + SWELLS * m.tall), to = most(nape);
  const worn = (p) => { const k = high(p); return k > BLADES[0] && back(p) > from + (to - from) * Math.max(0, Math.min(1, (k - BLADES[1]) / (1 - BLADES[1]))) + SLACK * m.tall; }, above = points.filter((p) => high(p) > BLADES[0] && high(p) < 1.2); return above.filter(worn).length > HOODED * above.length ? worn : null;
}
// (what stands over skin that is seen is not the body's: a collar about a neck, or hair of one mesh with it. `body` without its triangles that lie within OVER of the
// skin `face` tells of in the mesh `own`, met at `points` of it)
const OVER = 0.045;
function uncovered(body, own, face, points) {
  const grid = new Map(), key = (x, y, z) => `${x} ${y} ${z}`, cell = (p) => [0, 1, 2].map((e) => Math.floor(p[e] / OVER)); for (const p of points) { const k = key(...cell(p)); (grid.get(k) ?? grid.set(k, []).get(k)).push(p); }
  const near = (p) => { const [x, y, z] = cell(p); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const q of grid.get(key(x + a, y + b, z + c)) ?? []) if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < OVER) return true; return false; };
  return body.map((m) => { const P = m.positions, over = Array.from({ length: P.length / 3 }, (_, v) => !(m === own && face.has(v)) && near([P[3 * v], P[3 * v + 1], P[3 * v + 2]])), indices = []; for (let t = 0; t < m.indices.length; t += 3) { const v = [m.indices[t], m.indices[t + 1], m.indices[t + 2]]; if (!v.every((k) => over[k])) indices.push(...v); } return indices.length === m.indices.length ? m : { ...m, indices, left: new Set(indices) }; });
}// (whether a shoe hides its feet: its own skin, the face's mesh, ends over the ground others stand on, or what is there is longer than a foot)
function shodIn(m, own) {
  const there = ['Left', 'Right'].map((side) => footSkin(m, side)).find((ps) => ps.length); if (!there) return false; const low = (ps) => quantile(ps.map((p) => dot(p, m.up)), 0.02), toe = sub(m.place(m.bone('LeftToe')), m.place(m.bone('LeftAnkle'))), flat = norm(sub(toe, scale(m.up, dot(toe, m.up)))), along = there.map((p) => dot(p, flat));
  const skin = own ? Array.from({ length: own.positions.length / 3 }, (_, v) => [...own.positions.slice(3 * v, 3 * v + 3)]) : there; return skin.reduce((l, p) => Math.min(l, dot(p, m.up)), Infinity) - low(there) > 0.012 * m.tall || quantile(along, 0.99) - quantile(along, 0.01) > SHOE * m.tall;
}

/** a character's body measured (measure.js), its head's skin evenly spread too, so a coarse one is seen whole */
export function measuredBody(meshes, skeleton, role, { known = null, kept = null, exact = false } = {}) {
  const rig = rigOf(skeleton, role), body = meshes.filter(isBodyMesh), m = measured(rig, byBone(body)), joint = m.place(m.head), F = [m.face.right, m.face.up, m.face.forward], from = (o) => meshes.map(({ name, positions: P, indices }) => ({ name, indices, points: Array.from({ length: P.length / 3 }, (_, v) => F.map((f) => f.reduce((s, x, e) => s + x * (P[3 * v + e] - o[e]), 0))) })), aside = faceIn(from(joint))?.middle ?? 0; let headAt = joint.map((v, e) => v + aside * F[0][e]), local = from(headAt), face = faceIn(local);
  // (its head faces the way its own mesh is even about, not quite as its bone does)
  if (face) { const { turn, aside: over } = mirrorOf(evenly([{ positions: local[face.mesh].points.flat(), indices: meshes[face.mesh].indices }], 3e-6, (_, c) => c.every((v) => face.vertices.has(v))).map((p) => p.slice(0, 3))), c = Math.cos(turn), s = Math.sin(turn), [right, , ahead] = F; headAt = headAt.map((v, e) => v + over * right[e]); F[0] = right.map((v, e) => c * v + s * ahead[e]); F[2] = ahead.map((v, e) => c * v - s * right[e]); local = from(headAt); face = faceIn(local); }
  // (a head whose face is found is that and no other: what else is about it is gear)
  const on = face ? (mesh, v) => mesh === meshes[face.mesh] && face.vertices.has(v) : () => true, headFaces = evenly(face ? [meshes[face.mesh]] : body, (0.0012 * m.tall) ** 2, (mesh, c) => c.every((v) => boneAt(mesh, v) === m.head && on(mesh, v))), own = face ? [...face.vertices].filter((v) => boneAt(meshes[face.mesh], v) === m.head).map((v) => meshes[face.mesh].positions.slice(3 * v, 3 * v + 3)).map((p) => [...p]) : m.skin(m.head);
  // (its neck too, where that skin goes on down it: no collar or hood)
  const below = face && evenly([meshes[face.mesh]], 3.2e-5 * m.tall ** 2, (_, c) => c.every((v) => face.vertices.has(v))), alone = below && measured(rig, new Map([[m.head, below.map((p) => p.slice(0, 3))]])), necked = alone?.around(m.neck, m.head).length > NECKED;
  const bared = necked ? uncovered(body, meshes[face.mesh], face.vertices, below) : body, worn = necked && hoodOf(m, alone, [...byBone(bared).values()].flat()), trunk = necked ? measured(rig, byBone(bared, worn ? (p) => !worn(p) : undefined)) : m;
  return { rig, body: bared, worn, m: { ...trunk, shod: shodIn(m, face && meshes[face.mesh]), ...(necked && { bareNeck: alone, neckSkin: below }), face: { right: F[0], up: F[1], forward: F[2] }, headAt, known, kept, exact, facing: face && { meshes: local, face }, eye: eyeIn(meshes, m), headFaces, headSkin: [...own, ...headFaces.map((p) => p.slice(0, 3))] } };
}
/** whether a skinned mesh is the body or what it wears, rather than hair, brows, eyes or a mouth's insides, by its name */
export const isBodyMesh = ({ name }) => !/hair|lash|brow|beard|eye|teeth|tooth|tongue/i.test(name ?? '');
// a fitted body's own surface as such points
function surfaceOf({ scene, bones }, rig, each) {
  const f = distanceOf(compile(scene)), skin = [], byJoint = new Map(), h = 1e-4;
  for (const n of [...bodyOf(scene), ...shapesOf(scene).filter((n) => n.name === 'Neck')]) {
    const { a, b, r1, r2 } = lineOf(n), way = norm(sub(b, a)), l = len(sub(b, a)), x = norm(Math.abs(way[1]) < 0.9 ? cross(way, [0, 1, 0]) : cross(way, [1, 0, 0])), z = cross(x, way), j = rig.names.indexOf(bones[n.id]), count = Math.ceil((2 * Math.PI * ((r1 + r2) / 2) * (l + r1 + r2)) / each);
    for (let i = 0; i < count; i++) {
      const s = ((i + 0.5) / count) * (l + r1 + r2) - r1, turn = i * 2.39996323, k = Math.min(1, Math.max(0, s / (l || 1))), r = r1 + (r2 - r1) * k, past = s < 0 ? s / r1 : s > l ? (s - l) / r2 : 0, ring = r * Math.sqrt(Math.max(0, 1 - past * past));
      let p = add(add(a, scale(way, s)), add(scale(x, ring * Math.cos(turn)), scale(z, ring * Math.sin(turn)))); if (f(...p) < -0.35 * r) continue;
      let n = null; for (let step = 0; step < 3; step++) { const d = f(...p); n = norm([0, 1, 2].map((e) => { const q = [...p], o = [...p]; q[e] += h; o[e] -= h; return f(...q) - f(...o); })); p = sub(p, scale(n, d)); }
      skin.push([...p, ...n]); (byJoint.get(j) ?? byJoint.set(j, []).get(j)).push(p);
    }
  }
  return { skin, byJoint };
}

// ---- fitting: the masses measured, then moved and sized together within what each may give until they lie on the skin,
// a region at a time; the features then laid on them
const NECKED = 60, TOGETHER = [['Neck'], ['Torso'], ['Left Arm', 'Right Arm'], ['Left Leg', 'Right Leg'], ['Left Hand', 'Right Hand'], ['Left Foot', 'Right Foot']];
const MEET = [['Pelvis', 'Abdomen'], ['Abdomen', 'Ribs'], ['Ribs', 'Chest'], ['Upper Arm', 'Forearm'], ['Thigh', 'Shin']];
const shapeOf = (name, bone, a, b, r1, r2, give) => ({ name, bone, a, b, r1, r2, give });
// (what is being fitted asks for each round of its face's settling; made here, at once)
const through = (going) => { let r = going.next(); while (!r.done) r = going.next(r.value.step()); return r.value; };
function* fitted(m, detail, skin, { head: was = null, ...known } = {}) {
  const regions = massesOf(m, detail), told = m.watched, seen = (head) => ({ ...settled(sceneOf(m, { regions, head, detail })) }); if (told) m.watched = ({ head, ...at }) => told({ settings: seen(head), ...at });
  const head = was ?? (yield* headOf(m, shapeOf)), give = new Map(regions.flatMap((r) => r.shapes).map((s) => [s.name, s.give])); let made = sceneOf(m, { regions, head, detail: 'low' });
  if (skin.length) {
    const mirror = Math.abs(m.right[0]) > 0.999 ? m.place(m.hips)[0] : null, names = [...regions.map((r) => r.name), 'Neck'];
    for (const [turn, together] of TOGETHER.entries()) { const some = together.filter((n) => names.includes(n) && !(m.shod && /Foot$/.test(n))); if (some.length) made = refined(made, some[0] === 'Neck' && m.neckSkin ? m.neckSkin : some[0] === 'Torso' ? [...skin.map((p) => (m.theirs(p) ? limit(p) : p)), ...bareUnder(m)] : skin, { regions: some, give: (n) => (n.name === 'Neck' ? { move: 0.6, size: 0.4 } : give.get(n.name)), widens: ['Neck'], cover: 0.0012 * m.tall, far: 0.007 * m.tall, keep: 0.4, most: 1100, rounds: 12, mirror }); told?.({ settings: { ...made, hinges: head.hinges }, stage: `Fitting the ${together.at(-1).replace(/^Right /, '').toLowerCase()}`, step: turn + 1, of: TOGETHER.length }); }
    const placed = argsIn(made.scene); Object.assign(head.neck, placed.get('Neck')); for (const r of regions) for (const s of r.shapes) Object.assign(s, placed.get(s.name));
  }
  // (what is one mass in life meets as one: its two parts' ends brought together)
  const by = new Map(regions.flatMap((r) => r.shapes.map((s) => [s.name, s]))), even = (x, y) => (Array.isArray(x) ? scale(add(x, y), 0.5) : (x + y) / 2);
  for (const side of ['Left', 'Right']) for (const [p, q] of MEET) { const [x, y] = [by.get(`${side} ${p}`), by.get(`${side} ${q}`)]; if (x && y) { x.b = y.a = even(x.b, y.a); x.r2 = y.r1 = even(x.r2, y.r1); } }
  const torso = regions.find((r) => r.name === 'Torso'), features = featuresOf(m, detail, distanceOf(compile(sceneOf(m, { regions: [torso] }).scene)), known), amounts = Object.fromEntries(features.map(({ kind, full }) => [kind, full]));
  const whole = settled(sceneOf(m, { regions, features, head, detail })); thighsApart(whole.scene, { at: m.place(m.hips), right: m.right }, m.tall);
  return necked({ ...whole, amounts, head, aya: { detail, controls: {}, sole: m.shod ? round(SOLE * m.tall) : 0, head: { place: rounded(head.place), traits: head.traits, frame: Object.fromEntries(Object.entries(head.frame).map(([k, v]) => [k, v.map(round)])) }, frame: { at: m.place(m.hips).map(round), right: m.right.map(round), up: m.up.map(round), forward: m.forward.map(round), joints: Object.fromEntries(['Head', 'LeftWrist', 'RightWrist', 'LeftAnkle', 'RightAnkle'].map((n) => [n, m.bone(n)]).filter(([, b]) => b != null).map(([n, b]) => [n, m.place(b).map(round)])) } } });
}
// (skin a feature of its own will reach: the masses may lie under it, not out past it)
const limit = (p) => Object.assign([...p], { bare: true, clear: 0 });
// (a neck's own skin down to where a garment covers it, which the chest and shoulders must meet however far out that garment stood)
const bareUnder = (m) => (m.neckSkin ?? []).filter((p) => p[1] < m.headAt[1] - 0.02 * m.tall).map((p) => Object.assign([...p], { bare: true }));
const argsIn = (scene) => new Map(shapesOf(scene).map((n) => [n.name, n.modifiers?.length ? { args: n.args, placed: n.modifiers[0].args.transform } : n.args])), rounded = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round(v)]));
// (a lower level fitted to the full one's surface, its features as much of one as there and its head the same one)
function* lowered(full, rig, detail) {
  if (detail === 'full') return full;
  const head = { ...turnedHead(full.head, full.aya, full.aya.controls), neck: { ...full.head.neck, ...argsIn(full.scene).get('Neck') } }, known = { head, ...full.amounts, Breast: Math.min(1, full.amounts.Breast + Math.max(0, full.aya.controls.bust ?? 0)) };
  const { skin, byJoint } = surfaceOf(full, rig, 6e-5 * full.tall ** 2), low = yield* fitted(measured(rig, byJoint), detail, skin, known); return low;
}
const rigOf = (skeleton, role) => ({ names: skeleton.names, parent: skeleton.parent, at: skeleton.at, role: (n) => { const b = role(n); return b >= 0 ? b : null; } });

/** a body fitted to a skinned character: meshes [{ name, positions, normals, joints, weights, indices }], skeleton
 * { names, parent, at }, role(name) its bone in Aya's names, `known` what is known of its face, in the meshes' space:
 * { eye: { at, r }, lids: { inner, outer, up, low }, mouth: { corner, middle } } of its right side, `kept` its head as fitted
 * before { place, traits }, `exact` whether its face settles on its own skin, `watched({ settings, stage, step, of, off, slope })` told each step; as { scene, bones, hinges, aya: { detail, controls } } */
export const fitBody = (...of) => through(fitting(...of));
/** the same, each round of its face's settling made by step(settling) (head.js settling), a promise */
export async function fitBodyWith(step, ...of) { const going = fitting(...of); let r = going.next(); while (!r.done) r = going.next(await step(r.value)); return r.value; }
function* fitting(meshes, skeleton, role, { detail = 'full', controls = {}, known = null, kept = null, exact = false, watched = null } = {}) {
  const { rig, body, worn, m } = measuredBody(meshes, skeleton, role, { known, kept, exact }); m.watched = watched; const skin = evenly(body, 3.2e-5 * m.tall ** 2), full = tuned(yield* fitted(m, 'full', worn ? skin.filter((p) => !worn(p)) : skin), controls);
  return withControls(yield* lowered({ ...full, tall: m.tall }, rig, detail), controls);
}
/** a body of its own proportions, `height` m tall */
export const ownBody = (of) => through(owning(of));
function* owning({ height = 1.7, detail = 'full', controls = {} } = {}) {
  const rig = ownRig(height), m = measured(rig), full = tuned(yield* fitted(m, 'full', []), controls); return withControls(yield* lowered({ ...full, tall: m.tall }, rig, detail), controls);
}
// (a lower level's surface has the controls in it already: they are kept beside it as what further turns start from)
const withControls = ({ tall, amounts, head, ...settings }, controls) => ({ ...settings, aya: { ...settings.aya, controls: { ...controls } } });
