// A packaged Character's Body geometry in a game, wiring only: its stack's simulated entries (Cloth, Braid) over the
// model's meshes, stepped as the app steps them (src/geometry/cloth/stack.js, body.js), on the Device its project sets.
// An engine hands it its skinned meshes' arrays once (stack.js) and its own stores for the GPU and the CPU, where it has
// them (the CPU's falls back to this runtime's); each frame
// the skin of each mesh by name, and it draws each part's vertices. A Wearable comes fitted in glTF's axes, winding and
// UVs; `imported` says how the engine's importer reads glTF ({ mirror: x negated, flipV: V as 1 - V, reversed: triangles
// wound the other way }), so it is read as the engine's meshes are.
import { stackBuild } from '../../src/geometry/cloth/stack.js';
import { stepBody } from '../../src/geometry/body.js';
import { waterOver } from '../../src/motion/waters.js';
import { bindsOf, skinOfPose, bonesOf } from '../../src/geometry/cloth/skin-pose.js';
import { FABRICS } from '../../src/geometry/cloth/fabrics.js';
import { dropState } from '../../src/geometry/cloth/simulation.js';
import { meshPieces } from '../../src/motion/pieces.js';
import { poolOf, simulationRun, useSimulationCpu, useSimulationDevice, useSimulationGpu } from '../../src/geometry/cloth/solver.js';

// (every Character of a game in one pool, unless its engine gives the pool's key: their cloth and braids step together, in
// one store's dispatches)
const shared = {};
// each Character's Body time a frame, the pool's step in the one that runs it: summed, the game's whole Body cost
const costs = new Map();
const mirrored = (a, from) => { const o = Float64Array.from(a); for (let i = from; i < o.length; i += 3) o[i] = -o[i]; return o; };
function asImported(worn, { mirror = false, flipV = false, reversed = false }) {
  const { mesh, under, colliders } = worn, out = { ...mesh }, side = (c) => c && (mirror ? { ...c, ends: mirrored(c.ends, 0) } : c);
  if (mirror) for (const k of ['positions', 'normals', 'relaxed']) out[k] = mirrored(mesh[k], 0);
  if (flipV) out.uvs = Float64Array.from(mesh.uvs, (u, i) => (i % 2 ? 1 - u : u));
  if (reversed) { out.indices = Int32Array.from(mesh.indices); for (let t = 0; t < out.indices.length; t += 3) [out.indices[t + 1], out.indices[t + 2]] = [mesh.indices[t + 2], mesh.indices[t + 1]]; }
  return { ...worn, mesh: out, under: side(under), colliders: side(colliders) };
}
export function createGeometry(character, meshes, gpu = null, cpu = null, imported = {}, scene = shared) {
  const { data } = character.pkg, worn = Object.fromEntries(Object.entries(character.pkg.worn ?? {}).map(([k, w]) => [k, asImported(w, imported)]));
  useSimulationGpu(() => gpu);
  useSimulationCpu(() => cpu);
  useSimulationDevice(data.simulation?.device ?? 'auto');
  const stack = stackBuild(meshes, data.body?.geometry ?? [], data.fabrics ?? {}, scene, worn, !!imported.mirror), g = { applied: stack.applied };
  // (unless its engine found them itself, as Babylon.js does)
  // (the runtime's places are glTF's with x negated, as Babylon.js reads it: an engine reading glTF as it is crosses them)
  const crossed = !imported.mirror, pieces = character.pieces ? null : piecesOf(character, meshes, imported.mirror);
  // (each mesh's binds, taken from the engine's skin the first step it is posed: then its skin is made from each step's
  // pose, the same in every engine)
  const { bones = [] } = data.skeleton ?? {}, parentOf = (name) => bones[bones.find((b) => b.name === name)?.parent ?? -1]?.name ?? '';
  let joined = false, binds = null;
  const bind = (posed, skinOf) => new Map(meshes.map((m) => {
    const skin = skinOf(m.name), boneOf = bonesOf(m.bones ?? [], posed.names, parentOf, skin.length / 16);
    return [m.name, { boneOf, binds: bindsOf(posed, skin, boneOf, !!imported.mirror) }];
  }));
  const posedSkin = (posed) => (name) => { const b = binds.get(name); return skinOfPose(posed, b.binds, b.boneOf, !!imported.mirror); };
  return {
    // its entries made one at a time until `until()` says time is up, then joined to the pool, whose next store is made
    // beside the one stepping, as a game spreads them over frames; whether any is left
    build(until = null) {
      let left;
      do left = stack.next(); while (left && !until?.());
      if (left) return true;
      if (!joined) { stack.join(); meshes.forEach((m, k) => pieces?.rebase(k, stack.left(m.name))); joined = true; }
      return poolOf(scene).points.prepare(until);
    },
    // whether its entries are made, so their parts are known while its pool's next store is still being made
    made: () => joined,
    // whether its next step reads the engine's skin
    needsSkin: () => !binds || !character.posed || !!pieces && !pieces.list.measured,
    // once built, each part: { name, mesh (the mesh it is drawn as), left (that mesh's triangles without it, or null),
    // vertices, indices, uvs, colour (a braid's own, else ''), albedo and normal (a Wearable's look as PNG files, or null) }
    parts: () => g.applied.map((a) => ({ name: a.name, ...a.part })),
    // once built, a mesh's own triangles without what its entries draw or hide, or null where it is kept whole
    left: (mesh) => stack.left(mesh),
    // a step, once the model is posed: skinOf(mesh name) each joint's skin matrix (bind space to the world, column-major)
    // as the engine skins it, read only until the binds are taken from it where the Character's step was posed
    // (character.posed: its retarget's flat pose, skin-pose.js flatPose); each part's vertices and normals in the world,
    // or where its store drew them ({ base, origin, lo, hi }: stack.js storedDraw)
    step(dt, skinOf) {
      const started = performance.now(), posed = character.posed;
      if (posed && !binds) binds = bind(posed, skinOf);
      stepBody(g, { dt, seen: true, skinOf: posed ? posedSkin(posed) : skinOf, worn: character.drawn?.frame.worn, water: waterOver(character.world, character.at) });
      if (pieces && !pieces.list.measured && character.drawn) measure(pieces, meshes, skinOf, character.drawn.bones);
      const spent = performance.now() - started, was = costs.get(g) ?? spent;
      costs.set(g, was + 0.1 * (spent - was));
      return g.applied.map((a) => ({ positions: a.state.positions, normals: a.state.normalsDrawn, stored: a.state.stored ?? null }));
    },
    // the meshes whose triangles changed as the Character's nodes hide pieces now: [{ mesh, indices }], each its own
    // triangles without what its entries draw or hide and without those pieces
    shown: () => (pieces?.hide(character.drawn?.frame.hidden ?? []) ? meshes.map((m, k) => ({ mesh: m.name, indices: Int32Array.from(pieces.left(k)) })) : []),
    // a piece prop's mesh (contracts.js Prop): its pieces' triangles in their bone's frame, the mesh it is drawn as (its
    // material) and its points, normals and UVs in the engine's axes, as its meshes are
    piece(prop) {
      if (!pieces) return null;
      const { mesh, ...data } = pieces.geometry(prop.pieces ?? [], prop.along, prop.stretch ?? 1);
      if (crossed) for (const k of ['positions', 'normals']) data[k] = mirrored(data[k], 0);
      return { mesh: meshes[mesh]?.name ?? '', positions: Float64Array.from(data.positions), normals: Float64Array.from(data.normals), uvs: Float64Array.from(data.uvs), indices: Int32Array.from(data.indices) };
    },
    // each entry as applied, its state with it, for an engine that draws from them itself
    applied: () => g.applied,
    // an entry's cloth, once built, by its name: what hair can lie on (hair-sway.js), or null
    cloth: (name) => g.applied.find((a) => a.name === name)?.state?.cloth ?? null,
    // what it runs on and what a frame of every Character's Body costs
    run: () => simulationRun([...costs.values()].reduce((a, b) => a + b, 0))?.text ?? '',
    // an entry's values changed live, as the Body panel edits them: its own (quality) and its Fabric's (stretch, bend,
    // damping...), every entry's where no name is given
    edit(name, settings = {}, fabric = {}) {
      for (const a of g.applied) if (!name || a.name === name) {
        a.settings = { ...a.settings, ...settings };
        a.state.fabric = { ...(a.state.fabric ?? FABRICS[a.settings.fabric] ?? FABRICS.cotton), ...fabric };
      }
    },
    // out of its pool for good, as its Character leaves the game
    drop() {
      for (const a of g.applied) if (!a.state.rigid) dropState(a.state);
      costs.delete(g);
    },
  };
}

// a Character's model pieces from its engine's meshes, their centres as the model file has them (`mirror`: the engine's
// importer negated x), each by the canonical bone its skin joint maps to
// (its Skeleton's map, else its nearest mapped parent's); handed to the Character's nodes
function piecesOf(character, meshes, mirror) {
  const { bones = [], map = {} } = character.pkg.data.skeleton ?? {}, byName = new Map(bones.map((b, i) => [b.name, i]));
  const canonical = (name) => { for (let i = byName.get(name) ?? -1; i >= 0; i = bones[i].parent) if (map[bones[i].name]) return map[bones[i].name]; return null; };
  const pieces = meshPieces(meshes.map((m) => ({ ...m, positions: mirror ? mirrored(m.positions, 0) : m.positions, bone: (j) => canonical(m.bones?.[j] ?? '') })));
  character.dress(pieces.list);
  return pieces;
}

// the pieces measured as the model draws them now: each mesh skinned on the CPU (skinOf, column-major, into the runtime's world)
function measure(pieces, meshes, skinOf, bones) {
  const drawn = (k) => {
    const m = meshes[k], skin = skinOf(m.name), n = m.positions.length / 3, positions = new Float64Array(3 * n), normals = new Float64Array(3 * n);
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) {
      const w = m.weights[4 * i + c], o = 16 * m.joints[4 * i + c]; if (!w) continue;
      for (let r = 0; r < 3; r++) {
        positions[3 * i + r] += w * (skin[o + r] * m.positions[3 * i] + skin[o + 4 + r] * m.positions[3 * i + 1] + skin[o + 8 + r] * m.positions[3 * i + 2] + skin[o + 12 + r]);
        normals[3 * i + r] += w * (skin[o + r] * m.normals[3 * i] + skin[o + 4 + r] * m.normals[3 * i + 1] + skin[o + 8 + r] * m.normals[3 * i + 2]);
      }
    }
    return { positions, normals };
  };
  pieces.measure(drawn, (bone) => { const i = bones.names.indexOf(bone); return i < 0 ? null : { at: bones.joints[i], turn: bones.rotations[i] }; });
}
