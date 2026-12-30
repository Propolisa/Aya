// The cloth solver: AVBD (avbd/, vendored) over an asset (asset.js), every Body's entries instance ranges in one pooled
// world of points a scene. The skinned mesh is the target and the cloth a bounded deviation from it: each particle's
// anchor is its skinned place, pinned ones sit on it, free ones keep within their pin times Max Distance of it and never
// sink past the Backstop, and only a share of the body's own motion reaches them (inertia). Coupling is one way: nothing
// here changes the motion. A frame too long, a jump or a scrub puts it back on its skinned pose.
//
// A frame's input: { dt, skin (each joint's bind-to-world matrix, 16 column-major a joint), gravity and wind (world,
// m/s² and m/s) }; settings as the Cloth kind's with its Fabric's values. Here alone Aya's settings become rows: a pin
// times Max Distance a tether radius, its long range tethers attachments, a Fabric's Stretch its edge springs and Bending its hinges, Shape a target stiffness, Lies On
// collision groups, Quality steps a frame.
import { PointWorld } from './avbd/world.js';
import { storeOf } from './avbd/layout.js';
import { BEND_LENGTH, BEND_PAIR } from './fabrics.js';
import { placedProgram, placedScene, slotSkins, bodyCollider, conesPart, placedCapsules, shapesOf } from '../collider.js';
import { SDF_HOST } from './sdf-host.js';
import { standsOf } from './solid.js';

const MOST_TIME = 1 / 30, MOST_ROD_TIME = 1 / 10, JUMP = 0.75, FORGOTTEN = Math.log(100), TURN = 1.2, QUIET = 1e-4, DROWSY = 30, SLACK = 1.02, COLLIDER = 1, ITERATIONS = 3, RAMP = 2e8, ROD_RAMP = 1e4;

// (Math.hypot is slow in the hot loops)
const length = (x, y, z) => Math.sqrt(x * x + y * y + z * z);

// an edge's spring per Stretch modulus on an equilateral mesh (Van Gelder), a strand's bend pair per Bending, and the
// density asset masses are built at; a hinge's stiffness is Bending times its weight |e|² / (A1 + A2) (discrete shells)
const EDGE = Math.sqrt(3) / 2, STRAND = BEND_PAIR / BEND_LENGTH ** 2, DENSITY = 0.25;
// Shape 0 to 1 as a spring back to the skinned shape ringing at 0.5 to 30 Hz, whatever the particle weighs
const shapeOf = (shape, mass) => (shape > 0 ? mass * (2 * Math.PI * 0.5 * 60 ** shape) ** 2 : 0);
// Quality as steps a frame, of ITERATIONS each
const stepsOf = (quality) => Math.max(1, Math.round(quality / 2));
// (the store's contact margin, m, beyond a cloth's thickness)
const MARGIN = 0.005;
// a frame's steps: Quality's (for each of the `frames` of 1/60 s it lasts where strands step), split further while any shape near a cloth moves past it more than its contact reach
// (thickness and margin) a step, to at most twice Quality's for each of those frames: in longer steps an arm swung down left its sleeve
const substepsOf = (cloths, sweep, frames, rods) => {
  const quality = cloths.reduce((most, c) => Math.max(most, stepsOf(c.quality)), 1), timed = Math.max(1, Math.round(frames * quality)), base = rods ? timed : quality;
  const reach = cloths.reduce((least, c) => Math.min(least, c.thickness + MARGIN), Infinity);
  return Math.min(2 * Math.max(base, timed), Math.max(base, Math.ceil(sweep / reach)));
};
// each shape's bounding sphere in its bone's bind pose, and its bone's slot (as placed by the identity)
const spheresOf = (collider) => {
  const saved = collider.places.map((p) => p.args.transform.slice());
  collider.places.forEach((p) => p.args.transform.splice(0, 16, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
  const spheres = shapesOf(collider.scene).shapes.map(({ id, sphere }) => ({ slot: id, c: sphere.slice(0, 3), r: sphere[3] }));
  collider.places.forEach((p, k) => p.args.transform.splice(0, 16, ...saved[k]));
  return spheres;
};
// (a bind-pose point placed by the slot's matrix at k of m)
const placedAt = (m, k, a, e) => m[k + e] * a[0] + m[k + 4 + e] * a[1] + m[k + 8 + e] * a[2] + m[k + 12 + e];
// the most any of a Body's shapes moves this frame where it is near one of its cloths, beyond the frame's own move, which
// the cloth goes along with
const sweepNear = (body) => body.cloths.reduce((most, c) => (c.stepped ? Math.max(most, c.swept) : most), 0);
function sweptPast(cloth) {
  const { body } = cloth;
  if (!body.colliders || !body.last) return 0;
  body.spheres ??= spheresOf(body.colliders);
  return sweepPast(cloth, body.spheres, body.bodies, body.last);
}
// (near: within contact of the box around the cloth, or around where the skin puts it while a GPU tells nothing of its
// points. A shape's point d from its bounding sphere's centre moves by moved + turned d, furthest at a corner of the box
// that sphere shares with the cloth's: a thigh counts by its top under a hem, not by its knee)
function sweepPast(cloth, spheres, m, l) {
  const f = cloth.frame, at = toldOf(cloth.body.pool) ? cloth.x : cloth.anchors, box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let o = 0; o < at.length; o += 3) for (let e = 0; e < 3; e++) (box[e] = Math.min(box[e], at[o + e])), (box[3 + e] = Math.max(box[3 + e], at[o + e]));
  const along = (e, x, y, z) => f[e] * x + f[3 + e] * y + f[6 + e] * z, moved = [0, 0, 0], turned = new Array(9), now = [0, 0, 0], low = [0, 0, 0], high = [0, 0, 0];
  let most = 0;
  for (const { slot, c, r } of spheres) {
    const k = 16 * slot, was = [0, 1, 2].map((e) => placedAt(l, k, c, e)), size = m[k] ** 2 + m[k + 1] ** 2 + m[k + 2] ** 2;
    let turn = 0;
    for (let e = 0; e < 3; e++) {
      now[e] = placedAt(m, k, c, e); moved[e] = now[e] - along(e, ...was) - f[9 + e];
      for (let d = 0; d < 3; d++) {
        let kept = 0; for (let q = 0; q < 12; q += 4) kept += along(e, l[k + q], l[k + q + 1], l[k + q + 2]) * m[k + q + d];
        turned[3 * e + d] = (e === d ? 1 : 0) - kept / size; turn += turned[3 * e + d] ** 2;
      }
    }
    // (anywhere on it: a turn moves a point at r by no more than its matrix, taken whole, over the root of 2)
    const furthest = length(...moved) + Math.sqrt(turn / 2) * r, reach = cloth.thickness + MARGIN + furthest;
    if (furthest <= most) continue;
    for (let e = 0; e < 3; e++) { low[e] = Math.max(-r, box[e] - reach - now[e]); high[e] = Math.min(r, box[3 + e] + reach - now[e]); }
    if (low.some((v, e) => v > high[e])) continue;
    let corner = 0;
    for (let q = 0; q < 8; q++) {
      const d = low.map((v, e) => (q & (1 << e) ? high[e] : v)), by = (e) => moved[e] + turned[3 * e] * d[0] + turned[3 * e + 1] * d[1] + turned[3 * e + 2] * d[2];
      corner = Math.max(corner, length(by(0), by(1), by(2)));
    }
    most = Math.max(most, Math.min(furthest, corner));
  }
  return most;
}

// The pool: one world of points a scene (key) steps every Body's entries in, a Body an owner of instance ranges and of
// capsules. It steps once every Body in it has prepared (or one prepares again first: a warm-up), so a Body solved
// before the last of them draws the step before (as a GPU's read-back does).
const pools = new WeakMap(), rodPools = new WeakMap(), live = new Set(), alone = {};
export const poolOf = (key = alone) => pools.get(key) ?? pools.set(key, newPool(key)).get(key);
/** a scene's pool of strands as rods, apart from its cloths': solved whole, they need no steep ramp, and WebGL 2 solves none, so there they step on the CPU */
export const rodPoolOf = (key = alone, onShow = false) => rodPools.get(key) ?? rodPools.set(key, newPool(key, true, onShow)).get(key);
function newPool(key = alone, rods = false, onShow = false) {
  const pool = { rods, onShow, engine: key.getEngine?.() ?? null, points: new PointWorld({ gravity: [0, -9.81, 0], iterations: ITERATIONS, betaLin: rods ? ROD_RAMP : RAMP, colliders: SDF_HOST }), bodies: new Set(), ready: new Set(), next: 0, device: null, switching: null, ms: 0, steps: 0 };
  live.add(pool); place(pool);
  return pool;
}

// ---- where pools run: Auto or GPU (its scene's engine's: WebGPU's device, or WebGL 2's context, so drawing reads the
// store with no copy), or the CPU. A switch carries on from the state the pool is in; it holds still while it moves.
const device = { choice: 'auto', error: '', unplaced: 0 };
export function useSimulationDevice(choice) {
  if (choice === device.choice) return;
  device.choice = choice;
  for (const pool of live) place(pool);
}
// the GPU its host gives a scene's engine (Babylon's in kinds.js, a game engine's in its export): of(engine) a WebGPU
// device, a WebGL 2 context or a store of the engine's own, null for the CPU
let gpuOf = () => null;
export function useSimulationGpu(of) {
  gpuOf = of;
  for (const pool of live) place(pool);
}
// the CPU store its host gives a scene's engine (a game engine's native one in its export), null for the world's own
let cpuOf = () => null;
export function useSimulationCpu(of) {
  cpuOf = of;
  for (const pool of live) place(pool);
}
// (when a pool may go to its GPU: its programs take the whole card seconds to compile, so a host waits here while its
// cloths are not seen; a pool `onShow` is seen whatever it says)
let seen = () => null;
export function useSimulationWhen(when) { seen = when; }
const isGl = (gpu) => typeof WebGL2RenderingContext !== 'undefined' && gpu instanceof WebGL2RenderingContext;
// (whether the host hears of a pool's points as they play: always on the CPU, on a GPU while its world reads back)
const toldOf = (pool) => !pool.device || pool.device === cpuOf(pool.engine) || pool.points.readBack;
// (a GPU that errs or is lost hands every pool to the CPU until reload, carrying on, and says why: a lost context is
// often lost again as it rebuilds)
const watching = new WeakSet();
function watched(gpu) {
  if (!gpu || watching.has(gpu) || typeof gpu.load === 'function') return gpu;
  watching.add(gpu);
  if (isGl(gpu)) gpu.canvas.addEventListener('webglcontextlost', () => gpuFailed('WebGL 2 context lost'));
  else {
    gpu.lost.then((info) => gpuFailed(`lost: ${info.message || info.reason}`));
  }
  return gpu;
}
// (a scene's device draws much else, whose faults are not the pools': only what goes wrong in their own work counts)
function ownWork(gpu, work) {
  const scoped = typeof gpu?.pushErrorScope === 'function'; if (scoped) gpu.pushErrorScope('validation');
  work();
  if (scoped) gpu.popErrorScope().then((e) => e && gpuFailed(e.message), () => {});
}
export const simulationError = () => device.error;
function gpuFailed(reason) {
  if (device.error) return;
  device.error = reason.split('\n')[0];
  for (const pool of live) place(pool);
}
// (raw GL calls leave the engine's cached state stale)
const handBack = (pool) => isGl(pool.device) && pool.engine.wipeCaches(true);
function place(pool) {
  const gpu = device.choice !== 'cpu' && !device.error && watched(gpuOf(pool.engine)), want = (!(pool.rods && isGl(gpu)) && gpu) || cpuOf(pool.engine);
  if (want === (pool.switching ? pool.wanted : pool.device)) return;
  pool.wanted = want;
  pool.switching = (pool.switching ?? Promise.resolve()).then(async () => {
    if (want !== cpuOf(pool.engine) && !pool.onShow) await seen();
    const was = pool.device, lost = isGl(was) && was.isContextLost();
    // (a lost context holds no state to carry on from: its cloths start again from their skins)
    if (lost) { pool.points.gpu.destroy(); pool.points.gpu = null; }
    await pool.points.useDevice(want, () => isGl(want) && pool.engine.wipeCaches(true));
    pool.device = want;
    if (isGl(was) || isGl(want)) pool.engine.wipeCaches(true);
    // (a cloth not yet in the store takes its skinned pose as it joins)
    for (const b of pool.bodies) for (const c of b.cloths) if (lost || c.following) { c.following = false; if (c.id >= 0) reset(c); }
  }).finally(() => { pool.switching = null; });
}
// whether a pool with bodies is moving to its device, its cloths riding their skins meanwhile
export const switchingStores = () => [...live].some((pool) => pool.bodies.size && (pool.switching || pool.waits));
// (what joins a pool on a WebGPU device waits on its skin till the programs of the store it is in are built beside the frames, the rest stepping on)
const MAKING = 4;
function awaited({ points, switching }) {
  if (switching || !points.gpu?.ahead || !points.stale) return false;
  const until = performance.now() + MAKING; return points.prepare(() => performance.now() > until);
}
// What the pools run on and what a frame of them costs, as the Body shows it: their steps' time, or `spent`, a host's
// measure of its whole Body work a frame
export function simulationRun(spent = null) {
  let ms = 0, gpu = null, cpu = null, any = false;
  for (const pool of live) if (pool.bodies.size) { any = true; ms += pool.ms; if (pool.device === cpuOf(pool.engine)) cpu ??= pool.device; else gpu ??= pool.device; }
  if (!any) return null;
  ms = spent ?? ms;
  const on = gpu ? `GPU (${isGl(gpu) ? 'WebGL 2' : gpu.load ? 'native' : 'WebGPU'})` : cpu ? 'CPU (native)' : 'CPU';
  const wanted = device.error ? ` (GPU error: ${device.error})` : device.choice === 'gpu' && !gpu ? ' (no GPU engine here)' : '';
  const lost = device.unplaced ? `, put back on the skin ${device.unplaced} times for points with no place` : '';
  return { device: gpu ? 'GPU' : 'CPU', ms, text: `${on}${wanted}, ${ms.toFixed(2)} ms a frame${lost}` };
}
// The store as of a recent step, for the debug view, and a cloth's points in it: the CPU's own, WebGL 2's read back at
// once, WebGPU's copied into a store of its own a frame or so late (the host's arrays keep their writes)
// (ask false: what has landed, no new read begun)
export function probedStore(cloth, ask = true) {
  const pool = cloth.body.pool, w = pool.points;
  if (cloth.id < 0 || pool.switching || cloth.following) return null;
  const at = w.pointsOf(cloth.id);
  if (!pool.device) return { W: w.W, at };
  if (isGl(pool.device)) { w.gpu.sync(w); handBack(pool); return { W: w.W, at }; }
  if (pool.copy?.layout !== w.layout) pool.copy = { layout: w.layout, ...storeOf(w.layout, { dt: w.W.dt }), landed: false };
  const copy = pool.copy;
  if (ask) copy.reading ??= w.gpu.sync(copy).then(() => { copy.landed = true; copy.W.dt = w.W.dt; }).finally(() => { copy.reading = null; });
  return copy.landed ? { W: copy.W, at } : null;
}
// A Body in a pool: its entries' instances and its collider (collider.js bodyCollider; fitted capsules, bodyColliders',
// as their round cones; or null), which they keep off; bodies holds the skin matrix of each of its slots now (16 each)
export function createBody(given, pool = poolOf()) {
  const colliders = given?.scene || !given ? given : bodyCollider([conesPart(given)]);
  const slots = 16 * (colliders?.joints.length ?? 0);
  const body = { pool, owner: pool.next++, colliders, bodies: new Float64Array(slots), placed: false, last: null, between: new Float64Array(slots), cloths: [] };
  pool.bodies.add(body); live.add(pool);
  return body;
}
// (out of its pool for good, its instances with it)
export function dropBody(body) {
  for (const c of [...body.cloths]) dropCloth(c);
  if (body.colliders) body.pool.points.setColliders(body.owner, null);
  body.pool.points.shareOrigin(body.owner, null); body.pool.bodies.delete(body); body.pool.ready.delete(body);
  if (!body.pool.bodies.size) live.delete(body.pool);
}
// its collider's slots' skin matrices now, the store given them step by step
function placeBodies(body, skin) {
  if (!body.colliders) return;
  slotSkins(body.colliders, skin, body.bodies);
  body.last ??= Float64Array.from(body.bodies);
}
// its collider s of the way from the last frame's to this one's, as its cloths' targets are: each slot's matrix eased,
// the scene placed by them and compiled, and each slot's place (its matrix's 3x4) for its shapes' motion this step
function bodiesTowards(body, s) {
  if (!body.colliders) return;
  for (let k = 0; k < body.bodies.length; k++) body.between[k] = body.last[k] + s * (body.bodies[k] - body.last[k]);
  const w = body.pool.points;
  w.setColliders(body.owner, programOf(body, w.originOf(body.owner)), (body.places = placesOf(body.between, body.places)));
}
// its collider placed between, compiled once per collider and refilled with the moved bones' numbers after
function programOf(body, origin) {
  if (body.compiled?.collider !== body.colliders) return (body.compiled = { collider: body.colliders, program: placedProgram(body.colliders, body.between, origin) }).program;
  placedScene(body.colliders, body.between, origin);
  return body.compiled.program.refill();
}
/** a Body's fitted capsules as they lie now, 8 numbers each (two ends, then their radii) */
export const capsulesOf = (body) => (body.colliders ? placedCapsules(body.colliders, body.bodies) : new Float64Array(0));
// (3x4 column-major places of 4x4 column-major matrices)
// (each slot at its bind pose)
const identitySkins = (body) => Float64Array.from(body.bodies, (_, k) => (k % 16) % 5 === 0 ? 1 : 0);
// each 4x4 matrix's top three rows, 12 numbers column by column, into out
function placesOf(m, out = new Float64Array((12 * m.length) / 16)) {
  for (let s = 0; s < m.length / 16; s++) for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) out[12 * s + 3 * c + r] = m[16 * s + 4 * c + r];
  return out;
}

// A cloth of an asset in a Body (alone in a pool of its own when none is given), its group bit `bit` (2 and up: the
// Body's other entries lying on it meet it)
export function createCloth(asset, colliders, body = createBody(colliders, newPool()), bit = 2) {
  const n = asset.count, cloth = { body, asset, id: -1, key: '', bit, x: new Float64Array(3 * n), v: new Float64Array(3 * n), anchors: new Float64Array(3 * n), was: new Float64Array(3 * n), before: new Float64Array(3 * n), anchorsBefore: new Float64Array(3 * n),
    normals: new Float64Array(3 * n), reference: new Float64Array(16), frame: new Float64Array(12), from: new Float64Array(3 * n), calm: new Float64Array(3 * n), calmTargets: new Float64Array(3 * n), calmBodies: new Float64Array(body.bodies.length), free: new Uint8Array(n), started: false, quiet: 0, pending: null, stepped: false, dt: 0, quality: 4 };
  body.cloths.push(cloth);
  return cloth;
}
export function dropCloth(cloth) {
  const b = cloth.body;
  if (cloth.id >= 0) b.pool.points.remove(cloth.id);
  b.cloths.splice(b.cloths.indexOf(cloth), 1);
  cloth.id = -1;
}

// (how long a thread of its mesh is, m, in the middle: it takes two for it to lie on itself)
const threadOf = (asset) => (asset.thread ??= asset.edgeLengths?.length ? Float64Array.from(asset.edgeLengths).sort()[asset.edgeLengths.length >> 1] : 0);
// (half the width of its narrowest tube, m: from one point in TUBES straight in to the wall across; none in a flat cloth)
const TUBES = 16, ALL = 1 << 30;
const acrossOf = (asset) => (asset.across ??= asset.rods ? undefined : (() => {
  const { rest: P, normals: N, triangles: T, count } = asset; let near = Infinity;
  for (let i = 0; i < count; i += TUBES) {
    const px = P[3 * i], py = P[3 * i + 1], pz = P[3 * i + 2], dx = -N[3 * i], dy = -N[3 * i + 1], dz = -N[3 * i + 2];
    for (let t = 0; t < T.length; t += 3) {
      const a = 3 * T[t], b = 3 * T[t + 1], c = 3 * T[t + 2], ax = P[b] - P[a], ay = P[b + 1] - P[a + 1], az = P[b + 2] - P[a + 2], bx = P[c] - P[a], by = P[c + 1] - P[a + 1], bz = P[c + 2] - P[a + 2];
      const hx = dy * bz - dz * by, hy = dz * bx - dx * bz, hz = dx * by - dy * bx, det = ax * hx + ay * hy + az * hz; if (Math.abs(det) < 1e-14) continue;
      const sx = px - P[a], sy = py - P[a + 1], sz = pz - P[a + 2], u = (sx * hx + sy * hy + sz * hz) / det; if (u < 0 || u > 1) continue;
      const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax, v = (dx * qx + dy * qy + dz * qz) / det, w = (bx * qx + by * qy + bz * qz) / det;
      if (v >= 0 && u + v <= 1 && w > threadOf(asset) && w < near) near = w;
    }
  }
  return near < Infinity ? near / 2 : undefined;
})());
// its instance in the world as the settings ask, added again when they change (carrying on where it was)
function instance(cloth, asset, s, bits) {
  const { over } = cloth;
  const key = JSON.stringify([s.distance, s.backstop, s.shape, s.stretchModulus, s.bendRigidity, s.density, s.damping, s.drag, s.gravity, s.absorbs, s.dries, s.friction, s.thickness, s.collision, bits, over && [over.body.owner, over.bit], s.fabricThickness, s.reach, s.fibre, s.round, s.gusts]);
  if (key === cloth.key) return;
  // (unheard of, a GPU store's points start again from the skin)
  const w = cloth.body.pool.points, had = cloth.id >= 0 && toldOf(cloth.body.pool), x = had && Float64Array.from(w.positions(cloth.id)), v = had && Float32Array.from(w.velocities(cloth.id));
  if (cloth.id >= 0 && !had) { w.remove(cloth.id); cloth.x.set(cloth.anchors); cloth.v.fill(0); }
  if (had) w.remove(cloth.id);
  const masses = new Float32Array(asset.count), radius = new Float32Array(asset.count), depth = new Float32Array(asset.count), shape = new Float32Array(asset.count), springs = [], hinges = [], heavier = asset.triangles.length ? s.density / DENSITY : 1;
  for (let i = 0; i < asset.count; i++) {
    const r = asset.pin[i] * s.distance, free = asset.inverseMass[i] > 0 && r > 0;
    cloth.free[i] = free; masses[i] = free ? heavier / asset.inverseMass[i] : 0; radius[i] = free ? r : -1; depth[i] = free ? s.backstop ?? -1 : -1; shape[i] = asset.rests ? asset.rests[i] * masses[i] : shapeOf(s.shape, masses[i]);
  }
  const pairs = (list, lengths, k, weights = null) => { for (let e = 0; e < lengths.length; e++) springs.push(list[2 * e], list[2 * e + 1], lengths[e], weights ? k * weights[e] : k); };
  if (!asset.rods) {
    pairs(asset.edges, asset.edgeLengths, EDGE * s.stretchModulus, asset.edgeWeights);
    pairs(asset.bends, asset.bendLengths, STRAND * s.bendRigidity);
  }
  const corners = asset.hinges, angles = asset.hingeAngles, weights = asset.hingeWeights, D = s.bendRigidity;
  for (let h = 0; h < angles.length; h++) hinges.push(corners[4 * h], corners[4 * h + 1], corners[4 * h + 2], corners[4 * h + 3], angles[h], D * weights[h]);
  const attachLength = asset.tetherLengths.map((l) => l * SLACK);
  cloth.id = w.add({ positions: cloth.x, masses, springs, hinges, rods: asset.rods, ramp: asset.rods ? ROD_RAMP : RAMP, stride: (cloth.stride = s.stride ?? 1), fibre: s.fibre, round: s.round, gusts: s.gusts, radius, depth, stands: standsOf(asset.drawing, asset.count, s.fabricThickness), cut: asset.rest, own: s.collision && !asset.rods ? s.fabricThickness ?? 0 : 0, fold: 2 * threadOf(asset), across: acrossOf(asset), passes: asset.letBy && Number.isFinite(cloth.body.colliders?.lets) ? Array.from(asset.letBy, (by) => (by ? cloth.body.colliders.lets : ALL)) : undefined, targetStiffness: shape, attachTo: asset.tetherTo, attachLength, gravity: s.gravity, damping: s.damping, friction: s.friction, thickness: s.thickness,
    air: s.drag, density: s.density, absorbs: s.absorbs, dries: s.dries ? 1 / s.dries : 0, owner: cloth.body.owner, group: cloth.bit, mask: s.collision ? COLLIDER | bits | (over?.bit ?? 0) : 0, lies: over?.body.owner, contactRange: s.reach ?? 0.02 });
  w.setTargets(cloth.id, cloth.anchors, cloth.normals);
  if (had) w.reset(cloth.id, x, v); else if (cloth.started) w.reset(cloth.id, cloth.x, cloth.v);
  if (cloth.drawing) w.setDrawing(cloth.id, cloth.drawing);
  cloth.key = key;
}

// its instance in the pool as the settings ask, and room for its Body's capsules, ahead of its first frame: a Body
// joining while its Character waits hidden (a game's), so its pool's store is made then, beside the one stepping
export function joinCloth(cloth, asset, s, bits = 0) {
  instance(cloth, asset, s, bits);
  const { owner, colliders, pool: { points } } = cloth.body;
  if (colliders && !points.colliders.has(owner)) points.holdColliders(owner, placedProgram(colliders, identitySkins(cloth.body), [0, 0, 0]), colliders.joints.length);
}

// ---- a cloth drawn by the store's draw prep where its pool steps: part { vertices (its particle a vertex), pins,
// triangles, sign } (as PointWorld.setDrawing), at the share its host eases
export function drawCloth(cloth, part) {
  cloth.drawing = part;
  if (cloth.id >= 0) cloth.body.pool.points.setDrawing(cloth.id, part);
}
// (and as thick as its Fabric, m)
export function drawShare(cloth, share, thick = 0) {
  if (cloth.id < 0 || !cloth.drawing) return;
  cloth.body.pool.points.setDrawAim(cloth.id, share, share);
  cloth.body.pool.points.setDrawThick(cloth.id, thick);
}
// (the pool's parts drawn into `into` once a frame, `frame` new each frame, alpha of the way from its step before to its last)
export function drawPool(pool, frame, into, alpha = 1) {
  if (pool.drawn === frame || pool.switching) return;
  pool.drawn = frame;
  ownWork(pool.device, () => pool.points.draw(0, into, alpha));
  handBack(pool);
}

// each particle's skinned place and normal now (linear blend skinning, as the GPU draws the mesh)
function skinned(cloth, asset, skin) {
  if (unmoved(cloth, asset, skin)) return false;
  const { rest, normals, joints, weights } = asset, out = cloth.anchors, nor = cloth.normals;
  for (let i = 0; i < asset.count; i++) {
    let x = 0, y = 0, z = 0, nx = 0, ny = 0, nz = 0;
    const px = rest[3 * i], py = rest[3 * i + 1], pz = rest[3 * i + 2], qx = normals[3 * i], qy = normals[3 * i + 1], qz = normals[3 * i + 2];
    for (let c = 0; c < 4; c++) {
      const w = weights[4 * i + c]; if (w === 0) continue;
      const o = 16 * joints[4 * i + c];
      x += w * (skin[o] * px + skin[o + 4] * py + skin[o + 8] * pz + skin[o + 12]); y += w * (skin[o + 1] * px + skin[o + 5] * py + skin[o + 9] * pz + skin[o + 13]); z += w * (skin[o + 2] * px + skin[o + 6] * py + skin[o + 10] * pz + skin[o + 14]);
      nx += w * (skin[o] * qx + skin[o + 4] * qy + skin[o + 8] * qz); ny += w * (skin[o + 1] * qx + skin[o + 5] * qy + skin[o + 9] * qz); nz += w * (skin[o + 2] * qx + skin[o + 6] * qy + skin[o + 10] * qz);
    }
    const l = length(nx, ny, nz) || 1;
    out[3 * i] = x; out[3 * i + 1] = y; out[3 * i + 2] = z; nor[3 * i] = nx / l; nor[3 * i + 1] = ny / l; nor[3 * i + 2] = nz / l;
  }
  return true;
}
// (its joints' skin matrices as they were when it was last skinned, so a still cloth, a hanging curtain, is not skinned again)
function unmoved(cloth, asset, skin) {
  const used = (asset.used ??= [...new Set(asset.joints.filter((j, k) => asset.weights[k] !== 0))]);
  const was = (cloth.skinWas ??= new Float64Array(16 * used.length).fill(NaN));
  let same = true;
  for (let u = 0; u < used.length; u++) for (let e = 0, o = 16 * used[u]; e < 16; e++) if (was[16 * u + e] !== skin[o + e]) { same = false; was[16 * u + e] = skin[o + e]; }
  return same;
}
// how far the reference joint moved and turned since the last frame
function moved(cloth, skin, ref) {
  const r = cloth.reference, o = 16 * ref, along = length(skin[o + 12] - r[12], skin[o + 13] - r[13], skin[o + 14] - r[14]);
  let trace = 0; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) trace += r[4 * a + b] * skin[o + 4 * a + b];
  const s = length(r[0], r[1], r[2]) * length(skin[o], skin[o + 1], skin[o + 2]) || 1;
  return { along, turn: Math.acos(Math.min(1, Math.max(-1, (trace / s - 1) / 2))) };
}
// how a joint lies, as a quaternion on the side of the one before
function turnOf(m, o, was) {
  const s = 1 / length(m[o], m[o + 1], m[o + 2]), at = (c, r) => s * m[o + 4 * c + r], q = [at(1, 2) - at(2, 1), at(2, 0) - at(0, 2), at(0, 1) - at(1, 0), 1 + at(0, 0) + at(1, 1) + at(2, 2)];
  if (q[3] < 1e-3) { const e = [0, 1, 2].reduce((a, b) => (at(b, b) > at(a, a) ? b : a)); for (let c = 0; c < 3; c++) q[c] = c === e ? 1 + 2 * at(e, e) - at(0, 0) - at(1, 1) - at(2, 2) : at(e, c) + at(c, e); q[3] = at((e + 1) % 3, (e + 2) % 3) - at((e + 2) % 3, (e + 1) % 3); }
  return between(q, q, 0, was);
}
// (a quaternion s of the way from a to b)
function between(a, b, s, near = a) {
  const side = near && near[0] * b[0] + near[1] * b[1] + near[2] * b[2] + near[3] * b[3] < 0 ? -1 : 1, q = a.map((v, e) => (a === b ? side * v : v + s * (side * b[e] - v))), l = Math.hypot(...q);
  return q.map((v) => v / l);
}
// The reference joint's move since the last frame, D = now · was⁻¹ (rigid, so its inverse is its transpose), as the
// 3x4 frame its particles ride along with
function frameOf(cloth, skin, ref) {
  const r = cloth.reference, o = 16 * ref, inv = new Float64Array(16), out = cloth.frame;
  const s2 = r[0] * r[0] + r[1] * r[1] + r[2] * r[2] || 1;
  for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) inv[4 * a + b] = r[4 * b + a] / s2;
  for (let a = 0; a < 3; a++) inv[12 + a] = -(inv[a] * r[12] + inv[4 + a] * r[13] + inv[8 + a] * r[14]);
  inv[15] = 1;
  for (let a = 0; a < 4; a++) for (let b = 0; b < 3; b++) { let v = 0; for (let k = 0; k < 4; k++) v += skin[o + 4 * k + b] * inv[4 * a + k]; out[3 * a + b] = v; }
  return out;
}
// the cloth put back on its skinned pose, still
function reset(cloth) {
  if (cloth.asset.rods) cloth.body.pool.points.setTurn(cloth.id, (cloth.turnWas = cloth.turn));
  cloth.x.set(cloth.anchors); cloth.v.fill(0); cloth.was.set(cloth.anchors); cloth.quiet = 0;
  cloth.before.set(cloth.anchors); cloth.anchorsBefore.set(cloth.anchors);
  cloth.body.last?.set(cloth.body.bodies);
  cloth.body.pool.points.reset(cloth.id, cloth.anchors);
}

// A cloth at rest on its skinned pose this frame without simulating (off screen or far off): its anchors only, so it
// is drawn skinned and settles afresh once it simulates again
export function restCloth(cloth, asset, skin) {
  skinned(cloth, asset, skin); cloth.x.set(cloth.anchors); cloth.started = false; cloth.stepped = false;
}
// A cloth started afresh where it is next shown (a scrub or a jump in the Timeline): its skinned pose, settling from there
export function restartCloth(cloth) {
  cloth.started = false;
}

// A cloth's part of a frame, before its pool steps: its anchors and the body skinned, reset on a jump, a sharp turn or
// a pause that moved it (a long frame only clamps its step), else its targets, the share of the body's move it rides
// and its wind and the water about it set. `bits` the groups of the entries it lies on.
export function prepareCloth(cloth, asset, frame, s, bits = 0) {
  const body = cloth.body, points = body.pool.points, ref = asset.reference;
  if (body.pool.ready.has(body)) stepPool(body.pool);
  cloth.before.set(cloth.x); cloth.anchorsBefore.set(cloth.anchors);
  const still = !skinned(cloth, asset, frame.skin);
  // (the Body solved about a place on it, so f32 keeps its cloth as fine far from the world's origin as near it)
  // (one that lies on another Body's cloth is kept about that one's place)
  points.shareOrigin(body.owner, cloth.over?.body.owner ?? null);
  if (!body.placed) { if (!cloth.over) recentre(points, body.owner, cloth.anchors.subarray(0, 3)); placeBodies(body, frame.skin); body.placed = true; }
  if (asset.rods) { cloth.turnWas = cloth.turn; cloth.turn = turnOf(frame.skin, 16 * ref, cloth.turn); }
  // (its Body's collider known before its device builds, so the programs build while the page draws)
  joinCloth(cloth, asset, s, bits);
  // (targets that have not moved are in the store already)
  if (!still || cloth.targeted !== cloth.id) points.setTargets(cloth.id, cloth.anchors, cloth.normals);
  cloth.targeted = cloth.id;
  if (cloth.stride !== (s.stride ?? 1)) points.setStride(cloth.id, (cloth.stride = s.stride ?? 1));
  cloth.quality = s.quality; cloth.thickness = s.thickness; cloth.stepped = false;
  const change = cloth.started ? moved(cloth, frame.skin, ref) : null;
  if (!change || frame.dt < 0 || change.along > JUMP || change.turn > TURN) { reset(cloth); cloth.started = true; return done(cloth, frame.skin, ref); }
  if (frame.dt === 0) {
    if (most(cloth.anchors, cloth.was) > QUIET) reset(cloth);
    return done(cloth, frame.skin, ref);
  }
  // (asleep once it has stayed still with its targets for a while, woken as anything it rests against moves: see settle)
  if (stirred(cloth)) cloth.quiet = 0;
  points.setAsleep(cloth.id, cloth.quiet >= DROWSY);
  frameOf(cloth, frame.skin, ref);
  // (a limb gone as far in a frame as the Body jumps by is out of its sleeve before it is met, and stood beside it for good)
  cloth.swept = sweptPast(cloth);
  // (so is one left still for longer than its Damping lets it remember how it moved, to a hundredth: a sleeve that went on from before
  // a stall of half a second slipped down over its cuff)
  const forgot = (frame.dt - MOST_TIME) * s.damping > FORGOTTEN;
  if ((cloth.swept > JUMP || forgot) && !asset.rods) { reset(cloth); return done(cloth, frame.skin, ref); }
  points.setWind(cloth.id, s.wind ?? [0, 0, 0]);
  points.setWater(cloth.id, frame.water == null ? null : [frame.water, 0, 0]);
  cloth.stepped = true; cloth.dt = Math.min(frame.dt, body.pool.rods ? MOST_ROD_TIME : MOST_TIME); cloth.from.set(cloth.was);
  // (what its reference moved in time that is not lived through carries it along, or it would feel the move the faster: let down 10 cm in one slow frame,
  // a jumper's hem flew up over the belly and stayed there)
  cloth.carry = 1 - (s.inertia * cloth.dt) / frame.dt;
  done(cloth, frame.skin, ref);
}
// (its owner's origin moved to near, once it has gone a metre from it: f32 stays fine within that, and the store's
// points are shifted only then)
const recentre = (points, owner, near) => { const o = points.originOf(owner); if (Math.hypot(near[0] - o[0], near[1] - o[1], near[2] - o[2]) > 1) points.setOrigin(owner, near); };
// its targets or its Body's capsules gone further than QUIET from where they were when it last came to rest, however
// slowly, so no change to what holds it still is missed
const stirred = (c) => beyond(c.anchors, c.calmTargets, QUIET) || beyond(c.body.bodies, c.calmBodies, QUIET);
const rested = (c) => { c.calmTargets.set(c.anchors); c.calmBodies.set(c.body.bodies); };
const most = (a, b) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };
const beyond = (a, b, limit) => { for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > limit) return true; return false; };
const done = (cloth, skin, ref) => { cloth.was.set(cloth.anchors); for (let e = 0; e < 16; e++) cloth.reference[e] = skin[16 * ref + e]; };

// A Body's part of the step, once its cloths are prepared: the pool stepped when it is the last to be ready
export function solveBody(body) {
  const pool = body.pool;
  pool.ready.add(body);
  if (pool.ready.size === pool.bodies.size) stepPool(pool);
}
// (rigid 3x4 frames, column-major: a then b, and the inverse)
const compose = (a, b) => { const out = new Array(12); for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) out[3 * c + r] = a[r] * b[3 * c] + a[3 + r] * b[3 * c + 1] + a[6 + r] * b[3 * c + 2] + (c === 3 ? a[9 + r] : 0); return out; };
const inverse = (f) => { const out = [f[0], f[3], f[6], f[1], f[4], f[7], f[2], f[5], f[8], 0, 0, 0]; for (let r = 0; r < 3; r++) out[9 + r] = -(out[r] * f[9] + out[3 + r] * f[10] + out[6 + r] * f[11]); return out; };
// the share s of a rigid move about o: its turn by s of its angle about its axis, o carried s of its way
export function shareOf(f, s, o) {
  if (s === 1) return f;
  const x = f[5] - f[7], y = f[6] - f[2], z = f[1] - f[3], sin = length(x, y, z) / 2, angle = Math.atan2(sin, (f[0] + f[4] + f[8] - 1) / 2) * s;
  const [ax, ay, az] = sin > 1e-12 ? [x / (2 * sin), y / (2 * sin), z / (2 * sin)] : [0, 0, 1], c = Math.cos(angle), n = Math.sin(angle), t = 1 - c;
  const out = [t * ax * ax + c, t * ax * ay + n * az, t * ax * az - n * ay, t * ax * ay - n * az, t * ay * ay + c, t * ay * az + n * ax, t * ax * az + n * ay, t * ay * az - n * ax, t * az * az + c, 0, 0, 0];
  for (let r = 0; r < 3; r++) out[9 + r] = o[r] + s * (f[r] * o[0] + f[3 + r] * o[1] + f[6 + r] * o[2] + f[9 + r] - o[r]) - (out[r] * o[0] + out[3 + r] * o[1] + out[6 + r] * o[2]);
  return out;
}
const originOf = (c) => c.body.pool.points.originOf(c.body.owner ?? 0);
// the part of the frame's move step k of `steps` carries
const stepOf = (c, k, steps) => (k === 1 ? shareOf(c.frame, 1 / steps, originOf(c)) : compose(shareOf(c.frame, k / steps, originOf(c)), inverse(shareOf(c.frame, (k - 1) / steps, originOf(c)))));
// the targets s of the way from the last frame's to this one's, eased where the store steps: carried by that share of
// the frame's move, and the skin's own change beyond it
const towards = (c, s) => c.body.pool.points.setAim(c.id, shareOf(c.frame, s, originOf(c)), c.frame, s);
// one frame of every Body ready, by the longest asked, in as many steps as the most Quality among them asks, and each
// of their cloths' solved positions read, so every Body's pins and points are of the same frame
function stepPool(pool) {
  const bodies = [...pool.ready], ready = bodies.flatMap((b) => b.cloths), dt = ready.reduce((most, c) => (c.stepped ? Math.max(most, c.dt) : most), 0);
  pool.ready.clear();
  for (const b of pool.bodies) b.placed = false;
  // (while its device builds, each cloth rides on its skin, put back there once it steps again)
  pool.waits = awaited(pool);
  for (const c of ready) {
    if (pool.switching || (pool.waits && !pool.points.sets.get(c.id)?.inStore)) { c.stepped = false; c.following = true; c.x.set(c.anchors); }
    else if (c.following) { c.following = c.stepped = false; reset(c); }
  }
  if (dt > 0 && !pool.switching) {
    const steps = substepsOf(ready, bodies.reduce((most, b) => Math.max(most, sweepNear(b)), 0), 60 * dt, pool.rods), started = performance.now();
    pool.substeps = steps;
    if (steps > 1) for (const c of ready) if (c.stepped) pool.points.setAimFrom(c.id, c.from);
    pool.points.keepDrawn(steps);
    ownWork(pool.device, () => pool.points.together(() => {
      for (let k = 1; k <= steps; k++) {
        // (the targets eased from the last frame's to this one's over its steps, and the body's move with them)
        for (const c of ready) if (c.stepped) { if (steps > 1) towards(c, k / steps); pool.points.setFrame(c.id, stepOf(c, k, steps), c.carry); if (c.asset.rods) pool.points.setTurn(c.id, between(c.turnWas, c.turn, k / steps)); }
        for (const b of bodies) if (!pool.points.rests(b.owner)) bodiesTowards(b, k / steps);
        pool.points.step(dt / steps);
      }
    }));
    for (const c of ready) if (c.stepped && steps > 1) pool.points.setAim(c.id, null);
    for (const b of bodies) b.last?.set(b.bodies);
    handBack(pool);
    for (const c of ready) c.solvedDt = c.stepped ? dt : 0;
    pool.steps++;
    pool.ms += (performance.now() - started - pool.ms) * 0.1;
  }
  for (const c of ready) settle(c);
}
// its solved positions (its pinned particles on their anchors) read back, and its velocities from them; not stepped,
// it keeps where it is (a reset or a restore put it there), its pinned particles on their anchors
function settle(cloth) {
  if (cloth.id < 0 || cloth.following) return;
  // (a GPU store not read back tells the host nothing of its points: no sleep and no check for points with no place)
  if (!toldOf(cloth.body.pool)) return;
  const x = cloth.body.pool.points.positions(cloth.id), v = cloth.v, dt = cloth.solvedDt ?? 0;
  let fastest = 0;
  for (let i = 0, o = 0; i < cloth.asset.count; i++, o += 3) {
    if (!cloth.free[i]) { for (let e = 0; e < 3; e++) cloth.x[o + e] = cloth.anchors[o + e]; continue; }
    if (!cloth.stepped) continue;
    for (let e = 0; e < 3; e++) { v[o + e] = dt > 0 ? (x[o + e] - cloth.x[o + e]) / dt : 0; cloth.x[o + e] = x[o + e]; }
    fastest = Math.max(fastest, v[o] * v[o] + v[o + 1] * v[o + 1] + v[o + 2] * v[o + 2]);
  }
  // (WebGL 2 reads nothing back as it plays: its store says, a few steps late, whether a point has no place or moved)
  if (isGl(cloth.body.pool.device)) return heard(cloth);
  // (a step that gave a point no place puts the cloth back on its skin, and says so)
  if (!Number.isFinite(fastest)) { reset(cloth); device.unplaced++; return; }
  // (still for a while: no point further than QUIET from where it was DROWSY frames ago, as its targets must be, so
  // sleep never holds it short of where it was going, however slowly)
  if (!cloth.stepped) return;
  if (cloth.quiet > 0 && !beyond(cloth.x, cloth.calm, QUIET)) cloth.quiet++;
  else { cloth.calm.set(cloth.x); rested(cloth); cloth.quiet = 1; }
}

// (as settle's last lines, from what a WebGL 2 store says: calmed again whenever it moved or its targets did, and quiet
// for the steps it has stayed within QUIET of that since)
function heard(cloth) {
  const store = cloth.body.pool.points.gpu, said = store.watched(cloth.id, QUIET);
  if (said?.nan) { reset(cloth); device.unplaced++; return; }
  if (!cloth.stepped) return;
  if (cloth.quiet === 0 || said?.moved) { store.calm(cloth.id); rested(cloth); cloth.quiet = 1; }
  else if (said) cloth.quiet = said.since + 1;
}
// One frame of a cloth alone in its pool. Returns how far its free particles are from their anchors on average, m
// (its activity).
export function stepCloth(cloth, asset, frame, s) {
  prepareCloth(cloth, asset, frame, s);
  solveBody(cloth.body);
  return deviation(cloth, asset);
}

// the free particles' mean distance from their anchors, m
export function deviation(cloth, asset) {
  let sum = 0, free = 0;
  for (let i = 0; i < asset.count; i++) if (asset.inverseMass[i] > 0) { sum += length(cloth.x[3 * i] - cloth.anchors[3 * i], cloth.x[3 * i + 1] - cloth.anchors[3 * i + 1], cloth.x[3 * i + 2] - cloth.anchors[3 * i + 2]); free++; }
  return free ? sum / free : 0;
}

// The cloth as drawn, `share` of the way from its skinned pose to its solved one (eased in and out as it is turned on
// and off), `alpha` of the way from its last step's start to its end, into out (3 a particle)
export function clothPositions(cloth, share, out, alpha = 1) {
  const { x, anchors, before, anchorsBefore } = cloth;
  for (let i = 0; i < out.length; i++) {
    const a = anchorsBefore[i] + (anchors[i] - anchorsBefore[i]) * alpha, at = before[i] + (x[i] - before[i]) * alpha;
    out[i] = a + (at - a) * share;
  }
  return out;
}
// Each particle's normal from the triangles about it (area weighted), into out; a strand's the anchors'
export function clothNormals(asset, positions, out) {
  const t = asset.triangles;
  if (!t.length) return out;
  out.fill(0);
  for (let k = 0; k < t.length; k += 3) {
    const a = 3 * t[k], b = 3 * t[k + 1], c = 3 * t[k + 2];
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const o of [a, b, c]) { out[o] += nx; out[o + 1] += ny; out[o + 2] += nz; }
  }
  for (let i = 0; i < out.length; i += 3) { const l = length(out[i], out[i + 1], out[i + 2]) || 1; out[i] /= l; out[i + 1] /= l; out[i + 2] /= l; }
  return out;
}
// A carried state: each particle the old cloth also had (by its rest place) keeps its place and velocity, so a settings
// change or a repaint does not pop
export function carryCloth(next, nextAsset, was, wasAsset) {
  if (!was?.started) return;
  const at = new Map();
  for (let i = 0; i < wasAsset.count; i++) at.set(`${wasAsset.rest[3 * i]},${wasAsset.rest[3 * i + 1]},${wasAsset.rest[3 * i + 2]}`, i);
  for (let i = 0; i < nextAsset.count; i++) {
    const j = at.get(`${nextAsset.rest[3 * i]},${nextAsset.rest[3 * i + 1]},${nextAsset.rest[3 * i + 2]}`); if (j === undefined) continue;
    for (let e = 0; e < 3; e++) { next.x[3 * i + e] = was.x[3 * j + e]; next.v[3 * i + e] = was.v[3 * j + e]; next.anchors[3 * i + e] = was.anchors[3 * j + e]; next.was[3 * i + e] = was.was[3 * j + e]; }
  }
  next.reference.set(was.reference); next.started = true;
}
