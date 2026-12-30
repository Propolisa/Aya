// The player's world (navigation.md): a scene of Aya's (src/scenes, ?world=) laid out with the queries the body and
// navigation ask of it, and drawn into the scene. A fourth, ?world=level, is a level the page gives as
// viewport.level ({ boxes, start }, as Aya's Gym makes one). A world is built into the scene and let go with all
// it added (makeWorld, dispose), so the page changes worlds in place.
import { STEP } from '../motion/synth.js';
import { SCENES, sceneOf, tilesOf, LOOKS } from '@/scenes/index.js';
import { markupTags } from '@/scenes/markup.js';
import { lookOf } from '@/scenes/look.js';
import { materialsOf, lightLook, shadowsFor, underwaterLook } from '@/engines/babylon/look.js';
import { viewport } from './stage.js';
const V = () => BABYLON.Vector3;
export const KINDS = [...SCENES.map((scene) => scene.id), 'level'];
export const kindOf = (name) => (KINDS.includes(name) ? name : 'park');
// the world the page opens on
export const KIND = kindOf(new URLSearchParams(globalThis.location?.search ?? '').get('world'));
const SEAT_TOP = 0.33, SWIM = 1.25, BIN = 4, binKey = (i, j) => i * 4096 + j;
const inside = (b, x, z) => { const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.x, dz = z - b.z, u = dx * c - dz * s, w = dx * s + dz * c; return Math.abs(u) <= b.width / 2 && Math.abs(w) <= b.depth / 2; };
const overlaps = (b, x, z, r) => { const c = Math.abs(Math.cos(b.yaw)), s = Math.abs(Math.sin(b.yaw)), hx = (b.width * c + b.depth * s) / 2, hz = (b.width * s + b.depth * c) / 2; return Math.abs(x - b.x) < hx + r - 1e-6 && Math.abs(z - b.z) < hz + r - 1e-6; };

// A world laid out, the scene `kind` (for a level, its `level`): its ground, boxes, chairs, markup, things, water and start, and
// the queries the body and navigation ask of them.
// boxes: { x, z, width, depth, height (its top, absolute), yaw, look, tags (markup, traversal.js) }
function layOut(kind, level) {
  const scene = sceneOf(kind, level), terrainHeight = scene.terrain;
  // chairs: a seat SEAT_TOP m up (the recorded chair's), the sitter facing `yaw`, and a back; both in the collision ground
  // as boxes but not traversal obstacles: walked into, a chair stops the body, and the action button sits on it
  // (zones, links: markup, traversal.js; touches: things to reach and touch, { x, y, z, name }; items: things to pick up and carry, { x, z, size: [w, h, d], name })
  const BOXES = [], CHAIRS = [], ZONES = [], LINKS = [], TOUCHES = [], ITEMS = [], ANCHORS = [], DECOR = [];
  const add = (cx, cz, width, depth, height, look = 'stone', tags = null, yaw = 0) => BOXES.push({ x: cx, z: cz, width, depth, height: terrainHeight(cx, cz) + height, yaw, look, tags });
  const chair = (x, z, yaw) => {
    const g = terrainHeight(x, z), f = [Math.sin(yaw), Math.cos(yaw)]; CHAIRS.push({ x, z, yaw, top: g + SEAT_TOP });
    BOXES.push({ x, z, width: 0.42, depth: 0.42, height: g + SEAT_TOP, yaw, seat: true, look: 'wood', tags: { parkour: false } }, { x: x - f[0] * 0.19, z: z - f[1] * 0.19, width: 0.42, depth: 0.04, height: g + SEAT_TOP + 0.45, yaw, seat: true, look: 'wood', tags: { parkour: false } });
  };
  scene.build({ box: add, chair, zone: (z) => ZONES.push(z), link: (l) => LINKS.push(l), touch: (t) => TOUCHES.push(t), item: (t) => ITEMS.push(t), anchor: (a) => ANCHORS.push(a), decor: (d) => DECOR.push(d) });
  const start = scene.start;
  // the boxes binned by the BIN m cells their footprint overlaps (as collision broadphases do), so a query looks at a few
  const bins = new Map();
  BOXES.forEach((b, n) => { const r = Math.hypot(b.width, b.depth) / 2; for (let i = Math.floor((b.x - r) / BIN); i <= Math.floor((b.x + r) / BIN); i++) for (let j = Math.floor((b.z - r) / BIN); j <= Math.floor((b.z + r) / BIN); j++) (bins.get(binKey(i, j)) ?? bins.set(binKey(i, j), []).get(binKey(i, j))).push(n); });
  // water (the scene's bodies of water), each { name, level(x, z), contains(x, z) }: the surface's level at (x, z)
  // or null; water carries the body, its support never more than SWIM m under the surface (it wades chest deep, swimming
  // once there are motions for it)
  const WATER = scene.water ?? [];
  const waterAt = (x, z) => { for (const w of WATER) if (w.contains(x, z)) return w.level(x, z); return null; };
  const floorAt = (x, z) => { const t = terrainHeight(x, z), w = waterAt(x, z); return w === null ? t : Math.max(t, w - SWIM); };
  // the surface at (x, z): its height (the terrain, or the top of the highest box standing there) and the box it is the
  // top of (its index in boxes, -1 for the terrain)
  const surfaceAt = (x, z) => { let h = floorAt(x, z), box = -1; for (const n of bins.get(binKey(Math.floor(x / BIN), Math.floor(z / BIN))) ?? []) { const b = BOXES[n]; if (b.height > h && inside(b, x, z)) { h = b.height; box = n; } } return [h, box]; };
  const groundAt = (x, z) => surfaceAt(x, z)[0];
  // the surface over the square cell of half size `r` about (x, z), as navigation voxelizes the world conservatively: the
  // terrain at its centre or the top of the highest box any part of the cell overlaps (so a rail thinner than a cell is
  // never missed between samples), and that box
  const surfaceOver = (x, z, r) => {
    let h = floorAt(x, z), box = -1; const seen = new Set();
    for (let i = Math.floor((x - r) / BIN); i <= Math.floor((x + r) / BIN); i++) for (let j = Math.floor((z - r) / BIN); j <= Math.floor((z + r) / BIN); j++) for (const n of bins.get(binKey(i, j)) ?? []) { if (seen.has(n)) continue; seen.add(n); const b = BOXES[n]; if (b.height > h && overlaps(b, x, z, r)) { h = b.height; box = n; } }
    return [h, box];
  };
  // whether the surface (ground and boxes) falls by an edge (more than EDGE within one 5 cm step) going from a to b: a
  // ledge between them, where a slope has none
  const edgeBetween = ([ax, az], [bx, bz]) => {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.05), at = (k) => surfaceAt(ax + (bx - ax) * k / n, az + (bz - az) * k / n)[0];
    for (let k = 1; k <= n; k++) if (at(k - 1) - at(k) > EDGE) return true;
    return false;
  };
  const dropAhead = (x, z, way) => {
    const here = groundAt(x, z), at = (d) => groundAt(x + way[0] * d, z + way[1] * d);
    for (let d = 0.05; d <= DROP_REACH; d += 0.05) { const h = at(d) - here; if (at(d - 0.05) - at(d) > EDGE && h < -DROP && at(d + ROOM) - at(d) < STEP_UP) return { height: h, distance: d }; }
    return { height: 0, distance: DROP_REACH };
  };
  return { kind, scene, start, extent: scene.extent, terrain: terrainHeight, boxes: BOXES, chairs: CHAIRS, zones: ZONES, links: LINKS, touches: TOUCHES, items: ITEMS, anchors: ANCHORS, decor: DECOR, water: WATER, waterAt, groundAt, surfaceAt, surfaceOver, edgeBetween, dropAhead };
}
// the world contract (navigation.md): the traversal query, run as traversal systems run one, by tracing rays against
// the world's obstacle meshes (any mesh with metadata.obstacle), so it reads whatever shape is there: a trace along the
// way at TRACE heights over the ground finds the nearest face within REACH m and its normal; traces down just behind
// that face, stepping STRIDE m square into it, find its top and where the top ends (its depth), and the ground beyond.
// It gives (with the traces cast, for the overlay) the top's height over the ground here, the distance to the face, the depth, the height of the ground beyond
// (over the ground here), and the angle (radians) between the way and the face's normal; with none ahead, height 0
export const REACH = 3;
const TRACE = [0.25, 0.5, 0.8, 1.1, 1.5, 2], INSET = 0.05, STRIDE = 0.1, DEEP = 2.5, NONE = { height: 0, distance: REACH, depth: 0, beyond: 0, angle: 0 };
// (floor: the height the body stands at, which heights are taken from; the ground under it when not given)
function traceAhead(scene, { groundAt, terrain }, x, z, dir, floor = null) {
  const ground = floor ?? groundAt(x, z), solid = (m) => m.metadata?.obstacle;
  const traces = [], cast = (from, to, length) => { const r = scene.pickWithRay(new BABYLON.Ray(new (V())(...from), new (V())(...to), length), solid), hit = r?.hit ? r : null; traces.push([from, hit ? hit.pickedPoint.asArray() : from.map((v, k) => v + to[k] * length), !!hit]); return hit; };
  let face = null;
  for (const h of TRACE) { const r = cast([x, ground + h, z], [dir[0], 0, dir[1]], REACH); if (r && (!face || r.distance < face.distance)) face = r; }
  if (!face) return { ...NONE, traces };
  const n = face.getNormal(true), flat = Math.hypot(n.x, n.z) || 1, into = [-n.x / flat, -n.z / flat], p = face.pickedPoint, high = ground + TRACE.at(-1) + 0.5;
  const down = (k) => cast([p.x + into[0] * k, high, p.z + into[1] * k], [0, -1, 0], high - ground + 1)?.pickedPoint.y ?? null;
  const top = down(INSET); if (top === null) return { ...NONE, traces };
  // (a face no higher than STEP over the ground just before it is a stair's riser: walked, as the body walks steps, not
  // taken as a move however far below the body stands)
  if (top - groundAt(p.x - into[0] * INSET, p.z - into[1] * INSET) <= STEP) return { ...NONE, traces };
  let depth = INSET; while (depth < DEEP) { const y = down(depth + STRIDE); if (y === null || y < top - 0.05) break; depth += STRIDE; }
  const past = [p.x + into[0] * (depth + 0.3), p.z + into[1] * (depth + 0.3)], beyond = (down(depth + 0.3) ?? terrain(...past)) - ground;
  return { height: top - ground, distance: face.distance, depth, beyond, angle: Math.acos(Math.min(1, Math.abs(n.x * dir[0] + n.z * dir[1]) / flat)), traces, face: [p.x, top, p.z], into };
}
// a drop ahead along `way` from (x, z) within DROP_REACH m: an edge (the ground falling more than EDGE within one
// 5 cm step: a slope walks down, a ledge does not) to ground more than DROP below here with ROOM m to land on before it
// rises again (a slot between a roof and a wall is no drop), its fall (negative) and distance
const DROP_REACH = 1.5, DROP = 0.35, EDGE = 0.15, ROOM = 0.5, STEP_UP = 0.2;

// the scene's markup, as an engine adapter reads the world from it (metadata.tags): the ground, a box's markup (a seat's
// too), what is drawn to touch, carry or wade in, and the zones as unseen volumes
const tagged = (m, tags) => Object.assign(m, { metadata: { ...m.metadata, tags } });
const lookName = (b) => (LOOKS[b.look] ? b.look : 'stone');
const boxTags = (b) => [...(b.seat ? ['seat'] : []), ...markupTags(b.tags)], boxName = (b) => (b.seat ? 'a seat' : `${b.look} at ${b.x.toFixed(1)}, ${b.z.toFixed(1)}`);
const drawZones = (scene, zones) => { for (const z of zones) { const m = BABYLON.MeshBuilder.CreateBox(z.name, { width: z.x[1] - z.x[0], depth: z.z[1] - z.z[0], height: 2000 }, scene); m.position.set((z.x[0] + z.x[1]) / 2, 0, (z.z[0] + z.z[1]) / 2); Object.assign(tagged(m, ['zone', ...markupTags(z)]), { isPickable: false, isVisible: false }); } };
// the world as the page reads it: its layout, the traversal query on the scene, its shadows and the sun's follow
const queried = (scene, L, shadows = null, follow = () => {}) => ({ ...L, obstacleAhead: (x, z, dir, floor) => traceAhead(scene, L, x, z, dir, floor), shadows, follow });

// the things to touch drawn: a small glowing knob each, its light kept on the touch so a touch can flash it
function drawTouches(scene, mask, L, material) {
  for (const t of L.touches) {
    const m = BABYLON.MeshBuilder.CreateSphere(t.name, { diameter: t.post ? 0.14 : 0.09 }, scene); m.position.set(t.x, t.y, t.z); Object.assign(tagged(m, t.tags ?? ['touch']), { material: material('touch').clone('touch'), layerMask: mask, isPickable: false }); t.mesh = m;
    // (a raised hand on a post: the post from the ground up to it, drawn only)
    if (t.post) { const ground = L.groundAt?.(t.x, t.z) ?? 0, p = BABYLON.MeshBuilder.CreateCylinder(`${t.name} post`, { diameter: 0.06, height: t.y - ground }, scene); p.position.set(t.x, (t.y + ground) / 2, t.z); Object.assign(p, { material: material('steel'), layerMask: mask, isPickable: false }); }
  }
  // (bars laid by hand: a metal tube from end to end)
  for (const a of L.anchors.filter((a) => a.kind === 'bar')) { const m = BABYLON.MeshBuilder.CreateTube('bar', { path: [new BABYLON.Vector3(...a.from), new BABYLON.Vector3(...a.to)], radius: a.radius ?? 0.025 }, scene); Object.assign(m, { material: material('steel'), layerMask: mask, isPickable: false }); }
  // (things to carry: a crate each, on the ground where laid; at: its centre, moved as it is carried and set down)
  for (const t of L.items) { const [w, h, d] = t.size, m = BABYLON.MeshBuilder.CreateBox(t.name, { width: w, height: h, depth: d }, scene); t.at = [t.x, L.terrain(t.x, t.z) + h / 2, t.z]; t.yaw = 0; m.position.set(...t.at); Object.assign(tagged(m, ['item', t.name]), { material: material('crate'), layerMask: mask, isPickable: false }); t.mesh = m; }
}
// (water: a quad per WATER_CELL m cell whose centre is in a body of water, at that body's level, blue and see-through)
const WATER_CELL = 1;
function drawWater(scene, mask, { water, waterAt, extent }, material) {
  if (!water.length) return;
  const positions = [], indices = [], c = WATER_CELL / 2;
  for (let x = -extent + c; x < extent; x += WATER_CELL) for (let z = -extent + c; z < extent; z += WATER_CELL) {
    const y = waterAt(x, z); if (y === null) continue; const n = positions.length / 3;
    positions.push(x - c, y, z - c, x + c, y, z - c, x + c, y, z + c, x - c, y, z + c); indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const m = new BABYLON.Mesh('water', scene), normals = []; BABYLON.VertexData.ComputeNormals(positions, indices, normals);
  Object.assign(new BABYLON.VertexData(), { positions, indices, normals }).applyToMesh(m);
  Object.assign(tagged(m, ['water']), { material: material('water'), layerMask: mask, isPickable: false });
}
// (decor, drawn only: tree crowns, one instance of a low sphere each, and rings, a closed tube through their points)
function drawDecor(scene, mask, L, material) {
  for (const d of L.decor.filter((r) => r.shape === 'ring')) Object.assign(ringOf(scene, d), { material: material(d.look ?? 'metal'), layerMask: mask, isPickable: false });
  const crowns = L.decor.filter((d) => d.shape === 'crown'); if (!crowns.length) return;
  const crown = BABYLON.MeshBuilder.CreateSphere('crown', { diameter: 1, segments: 6 }, scene);
  Object.assign(crown, { material: material('leaves'), layerMask: mask, isPickable: false, isVisible: false });
  for (const d of crowns) { const m = crown.createInstance('crown'); m.position.set(...d.at); m.scaling.set(d.size, d.size * 0.8, d.size); Object.assign(m, { layerMask: mask, isPickable: false }); }
}
const ringOf = (scene, d) => BABYLON.MeshBuilder.CreateTube('ring', { path: [...d.points, d.points[0]].map((p) => new BABYLON.Vector3(...p)), radius: d.radius ?? 0.05, tessellation: 8 }, scene);
// a scene drawn in its look (scenes/look.js): its sky, fog, sun and shadows (the page's quality), terrain (coloured by
// what it is when the scene says), boxes by their look, water, things and decor
// what casts shadows once they are on again: the boxes and the characters, not the ground
const castsShadow = (m) => m.receiveShadows && !m.metadata?.tags?.includes('ground');
function drawWorld(scene, mask, L) {
  const look = lookOf(L.scene, viewport.shadows), material = materialsOf(scene, look), { sun, shadows } = lightLook(scene, look), color = L.scene.color;
  // (the ground in tiles as the scene lays them, each coloured by what it is)
  for (const { x: [x0, x1], z: [z0, z1], cell } of tilesOf(L.scene)) {
    const w = x1 - x0, d = z1 - z0;
    // (placed by its position, its points only raised, so the ground mesh answers heights itself)
    const tile = BABYLON.MeshBuilder.CreateGround('terrain', { width: w, height: d, subdivisionsX: Math.round(w / cell), subdivisionsY: Math.round(d / cell), updatable: true }, scene), pos = tile.getVerticesData(BABYLON.VertexBuffer.PositionKind), cx = x0 + w / 2, cz = z0 + d / 2;
    tile.position.set(cx, 0, cz);
    for (let i = 0; i < pos.length; i += 3) pos[i + 1] = L.terrain(pos[i] + cx, pos[i + 2] + cz);
    tile.updateVerticesData(BABYLON.VertexBuffer.PositionKind, pos); const normals = []; BABYLON.VertexData.ComputeNormals(pos, tile.getIndices(), normals); tile.updateVerticesData(BABYLON.VertexBuffer.NormalKind, normals);
    if (color) tile.setVerticesData(BABYLON.VertexBuffer.ColorKind, Float32Array.from({ length: pos.length / 3 * 4 }, (_, i) => (i % 4 === 3 ? 1 : color(pos[(i >> 2) * 3] + cx, pos[(i >> 2) * 3 + 2] + cz)[i % 4])));
    tile.refreshBoundingInfo(); Object.assign(tagged(tile, ['ground']), { material: material('ground'), receiveShadows: true, layerMask: mask });
  }
  drawWater(scene, mask, L, material); drawDecor(scene, mask, L, material); drawTouches(scene, mask, L, material);
  for (const b of L.boxes) {
    const base = look.floor ?? Math.min(...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([dx, dz]) => L.terrain(b.x + dx * b.width / 2, b.z + dz * b.depth / 2))) - 1;
    const m = BABYLON.MeshBuilder.CreateBox(boxName(b), { width: b.width, depth: b.depth, height: b.height - base }, scene);
    Object.assign(m, { material: material(lookName(b)), receiveShadows: true, layerMask: mask, metadata: { obstacle: !b.seat, tags: boxTags(b) } }); m.position.set(b.x, (b.height + base) / 2, b.z); m.rotation.y = b.yaw; shadows?.addShadowCaster(m);
  }
  drawZones(scene, L.zones);
  const world = queried(scene, L, shadows);
  world.underwater = underwaterLook(scene, look, L.waterAt);
  // another shadow quality swapped in, its casters kept
  world.setShadows = (quality) => {
    const casters = world.shadows?.getShadowMap().renderList.slice() ?? scene.meshes.filter(castsShadow);
    world.shadows?.dispose(); world.shadows = shadowsFor(sun, lookOf(L.scene, quality).shadows);
    for (const m of casters) world.shadows?.addShadowCaster(m);
  };
  return world;
}
// what a build adds to the scene, let go with dispose(): its meshes, materials, textures and lights (a light's shadows
// with it), and the sky and fog it set
const OWNED = ['meshes', 'materials', 'multiMaterials', 'textures', 'lights', 'transformNodes', 'geometries'];
function owned(scene, build) {
  const before = Object.fromEntries(OWNED.map((k) => [k, new Set(scene[k])]));
  const sky = { clearColor: scene.clearColor.clone(), fogMode: scene.fogMode, fogDensity: scene.fogDensity, fogColor: scene.fogColor.clone() };
  const world = build(), added = Object.fromEntries(OWNED.map((k) => [k, scene[k].filter((x) => !before[k].has(x))])), meshes = new Set(added.meshes);
  const dispose = () => {
    world.shadows?.dispose(); world.underwater?.();
    for (const k of OWNED) for (const x of added[k]) if (scene[k].includes(x)) x.dispose();
    Object.assign(scene, sky);
  };
  return Object.assign(world, { owns: (m) => meshes.has(m), dispose });
}
// the world `kind` (a level's `level`) drawn on the layers `mask`; the meshes already in the scene that take shadows
// (the characters) cast them in its sun
export function makeWorld(scene, mask, kind = KIND, level = viewport.level) {
  const L = layOut(kind, level), world = owned(scene, () => drawWorld(scene, mask, L));
  if (world.shadows) for (const m of scene.meshes) if (m.receiveShadows && !world.owns(m)) world.shadows.addShadowCaster(m);
  // (all it laid but the items carried about stays put: its placement is not worked out again each frame)
  for (const m of scene.meshes) if (world.owns(m) && !m.metadata?.tags?.includes('item')) m.freezeWorldMatrix();
  return world;
}
