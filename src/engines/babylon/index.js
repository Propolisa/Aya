// Babylon as the motion framework's engine: the World contract (contracts.js) answered by querying the live scene, a
// level laid in a scene as tagged meshes (a gym level, or the town), a game character bound to the motion skeleton
// and posed from Frames, and debug drawing. The framework's only Babylon-aware file: an adapter for another engine
// mirrors its exports.
import { least, WIDTH } from '../../motion/least.js';
import { worldPose } from '../../motion/runtimes/pipeline.js';
import { detectSkeleton, reportOf } from '../../motion/skeleton.js';
import { bindRetarget } from '../../motion/skeleton-retarget.js';
import { sceneOf, tilesOf } from '../../scenes/index.js';
import { markupTags } from '../../scenes/markup.js';
import { lookOf } from '../../scenes/look.js';
import { babylonBody } from './body.js';
import { babylonFace } from './face.js';
import { skinOf } from '../../geometry/cloth/babylon.js';
import { bindsOf, skinOfPose, bonesOf, flatPose, posePlaces } from '../../geometry/cloth/skin-pose.js';
import { drawProps, disposeProps } from '../../playground/props.js';
import { propFile } from '../../motion/game/package.js';

const B = () => globalThis.BABYLON;
// Babylon and its glTF loader, loaded once (an editor may open with the page, before any 3D Viewport has loaded them)
export async function useBabylon() { if (!globalThis.BABYLON) { const b = await import('babylonjs'); globalThis.BABYLON = b.default ?? b; } await import('babylonjs-loaders'); return globalThis.BABYLON; }
const v3 = (a) => new (B().Vector3)(a[0], a[1], a[2]);
// a scene keeps its points as 32-bit floats: heights and normals answered to the hundredth of a millimetre they hold, so
// a level's heights read as it was laid (a 1.2 m ledge 1.2, not 1.2000000477, which a rule's range would see past)
const held = (v) => Math.round(v * 1e5) / 1e5, heldAll = (a) => a.map(held), heldUp = ([x, y, z]) => [x, held(y), z];
// (HIGH: m a downward query starts from; HELD: m off the ground an item's bottom is taken as held, not resting; TIE: m
// apart a sweep's hits are one distance)
const HIGH = 1000, HELD = 0.05, TIE = 1e-5;

// a prop's shape (motion/shapes.js) as a mesh, its normals smoothed over the points its triangles share
export function shapeMesh(scene, { points, triangles }, name = 'prop') {
  const b = B(), m = new b.Mesh(name, scene), normals = [];
  b.VertexData.ComputeNormals(points, triangles, normals);
  Object.assign(new b.VertexData(), { positions: points, indices: triangles, normals }).applyToMesh(m);
  return m;
}

// a node's markup tags: glTF extras (metadata.gltf.extras.tags) or node metadata (metadata.tags), a list or a comma list
export function tagsOf(node) {
  const t = node.metadata?.tags ?? node.metadata?.gltf?.extras?.tags;
  return Array.isArray(t) ? t : typeof t === 'string' ? t.split(',').map((s) => s.trim()).filter(Boolean) : [];
}
const marked = (m) => tagsOf(m).length > 0;
// what the world collides with: a pickable mesh a level laid (its tags given, even none), or one marked solid
// (metadata.obstacle), while it is enabled
const laid = (m) => m.isPickable && !!(m.metadata?.tags ?? m.metadata?.gltf?.extras?.tags ?? m.metadata?.obstacle);
const solid = (m) => laid(m) && m.isEnabled();
const isGround = (m) => tagsOf(m).includes('ground');
const any = () => true;

// a mesh's box as its bounding info has it: centre, unit axes (its world matrix's rows) and half sizes along them
function boxOf(m) {
  const box = m.getBoundingInfo().boundingBox, w = m.getWorldMatrix().m, half = box.extendSize.asArray();
  const rows = [0, 1, 2].map((k) => [w[4 * k], w[4 * k + 1], w[4 * k + 2]]), lengths = rows.map((r) => Math.hypot(...r));
  // (a mirrored matrix, as under a glTF's root, has its x axis turned back, so the axes are a turn)
  if (m.getWorldMatrix().determinant() < 0) lengths[0] = -lengths[0];
  return { centre: box.centerWorld.asArray(), axes: rows.map((r, k) => r.map((v) => v / lengths[k])), half: half.map((h, k) => h * Math.abs(lengths[k])) };
}
// whether a mesh's box comes within `r` of the box from lo to hi
const within = (m, lo, hi, r) => { const { minimumWorld: a, maximumWorld: b } = m.getBoundingInfo().boundingBox; return a.x - r <= hi[0] && b.x + r >= lo[0] && a.y - r <= hi[1] && b.y + r >= lo[1] && a.z - r <= hi[2] && b.z + r >= lo[2]; };
// a box's turn as an item's: its yaw, and its pitch where its up is tipped (an arrow stuck at a slant), yawed toward the tip
function turnOf({ axes: [x, up] }) {
  const flat = Math.hypot(up[0], up[2]);
  return flat > 0.02 ? { yaw: Math.atan2(up[0], up[2]), pitch: Math.atan2(flat, up[1]) } : { yaw: Math.atan2(-x[2], x[0]), pitch: 0 };
}
// a box turned `yaw` about y, as an item's size and place give one
const yawBox = (at, yaw, size) => ({ centre: at, axes: [[Math.cos(yaw), 0, -Math.sin(yaw)], [0, 1, 0], [Math.sin(yaw), 0, Math.cos(yaw)]], half: size.map((s) => s / 2) });
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
// the signed distance (m) from a point to a box standing on the ground: solid from its top down, negative inside
function standingDistance({ centre, axes, half }, p) {
  const d = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]], u = Math.abs(dot(d, axes[0])) - half[0], v = dot(d, axes[1]) - half[1], w = Math.abs(dot(d, axes[2])) - half[2];
  return Math.hypot(Math.max(u, 0), Math.max(v, 0), Math.max(w, 0)) + Math.min(Math.max(u, v, w), 0);
}
// the way out of a box standing on the ground at `p`: through its nearest side or its top from inside, else from its
// nearest point
function standingNormal({ centre, axes, half }, p) {
  const d = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]], u = dot(d, axes[0]), w = dot(d, axes[2]), out = [Math.abs(u) - half[0], dot(d, axes[1]) - half[1], Math.abs(w) - half[2]];
  const most = Math.max(...out), g = most < 0 ? out.map((o) => +(o > most - WIDTH)) : out.map((o) => Math.max(o, 0)), local = [g[0] * Math.sign(u), g[1], g[2] * Math.sign(w)], l = Math.hypot(...local) || 1;
  return [0, 1, 2].map((i) => (local[0] * axes[0][i] + local[1] * axes[1][i] + local[2] * axes[2][i]) / l);
}
// the point of a box nearest `p`
const nearestOn = ({ centre, axes, half }, p) => {
  const d = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]], c = axes.map((a, k) => Math.max(-half[k], Math.min(half[k], dot(d, a))));
  return [0, 1, 2].map((i) => centre[i] + c[0] * axes[0][i] + c[1] * axes[1][i] + c[2] * axes[2][i]);
};
// a mesh's hit by a world ray, which Babylon tests in the mesh's own space (as scene picking does); its world matrix's
// inverse kept until the matrix changes, so a still mesh is never inverted again
const local = () => (local.ray ??= new (B().Ray)(B().Vector3.Zero(), B().Vector3.Up())), inverses = new WeakMap();
const inverseOf = (m, world) => { const kept = inverses.get(m); if (kept?.flag === world.updateFlag) return kept.inverse; const inverse = world.clone().invert(); inverses.set(m, { flag: world.updateFlag, inverse }); return inverse; };
const hitOn = (m, ray) => { const world = m.getWorldMatrix(); B().Ray.TransformToRef(ray, inverseOf(m, world), local()); return m.intersects(local(), false, undefined, false, world); };
// (BAND: triangles in a picking band of a large mesh)
const BAND = 64;
// a large mesh's triangles in bands of BAND, each with its box, for picking only (its drawing keeps its own submeshes);
// made again when it is given new geometry
const bandings = new WeakMap();
function bandsOf(m) {
  const count = m.getTotalIndices(), kept = bandings.get(m);
  if (kept?.geometry === m.geometry && kept.count === count) return kept.bands;
  const bands = [], positions = m.getVerticesData(B().VertexBuffer.PositionKind);
  for (let start = 0; start < count; start += 3 * BAND) bands.push(new (B().SubMesh)(0, 0, m.getTotalVertices(), start, Math.min(3 * BAND, count - start), m, undefined, false, false).refreshBoundingInfo(positions));
  bandings.set(m, { geometry: m.geometry, count, bands });
  return bands;
}
// a mesh's hit by a world ray as Babylon picks it, a large mesh's in bands: only those whose box the ray passes are tested
function bandedHit(m, ray) {
  if (m.getTotalIndices() <= 3 * BAND) return hitOn(m, ray);
  const own = m.subMeshes; m.subMeshes = bandsOf(m);
  try { return hitOn(m, ray); } finally { m.subMeshes = own; }
}
// a mesh's first hit by a world ray, as { distance, at, normal, mesh }: its triangle's normal, as the ground's lookup and
// physics engines answer (vertex normals are drawing data)
const meshHit = (m, ray) => {
  const p = bandedHit(m, ray), n = p.hit && p.getNormal(true, false);
  // (a mirrored matrix turns its triangles' winding, so their normals, back)
  return p.hit ? { distance: p.distance, at: p.pickedPoint.asArray(), normal: n ? n.scale(Math.sign(m.getWorldMatrix().determinant())).asArray() : [0, 1, 0], mesh: m } : null;
};
// (MARCH: m a ray is stepped across a ground mesh)
const MARCH = 0.05;
// a ground mesh's unit normal at (x, z), kept inside the grid its lookup indexes ([min, max) in x, (min, max] in z)
const normalOn = (m, x, z) => { const { minimumWorld: lo, maximumWorld: hi } = m.getBoundingInfo().boundingBox; return m.getNormalAtCoordinates(Math.min(Math.max(x, lo.x), hi.x - 1e-6), Math.min(Math.max(z, lo.z + 1e-6), hi.z)).normalize(); };
// (a box searched a hair wider than it is, so a flat ground's has a thickness; its heights looked up a hair inside)
const EDGE = 1e-6;
// a ray cast on a ground mesh as a heightfield is: within its box, stepped MARCH m across its height lookup until under
// it, then halved to a tenth of a millimetre
function groundHit(m, ray) {
  const { minimumWorld: lo, maximumWorld: hi } = m.getBoundingInfo().boundingBox, o = ray.origin, d = ray.direction;
  let t0 = 0, t1 = ray.length;
  for (const k of ['x', 'y', 'z']) {
    if (Math.abs(d[k]) < 1e-12) { if (o[k] < lo[k] - EDGE || o[k] > hi[k] + EDGE) return null; continue; }
    const a = (lo[k] - EDGE - o[k]) / d[k], b = (hi[k] + EDGE - o[k]) / d[k]; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
    if (t0 > t1) return null;
  }
  // (looked up just inside its box: on its far edge the lookup finds no facet)
  const inside = (v, k) => Math.min(hi[k] - EDGE, Math.max(lo[k] + EDGE, v));
  const point = (t) => [o.x + d.x * t, o.y + d.y * t, o.z + d.z * t], under = (t) => { const p = point(t); return p[1] <= m.getHeightAtCoordinates(inside(p[0], 'x'), inside(p[2], 'z')); };
  const step = MARCH / Math.max(Math.hypot(d.x, d.z), 1e-9);
  for (let t = t0, last = t0; ; last = t, t = Math.min(t + step, t1)) {
    if (under(t)) {
      let a = last, b = t; while (b - a > 1e-4) { const c = (a + b) / 2; if (under(c)) b = c; else a = c; }
      const at = point(b);
      return { distance: b, at, normal: normalOn(m, at[0], at[2]).asArray(), mesh: m };
    }
    if (t >= t1) return null;
  }
}

// the scene's solid meshes in a Babylon Octree and its tagged ones, found again when a solid or tagged mesh comes or goes
// (as its selection octree is kept; a mesh is told apart once its metadata is set, at the next query)
function sceneIndex(scene) {
  let octree = null, solids = new Set(), tagged = null;
  const added = [];
  scene.onNewMeshAddedObservable.add((m) => added.push(m));
  scene.onMeshRemovedObservable.add((m) => { if (solids.has(m)) octree = null; if (tagged?.includes(m)) tagged = null; });
  const settled = () => {
    if (added.some(laid)) octree = null;
    if (added.some(marked)) tagged = null;
    added.length = 0;
  };
  let column = null;
  const made = () => {
    settled(); if (octree) return octree;
    const { min, max } = scene.getWorldExtends(laid), list = scene.meshes.filter(laid);
    solids = new Set(list); column = null; octree = new (B().Octree)(B().Octree.CreationFuncForMeshes, 8, 5); octree.update(min, max, list);
    return octree;
  };
  // the meshes over (x, z): the octree's leaf blocks a vertical line there passes, the same for every point of the
  // square they share, so probes along a scan walk the octree once a column
  const over = (x, z) => {
    const tree = made(), inside = column && x >= column.lo[0] && x <= column.hi[0] && z >= column.lo[1] && z <= column.hi[1];
    if (inside) return column.list;
    const lo = [-Infinity, -Infinity], hi = [Infinity, Infinity], list = new Set();
    const walk = (blocks) => { for (const b of blocks) {
      const a = b.minPoint, c = b.maxPoint; if (x < a.x || x > c.x || z < a.z || z > c.z) continue;
      if (b.blocks?.length) { walk(b.blocks); continue; }
      b.entries.forEach((m) => list.add(m)); lo[0] = Math.max(lo[0], a.x); lo[1] = Math.max(lo[1], a.z); hi[0] = Math.min(hi[0], c.x); hi[1] = Math.min(hi[1], c.z);
    } };
    walk(tree.blocks);
    // (a point outside the tree lies over nothing and bounds no column, so later points inside it still find theirs)
    if (lo[0] === -Infinity) return [];
    column = { lo, hi, list: [...list] };
    return column.list;
  };
  // (Babylon tells of a new mesh after the frame, so one laid mid-frame is told of at once)
  return { learn: (m) => added.push(m), onRay: (ray) => made().intersectsRay(ray), over, near: (centre, radius) => made().intersects(v3(centre), radius, false), tagged: () => (settled(), (tagged ??= scene.meshes.filter(marked))) };
}

// the World a character asks, answered by the scene: its solid meshes through an octree, the terrain as Babylon's
// ground meshes answer heights, markup from tagged nodes, a sweep by the physics engine's shape cast where there is one
export function babylonWorld(scene) {
  const index = sceneIndex(scene), down = new (B().Ray)(B().Vector3.Zero(), new (B().Vector3)(0, -1, 0), 2 * HIGH);
  // the nearest hit of a ray on the solids `keep` picks: a ground mesh as its heights answer, any other by its triangles
  const pick = (ray, keep = any) => {
    const found = index.onRay(ray); let best = null;
    for (let i = 0; i < found.length; i++) {
      const m = found.data[i]; if (!solid(m) || !keep(m)) continue;
      const hit = m.getHeightAtCoordinates ? groundHit(m, ray) : meshHit(m, ray);
      if (hit && hit.distance <= ray.length && (!best || hit.distance < best.distance)) best = hit;
    }
    return best;
  };
  const cast = (from, dir, far) => { const p = pick(new (B().Ray)(v3(from), v3(dir).normalize(), far)); return p && { at: heldUp(p.at), normal: heldAll(p.normal), tags: tagsOf(p.mesh), data: p.mesh.metadata?.data ?? null, id: p.mesh.metadata?.id ?? p.mesh.uniqueId, frame: placeOf(p.mesh) }; };
  // where a mesh is now, by the id a ray's hit gave (a prop's own, else the mesh's; null once it is gone), as its place
  // and turn [w, x, y, z]
  const frame = (id) => { const m = typeof id === 'string' ? scene.getMeshById(id) : scene.getMeshByUniqueId(id); return m && !m.isDisposed() && m.isEnabled() ? placeOf(m) : null; };
  // the height of a mesh under (x, z): a ground mesh's own height lookup, else a ray down
  const heightOn = (m, x, z) => {
    const { minimumWorld: lo, maximumWorld: hi } = m.getBoundingInfo().boundingBox;
    if (m.getHeightAtCoordinates) return x >= lo.x && x < hi.x && z > lo.z && z <= hi.z ? m.getHeightAtCoordinates(x, z) : null;
    if (x < lo.x || x > hi.x || z < lo.z || z > hi.z) return null;
    const p = bandedHit(m, down); return p.hit ? p.pickedPoint.y : null;
  };
  // the highest solid `keep` picks over (x, z), and its height
  const top = (x, z, keep = any) => {
    down.origin.set(x, HIGH, z); let best = null, height = -Infinity;
    for (const m of index.over(x, z)) { if (!keep(m) || !solid(m)) continue; const h = heightOn(m, x, z); if (h !== null && h > height) { height = h; best = m; } }
    return best && { mesh: best, height: held(height) };
  };
  const ground = (x, z) => top(x, z)?.height ?? null;
  // a ground mesh's normal under (x, z): its lookup's, else its triangle's there
  const normalUnder = (m, x, z) => { if (m.getNormalAtCoordinates) return normalOn(m, x, z).asArray(); down.origin.set(x, HIGH, z); return meshHit(m, down)?.normal ?? [0, 1, 0]; };
  const surface = (x, z) => { const t = top(x, z); return t && { height: t.height, id: t.mesh.uniqueId, tags: tagsOf(t.mesh) }; };
  const terrain = (x, z) => top(x, z, isGround)?.height ?? 0;
  // a sphere swept from `from` to `to`: a physics engine's shape cast, else five rays (its centre's and four around it
  // at its radius), the nearest hit kept
  const sweep = (radius, from, to) => {
    const physics = scene.getPhysicsEngine?.()?.getPhysicsPlugin();
    if (physics?.shapeCast) return shapeCast(scene, physics, radius, from, to);
    const d = to.map((v, k) => v - from[k]), far = Math.hypot(...d); if (!far) return null;
    const dir = v3(d).normalize(), side = B().Vector3.Cross(dir, Math.abs(dir.y) > 0.9 ? B().Vector3.Right() : B().Vector3.Up()).normalize(), up = B().Vector3.Cross(side, dir);
    const offsets = [[0, 0, 0], ...[side, side.negate(), up, up.negate()].map((o) => o.scale(radius).asArray())];
    // (of hits at one distance, within TIE, the earlier ray's)
    const nearest = offsets.map((o) => pick(new (B().Ray)(v3(from.map((v, k) => v + o[k])), dir, far + radius))).reduce((best, h) => (h && (!best || h.distance < best.distance - TIE) ? h : best), null);
    return nearest ? { at: heldUp(nearest.at), normal: heldAll(nearest.normal) } : null;
  };
  // the tagged nodes within `radius` of `at`, each at its nearest point to it with its name, centre, size and turn; water
  // at its surface over `at`
  const markup = (at, radius) => index.tagged().filter((m) => m.isEnabled() && within(m, at, at, radius)).flatMap((m) => {
    const tags = tagsOf(m);
    if (tags.includes('water')) { down.origin.set(at[0], HIGH, at[2]); const p = bandedHit(m, down), on = p.hit && heldUp(p.pickedPoint.asArray()); return on && Math.abs(on[1] - at[1]) <= radius ? [{ at: on, tags, name: m.name, centre: on, size: [0, 0, 0], yaw: 0 }] : []; }
    const box = boxOf(m), near = heldUp(nearestOn(box, at));
    return Math.hypot(near[0] - at[0], near[1] - at[1], near[2] - at[2]) <= radius ? [{ at: near, tags, name: m.name, centre: heldUp(box.centre), size: box.half.map((h) => held(2 * h)), ...turnOf(box) }] : [];
  });
  // how deep a capsule passes into the solids (each a box standing on the ground, by its bounding info), the terrain
  // under it and the resting items: the runtime's `things` where it has them, the rest where the scene has them
  const overlap = (a, b, r, things = {}) => {
    let worst = intoGround(a, b, r) ?? { depth: -Infinity };
    const deeper = (box, into) => { const [distance, t] = least((s) => standingDistance(box, along(a, b, s)), Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])); if (r - distance > worst.depth) { const at = along(a, b, t); worst = { depth: r - distance, into, at, normal: standingNormal(box, at) }; } };
    const lo = a.map((v, k) => Math.min(v, b[k])), hi = a.map((v, k) => Math.max(v, b[k]));
    const close = (m) => m.isEnabled() && within(m, [lo[0], -Infinity, lo[2]], [hi[0], Infinity, hi[2]], r) && lo[1] - r <= m.getBoundingInfo().boundingBox.maximumWorld.y;
    const found = index.near(along(a, b, 0.5), Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 2 + r);
    for (let i = 0; i < found.length; i++) { const m = found.data[i]; if (solid(m) && !isGround(m) && close(m)) deeper(boxOf(m), m.name); }
    for (const m of index.tagged()) if (!things[m.name] && tagsOf(m).includes('item') && close(m)) deeper(boxOf(m), m.name);
    for (const [name, { at, yaw = 0, size }] of Object.entries(things)) if (size && at[1] - size[1] / 2 - terrain(at[0], at[2]) < HELD) deeper(yawBox(at, yaw, size), name);
    return worst.depth > -Infinity ? worst : null;
  };
  // how far a capsule passes into the terrain: sampled SAMPLE m apart where either end comes within CLEAR m of it, the
  // deepest sample's depth taken along the terrain's normal
  const SAMPLE = 0.1, CLEAR = 0.3;
  const intoGround = (a, b, r) => {
    // (the ground mesh under the capsule's middle answers the samples over it itself, the octree asked only past it)
    const mid = top(...along(a, b, 0.5).filter((_, k) => k !== 1), isGround)?.mesh, on = mid?.getHeightAtCoordinates && mid.getBoundingInfo().boundingBox;
    const height = (x, z) => (on && x >= on.minimumWorld.x && x < on.maximumWorld.x && z > on.minimumWorld.z && z <= on.maximumWorld.z ? held(mid.getHeightAtCoordinates(x, z)) : terrain(x, z));
    if (Math.min(a[1] - height(a[0], a[2]), b[1] - height(b[0], b[2])) - r > CLEAR) return null;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / SAMPLE));
    let lowest = null, gap = Infinity;
    for (let k = 0; k <= n; k++) { const p = along(a, b, k / n), h = p[1] - height(p[0], p[2]); if (h < gap) { gap = h; lowest = p; } }
    const under = top(lowest[0], lowest[2], isGround)?.mesh, normal = under ? normalUnder(under, lowest[0], lowest[2]) : [0, 1, 0];
    return { depth: r - gap * normal[1], into: 'the ground', at: lowest, normal };
  };
  // the props laid (motion/shapes.js laidProps), each an undrawn mesh of its shape, kept while it is given where it was
  const laidProps = new Map();
  const props = (laid) => {
    const given = new Set();
    for (const p of laid) {
      const key = JSON.stringify([p.at, p.rotation, p.scale, p.tags, p.shape.points.length]), had = laidProps.get(p.id);
      given.add(p.id);
      if (had?.key === key) { had.mesh.metadata.data = p.data; continue; }
      had?.mesh.dispose();
      const m = Object.assign(shapeMesh(scene, p.shape, p.name), { isVisible: false, isPickable: true, metadata: { tags: p.tags, data: p.data } });
      m.position.copyFromFloats(...p.at); m.rotationQuaternion = new (B().Quaternion)(p.rotation[1], p.rotation[2], p.rotation[3], p.rotation[0]); m.scaling.copyFromFloats(...p.scale);
      m.computeWorldMatrix(true);
      index.learn(m); laidProps.set(p.id, { key, mesh: m });
    }
    for (const [id, { mesh }] of laidProps) if (!given.has(id)) { mesh.dispose(); laidProps.delete(id); }
  };
  return { ground, ray: cast, sweep, markup, surface, overlap, frame, props };
}
// where a mesh is and its turn; a mirrored matrix, as under a glTF's root, has its x axis turned back first (as boxOf)
const placeOf = (m) => {
  const w = m.getWorldMatrix(), q = w.determinant() < 0 ? B().Quaternion.Identity() : m.absoluteRotationQuaternion;
  if (q !== m.absoluteRotationQuaternion) B().Matrix.Scaling(-1, 1, 1).multiply(w).decompose(undefined, q);
  return { at: heldUp(m.getAbsolutePosition().asArray()), turn: [q.w, q.x, q.y, q.z] };
};
// a sphere's sweep by a physics plugin's shape cast (Havok's)
function shapeCast(scene, physics, radius, from, to) {
  const shape = new (B().PhysicsShapeSphere)(B().Vector3.Zero(), radius, scene), input = new (B().ShapeCastResult)(), hit = new (B().ShapeCastResult)();
  physics.shapeCast({ shape, rotation: B().Quaternion.Identity(), startPosition: v3(from), endPosition: v3(to), shouldHitTriggers: false }, input, hit);
  shape.dispose();
  return hit.hasHit ? { at: hit.hitPoint.asArray(), normal: hit.hitNormal.asArray() } : null;
}

// the runtime's items where it has them, drawn: each item's tagged node moved to its place
export function showThings(scene, things = {}) {
  for (const [name, t] of Object.entries(things)) {
    const m = !t.taken && scene.getMeshByName(name); if (!m || !tagsOf(m).includes('item')) continue;
    m.position.set(...t.at); m.rotation.y = t.yaw ?? 0;
  }
}
// What stands between the camera and the character drawn another way while it does (motion/camera.js LOOKS), through
// Babylon's own extension points: a material plugin, registered for every StandardMaterial made from then on, dithers a
// solid away (opaque still, so sorting and shadows hold) and tints it by an amount set as each mesh draws, so a material
// its meshes share serves each its own; an EdgesRenderer draws its edges. Only the solids on a line from the camera to
// the character change, each eased over `fade` s.
// (floor: the share of a solid still drawn at the full amount; tint: rgb and how much; edges: the EdgesRenderer's
// epsilon, past 1 every triangle's)
const STYLES = {
  fade: (c) => ({ floor: c.opacity }),
  wireframe: () => ({ floor: 0, edges: 1.01, colour: [0.85, 0.9, 1] }),
  outline: () => ({ floor: 0, edges: 0.95, colour: [1, 1, 1] }),
  blueprint: () => ({ floor: 0.4, tint: [0.1, 0.3, 0.75, 0.9], edges: 0.95, colour: [0.65, 0.85, 1] }),
};
const EDGE_WIDTH = 3, NO_TINT = [0, 0, 0, 0], SEE_THROUGH = 'SeeThrough';
// each scene's looks: the amount each mesh is seen through, and the look's style
const seen = new WeakMap();
const seeThroughPlugin = () => class SeeThroughPlugin extends B().MaterialPluginBase {
  constructor(material) { super(material, SEE_THROUGH, 300, { SEE_THROUGH: false }); this.registerForExtraEvents = true; this._enable(true); }
  prepareDefines(defines) { defines.SEE_THROUGH = true; }
  getClassName() { return 'SeeThroughPlugin'; }
  // (plain uniforms, out of the material's uniform buffer, so each mesh sets its own as it draws)
  getUniforms() { return { externalUniforms: ['seeAmount', 'seeFloor', 'seeTint'] }; }
  hardBindForSubMesh(ubo, scene, engine, subMesh) {
    const looks = seen.get(scene), style = looks?.style, effect = subMesh.effect;
    effect.setFloat('seeAmount', looks?.amounts.get(subMesh.getMesh()) ?? 0); effect.setFloat('seeFloor', style?.floor ?? 1); effect.setFloat4('seeTint', ...(style?.tint ?? NO_TINT));
  }
  isCompatible() { return true; }
  getCustomCode(type, language) {
    return type !== 'fragment' ? null : language === B().ShaderLanguage.WGSL ? SEE_WGSL : SEE_GLSL;
  }
};
const SEE_GLSL = {
  CUSTOM_FRAGMENT_DEFINITIONS: 'uniform float seeAmount;\nuniform float seeFloor;\nuniform vec4 seeTint;\nfloat seeBayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }\nfloat seeBayer(vec2 a) { return seeBayer2(0.5 * a) * 0.25 + seeBayer2(a); }',
  CUSTOM_FRAGMENT_MAIN_BEGIN: 'if (seeAmount > 0.0 && seeBayer(gl_FragCoord.xy) + 0.03125 > mix(1.0, seeFloor, seeAmount)) discard;',
  CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: 'color.rgb = mix(color.rgb, seeTint.rgb, seeTint.a * seeAmount);',
};
const SEE_WGSL = {
  CUSTOM_FRAGMENT_DEFINITIONS: 'uniform seeAmount: f32;\nuniform seeFloor: f32;\nuniform seeTint: vec4f;\nfn seeBayer2(b: vec2f) -> f32 { let a = floor(b); return fract(a.x / 2.0 + a.y * a.y * 0.75); }\nfn seeBayer(a: vec2f) -> f32 { return seeBayer2(0.5 * a) * 0.25 + seeBayer2(a); }',
  CUSTOM_FRAGMENT_MAIN_BEGIN: 'if (uniforms.seeAmount > 0.0 && seeBayer(fragmentInputs.position.xy) + 0.03125 > mix(1.0, uniforms.seeFloor, uniforms.seeAmount)) { discard; }',
  CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: 'color = vec4f(mix(color.rgb, uniforms.seeTint.rgb, uniforms.seeTint.a * uniforms.seeAmount), color.a);',
};
// The look's plugin on every StandardMaterial made from now on (its shader names the colour it draws `color`): called
// before a scene's materials are made, so none compiles again mid-play
export function useSeeThrough() {
  if (useSeeThrough.done) return;
  const Plugin = seeThroughPlugin(); useSeeThrough.done = true;
  B().RegisterMaterialPlugin(SEE_THROUGH, (material) => (material.getClassName() === 'StandardMaterial' ? new Plugin(material) : null));
}
export function occluderLooks(scene) {
  const looks = { amounts: new Map(), style: null }, { amounts } = looks, occluder = (m) => solid(m) && !isGround(m) && !!m.material?.pluginManager?.getPlugin(SEE_THROUGH);
  seen.set(scene, looks);
  let edges = null;
  const show = (m, a) => {
    if (!edges || a <= 0) return m.edgesRenderer && m.disableEdgesRendering();
    if (m.edgesRenderer?.look !== edges) { m.enableEdgesRendering(edges, true); m.edgesRenderer.look = edges; m.edgesWidth = EDGE_WIDTH; }
    m.edgesColor = new (B().Color4)(...looks.style.colour, a);
  };
  // the solids a line from `from` to each target passes
  const between = (from, targets) => new Set(targets.flatMap((to) => {
    const d = v3(to).subtract(v3(from)), far = d.length();
    return scene.multiPickWithRay(new (B().Ray)(v3(from), d.normalize(), far), occluder).filter((p) => p.hit && p.distance < far).map((p) => p.pickedMesh);
  }));
  return {
    // each frame: `from` the camera, `targets` points on the character, `on` whether to look through (else all ease back)
    update(dt, from, targets, on, c) {
      const style = STYLES[c.look]?.(c) ?? null;
      if (style?.edges !== edges) amounts.forEach((_, m) => m.edgesRenderer && m.disableEdgesRendering());
      looks.style = style; edges = style?.edges ?? null;
      const now = on && style ? between(from, targets) : new Set(), step = c.fade > 0 ? dt / c.fade : 1;
      for (const m of now) if (!amounts.has(m)) amounts.set(m, 0);
      for (const [m, a] of amounts) {
        const to = Math.max(0, Math.min(1, a + (now.has(m) ? step : -step)));
        if (to <= 0 && !now.has(m)) { amounts.delete(m); show(m, 0); } else { amounts.set(m, to); show(m, to); }
      }
    },
    seesThrough: (m) => (amounts.get(m) ?? 0) > 0 && !!looks.style,
  };
}

// a marker over what the character is offered to use (a crate, a seat): a small diamond floating above it, drawn over
// the scene in `colour` (a hex colour); mark(at) moves it there, mark(null) hides it
const MARKER = { size: 0.07, above: 0.35, bob: 0.04, rate: 3 };
export function offerMarker(scene, colour) {
  const m = B().MeshBuilder.CreatePolyhedron('offer marker', { type: 1, size: MARKER.size }, scene), mat = new (B().StandardMaterial)('offer marker', scene);
  Object.assign(mat, { emissiveColor: B().Color3.FromHexString(colour), disableLighting: true });
  Object.assign(m, { material: mat, isPickable: false, isVisible: false, layerMask: 1, renderingGroupId: 1 });
  const mark = (at) => {
    m.isVisible = !!at; if (!at) return;
    const t = performance.now() / 1000;
    m.position.set(at[0], at[1] + MARKER.above + MARKER.bob * Math.sin(t * MARKER.rate), at[2]); m.rotation.y = t;
  };
  return Object.assign(mark, { dispose: () => { m.dispose(); mat.dispose(); } });
}
// a label over the scene facing the camera (`colours`: hex for its text and back, and the text's font); show(text, at)
// shows it `above` m over `at` (`size`: its width, m), no text hides it; `group`: its rendering group (3 draws over all)
const LABEL = { width: 224, height: 56, font: 40, baseline: 42, size: 1.2, above: 0.6 };
export function textLabel(scene, name, colours, { size = LABEL.size, above = LABEL.above, group = 1 } = {}) {
  const { width, height } = LABEL, texture = new (B().DynamicTexture)(name, { width, height }, scene, true);
  const plane = B().MeshBuilder.CreatePlane(name, { width: size, height: size * height / width }, scene), mat = new (B().StandardMaterial)(name, scene);
  Object.assign(mat, { emissiveTexture: texture, disableLighting: true, backFaceCulling: false });
  Object.assign(plane, { material: mat, isPickable: false, isVisible: false, layerMask: 1, renderingGroupId: group, billboardMode: B().Mesh.BILLBOARDMODE_ALL });
  let shown = null;
  return {
    show(text, at) {
      plane.isVisible = !!text; if (!text) return;
      if (shown !== text) { shown = text; texture.clear(); texture.drawText(text, null, LABEL.baseline, `bold ${LABEL.font}px ${colours.font}`, colours.text, colours.back, true); }
      plane.position.set(at[0], at[1] + above, at[2]);
    },
    dispose() { plane.dispose(); mat.dispose(); texture.dispose(); },
  };
}
// a playing character's plan drawn over the scene as greased lines, each part one updatable mesh in the theme's colour
// (`colours`: hex for path, route, traversal, a label's text and back, and the text's font): its path ahead, a goal's route and the
// traversal it takes (take-off, face and landing, a post at each), the traversal (how many of its moves fit what is
// ahead, over its post) and the route's moves labelled;
// draw({ path, route, traversal }) shows what it is given ([x, y, z] points, a route as { points: [{ at, link }], i })
// and hides the rest
const PLAN = { lift: 0.05, width: 0.05, post: 0.35, labels: 4 };
export function planLines(scene, colours) {
  const parts = Object.fromEntries(['path', 'route', 'traversal'].map((part) => [part, null]));
  const show = (part, lines) => {
    const flat = (lines || []).filter((l) => l.length > 1).map((l) => l.flatMap((p) => [p[0], p[1] + PLAN.lift, p[2]]));
    if (parts[part]) parts[part].isVisible = flat.length > 0;
    if (!flat.length) return;
    if (parts[part]) { parts[part].setPoints(flat); return; }
    parts[part] = B().CreateGreasedLine(`plan ${part}`, { points: flat, updatable: true }, { color: B().Color3.FromHexString(colours[part]), width: PLAN.width }, scene);
    Object.assign(parts[part], { isPickable: false, layerMask: 1, renderingGroupId: 1 });
  };
  const labels = Array.from({ length: PLAN.labels }, (_, i) => textLabel(scene, `plan label ${i}`, colours));
  return {
    draw({ path, route, traversal } = {}) {
      const stops = route?.points?.slice(Math.max(0, (route.i ?? 1) - 1)), marks = traversal && [traversal.takeoff, traversal.face, traversal.landing].filter(Boolean);
      show('path', path && [path]);
      show('route', stops && [stops.map((q) => q.at)]);
      show('traversal', marks && [marks, ...marks.map((q) => [q, [q[0], q[1] + PLAN.post, q[2]]])]);
      const named = [...(traversal ? [[traversal.fit ?? traversal.rule, [traversal.face[0], traversal.face[1] + PLAN.post, traversal.face[2]]]] : []), ...(stops ?? []).filter((q) => q.link).map((q) => [q.link.kind, q.at])];
      labels.forEach((l, k) => l.show(named[k]?.[0], named[k]?.[1]));
    },
    dispose() { Object.values(parts).forEach((m) => m?.dispose()); labels.forEach((l) => l.dispose()); },
  };
}
// the scene's shadow generator, if a light casts shadows
// Seconds since the scene last drew. The engine's delta spans one display refresh, but a paced loop draws only every few
// (a 240 Hz display capped to 60 draws every 4th), so motion stepped by it would play at a fraction of its speed.
const clocks = new WeakMap();
export function frameTime(scene) {
  const id = scene.getRenderId(), clock = clocks.get(scene);
  if (clock?.id === id) return clock.dt;
  const at = performance.now(), dt = clock ? (at - clock.at) / 1000 : 1 / 60;
  clocks.set(scene, { id, at, dt });
  return dt;
}
// The Clock (contracts.js) of a scene: elapsed by frameTime; its display's refresh and pacing as the render loop that
// draws it reports them (paced(): { hz, k }, a frame every k refreshes of hz)
export const babylonClock = (scene, paced = () => null) => ({
  elapsed: () => frameTime(scene),
  refresh: () => paced()?.hz ?? null,
  pacing: () => { const p = paced(); return p?.hz ? { every: p.k, rate: p.hz / p.k } : null; },
});

export const shadowsOf = (scene) => scene.lights.map((l) => l.getShadowGenerator?.()).find(Boolean) ?? null;

// a box standing on the ground from `base` up to its top `height`, tagged
const standing = (scene, { name, x, z, width, depth, height, base = 0, yaw = 0, tags = [], look = 'stone' }) => {
  const m = B().MeshBuilder.CreateBox(name, { width, depth, height: height - base }, scene);
  return placed(tag(m, tags, look), x, (height + base) / 2, z, yaw);
};
// (look: the material it is drawn in, scenes/look.js)
const tag = (m, tags, look) => Object.assign(m, { metadata: { tags, look } });
// markup the body walks through: a thing to touch, an item laid down, water, a zone
const markOf = (m, tags, look) => Object.assign(tag(m, tags, look), { isPickable: false });
// what is drawn only: a post, a bar, a tree's crown
const drawnOnly = (m, look) => Object.assign(m, { isPickable: false, metadata: { look } });
const placed = (m, x, y, z, yaw = 0) => { m.position.set(x, y, z); m.rotation.y = yaw; m.computeWorldMatrix(true); return m; };

// a thing to touch: a small sphere marked touch (or its own tags), on a post from the ground at `base` when it has one
function touchOf(scene, t, base) {
  if (t.post) placed(drawnOnly(B().MeshBuilder.CreateCylinder(`${t.name} post`, { diameter: 0.06, height: t.y - base }, scene), 'steel'), t.x, (t.y + base) / 2, t.z);
  return placed(markOf(B().MeshBuilder.CreateSphere(t.name, { diameter: t.post ? 0.14 : 0.09 }, scene), t.tags ?? ['touch'], 'touch'), t.x, t.y, t.z);
}
// a chair: its seat (tagged seat, turned to the sitter's facing) and its back
const SEAT_TOP = 0.33;
const chairBoxes = ({ x, z, yaw = 0 }, i, floor = 0) => [
  { name: `chair ${i}`, x, z, width: 0.42, depth: 0.42, height: floor + SEAT_TOP, base: floor - 1, yaw, tags: ['seat'], look: 'wood' },
  { name: `chair ${i} back`, x: x - Math.sin(yaw) * 0.19, z: z - Math.cos(yaw) * 0.19, width: 0.42, depth: 0.04, height: floor + SEAT_TOP + 0.45, base: floor - 1, yaw, tags: ['chair'], look: 'wood' },
];
const smoothstep = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
// a pool's bowl: `depth` down, flat over `radius`, rising over `bank` to the ground around
const bowl = (p) => (x, z) => -p.depth * (1 - smoothstep(p.radius, p.radius + p.bank, Math.hypot(x - p.x, z - p.z)));

// the terrain over x0..x1, z0..z1 as a ground mesh `cell` m apart, tagged ground, coloured by `color(x, z)` if given
function terrainOf(scene, [x0, x1], [z0, z1], cell, height, color) {
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const m = B().MeshBuilder.CreateGround('terrain', { width: w, height: d, subdivisionsX: Math.ceil(w / cell - 1e-6), subdivisionsY: Math.ceil(d / cell - 1e-6), updatable: true }, scene);
  m.position.set(cx, 0, cz); m.computeWorldMatrix(true);
  const at = m.getVerticesData(B().VertexBuffer.PositionKind);
  for (let i = 0; i < at.length; i += 3) at[i + 1] = height(at[i] + cx, at[i + 2] + cz);
  m.updateVerticesData(B().VertexBuffer.PositionKind, at); m.refreshBoundingInfo();
  const normals = []; B().VertexData.ComputeNormals(at, m.getIndices(), normals); m.updateVerticesData(B().VertexBuffer.NormalKind, normals);
  if (color) m.setVerticesData(B().VertexBuffer.ColorKind, Float32Array.from({ length: at.length / 3 * 4 }, (_, i) => (i % 4 === 3 ? 1 : color(at[(i >> 2) * 3] + cx, at[(i >> 2) * 3 + 2] + cz)[i % 4])));
  return tag(m, ['ground'], 'ground');
}
// (CELL: m between the ground's points over a pool's bowl)
const CELL = 0.25;
// a gym level's ground: flat, but over the pools' square a grid carved by their bowls, the flat ground left around it
function groundOf(scene, size, pools) {
  const flat = (name, a, b, c, d) => placed(tag(B().MeshBuilder.CreateGround(name, { width: b - a, height: d - c }, scene), ['ground'], 'ground'), (a + b) / 2, 0, (c + d) / 2);
  const half = size / 2;
  if (!pools.length) return [flat('ground', -half, half, -half, half)];
  const reach = (p) => p.radius + p.bank, [x0, x1, z0, z1] = [Math.min(...pools.map((p) => p.x - reach(p))), Math.max(...pools.map((p) => p.x + reach(p))), Math.min(...pools.map((p) => p.z - reach(p))), Math.max(...pools.map((p) => p.z + reach(p)))];
  const carved = terrainOf(scene, [x0, x1], [z0, z1], CELL, (x, z) => pools.reduce((h, p) => h + bowl(p)(x, z), 0));
  return [carved, ...[['ground west', -half, x0, -half, half], ['ground east', x1, half, -half, half], ['ground south', x0, x1, -half, z0], ['ground north', x0, x1, z1, half]].map((g) => flat(...g))];
}

// a level laid in a scene as tagged meshes, what an artist's level exports as glTF with extras: a gym level (gym.js
// Level) on flat ground, or one of Aya's scenes by id (world: 'town')
export function buildLevel(scene, level, size = 200) {
  // (a level of its own boxes may name itself 'level': laid from them, as the page lays one)
  if (level.world && level.world !== 'level') return sceneIn(scene, sceneOf(level.world));
  const ground = groundOf(scene, size, level.water ?? []), boxes = level.boxes.map((b) => standing(scene, b));
  const chairs = (level.chairs ?? []).flatMap((c, i) => chairBoxes(c, i).map((b) => standing(scene, b)));
  const touches = (level.touches ?? []).map((t) => touchOf(scene, t, 0));
  const items = (level.items ?? []).map((t) => { const [width, height, depth] = t.size; return placed(markOf(B().MeshBuilder.CreateBox(t.name, { width, height, depth }, scene), ['item', t.item], 'crate'), t.x, height / 2, t.z, t.yaw ?? 0); });
  const water = (level.water ?? []).map((p) => { const m = placed(markOf(B().MeshBuilder.CreateDisc(p.name, { radius: p.radius + p.bank }, scene), ['water'], 'water'), p.x, p.level, p.z); m.rotation.x = Math.PI / 2; m.computeWorldMatrix(true); return m; });
  return { ground: ground[0], boxes, chairs, touches, items, water };
}

// a level laid in a scene of its own on a NullEngine, as its World: what headless runs (Node gyms, tests) play in; its
// engine let go with dispose()
export async function levelWorld(level) {
  const BABYLON = await useBabylon(), engine = new BABYLON.NullEngine(), scene = new BABYLON.Scene(engine);
  buildLevel(scene, level);
  return { ...babylonWorld(scene), dispose: () => engine.dispose() };
}

// one of Aya's scenes (scenes/index.js) as the 3D Viewport's world.js lays it: its terrain in the tiles it gives (finer
// where its ground steps), each box from a metre under the terrain at its corners (or its look's floor) up to its top, chairs, zones, things to touch,
// items on the terrain, water a WATER_CELL m quad a cell where a body of water is, and what is drawn only: bars and tree crowns
const WATER_CELL = 0.5;
function sceneIn(scene, laying) {
  const { terrain: heightAt, extent, water = [], build, color, ...laid } = laying, { floor } = lookOf(laying), terrain = [];
  for (const { x, z, cell } of tilesOf({ extent, ...laid })) terrain.push(terrainOf(scene, x, z, cell, heightAt, color));
  const corners = (x, z, w, d, yaw) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => heightAt(x + (a * w * Math.cos(yaw) + b * d * Math.sin(yaw)) / 2, z + (-a * w * Math.sin(yaw) + b * d * Math.cos(yaw)) / 2));
  const boxes = [], chairs = [], touches = [], items = [], zones = [];
  const box = (x, z, width, depth, height, look, tags, yaw = 0) => boxes.push(standing(scene, { name: `${look} at ${x.toFixed(1)}, ${z.toFixed(1)}`, x, z, width, depth, height: heightAt(x, z) + height, base: floor ?? Math.min(...corners(x, z, width, depth, yaw)) - 1, yaw, tags: markupTags(tags), look }));
  // (both of a chair's boxes are seats there)
  const chair = (x, z, yaw) => chairs.push(...chairBoxes({ x, z, yaw }, chairs.length / 2, heightAt(x, z)).map((b) => standing(scene, { ...b, base: floor ?? b.base, name: 'a seat', tags: ['seat', 'no-parkour'] })));
  const zone = (z) => zones.push(placed(Object.assign(markOf(B().MeshBuilder.CreateBox(z.name, { width: z.x[1] - z.x[0], depth: z.z[1] - z.z[0], height: 2 * HIGH }, scene), ['zone', ...markupTags(z)]), { isVisible: false }), (z.x[0] + z.x[1]) / 2, 0, (z.z[0] + z.z[1]) / 2));
  const touch = (t) => touches.push(touchOf(scene, t, heightAt(t.x, t.z)));
  const item = (t) => { const [width, height, depth] = t.size; items.push(placed(markOf(B().MeshBuilder.CreateBox(t.name, { width, height, depth }, scene), ['item', t.name], 'crate'), t.x, heightAt(t.x, t.z) + height / 2, t.z)); };
  const anchor = (a) => a.kind === 'bar' && drawnOnly(B().MeshBuilder.CreateTube('bar', { path: [v3(a.from), v3(a.to)], radius: a.radius ?? 0.025 }, scene), 'steel');
  const decor = (d) => { if (d.shape === 'ring') drawnOnly(B().MeshBuilder.CreateTube('ring', { path: [...d.points, d.points[0]].map(v3), radius: d.radius ?? 0.05, tessellation: 8 }, scene), d.look ?? 'metal'); if (d.shape === 'crown') placed(drawnOnly(B().MeshBuilder.CreateSphere('crown', { diameter: 1, segments: 6 }, scene), 'leaves'), ...d.at).scaling.set(d.size, d.size * 0.8, d.size); };
  build({ box, chair, zone, link: () => {}, touch, item, anchor, decor });
  return { ground: terrain[0], terrain, boxes, chairs, touches, items, zones, water: water.map((body) => waterOf(scene, body, extent)) };
}
// a body of water ({ name, level(x, z), contains(x, z) }) as a quad a cell where it is, at its level there
function waterOf(scene, { name, level, contains }, extent) {
  const positions = [], indices = [], c = WATER_CELL / 2;
  for (let x = -extent + c; x < extent; x += WATER_CELL) for (let z = -extent + c; z < extent; z += WATER_CELL) {
    if (!contains(x, z)) continue;
    const y = level(x, z), n = positions.length / 3;
    positions.push(x - c, y, z - c, x + c, y, z - c, x + c, y, z + c, x - c, y, z + c); indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const m = markOf(new (B().Mesh)(name, scene), ['water'], 'water'), normals = [];
  B().VertexData.ComputeNormals(positions, indices, normals);
  Object.assign(new (B().VertexData)(), { positions, indices, normals }).applyToMesh(m);
  return m;
}

// a game character's glTF (as loaded: meshes, skeletons, animationGroups) bound to the motion skeleton ({ names,
// parents, rest }) by its Skeleton (skeleton.js; detected from the loaded bones when none is given) and retargeted
// each frame (skeleton-retarget.js), casting shadows from a shadow generator if given
// (each bone's place in its model's file, once it is placed elsewhere)
const asModelled = new WeakMap();
export function bindSkeleton(loaded, canonical, layerMask = 0x0fffffff, shadows = null, skeleton = modelSkeleton(loaded)) {
  loaded.animationGroups.forEach((g) => g.stop());
  const meshes = loaded.meshes, root = meshes[0];
  meshes.forEach((m) => { m.alwaysSelectAsActiveMesh = true; m.layerMask = layerMask; m.receiveShadows = true; shadows?.addShadowCaster(m); });
  const binding = bindRetarget(skeleton, canonical, { toWorld: linearOf(root) });
  const byName = new Map(loaded.skeletons[0].bones.map((b) => [b.name, b.getTransformNode()]));
  const nodes = binding.names.map((n) => byName.get(n) ?? null), hips = nodes[binding.hips];
  nodes.forEach((n) => { if (n) n.rotationQuaternion ??= B().Quaternion.FromEulerVector(n.rotation); });
  // (the bones its Skeleton has elsewhere than its file does placed, and those it no longer has put back)
  const places = new Map(binding.placed.map(({ name, at }) => [name, at]));
  nodes.forEach((n, i) => {
    const to = places.get(binding.names[i]); if (!n || !(to || asModelled.has(n))) return;
    if (!asModelled.has(n)) asModelled.set(n, n.position.clone());
    n.position.copyFrom(to ? B().Vector3.FromArray(to) : asModelled.get(n));
  });
  // pose the model from the motion skeleton's world pose, standing on `ground` (a height or (x, z) => height)
  const options = (ground, contacts, hands, dt = frameTime(root.getScene())) => ({ ground, contacts, hands, dt });
  const place = (out) => {
    nodes.forEach((n, i) => n?.rotationQuaternion.set(out.local[4 * i], out.local[4 * i + 1], out.local[4 * i + 2], out.local[4 * i + 3]));
    hips?.position.copyFromFloats(...binding.hipsLocal(out.hips));
    return out;
  };
  // (dt: the time it retargets by, the frame's when left out)
  const pose = (world, ground, contacts, hands, dt) => measure(place(binding.pose(world, options(ground, contacts, hands, dt))));
  // (each skinned mesh's binds, taken once from Babylon's own skin with the bones placed at a pose's out: skin-pose.js)
  const binds = new Map(), parentOf = (name) => loaded.skeletons[0].bones.find((b) => b.name === name)?.getParent()?.name ?? '';
  const measure = (out) => {
    for (const mesh of meshes) if (mesh.skeleton && !binds.has(mesh)) {
      const skin = skinOf(mesh), boneOf = bonesOf(mesh.skeleton.bones.map((x) => x.name), binding.names, parentOf, skin.length / 16);
      binds.set(mesh, { boneOf, binds: bindsOf(flatPose(out, posePlaces(binding.names)), skin, boneOf) });
    }
    return out;
  };
  // (a motion step's: retargeted by the step's dt, the bones placed there)
  const step = (world, ground, contacts, hands, dt) => measure(place(binding.pose(world, { ground, contacts, hands, dt })));
  // (each skinned mesh's skin at a pose's out, engine-neutral)
  const skinFrom = (out) => { const pose = flatPose(out, posePlaces(binding.names)); return (mesh) => skinOfPose(pose, binds.get(mesh).binds, binds.get(mesh).boneOf); };
  // (ghost: the bones set to a pose of its own, the retarget's state kept for the character's next frame)
  const ghost = (world, ground, contacts) => place(binding.preview(world, options(ground, contacts), true));
  // (a canonical bone's node: the model's bone mapped to it)
  const nodeOf = (name) => nodes[binding.names.findIndex((n) => skeleton.map[n] === name)] ?? null;
  // (where a pose put each canonical bone's joint on the model, else where the motion has it: what props held by bones follow)
  const jointsOf = (out, joints) => binding.mapped.map((i, b) => out?.joints?.[i] ?? joints[b]);
  // (a finger bone by its hands part name, RightIndex1 to LeftPinky3: where the model has it now, in its own frame)
  const partOf = (part) => {
    const [, side, finger, k] = /^(Right|Left)([A-Z][a-z]+)([123])$/.exec(part) ?? [], node = side && byName.get(skeleton.chains[`${side.toLowerCase()}_${finger.toLowerCase()}`]?.bones?.[k - 1]);
    if (!node) return null;
    const line = []; for (let n = node; n; n = n.parent) line.unshift(n);
    line.forEach((n) => n.computeWorldMatrix(true));
    return { at: node.getAbsolutePosition().asArray(), turn: node.absoluteRotationQuaternion.asArray() };
  };
  return { skeleton: canonical, binding, nodeOf, jointsOf, partOf, pieces: piecesOf(meshes, skeleton), report: reportOf(skeleton), morphs: morphsOf(meshes), model: { meshes, pose, step, place, skinFrom, ghost, preview: (world, ground, contacts, fresh) => binding.preview(world, options(ground, contacts), fresh), show: (on) => meshes.forEach((m) => (m.isVisible = on)), fade: fader(meshes) } };
}
// A model's mesh pieces: each mesh's connected parts (its triangles joined through shared corners, vertices at one place
// welded), as a quiver's arrows or a belt's buckle are pieces of their own. Each: its id ("<mesh>:<n>"), how many
// vertices, its centre as the model file has it, and the canonical bone that moves most of it (the nearest mapped bone).
// hide(ids) draws the model without those, rewriting a mesh's triangles only when its hidden set changes.
export function piecesOf(meshes, skeleton) {
  const byMesh = meshes.flatMap((m, k) => {
    const positions = m.getVerticesData?.('position'), indices = m.getIndices?.(); if (!positions || !indices?.length) return [];
    const n = positions.length / 3, root = Array.from({ length: n }, (_, i) => i), find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
    const join = (a, b) => { a = find(a); b = find(b); if (a !== b) root[a] = b; };
    const at = new Map();
    for (let i = 0; i < n; i++) { const key = `${positions[3 * i].toFixed(5)},${positions[3 * i + 1].toFixed(5)},${positions[3 * i + 2].toFixed(5)}`; if (at.has(key)) join(i, at.get(key)); else at.set(key, i); }
    for (let t = 0; t < indices.length; t += 3) { join(indices[t], indices[t + 1]); join(indices[t], indices[t + 2]); }
    const bones = m.skeleton?.bones ?? [], joints = m.getVerticesData('matricesIndices'), weights = m.getVerticesData('matricesWeights');
    const canonicalOf = (b) => { for (let bone = bones[b]; bone; bone = bone.getParent()) { const c = skeleton?.map?.[bone.name]; if (c) return c; } return null; };
    const islands = new Map();
    for (let i = 0; i < n; i++) {
      const r = find(i), p = islands.get(r) ?? islands.set(r, { vertices: [], sum: [0, 0, 0], bones: new Map() }).get(r);
      p.vertices.push(i); for (let c = 0; c < 3; c++) p.sum[c] += positions[3 * i + c];
      if (joints && weights) { let best = 0; for (let c = 1; c < 4; c++) if (weights[4 * i + c] > weights[4 * i + best]) best = c; const b = joints[4 * i + best]; p.bones.set(b, (p.bones.get(b) ?? 0) + 1); }
    }
    const pieces = [...islands.values()].map((p, j) => ({ id: `${k}:${j}`, vertices: p.vertices.length, centre: p.sum.map((v) => v / p.vertices.length),
      bone: p.bones.size ? canonicalOf([...p.bones].sort((a, b) => b[1] - a[1])[0][0]) : null, members: p.vertices }));
    return [{ mesh: m, indices: Array.from(indices), pieces }];
  });
  // (each mesh drawn from its base triangles, its own until a geometry stack gives it others: rebase)
  let hidden = '', gone = new Set();
  const draw = (m) => {
    const out = new Set(m.pieces.filter((p) => gone.has(p.id)).flatMap((p) => p.members)), kept = [], base = m.base ?? m.indices;
    for (let t = 0; t < base.length; t += 3) if (!out.has(base[t])) kept.push(base[t], base[t + 1], base[t + 2]);
    m.mesh.setIndices(kept);
  };
  const hide = (ids) => {
    const key = [...ids].sort().join(' '); if (key === hidden) return; hidden = key;
    gone = new Set(ids); byMesh.forEach(draw);
  };
  const entryOf = (mesh) => byMesh.find((m) => m.mesh === mesh);
  const indicesOf = (mesh) => entryOf(mesh) && [...entryOf(mesh).indices];
  const rebase = (mesh, indices) => { const m = entryOf(mesh); if (!m) return mesh.setIndices(indices); m.base = indices; draw(m); };
  // measure(frameOf): the pieces as the model draws them now, each vertex in the frame of the piece's own bone (frameOf(bone),
  // { at, turn } in the engine's axes): each piece's `ends`, its two vertices farthest apart along its longest side,
  // for nodes to place it by; geometry(ids), those pieces' triangles in that frame, for a prop of them
  const list = byMesh.flatMap((m) => m.pieces.map(({ members, ...p }) => p)), local = new Map();
  const measure = (frameOf) => {
    const b = B(), v = new b.Vector3();
    for (const { mesh, pieces } of byMesh) {
      mesh.computeWorldMatrix(true); mesh.skeleton?.prepare(true);
      const pos = mesh.getPositionData(true, true), nor = mesh.getNormalsData(true, true), world = mesh.getWorldMatrix();
      for (const p of pieces) {
        const f = p.bone && frameOf(p.bone); if (!f) continue;
        const back = b.Quaternion.FromArray(f.turn).invert(), toLocal = (x, y, z, normal) => {
          v.copyFromFloats(x, y, z); if (normal) b.Vector3.TransformNormalToRef(v, world, v); else b.Vector3.TransformCoordinatesToRef(v, world, v);
          if (!normal) v.subtractInPlace(b.Vector3.FromArray(f.at)); else v.normalize();
          return v.applyRotationQuaternionInPlace(back).asArray();
        };
        const points = p.members.map((i) => toLocal(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2])), normals = p.members.map((i) => toLocal(nor[3 * i], nor[3 * i + 1], nor[3 * i + 2], true));
        p.members.forEach((i, k) => local.set(`${mesh.uniqueId}:${i}`, [points[k], normals[k]]));
        const side = [0, 1, 2].reduce((best, c) => { const span = (k) => Math.max(...points.map((q) => q[k])) - Math.min(...points.map((q) => q[k])); return span(c) > span(best) ? c : best; }, 0);
        const ends = [points.reduce((a, q) => (q[side] < a[side] ? q : a)), points.reduce((a, q) => (q[side] > a[side] ? q : a))];
        Object.assign(list.find((l) => l.id === p.id), { ends });
      }
    }
    list.measured = true;
  };
  const geometry = (ids) => {
    const want = new Set(ids), positions = [], normals = [], uvs = [], indices = [];
    let material = null;
    for (const { mesh, indices: all, pieces } of byMesh) {
      const members = new Set(pieces.filter((p) => want.has(p.id)).flatMap((p) => p.members)); if (!members.size) continue;
      const uv = mesh.getVerticesData('uv'), at = new Map();
      material ??= mesh.material;
      const add = (i) => {
        if (at.has(i)) return at.get(i);
        const [q, n] = local.get(`${mesh.uniqueId}:${i}`) ?? [[0, 0, 0], [0, 1, 0]];
        at.set(i, positions.length / 3); positions.push(...q); normals.push(...n); uvs.push(uv?.[2 * i] ?? 0, uv?.[2 * i + 1] ?? 0);
        return at.get(i);
      };
      for (let t = 0; t < all.length; t += 3) if (members.has(all[t])) indices.push(add(all[t]), add(all[t + 1]), add(all[t + 2]));
    }
    return { positions, normals, uvs, indices, material };
  };
  return { list, hide, measure, geometry, indicesOf, rebase };
}

// A model's morph targets by name, written as ARKit's are (eyeBlink_L, EyeBlinkLeft and eyeblinkleft are one), so a
// frame's shapes (by ARKit name) play on any model whose targets carry those names
export const shapeKey = (name) => name.replace(/[_.\s-]?L$/, 'Left').replace(/[_.\s-]?R$/, 'Right').toLowerCase().replace(/[^a-z0-9]/g, '');
export function morphsOf(meshes) {
  const byName = new Map();
  for (const m of meshes) {
    const manager = m.morphTargetManager; if (!manager) continue;
    for (let i = 0; i < manager.numTargets; i++) { const t = manager.getTarget(i), key = shapeKey(t.name); byName.set(key, [...(byName.get(key) ?? []), t]); }
  }
  return { byName, played: new Set() };
}
// a frame's shapes ({ name: 0 to 1 }) on a bound character's morph targets; a target no longer played goes back to 0
export function applyShapes({ morphs }, shapes) {
  if (!morphs?.byName.size) return;
  const now = new Set();
  for (const [name, v] of Object.entries(shapes ?? {})) for (const t of morphs.byName.get(shapeKey(name)) ?? []) { t.influence = v; now.add(t); }
  for (const t of morphs.played) if (!now.has(t)) t.influence = 0;
  morphs.played = now;
}

// a Frame's pose on a bound character, its root at `at` turned to `heading`, standing on `ground` (a height or
// (x, z) => height), its limb ends landing where the Frame's contacts are and its fingers as `hands` asks (the Mocap layer's)
export function applyPose({ skeleton, model }, pose, at, heading, ground = 0, contacts = {}, hands = null, dt = undefined) {
  return model.pose(worldPose(skeleton, pose, at, heading), ground, contacts, hands, dt);
}
// a Frame's pose as applyPose would pose the character, the character left as it is: its joints, for a ghost over it
// (fresh: as a first pose, none before it carried over, as a ghost of another moment is)
export function previewPose({ skeleton, model }, pose, at, heading, ground = 0, contacts = {}, fresh = false) {
  return model.preview(worldPose(skeleton, pose, at, heading), ground, contacts, fresh);
}

// a Frame's pose set on a bound character's bones as a pose of its own, for a ghost baked from them (playground/onion.js)
export function ghostPose({ skeleton, model }, pose, at, heading, ground = 0, contacts = {}) {
  return model.ghost(worldPose(skeleton, pose, at, heading), ground, contacts);
}

// A character swapped for another in one frame: its glTF loaded out of the scene (loadAside) and bound, then put in
// hidden, casting shadows, with its shaders compiled (readyAside), so it draws on the frame its model shows; let go
// with all it brought (disposeAside).
export const loadAside = (scene, url) => B().LoadAssetContainerAsync(url, scene, { pluginExtension: '.glb' });
export async function readyAside(loaded, shadows = null) {
  loaded.addAllToScene();
  loaded.meshes.forEach((m) => { m.isVisible = false; shadows?.addShadowCaster(m); });
  await Promise.all(loaded.meshes.filter((m) => m.material && m.subMeshes?.length).map((m) => m.material.forceCompilationAsync(m)));
}
export function disposeAside(loaded, shadows = null) {
  loaded.meshes.forEach((m) => shadows?.removeShadowCaster(m));
  loaded.dispose();
}

// a loaded glTF's Skeleton, detected from its bones: the rig a model plays without a Skeleton block of its own
export const modelSkeleton = (loaded) => detectSkeleton(rigOf(loaded));
// a loaded glTF's skin as a rig (skeleton.js rigFromGltf reads the file alike): each bone's rest in the root's space,
// the space of the first bone's parent, and the floor under its meshes
export function rigOf(loaded) {
  const root = loaded.meshes[0], inRoot = (n) => { n.computeWorldMatrix(true); return n.getWorldMatrix().multiply(root.getWorldMatrix().clone().invert()); };
  const restOf = (n) => { const s = new (B().Vector3)(), r = new (B().Quaternion)(), p = new (B().Vector3)(); inRoot(n).decompose(s, r, p); return { at: p.asArray(), rotation: r.asArray(), scale: s.x }; };
  const nodes = loaded.skeletons[0].bones.map((b) => b.getTransformNode()), order = [...nodes].sort((a, b) => depthOf(a) - depthOf(b));
  const bones = order.map((n) => ({ name: n.name, parent: order.indexOf(n.parent), ...restOf(n) }));
  const floor = Math.min(...loaded.meshes.filter((m) => m.skeleton).map((m) => m.getBoundingInfo().boundingBox.minimumWorld.y));
  return { bones: bones.map(({ scale, ...b }) => b), armature: order[0].parent && order[0].parent !== root ? restOf(order[0].parent) : { at: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 }, floor };
}
const depthOf = (n) => (n.parent ? 1 + depthOf(n.parent) : 0);
// a node's turn into the world as rows (p_world = rows p), scale taken out: Babylon's matrices take row vectors
function linearOf(node) {
  const m = node.computeWorldMatrix(true).asArray();
  return [0, 1, 2].map((i) => { const r = [m[i], m[4 + i], m[8 + i]], l = Math.hypot(...r); return r.map((v) => v / l); });
}
// faded below 1: drawn blended, its own depth laid first so it does not show through itself (glTF's opaque materials
// ignore visibility otherwise)
function fader(meshes) {
  const opaque = new Map(meshes.filter((m) => m.material).map((m) => [m.material, m.material.transparencyMode]));
  let faded = 1;
  return (v) => {
    if (v === faded || (v < 1 && Math.abs(v - faded) < 0.01)) return; faded = v;
    for (const [mat, mode] of opaque) { mat.transparencyMode = v < 1 ? B().Material.MATERIAL_ALPHABLEND : mode; mat.needDepthPrePass = v < 1; }
    meshes.forEach((m) => (m.visibility = v));
  };
}

// debug drawing: the motion skeleton as lines, and marks where the world was asked (hits and their normals)
export function debugDraw(scene) {
  const lines = (name, segments, existing) => B().MeshBuilder.CreateLineSystem(name, { lines: segments.map((s) => s.map(v3)), updatable: true, instance: existing }, scene);
  let bones = null, marks = null;
  return {
    skeleton({ parents }, joints) { bones = lines('debug skeleton', parents.flatMap((p, j) => (p < 0 ? [] : [[joints[p], joints[j]]])), bones); },
    hits(list) { marks?.dispose(); marks = lines('debug hits', list.map((h) => [h.at, h.at.map((v, k) => v + (h.normal?.[k] ?? 0) * 0.3)])); },
    dispose() { bones?.dispose(); marks?.dispose(); bones = marks = null; },
  };
}

// A packaged Character (game/character.js GameCharacter) on a game's glTF, run as Babylon runs its behaviours: asked
// `intent` and stepped before each render by the scene's clock (autoUpdate; else update(dt)), its root motion moving
// the model, its events, its steps and its swaps (a newer package taken as it plays) as Observables. Made as the game
// loads, it makes the Character's move data then (ready; else its frames make it in their spare time). Its Body (cloth,
// braids, Wearables) is built a few ms a frame and drawn once built.
export class AyaCharacter {
  constructor(scene, loaded, character, { world = babylonWorld(scene), autoUpdate = true, ready = true } = {}) {
    Object.assign(this, { scene, loaded, character, world, intent: { velocity: [0, 0] } });
    if (ready) character.prepare();
    const O = B().Observable;
    this.onEventObservable = new O(); this.onStepObservable = new O(); this.onSwapObservable = new O();
    this.bind();
    this.stops = [character.on('event', (e) => this.onEventObservable.notifyObservers(e))];
    this.stops.push(character.on('swap', (e) => { if (e.how === 'reloaded') this.bind(); this.onSwapObservable.notifyObservers(e); }));
    if (autoUpdate) this.observer = scene.onBeforeRenderObservable.add(() => this.update(frameTime(scene)));
  }
  bind() {
    const { model, data } = this.character.pkg;
    this.bound = bindSkeleton(this.loaded, model.skeleton, undefined, null, data.skeleton ?? undefined);
    this.character.dress(this.bound.pieces.list);
    this.body?.dispose(); this.face?.dispose();
    this.body = this.face = null;
    // (its face first, as its Body draws what the face leaves of the model's meshes)
    const { bound } = this;
    babylonFace(this.character, bound).catch((e) => { console.warn(`aya: its face does not play: ${e.message}`); return null; }).then((face) => {
      if (bound !== this.bound || this.disposed) return;
      this.face = face; this.body = babylonBody(this.character, this.loaded, this.scene, bound.pieces.rebase); this.building = true;
    });
  }
  // the model's bone node for an Aya part (RightWrist) or by its own name, null when it has none: where a held thing goes
  bone(name) { return this.bound.nodeOf(name) ?? this.loaded.skeletons[0]?.bones.find((b) => b.name === name)?.getTransformNode() ?? null; }
  update(dt) {
    const frame = this.character.update(dt, this.intent, this.world), c = this.character;
    const bones = worldPose(c.pkg.model.skeleton, c.pose, c.at, c.heading), posed = this.bound.model.step(bones, this.world.ground, c.contacts, null, dt);
    flatPose(posed, c.posed ??= posePlaces(this.bound.binding.names));
    this.bound.pieces.hide(frame.hidden ?? []);
    drawProps(this, this.scene, frame.props, { names: c.pkg.model.skeleton.names, ...bones, joints: this.bound.jointsOf(posed, bones.joints), part: this.bound.partOf, pieces: this.bound.pieces, file: (asset) => (c.pkg.base ? new URL(propFile(asset), c.pkg.base).href : asset) });
    const until = performance.now() + BUILDING;
    if (this.building) this.building = this.body.build(() => performance.now() > until);
    this.face?.step(frame);
    this.body?.step(dt);
    this.onStepObservable.notifyObservers(frame);
    return frame;
  }
  get position() { return B().Vector3.FromArray(this.character.at); }
  get heading() { return this.character.heading; }
  get state() { return this.character.state; }
  dispose() { this.scene.onBeforeRenderObservable.remove(this.observer); this.stops.forEach((stop) => stop()); this.disposed = true; this.body?.dispose(); this.face?.dispose(); disposeProps(this); }
}
// (ms a frame its Body is built in)
const BUILDING = 4;
