// The Collider on Akai: the bone fit's scene, as the SDF core evaluates it, is the surface the store collides with
// (its program placed in the bind pose), and it hugs the skin closer than the capsules fitted from each joint's vertices.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile, distanceOf } from '@propolisa/sdf';
import { readGlb } from '../clips/gltf-clips.js';
import { bodySeen, fitAya, fitBest, fitBones, fitBoxes, fitSpheres, skeletonOf } from './collider-fit.js';
import { bareness, bodyOf, CONTROLS, ownBody, PRESETS, tuned } from './aya/index.js';
import { SEEN } from './aya/settle.js';
import { tabled } from './aya/detail.js';
import { builtBy } from './model-build.js';
import { BUILT, builtFiles, buildIn } from '../export/built-model.js';
import { likeness } from './aya/likeness.js';
import { ownRig } from './aya/measure.js';
import { muscled, volumeOf } from './aya/muscles.js';
import { HEADS } from '../models/heads.js';
import { boneNamed, GAME_SKELETON, partNamed } from '../motion/bones.js';
import { refined } from './collider-refine.js';
import { authoredPart, bodyCollider, capsulesScene, placedProgram, placedScene, slotSkins } from './collider.js';
import { stackColliders } from './cloth/stack.js';
import { finerOf } from './creator/still-frames.js';
import { mayLeave } from './whose-face.js';
import { builtIn } from '../core/doc.js';
import { readWearable } from '../wearables/mesh.js';
import '../wearables/wearable.js';
import { wornOn } from '../wearables/worn.js';

const modelOf = (file) => {
  const { json, bin } = readGlb(new Uint8Array(readFileSync(new URL(`../../public/models/${file}`, import.meta.url))));
  const read = (i, T) => { const a = json.accessors[i], v = json.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type], at = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0); return T.from(new { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }[a.componentType](bin.buffer.slice(at, at + a.count * n * { 5126: 4, 5123: 2, 5125: 4, 5121: 1 }[a.componentType]))); };
  const skin = json.skins[0], names = skin.joints.map((n) => json.nodes[n].name), index = new Map(skin.joints.map((n, j) => [n, j]));
  const parent = names.map(() => -1);
  skin.joints.forEach((n, j) => (json.nodes[n].children ?? []).forEach((c) => index.has(c) && (parent[index.get(c)] = j)));
  const meshes = json.nodes.filter((n) => n.skin === 0).flatMap((n) => json.meshes[n.mesh].primitives.map((p, k) => ({
    name: `${n.name}${k}`, bones: names, positions: read(p.attributes.POSITION, Float64Array), normals: read(p.attributes.NORMAL, Float64Array), joints: read(p.attributes.JOINTS_0, Int32Array), weights: read(p.attributes.WEIGHTS_0, Float64Array), indices: read(p.indices, Uint32Array),
  })));
  return { names, parent, meshes, skeleton: skeletonOf(names, parent, read(skin.inverseBindMatrices, Float64Array)) };
};
const { names, parent, meshes, skeleton } = modelOf('Akai.glb');

const started = performance.now(), fit = fitBones(meshes, skeleton), took = performance.now() - started;
const jointOf = (name) => names.indexOf(name);
const part = authoredPart(fit, jointOf), collider = bodyCollider([part]);
assert.equal(part.issue, null, 'every fitted shape collides and has its bone');
assert.ok(collider.joints.length >= 20, `a shape a bone that carries the body (${collider.joints.length})`);

// the store's surface: the collider's program placed by every joint at its bind pose
const bind = Float64Array.from({ length: 16 * names.length }, (_, i) => (i % 16) % 5 === 0 ? 1 : 0);
const storeOf = (c) => distanceOf(placedProgram(c, slotSkins(c, bind), [0, 0, 0]));
const sdf = distanceOf(compile(fit.scene)), store = storeOf(collider), body = meshes[0].positions, samples = [];
for (let v = 0; v < body.length / 3; v += 7) samples.push([body[3 * v], body[3 * v + 1], body[3 * v + 2]]);
let worst = 0;
for (const p of samples) for (const s of [0, 0.02, -0.02]) { const q = [p[0] + s, p[1] - s, p[2] + s]; worst = Math.max(worst, Math.abs(sdf(...q) - store(...q))); }
assert.ok(worst < 1e-5, `the scene draws the surface the store collides with (worst ${(worst * 1000).toFixed(4)} mm)`);

// how far the skin lies from each collider's surface: the bone fit against the fitted capsules
const auto = stackColliders(meshes, []);
const gap = (f) => { const g = samples.map((p) => Math.abs(f(...p))).sort((x, y) => x - y); return { median: g[g.length >> 1] * 1000, p90: g[Math.floor(0.9 * g.length)] * 1000 }; };
const [bones, fitted] = [gap(store), gap(storeOf(auto))];
console.log(`collider: ${collider.joints.length} shapes fitted in ${took.toFixed(0)} ms; skin to surface median ${bones.median.toFixed(1)} mm, p90 ${bones.p90.toFixed(1)} mm (fitted capsules ${fitted.median.toFixed(1)}, ${fitted.p90.toFixed(1)})`);
assert.ok(bones.median <= fitted.median, 'the bone fit lies closer to the skin');

// medial spheres: they lie about as close to the skin
const sphereStart = performance.now(), balls = fitSpheres(meshes, skeleton), ballsTook = performance.now() - sphereStart;
assert.equal(authoredPart(balls, jointOf).issue, null, 'every sphere collides and has its bone');
const ballGap = gap(storeOf(bodyCollider([authoredPart(balls, jointOf)])));
console.log(`collider: ${Object.keys(balls.bones).length} spheres fitted in ${ballsTook.toFixed(0)} ms; skin to surface median ${ballGap.median.toFixed(1)} mm, p90 ${ballGap.p90.toFixed(1)} mm`);
assert.ok(ballGap.median <= fitted.median, 'the spheres lie closer to the skin than the fitted capsules');

// tapered boxes: they collide as they draw, closer to the skin than the cones
const boxes = fitBoxes(meshes, skeleton), boxStore = storeOf(bodyCollider([authoredPart(boxes, jointOf)])), boxSdf = distanceOf(compile(boxes.scene));
assert.ok(samples.every((p) => Math.abs(boxStore(...p) - boxSdf(...p)) < 1e-5), 'the boxes draw the surface the store collides with');
const boxGap = gap(boxStore);
console.log(`collider: tapered boxes skin to surface median ${boxGap.median.toFixed(1)} mm, p90 ${boxGap.p90.toFixed(1)} mm`);
assert.ok(boxGap.median < bones.median && boxGap.p90 < bones.p90, 'tapered boxes lie closer to the skin than round cones');

// best per bone: each bone's cone, box or spheres, whichever lies closest, so the whole lies closer than any one fit
const bestGap = gap(storeOf(bodyCollider([authoredPart(fitBest(meshes, skeleton), jointOf)])));
console.log(`collider: best per bone skin to surface median ${bestGap.median.toFixed(1)} mm, p90 ${bestGap.p90.toFixed(1)} mm`);
assert.ok(bestGap.median <= Math.min(bones.median, boxGap.median, ballGap.median) && bestGap.p90 <= Math.min(bones.p90, boxGap.p90, ballGap.p90), 'best per bone lies closer than any one fit');

// a part of the body is found by its place, also where a rig's own names say something else: Mixamo's without their prefix call the collarbone a LeftShoulder
{
  const own = { names: skeleton.names, parents: skeleton.parent }, bare = { names: own.names.map((n) => n.split(':').at(-1)), parents: own.parents }; assert.equal(bare.names[boneNamed(bare, 'LeftShoulder')], 'LeftShoulder'); assert.equal(bare.names[partNamed(bare, 'LeftShoulder')], 'LeftArm');
  for (const n of GAME_SKELETON.names) assert.equal(partNamed(bare, n), boneNamed(own, n), `${n} without a prefix`);
}

// Aya: it collides as it draws, lies closer to the skin than round cones on bones, and has no knob: no shape's end stands
// bare of the body where a body has no tip, at any level or tuned as an artist may
const shapesIn = (n) => (n.children ? n.children.flatMap(shapesIn) : [n]), TIPS = /Pelvis|Palm|Tip|Thumb|Index|Middle|Ring|Pinky|Finger|Foot|Heel/;
const knobs = ({ scene }) => { const f = distanceOf(compile(scene)); return bodyOf(scene).filter((n) => !TIPS.test(n.name) && ['a', 'b'].some((end) => bareness(f, n, end) > SEEN)).map((n) => n.name); };
const sculpted = fitAya(meshes, skeleton, { kept: HEADS.akai }), sculptPart = authoredPart(sculpted, jointOf);
assert.equal(sculptPart.issue, null, 'every shape of Aya collides and has its bone');
const sculptStore = storeOf(bodyCollider([sculptPart])), sculptSdf = distanceOf(compile(sculpted.scene));
assert.ok(samples.every((p) => Math.abs(sculptStore(...p) - sculptSdf(...p)) < 1e-5), 'Aya draws the surface the store collides with');
const sculptGap = gap(sculptStore);
console.log(`collider: Aya ${Object.keys(sculpted.bones).length} shapes, skin to surface median ${sculptGap.median.toFixed(1)} mm, p90 ${sculptGap.p90.toFixed(1)} mm`);
assert.ok(sculptGap.median < bones.median, 'Aya lies closer to the skin than round cones');
const levels = Object.fromEntries(['full', 'medium', 'low'].map((detail) => [detail, ownBody({ detail })])), counts = Object.values(levels).map((l) => shapesIn(l.scene).length);
assert.ok(counts[0] > 1.3 * counts[1] && counts[1] > 1.2 * counts[2], `fewer shapes a level (${counts})`);
for (const [of, body] of [['fitted', sculpted], ...Object.entries(levels)]) assert.deepEqual(knobs(body), [], `no knobs on Aya ${of}`);
// (fitted or made of its own proportions, neither thigh reaches over the middle)
for (const { scene, aya: { frame: { at, right } } } of [sculpted, ...Object.values(levels)]) for (const { name, args: { a, b, r1, r2 } } of bodyOf(scene).filter((n) => /^(Left|Right) (Hamstrings|Quadriceps)$/.test(n.name))) for (const [p, r] of [[a, r1], [b, r2]]) assert.ok(Math.abs(p.reduce((s, v, e) => s + (v - at[e]) * right[e], 0)) >= r, `${name} on its own side`);
const numbers = (o) => (typeof o === 'number' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(numbers) : []), posed = ({ scene }) => shapesIn(scene).flatMap((n) => numbers([n.args, n.modifiers.map((m) => m.args)]));
const areas = (group) => Object.keys(CONTROLS).filter((k) => CONTROLS[k].group === group), byArea = Object.fromEntries([...areas('Muscle by Area').map((k) => [k, 1]), ...areas('Fat by Area').map((k) => [k, -1])]);
const off = [...Object.values(PRESETS), byArea].flatMap((preset) => { const back = posed(tuned(tuned(levels.medium, preset), {})), was = posed(levels.medium); return back.map((v, i) => Math.abs(v - was[i])); });
assert.ok(Math.max(...off) < 1e-9, 'turned back, every preset leaves it as it was');
for (const set of [byArea, ...Object.values(PRESETS)]) assert.deepEqual(knobs(tuned(levels.medium, set)), [], `no knobs on Aya turned (${Object.keys(set)})`);
{ const { head, ...aya } = levels.low.aya, plain = { ...levels.low, aya }; assert.ok(tuned(plain, { fatBelly: 1, jaw: 1 }).aya.controls.fatBelly === 1, 'a body without a head is turned too'); }
const turnedBy = (key, name) => CONTROLS[key].does.filter(([about, by]) => !by.blend && about.test(name)).length;
for (const [whole, group] of [['muscle', 'Muscle by Area'], ['weight', 'Fat by Area']]) for (const { name } of shapesIn(levels.full.scene)) assert.equal(areas(group).reduce((n, k) => n + turnedBy(k, name), 0), turnedBy(whole, name), `${name}: ${whole} on every area is ${whole} all over`);

// a model follows its Body: heavier it is filled out, at the controls it began from it stays, and turned back it is as it was; never its head
{
  const { positions, normals } = meshes[0], some = { positions: positions.slice(0, 3 * 900), normals: normals.slice(0, 3 * 900), indices: Array.from(meshes[0].indices).filter((_, i, all) => [0, 1, 2].every((k) => all[i - (i % 3) + k] < 900)) }, heavy = tuned(sculpted, { weight: 1 }), neck = sculpted.aya.frame.joints.Head[1];
  const [as] = builtBy(heavy, { weight: 1 }, [some]), [out] = builtBy(heavy, {}, [some]), far = Array.from({ length: 900 }, (_, v) => Math.hypot(...[0, 1, 2].map((e) => out.positions[3 * v + e] - some.positions[3 * v + e])));
  assert.equal(as.most, 0); assert.ok(out.most > 0.002 && out.most < 0.08, `filled out by ${out.most} m`); far.forEach((d, v) => assert.ok(some.positions[3 * v + 1] < neck || d === 0, 'its head stays'));
  // and its file, as an export ships it: the same places moved the same, its ranges told anew, all else as it was
  const floats = Float32Array.from([...some.positions, ...some.normals]), bin = new Uint8Array(floats.buffer), size = 12 * 900, json = { asset: { version: '2.0' }, nodes: [{ name: 'Body', mesh: 0, skin: 0 }], skins: [{ joints: [0] }], meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 } }] }], accessors: [0, 1].map((k) => ({ bufferView: k, componentType: 5126, count: 900, type: 'VEC3' })), bufferViews: [0, 1].map((k) => ({ buffer: 0, byteOffset: k * size, byteLength: size })), buffers: [{ byteLength: bin.length }] };
  const text = new TextEncoder().encode(JSON.stringify(json).padEnd(Math.ceil(JSON.stringify(json).length / 4) * 4)), file = new Uint8Array(28 + text.length + bin.length), head = new DataView(file.buffer); [0x46546c67, 2, file.length, text.length, 0x4e4f534a].forEach((v, i) => head.setUint32(4 * i, v, true)); file.set(text, 20); head.setUint32(20 + text.length, bin.length, true); head.setUint32(24 + text.length, 0x004e4942, true); file.set(bin, 28 + text.length);
  const geometry = (from) => [{ kind: 'build', settings: { from } }, { kind: 'collider', settings: heavy }], shipped = (await builtFiles({ body: { model: 'adam', geometry: geometry({}) } }, async () => file))[BUILT], got = readGlb(shipped), told = new Float32Array(got.bin.slice(0, size).buffer), lone = builtBy(heavy, {}, [{ positions: some.positions, normals: some.normals, indices: Array.from({ length: 900 }, (_, i) => i) }])[0].positions;
  assert.ok(told.every((v, i) => Math.abs(v - lone[i]) < 1e-6), 'the file it ships is built as it is seen'); assert.ok(Math.abs(got.json.accessors[0].max[1] - Math.max(...lone.filter((_, i) => i % 3 === 1))) < 1e-6); assert.equal(buildIn(geometry({ weight: 1 })), null); assert.deepEqual(await builtFiles({ body: { model: 'adam', geometry: [] } }, async () => file), {});
}

// refined: a sphere of the wrong size and place comes onto the skin it stands for
const [c, r] = [[0.1, 1.2, 0.05], 0.11], round = Array.from({ length: 300 }, (_, i) => { const y = 1 - (2 * i + 1) / 300, a = i * 2.39996, s = Math.sqrt(1 - y * y); return [c[0] + r * s * Math.cos(a), c[1] + r * y, c[2] + r * s * Math.sin(a)]; });
const ball = { id: 2, op: 'sdSphere', args: { r: 0.08 }, material: {}, modifiers: [{ id: 3, op: 'opTranslate', args: { t: [0.12, 1.18, 0.05] } }], children: [] };
const near = refined({ scene: { id: 1, op: 'opSmoothUnion', args: { k: 0.03 }, material: {}, modifiers: [], children: [ball] }, bones: {} }, round, { cover: 0 }), onSkin = distanceOf(compile(near.scene));
assert.ok(round.every((p) => Math.abs(onSkin(...p)) < 5e-4), 'refined shapes lie on the skin');
// (and a body's two sides are fitted as one, across x = 0)
const eye = (id, name, x) => ({ ...ball, id, name, modifiers: [{ id: id + 1, op: 'opTranslate', args: { t: [x, 1.18, 0.05] } }] }), both = round.flatMap(([x, y, z]) => [[x + 0.05, y, z], [-x - 0.05, y, z]]);
const [l, o] = refined({ scene: { id: 1, op: 'opUnion', args: {}, material: {}, modifiers: [], children: [eye(2, 'Left Ball', 0.17), eye(4, 'Right Ball', -0.12)] }, bones: {} }, both, { cover: 0, mirror: 0 }).scene.children;
assert.ok(Math.abs(l.args.r - 0.11) < 1e-3 && l.args.r === o.args.r && l.modifiers[0].args.t[0] === -o.modifiers[0].args.t[0], 'left and right are fitted as one');

// its jaw is a part of its own, on the head's bone, with the hinge it opens about
const partOf = (n, name) => (n.name === name ? n : (n.children ?? []).map((c) => partOf(c, name)).find(Boolean)), [hinge] = sculpted.hinges, jaw = partOf(sculpted.scene, 'Jaw');
assert.ok(hinge.part === 'Jaw' && shapesIn(jaw).every((n) => /Head/.test(sculpted.bones[n.id])), 'the jaw is a group on the head with a hinge');

// a Collider entry in the stack takes the body's place, mirrored for an engine reading glTF as it is
const stacked = storeOf(stackColliders(meshes, [{ kind: 'collider', settings: fit }])), mirrored = storeOf(stackColliders(meshes, [{ kind: 'collider', settings: fit }], [], true));
assert.ok(samples.every((p) => Math.abs(stacked(...p) - sdf(...p)) < 1e-5), 'the stack collides with the authored shapes');
assert.ok(samples.every((p) => Math.abs(mirrored(-p[0], p[1], p[2]) - sdf(...p)) < 1e-5), 'mirrored for an engine reading glTF as it is');
// a body that walks on takes its surface with it, step after step: its program refilled is as one compiled afresh
{
  const walked = (z) => slotSkins(collider, bind.map((v, i) => (i % 16 === 14 ? z : v))), program = placedProgram(collider, walked(0), [0, 0, 0]), p = samples[0];
  for (const z of [0.1, 0.2, 0.3]) {
    placedScene(collider, walked(z), [0, 0, 0]);
    assert.ok(Math.abs(distanceOf(program.refill())(p[0], p[1], p[2] + z) - sdf(...p)) < 1e-5, `the surface follows the body to ${z} m`);
  }
}
// a likeness: the layer over a ball brings it onto a lumpy one's own triangles, and the table a graphics card reads holds the same
{
  const N = 48, points = [], indices = []; for (let i = 0; i <= N; i++) for (let k = 0; k < 2 * N; k++) { const u = (Math.PI * i) / N, w = (Math.PI * k) / N, r = 0.05 + 0.0015 * Math.sin(5 * u) * Math.cos(4 * w); points.push([r * Math.sin(u) * Math.cos(w), r * Math.cos(u), r * Math.sin(u) * Math.sin(w)]); }
  for (let i = 0; i < N; i++) for (let k = 0; k < 2 * N; k++) { const at = (a, b) => a * 2 * N + (b % (2 * N)); indices.push(at(i, k), at(i, k + 1), at(i + 1, k), at(i + 1, k), at(i, k + 1), at(i + 1, k + 1)); }
  const ball = (x, y, z) => Math.hypot(x, y, z) - 0.05, layer = likeness(ball, { points, normals: points.map((p) => p.map((v) => v / 0.05)), indices }, [], [0, 0.05, 0, 0.03]), kept = layer.packed(), { coarse, half } = kept, { table, values } = tabled(kept), off = [], bare = [];
  for (let t = 0; t < indices.length; t += 33) { const [a, b, c] = [0, 1, 2].map((k) => points[indices[t - (t % 3) + k]]), p = a.map((v, e) => 0.5 * v + 0.3 * b[e] + 0.2 * c[e]); if (Math.hypot(p[0], p[1] - 0.05, p[2]) > 0.027) continue; bare.push(Math.abs(ball(...p))); off.push(Math.abs(ball(...p) + layer.at(...p))); }
  assert.ok(Math.max(...bare) > 1e-3 && Math.max(...off) < 1e-4, `within 0.1 mm of its triangles (${(1000 * Math.max(...off)).toFixed(3)} mm of ${(1000 * Math.max(...bare)).toFixed(2)})`);
  for (let s = 0, seen = 0; s < table.length && seen < 40; s += 4) { if (!table[s + 2]) continue; seen++; const h = coarse / 2 ** (table[s + 1] >>> 16), p = [table[s] & 65535, table[s] >>> 16, table[s + 1] & 65535].map((v) => (v - half + 0.5) * h), mid = values.subarray(8 * (table[s + 2] - 1), 8 * table[s + 2]).reduce((x, v) => x + v / 8, 0); assert.ok(Math.abs(layer.at(...p) - mid) < 1e-7, 'packed as it is read'); }
}
// many noisy frames of a moving face make one nearer the truth than any of them, in the colours of the one kept
{
  const size = 48, noise = (i) => { const v = Math.sin(i * 127.1) * 43758.5453; return 40 * (v - Math.floor(v) - 0.5); }, truth = (x, y) => 128 + 40 * Math.sin(x / 3) * Math.cos(y / 4) + 20 * Math.sin((x + y) / 2);
  const film = Array.from({ length: 12 }, (_, f) => { const data = new Uint8ClampedArray(4 * size * size).fill(255); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) for (let e = 0; e < 3; e++) { const i = 4 * (y * size + x) + e; data[i] = truth(x + 0.13 * f, y - 0.09 * f) + noise(i + 9973 * f); } return { data, width: size, height: size }; });
  const off = ({ data }) => { let sum = 0; for (let y = 8; y < size - 8; y++) for (let x = 8; x < size - 8; x++) sum += Math.abs(data[4 * (y * size + x)] - truth(x, y)); return sum / (size - 16) ** 2; }, mean = ({ data }) => data.reduce((s, v) => s + v, 0) / data.length, made = finerOf(film, 0, 1);
  assert.ok(off(made) < 0.75 * off(film[0]), `${off(made)} against ${off(film[0])}`); assert.ok(Math.abs(mean(made) - mean(film[0])) < 1);
}
// a face from a picture leaves in no package till it is said to be nobody's or one's own, wherever in a Character it is
{
  const data = (aya) => ({ id: 'a', modes: { b: { body: { geometry: [{ kind: 'collider', settings: { aya } }] } } } });
  for (const aya of [{ gnm: { another: true } }, { picture: {} }, { picture: { whose: 'friend' } }, { picture: { whose: 'toString' }, gnm: { another: true } }]) assert.throws(() => mayLeave(data(aya)), /cannot be exported/);
  for (const aya of [undefined, { gnm: { by: [1] } }, { picture: { whose: 'me' }, gnm: { another: true } }, { picture: { whose: 'nobody' } }]) mayLeave(data(aya));
}
// a leg's muscles: none where none are asked for, each belly's volume kept as a knee bends, one leg the other's mirror
{
  const data = JSON.parse(readFileSync(new URL('../../public/models/muscle-motion.json', import.meta.url))), body = ownBody(), rig = ownRig(), named = (scene, name) => bodyOf(scene).find((n) => n.name === name).args, volume = ({ a, b, r1, r2 }) => volumeOf(Math.hypot(...a.map((v, e) => v - b[e])), r1, r2);
  const c = Math.cos(1.2), s = Math.sin(1.2), bent = (n) => (/Knee|Ankle|Toe/.test(n) ? [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1] : null), worked = (set) => muscled(body.scene, { bones: body.bones, frame: body.aya.frame }, rig, bent, data, set);
  assert.equal(worked({ response: 0 }), body.scene); const now = worked({ response: 1 });
  for (const name of ['Quadriceps', 'Hamstrings', 'Calf']) { const [was, left, right] = [named(body.scene, `Left ${name}`), named(now, `Left ${name}`), named(now, `Right ${name}`)]; assert.notDeepEqual(left.a, was.a, `${name} goes with the knee`); assert.ok(Math.abs(volume(left) / volume(was) - 1) < 1e-6, `${name} keeps its volume`); left.a.forEach((v, e) => assert.ok(Math.abs(v - (e ? 1 : -1) * right.a[e]) < 2e-3, `${name} is the same on both sides`)); }
}
// a Body under clothes is fitted to its model again and again the same: the part of the body it wears is drawn on the
// Body's own turned shape, and is no measure of the model
{
  const { names, parent, meshes, skeleton } = modelOf('Leonard.glb'), fit = { ...builtIn('wearables', 'under_body'), fit: { ...builtIn('wearables', 'under_body').fit, subdivide: 0 }, look: 'own' }, garment = readWearable(new Uint8Array(readFileSync(new URL('../../public/wearables/UnderBody.glb', import.meta.url))));
  const model = { meshes: meshes.map((m) => ({ ...m, uvs: new Float32Array(m.positions.length / 3 * 2) })), skeleton: { names, parents: parent }, binds: Float64Array.from(skeleton.at.flat()) };
  const bare = wornOn(model, garment, fit), turned = wornOn(model, garment, { ...fit, shape: capsulesScene(Float64Array.of(-0.1, 1.2, 0, 0.1, 1.2, 0, 0.19, 0.19)) }), given = (worn) => bodySeen(meshes, [worn]).map(({ positions, indices }) => `${positions} ${indices}`).join();
  assert.ok(turned.mesh.positions.length !== bare.mesh.positions.length || turned.mesh.positions.some((v, i) => Math.abs(v - bare.mesh.positions[i]) > 0.005), 'drawn, it lies on the Body'); assert.ok(given(turned) === given(bare), 'a fit is given the model');
}
// a trunk with the folds of its clothes in it (a ball for a chest, a groove under the ribs) held to people's line at its own size, and on it still however strong, lean or heavy it is turned
{
  const { ownBody, tuned } = await import('./aya/index.js'), { asPeople, offLine, profileOf, soundLine } = await import('./aya/trunk.js');
  const own = await ownBody({ height: 1.75 }), skeleton = { names: ['LeftArm', 'RightArm', 'HeadTop_End'], at: [[0.195, 1.417, -0.025], [-0.195, 1.417, -0.025], [0, 1.75, 0]] }, about = { joint: skeleton.at[0], height: 1.75 };
  const off = (s) => { const p = profileOf(s.scene, about); return offLine(p, soundLine(p, 'man'), 'man', about.height).all; }, bad = structuredClone(own);
  (function spoil(n) { if (/(Left|Right) Breast/.test(n.name)) { n.args.r1 = n.args.r2 = 0.085; n.args.b[2] += 0.03; } if (/(Left|Right) Abdomen/.test(n.name)) { n.args.r1 *= 0.7; n.args.r2 *= 0.7; } n.children?.forEach(spoil); })(bad.scene);
  const sound = asPeople(bad, skeleton, { like: 'man' }), turned = [{ muscle: 1 }, { muscle: -1 }, { weight: 1 }, { weight: -1 }].map((c) => off(tuned(sound, c)));
  assert.ok(off(bad) > 12 && off(sound) < 6, `a trunk on people's line: ${off(bad).toFixed(1)} to ${off(sound).toFixed(1)} mm`); assert.ok(Math.max(...turned) < 12, `and near it as it is turned: ${turned.map((v) => v.toFixed(1))} mm`);
}

console.log('collider: ok');
