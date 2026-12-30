// Wearables: a worn mesh is cloth whole, its held points kept and drawn; its openings hang clean, in ribbed bands drawn
// as thick as they are; a region taken from Akai's model (her quiver)
// is worn as the model has it, rigid on its bone, its arrows shown as a node asks, and refused once her model changes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readWearable } from './mesh.js';
import { wornAsset, spared, waistOf } from './worn.js';
import { capsulesScene } from '../geometry/collider.js';
import { evened, coveredSurface, wrapped, normalsOf } from './fit.js';
import { unbanded, banded, laidOut, bandVertex, cutOver, spread as spreadOut, onBands } from './trims.js';
import { createCloth, stepCloth, drawCloth, drawShare } from '../geometry/cloth/solver.js';
import { regionDrawing, drawRegion } from '../geometry/cloth/stack.js';
import { solverSettings, ClothSettings } from '../geometry/cloth/simulation.js';
import { weld } from '../geometry/cloth/asset.js';
import { readGlb, rigOf } from '../clips/gltf-clips.js';
import { extracted, regionOn, fingerprintOf } from './region.js';
import { rigidState, stepRigid } from './rigid.js';
import { Wearable } from './wearable.js';

const sweater = readWearable(new Uint8Array(readFileSync(new URL('../../public/wearables/FishermanSweater.glb', import.meta.url))));
const count = sweater.positions.length / 3, top = Math.max(...sweater.positions.filter((_, i) => i % 3 === 1));
// (the upper third held, as a collar zone is)
const pins = Float64Array.from({ length: count }, (_, v) => (sweater.positions[3 * v + 1] > top - 0.15 ? 0 : 1)), clothOf = (m, own = m.positions.length / 3) => ({ ...m, joints: new Uint16Array(4 * own), weights: Float32Array.from({ length: 4 * own }, (_, i) => (i % 4 ? 0 : 1)), pins: own === count ? pins : new Float64Array(own).fill(1) });
const asset = wornAsset(clothOf(sweater));
assert.equal(asset.drawing.triangles.length, sweater.indices.length / 3, 'every triangle of a worn mesh is drawn');
assert.ok(asset.pin.some((p) => p === 0), 'its held points are particles');

// ---- its openings, fitted over its own shape with the hem closed by a cap, as a model's clothes are
const at = (p, v) => p.slice(3 * v, 3 * v + 3), rimOf = ({ positions, indices }) => {
  const { of } = weld(positions), edges = new Map();
  indices.forEach((u, t) => { const v = indices[t % 3 === 2 ? t - 2 : t + 1], key = [of[u], of[v]].sort((a, b) => a - b).join(); edges.set(key, edges.has(key) ? null : [u, v]); });
  return { of, edges: [...edges.values()].filter(Boolean) };
};
const atHem = ([u]) => sweater.positions[3 * u + 1] < 0.2, hem = rimOf(sweater).edges.filter(atHem), middle = [0, 1, 2].map((e) => hem.reduce((s, [u]) => s + sweater.positions[3 * u + e], 0) / hem.length);
const capped = { positions: Float64Array.of(...sweater.positions, ...middle), indices: Uint32Array.of(...sweater.indices, ...hem.flatMap(([u, v]) => [v, u, count])) };
const { mesh: plain, bands: own } = unbanded(sweater), fitted = wrapped(banded(evened(plain), own, 2), coveredSurface(capped, new Uint8Array(count + 1).fill(1), 30), { offset: 0.005, relax: 10 }), { of, edges } = rimOf(fitted), after = new Map(edges.map(([u, v]) => [of[u], v]));
const along = (u, v) => { const d = at(fitted.positions, v).map((x, e) => x - fitted.positions[3 * u + e]), l = Math.hypot(...d); return d.map((x) => x / l); };
for (const [u, v] of edges) { const a = along(u, v), b = along(v, after.get(of[v])); assert.ok(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > Math.SQRT1_2, 'every rim runs on smoothly, turning less than 45 degrees a cell'); }
const { count: places } = weld(fitted.positions), normals = normalsOf(fitted.positions, fitted.indices, places, of), low = edges.filter(([u]) => fitted.positions[3 * u + 1] < 0.2), under = low.filter(([u]) => normals[3 * of[u] + 1] < -0.7);
assert.ok(low.length && under.length < low.length / 10, 'the hem hangs past the cap, not turned under along it');
const thick = wornAsset(clothOf(fitted));
assert.ok(thick.hingeAngles.every((a) => Math.abs(a) < (3 * Math.PI) / 4), 'no fabric rests doubled on itself');
assert.ok(own.length === 4 && own.every(({ width }) => width > 0.02 && width < 0.05), "each opening's band is as wide as the mesh's own");
// ---- pressed together across its middle, its points spread along the cloth again; one that is even is let be, as its bands are
{
  const lows = (m) => { const h = Array.from({ length: m.indices.length / 3 }, (_, t) => { const [a, b, c] = [0, 1, 2].map((e) => at(m.positions, m.indices[3 * t + e])), l = [[a, b], [b, c], [c, a]].map(([p, q]) => Math.hypot(...p.map((x, e) => x - q[e]))), s = (l[0] + l[1] + l[2]) / 2; return (2 * Math.sqrt(Math.max(0, s * (s - l[0]) * (s - l[1]) * (s - l[2])))) / Math.max(...l); }).filter((x) => x > 0).sort((x, y) => x - y), half = h[h.length >> 1]; return h.filter((x) => x < 0.3 * half).length; };
  const pressed = { ...fitted, positions: fitted.positions.map((x, k) => (k % 3 === 1 && Math.abs(x - 0.4) < 0.03 ? 0.4 + 0.15 * (x - 0.4) : x)) }, eased = spreadOut(pressed), held = onBands(fitted);
  assert.ok(lows(pressed) > 20 && lows(eased) < lows(pressed) / 4, `faces left low: ${lows(eased)} of ${lows(pressed)}`);
  for (let v = 0; v < fitted.positions.length / 3; v++) if (held(v)) assert.deepEqual(at(eased.positions, v), at(pressed.positions, v), 'a band holds still');
}
const { patches } = laidOut(fitted, 0.007);
assert.ok(patches.every(({ rib }) => Math.abs(rib - 0.007) < 5e-4), 'its ribs are one width at every opening');
// ---- cut wider: its cloth round the body by as much, its bands as they were
{
  const NONE = { spare: 0, spareWidth: 0, spareSleeves: 0, spareSleeveWidth: 0, arms: 45 }, R = Float32Array.from(fitted.positions), high = Math.max(...R.filter((_, i) => i % 3 === 1)), to = { LeftShoulder: [0.17, high - 0.08, 0], RightShoulder: [-0.17, high - 0.08, 0], Hips: [0, 0.1, 0] };
  const wide = spared(R, fitted, to, { ...NONE, spareWidth: 0.2 }), hemBand = fitted.bands.find((band) => R[3 * bandVertex(band, 0, 0) + 1] < 0.2), belly = Array.from({ length: R.length / 3 }, (_, v) => v).filter((v) => Math.abs(R[3 * v + 1] - 0.3) < 0.02 && Math.abs(R[3 * v]) < 0.12), across = (X) => Math.max(...belly.map((v) => X[3 * v + 2])) - Math.min(...belly.map((v) => X[3 * v + 2]));
  assert.equal(spared(R, fitted, to, NONE), R, 'with nothing to spare it rests as it hangs');
  assert.ok(Math.abs(across(wide) / across(R) - 1.2) < 0.01, `round the body it is as much wider as it is told (${across(wide) / across(R)})`);
  for (let c = 0; c < hemBand.columns; c++) for (let e = 0; e < 3; e++) { const i = 3 * bandVertex(hemBand, c, 0) + e; assert.equal(wide[i], R[i], 'its hem keeps its girth'); }
}
// (drawn by the host as the store draws it, a layer or a band's two thick)
const THICK = 0.003, clothed = clothOf(fitted), cloth = createCloth(thick, null), state = { cloth, asset: thick, share: 1, thick: THICK, drawn: new Float64Array(3 * thick.count), normals: new Float64Array(3 * thick.count), positions: new Float32Array(3 * thick.drawing.vertices.length), normalsDrawn: new Float32Array(3 * thick.drawing.vertices.length) };
drawCloth(cloth, regionDrawing(clothed, thick));
stepCloth(cloth, thick, { dt: 1 / 60, skin: Float64Array.from({ length: 16 }, (_, i) => (i % 5 ? 0 : 1)) }, { ...solverSettings(ClothSettings.parse({})), reach: 0.02 });
drawShare(cloth, 1, THICK); cloth.body.pool.points.draw(0, null); drawRegion(state);
const store = cloth.body.pool.points, origin = store.originOf(cloth.body.owner); let apart = 0;
state.positions.forEach((x, i) => { apart = Math.max(apart, Math.abs(x - store.drawnVertices[8 * Math.floor(i / 3) + (i % 3)] - origin[i % 3])); });
assert.ok(apart < 1e-5, `the host and the store draw it alike (${apart})`);
const across = (v) => { const at = Array.from(thick.drawing.vertices.keys()).filter((k) => thick.drawing.vertices[k] === v && !thick.drawing.solid.outs[k]).map((k) => state.positions.subarray(3 * k, 3 * k + 3)); return Math.max(...at.flatMap((a) => at.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])))); };
assert.ok(fitted.bands.every((band) => Math.abs(across(bandVertex(band, 0, band.rows)) - 2 * THICK) < 1e-4), 'a band is drawn two layers thick');

// ---- Akai's quiver, as the app's model reads her: one skinned mesh, its skin's joints in order
const glb = readGlb(new Uint8Array(readFileSync(new URL('../../public/models/Akai.glb', import.meta.url)))), { json, bin } = glb;
const read = (i, T) => { const a = json.accessors[i], v = json.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], at = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0); return T.from(new { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }[a.componentType](bin.buffer.slice(at, at + a.count * n * { 5126: 4, 5123: 2, 5125: 4, 5121: 1 }[a.componentType]))); };
const p = json.meshes[0].primitives[0], rig = rigOf(glb), skeleton = { names: rig.bones.map((b) => b.name), parents: rig.bones.map((b) => b.parent) };
const akai = { name: 'akai', positions: read(p.attributes.POSITION, Float32Array), normals: read(p.attributes.NORMAL, Float32Array), uvs: read(p.attributes.TEXCOORD_0, Float32Array),
  joints: read(p.attributes.JOINTS_0, Float32Array), weights: read(p.attributes.WEIGHTS_0, Float32Array), indices: read(p.indices, Uint32Array) };
const quiver = Wearable.schema.parse({ id: 'quiver', name: 'Quiver', ...extracted([akai], skeleton, { rule: 'quiver', rigid: true }), simulation: 'none' });
assert.equal(quiver.items.length, 5, 'the quiver rule finds her five arrows');
assert.equal(new Set(quiver.items.flat()).size, quiver.items.flat().length, 'each arrow its own shaft and fletching');
assert.ok(quiver.bone.includes('Spine'), `the quiver is bound to her chest (${quiver.bone})`);
const worn = regionOn({ meshes: [akai], skeleton }, quiver);
assert.equal(worn.mesh.positions.length / 3, quiver.source.vertices.length, 'worn as the model has it, every vertex of the region');
assert.equal(worn.hidden.akai.reduce((s, h) => s + h, 0), quiver.source.vertices.length, 'the Body leaves the region out');
assert.ok(worn.rigid && worn.mesh.pins.every((x) => x === 0), 'a rigid Wearable is held whole');
const strap = Wearable.schema.parse({ id: 'strap', name: 'Strap', ...extracted([akai], skeleton, { pieces: ['0:27'], heldBy: quiver }), holds: [{ opening: 'seams', held: 0.005, reach: 0.04 }] });
// (a capsule on its bone round the quiver, not its arrows, for cloth to keep off)
const [joint] = worn.colliders.joints, r = worn.colliders.radii, q = worn.colliders.ends;
assert.ok(worn.colliders.joints.length === 1 && skeleton.names[joint] === quiver.bone && r[1] > r[0] && Math.hypot(q[3] - q[0], q[4] - q[1], q[5] - q[2]) > 0.3, 'the quiver keeps cloth off as one tapered capsule');
const wornStrap = regionOn({ meshes: [akai], skeleton }, strap), pinsOfStrap = wornStrap.mesh.pins;
assert.equal(wornStrap.colliders.joints.length, 0, 'a cloth Wearable has no capsule of its own');
assert.ok(strap.seams.length > 0 && pinsOfStrap.some((x) => x === 0) && pinsOfStrap.some((x) => x === 1), 'a strap is held at its seams to the quiver and free between');
// (a node showing two arrows: the other three are drawn as none)
const bones = skeleton.names.length, skin = Float64Array.from({ length: 16 * bones }, (_, i) => (i % 16) % 5 === 0 ? 1 : 0), s = rigidState(worn.mesh, 'quiver', worn.items, {});
stepRigid(s, { skin, worn: { quiver: 2 } });
const spread = (item) => Math.max(...item.map((v) => Math.hypot(s.positions[3 * v] - s.positions[3 * item[0]], s.positions[3 * v + 1] - s.positions[3 * item[0] + 1], s.positions[3 * v + 2] - s.positions[3 * item[0] + 2])));
assert.ok(spread(worn.items[1]) > 0.01 && worn.items.slice(2).every((item) => spread(item) === 0), 'the arrows past those shown are drawn as none');
// (her model changed: refused, never cut wrong)
const moved = { ...akai, positions: Float32Array.from(akai.positions, (v, i) => (i === 0 ? v + 0.01 : v)) };
assert.notEqual(fingerprintOf(moved.positions), quiver.source.fingerprint);
assert.throws(() => regionOn({ meshes: [moved], skeleton }, quiver), /extract it again/, 'a changed model is reported');
// ---- cut over a form that ends in a ragged line above its hem, it stays outside that all the way round
{
  const N = 48, tube = (r, high, low, cut = () => false) => { const rows = Math.round((high - low) / 0.02), positions = [], indices = []; for (let k = 0; k <= rows; k++) for (let c = 0; c < N; c++) positions.push(r * Math.cos((2 * Math.PI * c) / N), high - 0.02 * k, r * Math.sin((2 * Math.PI * c) / N)); for (let k = 0; k < rows; k++) for (let c = 0; c < N; c++) { const [a, b] = [k * N + c, k * N + ((c + 1) % N)]; if (!cut(c, high - 0.02 * k)) indices.push(a, b, a + N, b, b + N, a + N); } return { positions: Float64Array.from(positions), indices: Uint32Array.from(indices) }; };
  const form = tube(0.15, 1.4, 1, (c, y) => c < N / 2 && y < 1.07), worn = tube(0.2, 1.4, 0.98), first = worn.positions.length / 3, seam = Array.from({ length: N }, (_, c) => [0.96, 0.96, 0.92, 0.92].flatMap((y) => [0.2 * Math.cos((2 * Math.PI * c) / N), y, 0.2 * Math.sin((2 * Math.PI * c) / N)])).flat();
  const garment = { positions: Float64Array.from([...worn.positions, ...seam]), indices: worn.indices, bands: [{ first, rows: 1, columns: N }] }, all = (m) => new Float64Array(m.positions.length / 3).fill(1); garment.welded = weld(garment.positions);
  const cut = cutOver(garment, { ...form, tubes: [all(form)] }, [all(garment)], [[0, 1, 0]], { room: 0.01, sleeves: 0.01, straight: 0 }), nearest = Math.min(...Array.from({ length: first }, (_, v) => Math.hypot(cut.positions[3 * v], cut.positions[3 * v + 2])));
  assert.ok(nearest > 0.15, `the garment comes to ${nearest.toFixed(3)} m of the middle of a form 0.15 m round`);
  // a belt worn over the form, lower than a string's step: the garment is lifted off it, and lies as it did elsewhere
  const belt = { positions: Float64Array.from({ length: 6 * N }, (_, k) => { const v = Math.floor(k / 3), w = (2 * Math.PI * (v % N)) / N; return [0.175 * Math.cos(w), v < N ? 1.245 : 1.235, 0.175 * Math.sin(w)][k % 3]; }), indices: Uint32Array.from(Array.from({ length: N }, (_, c) => [c, (c + 1) % N, c + N, (c + 1) % N, N + ((c + 1) % N), c + N]).flat()) };
  const over = cutOver(garment, { ...form, over: belt, tubes: [all(form)] }, [all(garment)], [[0, 1, 0]], { room: 0.01, sleeves: 0.01, straight: 0 }), off = (m, v) => Math.hypot(m.positions[3 * v], m.positions[3 * v + 2]);
  for (let v = 0; v < first; v++) { const y = garment.positions[3 * v + 1]; if (Math.abs(y - 1.24) < 0.008) assert.ok(off(over, v) > 0.177, `${off(over, v).toFixed(4)} m from the middle over a belt 0.175 m round`); if (Math.abs(y - 1.24) > 0.05) assert.ok(Math.abs(off(over, v) - off(cut, v)) < 1e-9, 'off the belt it lies as it did'); }
}
// ---- a belt that stands 2 cm out of a body's shape is held off all round, on it and not past it; one within the shape needs nothing
{
  const N = 48, belt = (r) => ({ positions: Float64Array.from({ length: 6 * N }, (_, k) => { const v = Math.floor(k / 3), w = (2 * Math.PI * (v % N)) / N; return [0.03 + r * Math.cos(w), v < N ? 1.03 : 1.0, 0.02 + r * Math.sin(w)][k % 3]; }), indices: Uint32Array.from(Array.from({ length: N }, (_, c) => [c, (c + 1) % N, c + N, (c + 1) % N, N + ((c + 1) % N), c + N]).flat()) });
  const shape = capsulesScene(Float64Array.of(0.03, 0.8, 0.02, 0.03, 1.2, 0.02, 0.1, 0.1)), held = waistOf(belt(0.12), shape, 7, 0.9), angles = [];
  assert.ok(held.joints.length > 0 && held.joints.every((j) => j === 7), 'on its joint');
  for (let k = 0; k < held.joints.length; k++) { const x = held.ends[6 * k] - 0.03, z = held.ends[6 * k + 2] - 0.02; assert.ok(Math.abs(Math.hypot(x, z) + held.radii[2 * k] - 0.12) < 0.002, 'its outside lies on the belt'); angles.push(Math.floor((4 * (Math.atan2(z, x) + Math.PI)) / (2 * Math.PI + 1e-9))); }
  assert.equal(new Set(angles).size, 4, 'on every side'); assert.equal(waistOf(belt(0.09), shape, 7, 0.9).joints.length, 0, 'nothing where the shape holds it');
}
// What lies under a garment: a tube round a rod has it beneath at half its height, whichever way it winds, not at its rim, outside or past it
{
  const { beneathOf } = await import('./beneath.js'), N = 48, positions = [], indices = [], at = [[0.08, 0.2, 0], [0.08, 0.002, 0], [0.12, 0.2, 0], [0.08, 0.45, 0]];
  for (let j = 0; j <= 20; j++) for (let k = 0; k < N; k++) positions.push(0.1 * Math.cos((2 * Math.PI * k) / N), 0.02 * j, 0.1 * Math.sin((2 * Math.PI * k) / N));
  for (let j = 0; j < 20; j++) for (let k = 0; k < N; k++) { const a = j * N + k, b = j * N + ((k + 1) % N); indices.push(a, a + N, b, b, a + N, b + N); }
  for (const way of [indices, indices.map((_, i, all) => all[i % 3 ? i + 3 - 2 * (i % 3) : i])]) assert.deepEqual(Array.from(beneathOf({ positions, indices: way }, at.flat()), (v) => Math.round(v * 20) / 20), [1, 0, 0, 0], 'what lies under a tube');
}

console.log('wearables ok');
