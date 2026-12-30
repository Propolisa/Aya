// The simulated entries of a Body's geometry stack (Cloth, Braid) over its model as plain arrays, wherever it runs: Babylon
// (kinds.js) and the exported engines alike. A mesh is { name, positions, normals, indices (its own triangles), joints,
// weights, uvs, mirrored (its skin turns it inside out in the world), key (what its asset is kept by) }; the engine reads
// them from its model and draws the parts this gives.
import { bodyColliders } from './asset.js';
import { authoredPart, conesPart, bodyCollider } from '../collider.js';
import { weightsOf, mapIssue } from './map.js';
import { ClothSettings, BraidSettings, buildCloth, buildBraid, braidMeshOf, bodyIn, startState, stepState, joinState, solveBodies, drawnState, drawnPositions, braidDrawn } from './simulation.js';
import { drawCloth, drawShare, drawPool } from './solver.js';
import { ringsNow, standOff } from './solid.js';
import { wornAsset } from '../../wearables/worn-asset.js';
import { rigidState, stepRigid, settleRigid, rigidPart } from '../../wearables/rigid.js';

export const meshList = (meshes) => meshes.map((m) => ({ name: m.name, vertices: m.positions.length / 3 }));

// the body's collider (collider.js bodyCollider): the capsules fitted from every skinned mesh, leaving out what the
// stack's Cloth entries paint and what its worn entries hide; under: each worn entry's { hidden (vertices by mesh
// name), under (the body's capsules under it, in place of the body's own at the joints it has), colliders (its own, as
// rigid gear has, added) }. The body's capsules are blended where they meet as skin is; each worn entry's own colliders
// join as a hard union. A Collider entry's scene takes the place of the body's capsules; mirror reads it as an engine
// reading glTF as it is does.
const SKIN_BLEND = 0.03;
export function stackColliders(meshes, edits, under = [], mirror = false) {
  const authored = edits.find((e) => e.kind === 'collider' && e.enabled !== false);
  const gear = under.flatMap((u) => (u.colliders?.joints.length ? [conesPart(u.colliders)] : []));
  const last = new Set(under.flatMap((u) => Array.from(u.sleeves?.passed ?? [])));
  if (authored) return bodyCollider([authoredPart(authored.settings, jointsByName(meshes), mirror), ...gear], last);
  const body = bodyColliders(meshes.map((mesh) => {
    const vertices = mesh.positions.length / 3, skip = new Uint8Array(vertices);
    for (const e of edits) if (e.kind === 'cloth' && e.settings?.map?.mesh === mesh.name && e.settings.map.vertices === vertices) weightsOf(e.settings.map).forEach((w, v) => { if (w > 0) skip[v] = 1; });
    for (const u of under) u.hidden[mesh.name]?.forEach((h, v) => { if (h) skip[v] = 1; });
    return { positions: mesh.positions, joints: mesh.joints, weights: mesh.weights, skip };
  }));
  // (a part of the body itself among them is what lies under the rest, so nothing is guessed there)
  const parts = under.some((u) => u.body) ? under.filter((u) => u.body) : under;
  const theirs = new Set(parts.flatMap((u) => Array.from(u.under.joints))), kept = Array.from(body.joints, (j, k) => k).filter((k) => !theirs.has(body.joints[k]));
  const own = { joints: kept.map((k) => body.joints[k]), ends: kept.flatMap((k) => Array.from(body.ends.subarray(6 * k, 6 * k + 6))), radii: kept.flatMap((k) => [body.radii[2 * k], body.radii[2 * k + 1]]) };
  const skin = [own, ...parts.map((u) => u.under)], flat = (f) => skin.flatMap((c) => Array.from(f(c)));
  const joints = flat((c) => c.joints);
  return bodyCollider([conesPart({ joints, ends: flat((c) => c.ends), radii: flat((c) => c.radii), blend: joints.map(() => SKIN_BLEND) }), ...gear], last);
}

// a joint's index by its bone's name, from the first mesh naming its skin's bones
const jointsByName = (meshes) => {
  const names = meshes.find((m) => m.bones?.length)?.bones ?? [];
  return (name) => (name == null ? null : names.indexOf(name));
};

// a cloth's mesh and asset, built once per mesh and map; null when its map applies to none of the meshes
const assets = new WeakMap();
export function clothOf(meshes, settings) {
  const { map } = settings, mesh = meshes.find((m) => m.name === map.mesh);
  if (!mesh || mapIssue(map, meshList(meshes))) return null;
  const key = mesh.key ?? mesh, byMap = assets.get(key) ?? assets.set(key, new Map()).get(key);
  if (!byMap.has(map.weights)) byMap.set(map.weights, buildCloth(mesh, settings));
  return { mesh, asset: byMap.get(map.weights) };
}

// a mesh's own triangles with the painted regions of its cloths (their assets) left out: their parts draw them
export function regionsLeft(own, assets) {
  const out = new Set(assets.flatMap((a) => Array.from(a.drawing.triangles))), kept = [];
  for (let t = 0; t < own.length / 3; t++) if (!out.has(t)) kept.push(own[3 * t], own[3 * t + 1], own[3 * t + 2]);
  return kept;
}

// the region as a part of its own: { vertices, indices, uvs }, a vertex each of its mesh's it draws, its triangles turned
// to face as the mesh's do where its skin mirrors it
export function regionPart(mesh, asset) {
  const d = asset.drawing, own = mesh.indices, at = new Map(), indices = [], rest = Float32Array.from({ length: 3 * d.vertices.length }, (_, k) => asset.rest[3 * d.vertexParticle[d.vertices[Math.floor(k / 3)]] + (k % 3)]);
  if (d.solid) return { vertices: d.vertices.length, indices: mesh.mirrored ? d.solid.triangles.map((_, k, all) => all[k % 3 ? k - (k % 3) + 3 - (k % 3) : k]) : d.solid.triangles, uvs: d.solid.uvs, rest, faces: d.solid.faces };
  d.vertices.forEach((v, k) => at.set(v, k));
  for (const t of d.triangles) { const [a, b, c] = [0, 1, 2].map((k) => at.get(own[3 * t + k])); indices.push(...(mesh.mirrored ? [a, c, b] : [a, b, c])); }
  const uv = mesh.uvs, uvs = uv ? Array.from(d.vertices, (v) => [uv[2 * v], uv[2 * v + 1]]).flat() : null;
  return { vertices: d.vertices.length, indices, uvs, rest };
}

// the region as the store's draw prep draws it: its particle and pin a vertex, its triangles in the asset's winding
// (a mirrored mesh's normals turned by its sign)
export function regionDrawing(mesh, asset) {
  const d = asset.drawing, own = mesh.indices, at = new Map(), triangles = [], vertices = Array.from(d.vertices, (v) => d.vertexParticle[v]), pins = vertices.map((i) => asset.pin[i]), sign = mesh.mirrored ? -1 : 1;
  if (d.solid) return { ...d.solid, vertices, pins, sign };
  d.vertices.forEach((v, k) => at.set(v, k));
  for (const t of d.triangles) for (let k = 0; k < 3; k++) triangles.push(at.get(own[3 * t + k]));
  return { vertices, pins, triangles, sign };
}

// a state in a Body (bodyIn), its group bit by its place in the stack, carried on from what the entry was
export const entryState = (body, edits, name, asset, was, own) => Object.assign(startState(asset, body, 2 << edits.findIndex((e) => e.name === name) % 30, was), own,
  { positions: new Float32Array(3 * own.vertices), normalsDrawn: new Float32Array(3 * own.vertices) });

// the solved particles as the part's vertices, its normals outward in the world: the skin's own where pinned, so the seam
// with the model shades as one surface
export function drawRegion(s, alpha = 1) {
  const d = s.asset.drawing, particles = (s.particles ??= Int32Array.from(d.vertices, (v) => d.vertexParticle[v]));
  drawnPositions(s, !d.solid, alpha);
  const rings = d.solid && ringsNow(d.solid, particles, s.drawn), sign = s.mirrored ? -1 : 1, skin = s.cloth.normals, pin = s.asset.pin, n = s.normalsDrawn;
  for (let k = 0; k < d.vertices.length; k++) {
    const i = particles[k], p = 3 * i, w = pin[i] * s.share, o = 3 * k, own = rings ? rings.normals : s.normals, q = rings ? o : p;
    for (let e = 0; e < 3; e++) { s.positions[o + e] = s.drawn[p + e]; n[o + e] = skin[p + e] * (1 - w) + sign * own[q + e] * w; }
    const l = Math.sqrt(n[o] * n[o] + n[o + 1] * n[o + 1] + n[o + 2] * n[o + 2]) || 1;
    n[o] /= l; n[o + 1] /= l; n[o + 2] /= l;
  }
  if (rings) standOff(d.solid, rings.edges, s.thick, sign, s.positions, n);
}

// ---- a cloth drawn where its pool steps, by the store's draw prep: each vertex relative to its Body's origin
export function drawnInStore(s) {
  const pool = s.cloth.body.pool;
  return !!pool.device && !pool.switching && !!pool.points.gpu?.draw && s.cloth.id >= 0 && !s.cloth.following && !s.resting;
}
// its place among the drawn parts and vertices, its Body's origin, and its bounds about that origin: its skin's grown by `grow`
export function storedDraw(s, grow) {
  const w = s.cloth.body.pool.points, origin = w.originOf(s.cloth.body.owner), a = s.cloth.anchors, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < a.length; i += 3) for (let e = 0; e < 3; e++) { lo[e] = Math.min(lo[e], a[i + e]); hi[e] = Math.max(hi[e], a[i + e]); }
  return { part: w.drawing.ids.indexOf(s.cloth.id), base: w.drawBase(s.cloth.id), origin, lo: lo.map((v, e) => v - origin[e] - grow), hi: hi.map((v, e) => v - origin[e] + grow) };
}
// (in an engine: its pool drawn once a step, after the step, the share each part eased to by then, into the buffer its
// host gave the pool (pool.into, as babylon.js intoOf makes it) or the store's own)
function drawPart(a) {
  const s = a.state;
  s.stored = drawnInStore(s) ? storedDraw(s, a.settings.distance) : null;
  if (!s.stored) return drawRegion(s);
  const pool = s.cloth.body.pool;
  drawShare(s.cloth, s.share, s.thick);
  drawPool(pool, pool.steps, pool.into ? pool.into.raw : null);
}

// ---- braids: the joint that most moves the model's vertex nearest a point (bind space), that mesh and the vertex
export function rootJoint(meshes, root) {
  let best = null;
  for (const mesh of meshes) {
    const { positions, joints, weights } = mesh;
    for (let v = 0; v < positions.length / 3; v++) {
      const d = Math.hypot(positions[3 * v] - root[0], positions[3 * v + 1] - root[1], positions[3 * v + 2] - root[2]);
      if (best && d >= best.d) continue;
      let k = 0; for (let c = 1; c < 4; c++) if (weights[4 * v + c] > weights[4 * v + k]) k = c;
      best = { d, mesh, vertex: v, joint: joints[4 * v + k] };
    }
  }
  return best;
}
// a braid's part: its tubes, every vertex at the UV where it grows from when it has no colour of its own
export function braidPart(s, root) {
  const { asset } = buildBraid(s, root.joint), mesh = braidMeshOf(asset), uv = !s.colour && root.mesh.uvs;
  const uvs = uv ? Float32Array.from({ length: 2 * mesh.vertices }, (_, i) => uv[2 * root.vertex + (i % 2)]) : mesh.uvs;
  return { asset, vertices: mesh.vertices, indices: Array.from(mesh.indices), uvs, coloured: !uv };
}
export function drawBraid(s, settings, alpha = 1) {
  const o = 16 * s.joint;
  braidDrawn(s, settings, [s.skin[o], s.skin[o + 1], s.skin[o + 2]], s.positions, s.normalsDrawn, alpha);
}

// ---- the stack applied over a model outside the page: each enabled entry it simulates with its state and part
// ({ mesh: the mesh it is drawn as, left: that mesh's triangles without it, or null, vertices, indices, uvs, colour, and
// a Wearable's baked look as albedo and normal PNG files, or null }), for body.js stepBody; fabrics by id, as the package
// carries them, and each Wearable fitted (wearables/shipped.js) by its place in the stack. Its kinds draw into
// state.positions and normalsDrawn.
const SIMULATED = {
  cloth: { settings: ClothSettings, step: stepState, solve: solveBodies, settle: drawnState, draw: drawPart },
  braid: { settings: BraidSettings, step: stepState, solve: solveBodies, settle: drawnState, draw: (a) => drawBraid(a.state, a.settings) },
  wear: { settings: ClothSettings, step: stepState, solve: solveBodies, settle: drawnState, draw: drawPart },
  // (a rigid Wearable: skinned as bound, nothing to solve or draw past its step)
  rigid: { settings: ClothSettings, step: stepRigid, solve: () => {}, settle: settleRigid, draw: () => {} },
};
export function appliedStack(meshes, edits, fabrics, pool, worn = {}) {
  const stack = stackBuild(meshes, edits, fabrics, pool, worn);
  while (stack.next());
  return { applied: stack.applied };
}

// the same made an entry at a time, as a game spreads it over frames: next() makes one more entry's asset and part, and
// once none is left (false) puts them in the pool together, so a Body half made never holds its pool's step back;
// join() then puts their instances in the pool ahead of their first frame (joinState); left(mesh) gives a mesh's own
// triangles without what its entries draw or hide, or null where it is kept whole
export function stackBuild(meshes, edits, fabrics, pool, worn = {}, mirror = false) {
  const live = edits.filter((e) => e.enabled !== false && SIMULATED[e.kind]), made = [], applied = [], lefts = new Map();
  let k = 0;
  const next = () => {
    if (k < live.length) { const e = live[k++], place = edits.indexOf(e); made.push(madeOf(meshes, e, worn[place])); }
    if (k < live.length) return true;
    if (k++ === live.length && live.length) appliedOf(meshes, edits, fabrics, pool, made.filter(Boolean), applied, lefts, mirror);
    return false;
  };
  const join = () => {
    const layers = new Map();
    for (const a of applied) if (!a.state.rigid) { joinState(a.state, a.settings, layers); layers.set(a.name, a.state); }
  };
  return { applied, next, join, left: (mesh) => lefts.get(mesh) ?? null };
}

// an entry's asset and part, or null where it has nothing to simulate: a Wearable's as fitted, drawn as the mesh it hides
// most of, its settings its Wearable's Cloth values
function madeOf(meshes, e, fitted) {
  const kind = SIMULATED[e.kind], settings = kind.settings.parse({ ...e.settings, ...fitted?.cloth });
  if (e.kind === 'wear') {
    if (!fitted) return null;
    const covered = meshes.reduce((a, b) => (hiddenIn(fitted, b) > hiddenIn(fitted, a) ? b : a)), look = { colour: '', albedo: fitted.albedo ?? null, normal: fitted.normal ?? null };
    if (fitted.rigid) {
      const like = meshes.find((m) => m.name === fitted.like) ?? covered;
      return { e, kind: SIMULATED.rigid, settings, covered: like, rigid: fitted, hides: fitted, part: { mesh: like.name, ...rigidPart(fitted.mesh, like.mirrored), ...look } };
    }
    const mesh = (fitted.drawn ??= { ...fitted.mesh, mirrored: covered.mirrored }), asset = wornAsset(mesh, fitted.sleeves);
    return { e, kind, settings, asset, mesh, covered, hides: fitted, part: { mesh: covered.name, ...regionPart(mesh, asset), colour: '', albedo: fitted.albedo ?? null, normal: fitted.normal ?? null } };
  }
  if (e.kind === 'cloth') {
    const found = clothOf(meshes, settings); if (!found?.asset.count) return null;
    const { mesh, asset } = found;
    return { e, kind, settings, asset, mesh, part: { mesh: mesh.name, ...regionPart(mesh, asset), colour: '' } };
  }
  const root = rootJoint(meshes, settings.root); if (!root) return null;
  const { asset, coloured, ...drawn } = braidPart(settings, root);
  return { e, kind, settings, asset, root, part: { mesh: root.mesh.name, ...drawn, colour: coloured ? settings.colour || '#2a1c15' : '' } };
}

const hiddenIn = (fitted, mesh) => fitted.hidden[mesh.name]?.reduce((n, h) => n + h, 0) ?? 0;
// the made entries' states in one Body of the pool, each mesh cut where its cloths are and its Wearables hide it
function appliedOf(meshes, edits, fabrics, pool, made, applied, lefts, mirror) {
  const worn = made.filter((m) => m.hides), body = bodyIn(pool, stackColliders(meshes, edits, worn.map((m) => m.hides), mirror)), cut = new Map();
  for (const { e, kind, settings, asset, mesh, covered, root, rigid, part } of made) {
    let state;
    if (rigid) state = rigidState(rigid.mesh, e.settings?.wearable, rigid.items, { mesh: covered.name, mirrored: covered.mirrored, bodyPart: rigid.body ? rigid : null });
    else if (covered) {
      state = entryState(body, edits, e.name, asset, null, { mesh: covered.name, mirrored: covered.mirrored, vertices: part.vertices });
      drawCloth(state.cloth, { ...regionDrawing(mesh, asset), indices: part.indices, uvs: part.uvs });
    } else if (mesh) {
      cut.set(mesh.name, [...(cut.get(mesh.name) ?? []), asset]);
      state = entryState(body, edits, e.name, asset, null, { mesh: mesh.name, mirrored: mesh.mirrored, vertices: part.vertices });
      drawCloth(state.cloth, { ...regionDrawing(mesh, asset), indices: part.indices, uvs: part.uvs });
    } else {
      state = entryState(body, edits, e.name, asset, null, { mesh: root.mesh.name, joint: root.joint, vertices: part.vertices });
      state.reach = settings.width * 2;
    }
    if (settings.fabric) state.fabric = fabrics?.[settings.fabric] ?? null;
    applied.push({ name: e.name, kind, settings, on: true, part, state, faded: false });
  }
  for (const m of meshes) { const left = leftOf(m, cut.get(m.name), worn.map((w) => w.hides.hidden[m.name]).filter((h) => h?.length === m.positions.length / 3)); if (left) lefts.set(m.name, left); }
  for (const a of applied) a.part.left = lefts.get(a.part.mesh) ?? null;
}
// a mesh's own triangles without its cloths' regions and those its Wearables hide whole, or null where none leaves any out
function leftOf(mesh, cloths, hidden) {
  if (!cloths && !hidden.length) return null;
  const kept = cloths ? regionsLeft(mesh.indices, cloths) : Array.from(mesh.indices), out = [];
  for (let t = 0; t < kept.length; t += 3) if (!hidden.some((h) => h[kept[t]] && h[kept[t + 1]] && h[kept[t + 2]])) out.push(kept[t], kept[t + 1], kept[t + 2]);
  return out;
}
