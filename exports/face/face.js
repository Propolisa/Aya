// A character's face from its files: await faceKit(scene, source, kit), `source` the path they lie at ('sophie/') or { about, read(name) } where they are
// held already, kit = face-materials.js (kit.useBabylon(B) first where Babylon is a module). Nothing of Aya's app.
let BABYLON = null;
export async function faceKit(scene, source, kit, { bounces = 1, samples = 4 } = {}) {
  BABYLON = kit.babylon(); const B = BABYLON, engine = scene.getEngine(), bytes = source.read ?? ((n) => fetch(source + n).then((r) => { if (!r.ok) throw new Error(`${n}: ${r.status}`); return r.arrayBuffer(); })), about = source.about ?? JSON.parse(new TextDecoder().decode(await bytes('kit.json'))), C = B.Constants;
  // the field's volumes, as skin and eyes ask them
  const textures = await Promise.all(about.volumes.map(async ({ name, size }) => Object.assign(new B.RawTexture3D(new Uint16Array(await bytes(`${name}.rg16f`)), size, size, size, C.TEXTUREFORMAT_RG, scene, false, false, C.TEXTURE_BILINEAR_SAMPLINGMODE, C.TEXTURETYPE_HALF_FLOAT), { name, wrapU: 0, wrapV: 0, wrapR: 0 })));
  const field = { bind(effect) { about.volumes.forEach(({ name, place }, i) => { effect.setTexture(name, textures[i]); effect.setFloat4(`${name}At`, ...place); }); } };
  // (its bytes are sRGB, which the card turns linear as it reads them, as Aya's own are)
  const { width, height, gammaSpace } = about.picture, plain = async () => Object.assign(new B.RawTexture(new Uint8Array(await bytes('skin-picture.rgba8')), width, height, C.TEXTUREFORMAT_RGBA, scene, true, false, C.TEXTURE_TRILINEAR_SAMPLINGMODE, C.TEXTURETYPE_UNSIGNED_BYTE, 0, true), { gammaSpace, anisotropicFilteringLevel: 8 });
  // (its pictures in the card's own blocks where whoever holds them can give those, with the skin's relief and shine where there are places for two more; else the one picture)
  const blocks = about.blocks && source.picture, places = engine._device?.limits.maxSampledTexturesPerShaderStage ?? engine.getCaps().maxTexturesImageUnits, held = (n) => source.picture(scene, n).then(({ texture, whole }) => { whole?.catch(() => {}); return texture; }), picture = await (blocks ? held('skin') : plain());
  if (blocks && about.blocks.relief && places >= 20) picture.fine = Object.fromEntries(await Promise.all(['relief', 'rough'].map(async (n) => [n, await held(n)])));
  const { told } = about, of = { head: kit.skinMaterial('skin', scene, picture), eye: kit.eyeMaterial('eyes', scene), hair: kit.hairMaterial('hair', scene), mouth: kit.mouthMaterial('mouth', scene) };
  // (the look its owner chose, of those its kit.json has)
  of.head.tell({ ...told.skin, complexion: { ...told.skin.complexion, ...about.looks?.[about.look] }, field, still: true }); of.eye.tell({ ...told.eye, field }); of.hair.tell({ complexion: told.hair, pigment: told.hair.browPigment, field }); of.mouth.tell(told.mouth);
  const swing = about.parts.some((p) => p.strands) && JSON.parse(new TextDecoder().decode(await bytes('swing.json'))), tied = about.parts.some((p) => p.bun) ? JSON.parse(new TextDecoder().decode(await bytes('tie.json'))) : null, meshes = await Promise.all(about.parts.map(async ({ name, kinds, world, colour, shines, strands, finish, rooted }) => {
    const mesh = new B.Mesh(name, scene), all = await Promise.all(Object.entries(kinds).map(async ([k, [size]]) => [k, size, new Float32Array(await bytes(`${name}.${k}.f32`))]));
    for (const [k, size, a] of all) mesh.setVerticesBuffer(new B.VertexBuffer(engine, a, k, k === 'position' || k === 'normal', false, size));
    // (hair written before its strips stood for several: each is one hair)
    if (kinds.hairTint && !kinds.hairOthers) mesh.setVerticesBuffer(new B.VertexBuffer(engine, new Float32Array(4 * (all[0][2].length / all[0][1])), 'hairOthers', false, false, 4));
    mesh.setIndices(new Uint32Array(await bytes(`${name}.index.u32`)), all[0][2].length / all[0][1]); mesh.material = strands || kinds.hairTint ? loose(kit, name, scene, field, finish, !!strands && samples < 2) : colour ? strandsOf(kit, name, scene, { ...told.hair, browsFrom: 'grown', hairColour: colour }, shines, field) : of[name.split('_')[0]]; mesh.soft = kinds.hairTint && !strands && samples < 2 ? finish ?? {} : null; mesh.alwaysSelectAsActiveMesh = true; mesh.freezeWorldMatrix(B.Matrix.FromArray(world)); if (strands) mesh.sways = swung(scene, swing.strands); if (rooted) mesh.roots = new Uint32Array(await bytes(`${name}.roots.u32`)); if (name.startsWith('hair_undone')) mesh.setEnabled(false); return mesh;
  }));
  // (the skin is drawn from outside alone: its inner side is head_within's)
  Object.assign(of.head, { backFaceCulling: true, cullBackFaces: false }); meshes.push(within(scene, meshes.find((m) => m.name === 'head')));
  const skin = Float32Array.from(meshes.find((m) => m.name === 'head').getVerticesData('position')), moves = about.moves && new Float32Array(await bytes('moves.f32')), worn = [];
  const pose = about.moves ? (B.ComputeShader && engine.getCaps().supportComputeShaders ? carder : mover)(about, Object.fromEntries(meshes.map((m) => [m.name, m])), of, moves, new Uint32Array(await bytes('hair.roots.u32')), new Float32Array(await bytes('head.bones.f32')), new Float32Array(await bytes('head.weights.f32')), (shown) => meshes.forEach((m, i) => { if (shown[m.name]) meshes[i] = shown[m.name]; })) : null;
  for (const m of meshes) if (m.soft) m.rim = rimOf(kit, m, scene, field);
  // (her lids go with her eyes: what gaze() asks of them is added to what pose() is given, as far as a blink leaves them open)
  let lids = {}, given = [{}, null]; const moved = (weights = {}, bones = null) => { given = [weights, bones]; const open = 1 - Math.min(1, weights.blink ?? 0), all = { ...weights, look_down: open * ((weights.look_down ?? 0) + (lids.look_down ?? 0)), look_up: open * ((weights.look_up ?? 0) + (lids.look_up ?? 0)) }; pose?.(all, bones); for (const w of worn) for (const [k, t] of w) t.influence = all[k] ?? 0; };
  const turned = gazer(told.eye.eyes, Object.fromEntries(meshes.map((m) => [m.name, m])), of.eye), gaze = (right, left = right) => { turned(right, left); const down = (right[0] + left[0]) / 2 / LIDS; lids = { look_down: Math.max(0, Math.min(1, down)), look_up: Math.max(0, Math.min(1, -down)) }; moved(...given); };
  const light = await lighter(engine, kit, bytes, meshes, of, { textures, places: about.volumes.map((v) => v.place) }, bounces);
  // (strands: what a solver is told of her loose locks and the shapes they lie on, and tell(), where it takes them)
  return { about, meshes, tied, band: (scene, tie) => kit.bandOf(scene, tie.strands, tie.strands), strands: swing && { ...swing, ...meshes.find((m) => m.sways).sways }, materials: of, textures, pose: moved, gaze, light, look: (name = about.look) => of.head.tell({ complexion: { ...told.skin.complexion, ...about.looks?.[name] } }), wear: (mesh) => { if (moves) worn.push(wearer(scene, mesh, about.moves.keys, skin, moves)); moved(...given); } };
}
// Locks that swing: each hair goes along with two strands, by where their points rest and where they have gone, in her head's own space as it rests, so strands left alone
// go with her head as they are. tell(places, turns): three a point and a segment's turn from its rest, four a point, of every strand in order. `gone` may be written by a
// solver on the card instead: a row of places and one of turns a strand.
function swung(scene, { count, points, line }) {
  const B = BABYLON, C = B.Constants, texture = (data, rows) => new B.RawTexture(data, points, rows, C.TEXTUREFORMAT_RGBA, scene, false, false, C.TEXTURE_NEAREST_SAMPLINGMODE, C.TEXTURETYPE_FLOAT, scene.getEngine().isWebGPU ? C.TEXTURE_CREATIONFLAG_STORAGE : 0), at = new Float32Array(8 * count * points);
  const row = (s, turn, places, turns) => { for (let j = 0; j < points; j++) { const i = s * points + j; at.set(turn ? (turns ? turns.subarray(4 * i, 4 * i + 4) : [0, 0, 0, 1]) : [places[3 * i], places[3 * i + 1], places[3 * i + 2], 0], 4 * (points * (2 * s + turn) + j)); } }, write = (places, turns) => { for (let s = 0; s < count; s++) for (const turn of [0, 1]) row(s, turn, places, turns); return at; };
  const rests = texture(Float32Array.from({ length: 4 * count * points }, (_, k) => (k % 4 < 3 ? line[3 * (k >> 2) + (k % 4)] : 1)), count), gone = texture(write(line), 2 * count); return { count, points, line, rests, gone, tell: (places = line, turns = null) => gone.update(write(places, turns)) };
}
/** her loose locks moved by Aya's solver: `swaying` and a `pool` of its runtime, cloth's own where they share its step. prepare(dt, boneNow) before the pool's bodies are solved, with the
 * matrices pose() is given and `about` her { wind, water, salt, flow } (hair-sway.js), salt 0 for fresh water, as when it is left out, to 1 for the sea's; tell() once they are; rest() lays them as they hang, for when they are not solved; comb()
 * undoes the mess they dried in; `onto()` says which cloth of the pool they lie on (the body's cloth(name)), or null; drops() what her wet tips have let go of since last asked, [x, y, z, how it goes, m/s, three, kg] each; stride(2) solves them once for every two steps of the pool, at half the cost */
export function swingLocks({ about, strands, meshes }, swaying, pool, onto = null) {
  const mesh = meshes.find((m) => m.sways), swing = swaying({ ...packed(strands.strands), shapes: strands.shapes }, { bones: strands.bones }, mesh.getScene(), { pool, into: strands, onto, soaks: headIn(meshes) }), head = about.follows.bones.find((b) => /Head$/.test(b)); soaking(meshes, swing);
  return { prepare(dt, boneNow, about) { const at = boneNow(head), back = BABYLON.Matrix.Invert(at); swing.prepare(dt, at.asArray(), null, (name) => boneNow(name)?.multiply(back).asArray(), about); }, tell: () => swing.tell(), comb: () => swing.comb(), drops: () => swing.drops(), stride: (steps) => swing.stride(steps), rest: () => swing.leave(), drop: () => swing.drop() };
}
// (the hair on her head, that no strand carries, gets as wet as they do, by whichever of the two came first: the cube it is in, and who is told)
const onHead = (meshes) => meshes.filter((m) => m.name.startsWith('hair_') && m.getVertexBuffer('hairGoes') && !m.wets?.half);
function headIn(meshes) { const all = onHead(meshes).filter((m) => /^hair_head/.test(m.name)); if (!all.length) return null; const V = BABYLON.Vector3, { min, max } = all.map((m) => m.getVerticesData('position')).reduce((box, p) => { for (let i = 0; i < p.length; i += 3) { const at = V.FromArray(p, i); box.min.minimizeInPlace(at); box.max.maximizeInPlace(at); } return box; }, { min: new V(1e9, 1e9, 1e9), max: new V(-1e9, -1e9, -1e9) }); return { middle: min.add(max).scale(0.5).asArray(), half: 0.5 * Math.max(...max.subtract(min).asArray()) }; }
const soaking = (meshes, { wets }) => { if (wets) for (const m of onHead(meshes)) m.wets = wets; };
const packed = (v) => (Array.isArray(v) ? (v.length > 4 && typeof v[0] === 'number' ? Float64Array.from(v) : v.map(packed)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, packed(x)])) : v);
// (how far a rope of a bun is out before its hair is drawn whole, m)
const OUT = 0.01;
/** her bun moved the same way, and its tie: as that grips less than what pulls on it, by her moves, wind and water, it slips and the bun comes undone; and what she does harder than its windings hold (a sprint, a dive, a sharp turn) slips its ropes out of it one by one, till a tail is left in the tie. prepare(), tell(), rest(), stride() as swingLocks; `tie` at work ({ tension, wound, loose, slip, load, grip, off }), again() ties it anew. A game shows hair_head or hair_head_far, and either has its bun. Null where she has none */
export function swingBun({ about, tied, meshes, band }, swaying, pool, onto = null) {
  const found = (name) => meshes.find((m) => m.name === name), heads = ['', '_far'].map((far) => ({ mesh: found(`hair_head${far}`), whole: found(`hair_undone${far}`) ?? found('hair_undone'), bun: about.parts.find((p) => p.name === `hair_head${far}`)?.bun })).filter(({ mesh, bun }) => mesh && bun); if (!tied || !heads.length) return null;
  const B = BABYLON, scene = heads[0].mesh.getScene(), all = heads.map(({ mesh }) => mesh.getTotalIndices()), head = about.follows.bones.find((b) => /Head$/.test(b));
  const swing = swaying({ ...packed(tied.strands), shapes: tied.shapes }, { bones: tied.bones }, scene, { pool, onto, slips: true, soaks: headIn(meshes) }), ring = band(scene, tied); swing.lock = [0, 1]; for (const { mesh, whole } of heads) for (const m of [mesh, whole]) if (m) m.sways = swing; soaking(meshes, swing); let fell = null;
  // (of the heads near and far the one shown has its own bun undone, or the only one there is)
  const undone = (on) => { heads.forEach(({ mesh, whole, bun }, i) => { if (whole) for (const m of [mesh, mesh.rim]) if (m) m.subMeshes[0].indexCount = all[i] - (on ? bun : 0); }); for (const whole of new Set(heads.map((h) => h.whole))) whole?.setEnabled(on && heads.some((h) => h.whole === whole && h.mesh.isEnabled())); };
  return {
    prepare(dt, boneNow, about) {
      const at = boneNow(head), back = B.Matrix.Invert(at); swing.prepare(dt, at.asArray(), null, (name) => boneNow(name)?.multiply(back).asArray(), about); const { off, slip, loose } = swing.tie; undone(off || slip > 5e-4 || loose.some((v) => v > OUT));
      // (off, it drops to the ground)
      const placed = ring.stands.multiply(at); if (!off) fell = null; else if (!fell) fell = { from: placed, t: 0 }; if (fell) { fell.t += dt; const to = fell.from.clone(), y = Math.max(0.004, to.m[13] - 4.9 * fell.t ** 2); ring.freezeWorldMatrix(to.setTranslationFromFloats(to.m[12], y, to.m[14])); } else ring.freezeWorldMatrix(B.Matrix.Translation(...tied.strands.n.map((v) => v * slip)).multiply(placed));
    },
    tell: () => swing.tell(), stride: (steps) => swing.stride(steps), get tie() { return swing.tie; }, again() { swing.tie?.again(); swing.restart(); }, rest: () => swing.leave(), drop() { swing.drop(); ring.material.dispose(); ring.dispose(); },
  };
}
/** her bun by itself, solved apart from all else she wears: step(dt, boneNow, about) once a picture, with what swingLocks' prepare() is given, reset() as she is put back somewhere, `tie` as swingBun's. Until the first step() it stays the stiff bun it was, and where a package has none this does nothing */
export function looseBun(face, swaying) {
  let bun = null, asked = false;
  return {
    step(dt, boneNow, about = {}) {
      if (!asked) { asked = true; bun = swingBun(face, swaying); bun?.stride(2); }
      if (!bun) return;
      bun.prepare(dt, boneNow, about);
      bun.tell();
    },
    reset: () => bun?.again(), drop: () => bun?.drop(), get tie() { return bun?.tie ?? null; },
  };
}
// (loose locks, or all the hair of a head, each hair in its own colour and of the finish it has in Aya, in the shade of the head)
// (`blended` where its target has one sample a pixel: each covers a pixel by its width there, and writes no depth)
function loose(kit, name, scene, field, finish = {}, blended = false) { const m = kit.hairMaterial(name, scene, true, blended); m.tell({ field, ...finish }); return m; }
// (solid hair's soft rim, drawn after it: a mesh of the same points that goes, shows and gets wet with it. A game that draws its sky or sea after her draws the rim after those, by the rim's renderingGroupId)
function rimOf(kit, mesh, scene, field) {
  const B = BABYLON, rim = new B.Mesh(`${mesh.name}_rim`, scene), solid = mesh.material, own = kit.hairMaterial(rim.name, scene, true, false, true), tell = solid.tell.bind(solid);
  rim.doNotSyncBoundingInfo = true; mesh.geometry.applyToMesh(rim); Object.assign(rim, { material: own, parent: mesh, alwaysSelectAsActiveMesh: true, isPickable: false });
  for (const k of ['sways', 'wets']) Object.defineProperty(rim, k, { get: () => mesh[k] });
  // (asked for as each frame begins. Set, not read through: Babylon looks for a mesh's lights as its layerMask is set)
  rim.computeWorldMatrix = () => { for (const k of ['layerMask', 'isVisible', 'receiveShadows']) if (rim[k] !== mesh[k]) rim[k] = mesh[k]; const at = mesh.computeWorldMatrix(); rim.freezeWorldMatrix(at); return at; };
  solid.tell = (told) => { tell(told); own.tell(told); }; solid.tell({ field, ...mesh.soft, rimmed: true }); return rim;
}
// (hair of another colour than her brows, that goes with the head as it is)
function strandsOf(kit, name, scene, complexion, shines, field) { const m = kit.hairMaterial(name, scene); m.tell({ complexion, field }); return Object.assign(m, { metallicF0Factor: shines, roughness: 0.5 }); }
// light handed on over her skin, teeth and gums (handed-light.js), once a frame after pose() and before she is drawn: light([{ way, broad }], shared), each lamp's way in the
// world, toward it, and half its breadth's sine. A scene's own shade on her is told a point: `light.share` (a number a point, lamp by lamp; it may pass 1 where light is
// gathered) is written before, and `shared` true; `light.at` says which vertex of `head` each point is. Null without compute, where her formulas do as they did
async function lighter(engine, kit, bytes, meshes, of, field, bounces) {
  const B = BABYLON, C = B.Constants; if (!B.ComputeShader || !engine.getCaps().supportComputeShaders) return null; const all = [], found = (n) => meshes.find((m) => m.name === n);
  for (const name of ['head', 'mouth_upper', 'mouth_lower', 'mouth_inside']) {
    const buffer = await Promise.resolve(bytes(`${name}.handed`)).catch(() => null); if (!buffer) return null; const tied = kit.unpackedLists(buffer), mesh = found(name), head = name === 'head', on = kit.handedLight(engine, tied, { bounces, shade: head ? kit.shadeBy(field) : kit.THROUGH }), drawn = on.on(tied, head && mesh.ways ? { from: tied.from, normals: mesh.ways, stride: 3, offset: 0 } : null); mesh.handed = { shown: drawn.shown, lamps: [] }; all.push({ mesh, on, from: tied.from, bends: name === 'mouth_inside' });
  }
  const [head] = all, V = B.Vector3; let told = false; const places = kit.shadeBy(field).told(), lips = () => of.mouth.now().lips ?? [], { ahead } = of.mouth.now();
  return Object.assign((lamps, shared = false) => { let done = true; for (const { mesh, on, from, bends } of all) { if (bends) on.moved(mesh.getVerticesData('position'), from); const back = B.Matrix.Invert(mesh.getWorldMatrix()); if (!on.step(lamps.map(({ way, broad }) => ({ way: V.TransformNormal(V.FromArray(way), back).normalize().asArray(), broad })), undefined, shared && mesh === head.mesh, mesh === head.mesh ? places : lips().length ? kit.THROUGH.rows(lips(), ahead, head.mesh.getWorldMatrix().multiply(back)) : null)) done = false; mesh.handed.lamps = lamps.map((l) => l.way); } if (done && !told) { told = true; of.head.tell({ handed: true }); of.mouth.tell({ handed: true }); } return done; }, { share: head.on.share, at: head.from, points: head.on.points });
}
// (how far, radians, an eye has turned up or down when its lids have gone all the way with it)
const LIDS = 0.45;

// (the ways a surface's triangles give its points: those doubled at one place, along a seam of its picture, as one)
function joinedWays(at, ix) { const seen = new Map(), first = Uint32Array.from({ length: at.length / 3 }, (_, v) => { const k = `${at[3 * v]} ${at[3 * v + 1]} ${at[3 * v + 2]}`; if (!seen.has(k)) seen.set(k, v); return seen.get(k); }), joined = Uint32Array.from(ix, (v) => first[v]); return (points, out) => { BABYLON.VertexData.ComputeNormals(points, joined, out); first.forEach((f, v) => { if (f !== v) out.copyWithin(3 * v, 3 * f, 3 * f + 3); }); }; }
// a beard, or anything else worn on the skin, given the skin's movements as morph targets: each lock goes whole, as the
// skin nearest its points does, the closest counting most. Its points are in the head's rest space, its bones stay its own
function wearer(scene, mesh, keys, skin, moves) {
  const B = BABYLON, P = mesh.getVerticesData('position'), ix = mesh.getIndices(), count = P.length / 3, lock = Uint32Array.from({ length: count }, (_, i) => i), root = (i) => { while (lock[i] !== i) i = lock[i] = lock[lock[i]]; return i; };
  for (let t = 0; t < ix.length; t += 3) for (const e of [1, 2]) lock[root(ix[t + e])] = root(ix[t]);
  const near = new Uint32Array(count), share = new Float64Array(count), all = new Float64Array(count);
  for (let i = 0; i < count; i++) { let least = Infinity; for (let v = 0; v < skin.length; v += 3) { const d = (P[3 * i] - skin[v]) ** 2 + (P[3 * i + 1] - skin[v + 1]) ** 2 + (P[3 * i + 2] - skin[v + 2]) ** 2; if (d < least) { least = d; near[i] = v; } } share[i] = 1 / (least + 1e-6); all[root(i)] += share[i]; }
  const manager = (mesh.morphTargetManager ??= new B.MorphTargetManager(scene));
  // (its program made once for all its moves, not anew for each number of them at work)
  manager.numMaxInfluencers = manager.numTargets + keys.length;
  return keys.map((key, k) => {
    const sum = new Float64Array(3 * count), to = new Float32Array(3 * count), target = new B.MorphTarget(key, 0, scene);
    for (let i = 0; i < count; i++) for (let e = 0; e < 3; e++) sum[3 * root(i) + e] += (share[i] / all[root(i)]) * moves[k * skin.length + near[i] + e];
    for (let i = 0; i < count; i++) for (let e = 0; e < 3; e++) to[3 * i + e] = P[3 * i + e] + sum[3 * root(i) + e];
    target.setPositions(to); manager.addTarget(target); return [key, target];
  });
}

// the inside of the head, dark, for an open mouth shows it past the teeth: the head's own points and triangles, seen from within alone
function within(scene, head) {
  const B = BABYLON, dark = Object.assign(new B.PBRMaterial('within', scene), { unlit: true, albedoColor: new B.Color3(0.012, 0.003, 0.003), backFaceCulling: true, cullBackFaces: true, fogEnabled: false }), mesh = new B.Mesh('head_within', scene); for (const k of ['position', 'normal']) mesh.setVerticesBuffer(head.getVertexBuffer(k), false);
  mesh.setIndices(head.getIndices(), head.getTotalVertices()); mesh.material = dark; mesh.alwaysSelectAsActiveMesh = true; mesh.freezeWorldMatrix(head.getWorldMatrix()); return mesh;
}

// the same on the graphics card: the page sends the weights and the bones, the card adds the movements up, bends the neck and carries
// each hair with the patch of skin at its root. A normal is eased by each movement's own change of it, not measured anew
const CARD = `struct Told { weights: array<vec4f, 4>, count: vec4u, bones: array<mat4x4f, 12> }
@group(0) @binding(0) var<storage, read> told: Told;
@group(0) @binding(1) var<storage, read> rest: array<f32>;
@group(0) @binding(2) var<storage, read> moves: array<f32>;
@group(0) @binding(3) var<storage, read_write> places: array<f32>;
@group(0) @binding(4) var<storage, read_write> ways: array<f32>;
@group(0) @binding(5) var<storage, read> strands: array<f32>;
@group(0) @binding(6) var<storage, read_write> hairs: array<f32>;
@group(0) @binding(7) var<storage, read_write> runs: array<f32>;
fn weight(k: u32) -> f32 { return told.weights[k / 4u][k % 4u]; }
// (six to a point at rest: its place and its way; the ways of the triangles alone, six on; then the bones it follows and how much)
fn at(v: u32, o: u32) -> vec3f { let i = 17u * v + o; return vec3f(rest[i], rest[i + 1u], rest[i + 2u]); }
fn added(v: u32, o: u32, start: vec3f) -> vec3f { var p = start; for (var k = 0u; k < told.count.y; k++) { let w = weight(k); if (w != 0.0) { let i = 6u * (k * told.count.x + v) + o; p += w * vec3f(moves[i], moves[i + 1u], moves[i + 2u]); } } return p; }
@compute @workgroup_size(64) fn skin(@builtin(global_invocation_id) id: vec3u) {
  let v = id.x; if (v >= told.count.x) { return; } var p = added(v, 0u, at(v, 0u)); var n = normalize(added(v, 3u, at(v, 3u)));
  if (told.count.w == 1u) { let i = 17u * v + 9u; var q = vec3f(0.0); var m = vec3f(0.0); for (var k = 0u; k < 4u; k++) { let g = rest[i + 4u + k]; if (g > 0.0) { let b = told.bones[u32(rest[i + k])]; q += g * (b * vec4f(p, 1.0)).xyz; m += g * (b * vec4f(n, 0.0)).xyz; } } p = q; n = normalize(m); }
  places[3u * v] = p.x; places[3u * v + 1u] = p.y; places[3u * v + 2u] = p.z; ways[3u * v] = n.x; ways[3u * v + 1u] = n.y; ways[3u * v + 2u] = n.z;
}
@compute @workgroup_size(64) fn comb(@builtin(global_invocation_id) id: vec3u) {
  let q = id.x + 65472u * id.y; let i = 8u * q; if (i >= arrayLength(&strands)) { return; } let v = u32(strands[i]); let u = u32(strands[i + 1u]); let c = vec3f(strands[i + 2u], strands[i + 3u], strands[i + 4u]); let d = vec3f(strands[i + 5u], strands[i + 6u], strands[i + 7u]);
  let p = added(v, 0u, at(v, 0u)); let n = normalize(added(v, 3u, at(v, 6u))); var t = added(u, 0u, at(u, 0u)) - p; t = normalize(t - dot(t, n) * n); let o = p + c.x * t + c.y * n + c.z * cross(t, n); hairs[3u * q] = o.x; hairs[3u * q + 1u] = o.y; hairs[3u * q + 2u] = o.z; let r = d.x * t + d.y * n + d.z * cross(t, n); runs[3u * q] = r.x; runs[3u * q + 1u] = r.y; runs[3u * q + 2u] = r.z;
}`;
function carder(about, meshes, of, D, roots, bone, share, swap) {
  const B = BABYLON, { moves, follows } = about, { head, hair, mouth_inside: lining, mouth_lower: jaw, ...rests } = meshes, others = Object.fromEntries(Object.entries(rests).filter(([, m]) => !m.roots)), scene = head.getScene(), engine = scene.getEngine(), C = B.Constants, { keys, centre, perHair } = moves, H = Float32Array.from(head.getVerticesData('position')), N = head.getVerticesData('normal'), ix = head.getIndices(), n = H.length, V = n / 3, L = Float32Array.from(lining.getVerticesData('position')), K = keys.length;
  const flat = new Float32Array(n), now = new Float32Array(n), R = new Float32Array(n); const waysOf = joinedWays(H, ix); waysOf(H, flat); const rest = new Float32Array(17 * V), M = new Float32Array(6 * K * V), sign = (v) => Math.sign(flat[3 * v] * N[3 * v] + flat[3 * v + 1] * N[3 * v + 1] + flat[3 * v + 2] * N[3 * v + 2]) || 1;
  for (let v = 0; v < V; v++) { rest.set(H.subarray(3 * v, 3 * v + 3), 17 * v); rest.set(N.slice(3 * v, 3 * v + 3), 17 * v + 3); rest.set([0, 1, 2].map((e) => sign(v) * flat[3 * v + e]), 17 * v + 6); rest.set(bone.subarray(4 * v, 4 * v + 4), 17 * v + 9); rest.set(share.subarray(4 * v, 4 * v + 4), 17 * v + 13); }
  // (each movement's change of a point's way: from how the triangles about it stand with all of it)
  for (let k = 0; k < K; k++) { for (let i = 0; i < n; i++) R[i] = H[i] + D[k * n + i]; waysOf(R, now); for (let v = 0; v < V; v++) for (let e = 0; e < 3; e++) { M[6 * (k * V + v) + e] = D[k * n + 3 * v + e]; M[6 * (k * V + v) + 3 + e] = sign(v) * (now[3 * v + e] - flat[3 * v + e]); } }
  // (each point of a hair, and the way it runs there, as the patch of skin at its root has them: two of the head's points, told a hair, or a point where hairs have not as many)
  const strandsOn = (mesh, root) => { const S = mesh.getVerticesData('position'), A = mesh.getVerticesData('normal'), many = S.length / 3, strands = new Float32Array(8 * many); for (let q = 0; q < many; q++) { const [v, u] = root(q), w = [0, 1, 2].map((e) => sign(v) * flat[3 * v + e]), d = [0, 1, 2].map((e) => H[3 * u + e] - H[3 * v + e]), k = d[0] * w[0] + d[1] * w[1] + d[2] * w[2], t = d.map((x, e) => x - k * w[e]), l = Math.hypot(...t) || 1, a = t.map((x) => x / l), b = [a[1] * w[2] - a[2] * w[1], a[2] * w[0] - a[0] * w[2], a[0] * w[1] - a[1] * w[0]], p = [0, 1, 2].map((e) => S[3 * q + e] - H[3 * v + e]), r = [A[3 * q], A[3 * q + 1], A[3 * q + 2]], on = (x, p) => x[0] * p[0] + x[1] * p[1] + x[2] * p[2]; strands.set([v, u, on(a, p), on(w, p), on(b, p), on(a, r), on(w, r), on(b, r)], 8 * q); } return { mesh, many, S, A, strands }; };
  const combed = [strandsOn(hair, (q) => { const h = Math.floor(q / perHair); return [roots[2 * h], roots[2 * h + 1]]; }), ...Object.values(rests).filter((m) => m.roots).map((m) => strandsOn(m, (q) => [m.roots[2 * q], m.roots[2 * q + 1]]))];
  const store = (data, flags = C.BUFFER_CREATIONFLAG_WRITE) => { const b = new B.StorageBuffer(engine, data.byteLength, flags); b.update(data); return b; }, drawn = C.BUFFER_CREATIONFLAG_VERTEX | C.BUFFER_CREATIONFLAG_READWRITE, places = store(H, drawn), ways = store(Float32Array.from(N), drawn), given = [rest, M].map((d) => store(d)), tell = new ArrayBuffer(4 * 212), F = new Float32Array(tell), count = new Uint32Array(tell, 64, 4), told = store(F); count.set([V, K, 0, 0]); for (const c of combed) Object.assign(c, { hairs: store(Float32Array.from(c.S), drawn), runs: store(Float32Array.from(c.A), drawn), given: store(c.strands) });
  const point = (b, kind) => new B.VertexBuffer(engine, b.getBuffer(), kind, { updatable: false, stride: 12, size: 3, useBytes: true }); // (a mesh of its own for each, of the card's buffers from the start: Babylon measures one it is given others for, and cannot these)
  const anew = (m, count, own) => { const g = new B.Mesh(m.name, scene), ib = Uint32Array.from(m.getIndices()); new B.Geometry(m.name, scene, null, false, g); g.doNotSyncBoundingInfo = true; g.alwaysSelectAsActiveMesh = true; for (const k of m.getVerticesDataKinds()) g.setVerticesBuffer(own[k] ? point(own[k], k) : m.getVertexBuffer(k), false, count); g.setIndices(ib, count); Object.assign(g, { material: m.material, layerMask: m.layerMask, isPickable: false }); g.soft = m.soft; g.freezeWorldMatrix(m.getWorldMatrix().clone()); m.setEnabled(false); return g; };
  const shown = { head: Object.assign(anew(head, V, { position: places, normal: ways }), { ways }), ...Object.fromEntries(combed.map((c) => [c.mesh.name, anew(c.mesh, c.many, { position: c.hairs, ...(c.mesh.roots && { normal: c.runs }) })])), ...(others.head_within && { head_within: anew(others.head_within, V, { position: places, normal: ways }) }) }; swap?.(shown);
  const at0 = (binding) => ({ group: 0, binding }), pass = (name, entryPoint, uses) => { const all = { told: 0, rest: 1, moves: 2, places: 3, ways: 4, strands: 5, hairs: 6, runs: 7 }, s = new B.ComputeShader(name, engine, { computeSource: CARD }, { bindingsMapping: Object.fromEntries(Object.entries(all).filter(([k]) => uses[k]).map(([k, b]) => [k, at0(b)])), entryPoint, defines: [`#define FACE_${entryPoint.toUpperCase()}`] }); for (const [k, b] of Object.entries(uses)) s.setStorageBuffer(k, b); return s; };
  const skin = pass('face skin', 'skin', { told, rest: given[0], moves: given[1], places, ways }), combs = combed.map((c) => [pass(`face ${c.mesh.name}`, 'comb', { told, rest: given[0], moves: given[1], strands: c.given, hairs: c.hairs, runs: c.runs }), c.many]);
  const stand = jaw.getWorldMatrix().clone(), inner = B.Matrix.Identity(), all = [lining, ...Object.entries(others).filter(([k]) => k !== 'head_within').map(([, m]) => m), ...Object.values(shown)], first = follows.bones.indexOf(follows.head), inside = K * n, RL = new Float32Array(L.length), near = (a, b) => a.every((m, k) => m.m.every((v, q) => Math.abs(v - b[k].m[q]) < (q > 11 ? 3e-4 : 8e-4))); let last = null, bent = null;
  return (weights = {}, bones = null) => {
    const w = keys.map((k) => weights[k] ?? 0), at = bones && follows.bones.map((b) => bones(b)), world = at ? at[first] : stand; if (at) all.forEach((m) => m.freezeWorldMatrix(world)); const back = at && B.Matrix.Invert(world), rel = at?.map((m) => (m ?? world).multiply(back)), key = w.join(), same = key === last;
    if (!same || (rel ? !bent || !near(rel, bent) : !!bent)) { last = key; bent = rel ?? null; F.set(w); rel?.forEach((m, k) => F.set(m.m, 20 + 16 * k)); count[3] = rel ? 1 : 0; told.update(F); skin.dispatchWhenReady(Math.ceil(V / 64)); if (!same) for (const [comb, many] of combs) comb.dispatchWhenReady(Math.min(1023, Math.ceil(many / 64)), Math.ceil(many / 65472)); }
    if (!same) {
      RL.set(L); w.forEach((x, k) => { if (x) for (let i = 0, a = inside + k * L.length; i < L.length; i++) RL[i] += x * D[a + i]; }); lining.updateVerticesData('position', RL);
      const Q = B.Vector3, turn = Q.Zero(), move = Q.Zero(); keys.forEach((k, i) => { turn.addInPlace(Q.FromArray(moves.jaw[k].turn).scale(w[i])); move.addInPlace(Q.FromArray(moves.jaw[k].move).scale(w[i])); }); const angle = turn.length(), c = Q.FromArray(centre); inner.copyFrom(B.Matrix.Translation(-c.x, -c.y, -c.z).multiply(angle > 1e-9 ? B.Matrix.RotationAxis(turn.scale(1 / angle), angle) : B.Matrix.Identity()).multiply(B.Matrix.Translation(c.x + move.x, c.y + move.y, c.z + move.z)));
      of.mouth.tell({ lips: moves.lips.map((v) => [0, 1, 2].map((e) => H[3 * v + e] + w.reduce((s, x, k) => s + x * D[k * n + 3 * v + e], 0))), parted: Math.max(0, Math.min(1, moves.parted[0] - 1000 * moves.parted[1] * move.y)) });
    }
    jaw.freezeWorldMatrix(inner.multiply(world));
  };
}

// the eyes turned: gaze([up or down, aside, 0], the other eye's or the same), each a turn in the head's frame, its axis times its angle in
// radians. Both the ball and what the formula draws on it must turn: either alone looks wrong
function gazer(eyes, { eye_right, eye_left }, material) {
  const B = BABYLON, V = B.Vector3, balls = [eye_right, eye_left].map((mesh, i) => ({ mesh, c: eyes[i].at, P: Float32Array.from(mesh.getVerticesData('position')), N: Float32Array.from(mesh.getVerticesData('normal')), R: new Float32Array(3 * mesh.getTotalVertices()), W: new Float32Array(3 * mesh.getTotalVertices()) })); let last = '';
  return (right, left = right) => {
    if (last === (last = `${right} ${left}`)) return; material.tell({ look: { Right: right, Left: left } });
    [right, left].forEach((r, i) => { const { mesh, c, P, N, R, W } = balls[i], angle = Math.hypot(...r), m = (angle > 1e-6 ? B.Matrix.RotationAxis(new V(r[0] / angle, r[1] / angle, r[2] / angle), angle) : B.Matrix.Identity()).m; for (let v = 0; v < P.length; v += 3) { const x = P[v] - c[0], y = P[v + 1] - c[1], z = P[v + 2] - c[2]; for (let e = 0; e < 3; e++) { R[v + e] = c[e] + x * m[e] + y * m[4 + e] + z * m[8 + e]; W[v + e] = N[v] * m[e] + N[v + 1] * m[4 + e] + N[v + 2] * m[8 + e]; } } mesh.updateVerticesData('position', R); mesh.updateVerticesData('normal', W); });
  };
}

// the face moved: pose({ happy: 0.8, blink: 1, ... }, bones), each weight 0 to 1, whole expressions and single actions added up;
// bones(name) the Babylon matrix a skin has for that bone now, its inverse bind times its world, or nothing while she stands at
// rest. The head's own is every mesh's world, so skin and eyes are lit by its true turn; the neck eases from it to the others'
function mover({ moves, follows }, { head, hair, mouth_inside: lining, mouth_lower: jaw, ...others }, of, D, roots, bone, share) {
  const B = BABYLON, { keys, centre, perHair } = moves, rest = (m, k) => Float32Array.from(m.getVerticesData(k)), H = rest(head, 'position'), N = rest(head, 'normal'), ix = head.getIndices(), L = rest(lining, 'position'), n = H.length, inside = keys.length * n;
  const flat = new Float32Array(n), now = new Float32Array(n), turned = new Float32Array(n), R = new Float32Array(n), RL = new Float32Array(L.length), combed = [[hair, (q) => 2 * Math.floor(q / perHair), roots], ...Object.values(others).filter((m) => m.roots).map((m) => [m, (q) => 2 * q, m.roots])].map(([mesh, at, roots]) => { const S = rest(mesh, 'position'); return { mesh, at, roots, S, RS: new Float32Array(S.length) }; }), stand = jaw.getWorldMatrix().clone(), inner = B.Matrix.Identity(), all = [head, hair, lining, ...Object.values(others)], first = follows.bones.indexOf(follows.head), loose = Array.from({ length: n / 3 }, (_, v) => v).filter((v) => { let own = 0; for (let k = 0; k < 4; k++) if (bone[4 * v + k] === first) own += share[4 * v + k]; return own < 0.999; }); const waysOf = joinedWays(H, ix); waysOf(H, flat); const outward = Float32Array.from({ length: n / 3 }, (_, v) => Math.sign(flat[3 * v] * N[3 * v] + flat[3 * v + 1] * N[3 * v + 1] + flat[3 * v + 2] * N[3 * v + 2]) || 1);
  const added = (out, from, start, size, w) => { out.set(from); w.forEach((x, k) => { if (x) for (let i = 0, at = start + k * size; i < size; i++) out[i] += x * D[at + i]; }); };
  // (a patch of skin's own directions: along to the point beside it, out, and across)
  const patch = (P, A, v, w, o) => { const nx = A[3 * v], ny = A[3 * v + 1], nz = A[3 * v + 2]; let x = P[3 * w] - P[3 * v], y = P[3 * w + 1] - P[3 * v + 1], z = P[3 * w + 2] - P[3 * v + 2]; const k = x * nx + y * ny + z * nz; x -= k * nx; y -= k * ny; z -= k * nz; const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l; o[0] = x; o[1] = y; o[2] = z; o[3] = nx; o[4] = ny; o[5] = nz; o[6] = y * nz - z * ny; o[7] = z * nx - x * nz; o[8] = x * ny - y * nx; };
  const a = new Float64Array(9), b = new Float64Array(9), lips = new Float64Array(3 * moves.lips.length); let last = null, bent = null; const G = new Float32Array(n), GN = new Float32Array(n), near = (a, b) => a.every((m, k) => m.m.every((v, q) => Math.abs(v - b[k].m[q]) < (q > 11 ? 3e-4 : 8e-4)));
  return (weights = {}, bones = null) => {
    const w = keys.map((k) => weights[k] ?? 0), at = bones && follows.bones.map((b) => bones(b)), world = at ? at[first] : stand, back = at && B.Matrix.Invert(world), rel = at?.map((m) => (m ?? world).multiply(back)); if (at) all.forEach((m) => m.freezeWorldMatrix(world)); const told = w.join(), same = told === last, still = same && (rel ? !!bent && near(rel, bent) : !bent); if (still) { jaw.freezeWorldMatrix(inner.multiply(world)); return; } last = told; bent = rel ?? null;
    if (!same) {
    added(R, H, 0, n, w); added(RL, L, inside, L.length, w); waysOf(R, now);
    for (let v = 0; v < n / 3; v++) { const s = outward[v], x = N[3 * v] + s * (now[3 * v] - flat[3 * v]), y = N[3 * v + 1] + s * (now[3 * v + 1] - flat[3 * v + 1]), z = N[3 * v + 2] + s * (now[3 * v + 2] - flat[3 * v + 2]), l = Math.hypot(x, y, z) || 1; turned[3 * v] = x / l; turned[3 * v + 1] = y / l; turned[3 * v + 2] = z / l; }
    for (const { mesh, at, roots, S, RS } of combed) { let v = -1, u = -1; for (let q = 0; q < S.length / 3; q++) { const i = at(q); if (roots[i] !== v || roots[i + 1] !== u) { v = roots[i]; u = roots[i + 1]; patch(H, flat, v, u, a); patch(R, now, v, u, b); } const x = S[3 * q] - H[3 * v], y = S[3 * q + 1] - H[3 * v + 1], z = S[3 * q + 2] - H[3 * v + 2], c0 = a[0] * x + a[1] * y + a[2] * z, c1 = a[3] * x + a[4] * y + a[5] * z, c2 = a[6] * x + a[7] * y + a[8] * z; for (let e = 0; e < 3; e++) RS[3 * q + e] = R[3 * v + e] + c0 * b[e] + c1 * b[3 + e] + c2 * b[6 + e]; } mesh.updateVerticesData('position', RS); }
    G.set(R); GN.set(turned); lining.updateVerticesData('position', RL); }
    if (rel) for (const v of loose) { const i = 3 * v, x = G[i], y = G[i + 1], z = G[i + 2], p = GN[i], q = GN[i + 1], t = GN[i + 2]; let X = 0, Y = 0, Z = 0, P = 0, Q = 0, T = 0; for (let k = 0; k < 4; k++) { const g = share[4 * v + k]; if (!g) continue; const m = rel[bone[4 * v + k]].m; X += g * (x * m[0] + y * m[4] + z * m[8] + m[12]); Y += g * (x * m[1] + y * m[5] + z * m[9] + m[13]); Z += g * (x * m[2] + y * m[6] + z * m[10] + m[14]); P += g * (p * m[0] + q * m[4] + t * m[8]); Q += g * (p * m[1] + q * m[5] + t * m[9]); T += g * (p * m[2] + q * m[6] + t * m[10]); } const l = Math.hypot(P, Q, T) || 1; R[i] = X; R[i + 1] = Y; R[i + 2] = Z; turned[i] = P / l; turned[i + 1] = Q / l; turned[i + 2] = T / l; }
    else if (same) for (const v of loose) for (let e = 3 * v; e < 3 * v + 3; e++) { R[e] = G[e]; turned[e] = GN[e]; }
    head.updateVerticesData('position', R); head.updateVerticesData('normal', turned); if (same) { jaw.freezeWorldMatrix(inner.multiply(world)); return; }
    // (the lower jaw goes as one piece, turned about the middle of its teeth)
    const V = B.Vector3, turn = V.Zero(), move = V.Zero(); keys.forEach((k, i) => { turn.addInPlace(V.FromArray(moves.jaw[k].turn).scale(w[i])); move.addInPlace(V.FromArray(moves.jaw[k].move).scale(w[i])); }); const angle = turn.length(), c = V.FromArray(centre), M = B.Matrix.Translation(-c.x, -c.y, -c.z).multiply(angle > 1e-9 ? B.Matrix.RotationAxis(turn.scale(1 / angle), angle) : B.Matrix.Identity()).multiply(B.Matrix.Translation(c.x + move.x, c.y + move.y, c.z + move.z)); inner.copyFrom(M); jaw.freezeWorldMatrix(M.multiply(world));
    moves.lips.forEach((v, i) => { for (let e = 0; e < 3; e++) lips[3 * i + e] = R[3 * v + e]; }); of.mouth.tell({ lips: moves.lips.map((_, i) => [lips[3 * i], lips[3 * i + 1], lips[3 * i + 2]]), parted: Math.max(0, Math.min(1, moves.parted[0] - 1000 * moves.parted[1] * move.y)) });
  };
}
