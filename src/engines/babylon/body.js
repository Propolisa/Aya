// A packaged Character's Body on a game's Babylon model (exports/runtime/geometry.js): its Cloth, Braids and Wearables
// stepped in a pool of the scene, on its engine's GPU (WebGPU or WebGL 2) or the CPU as its project's Device says, and
// drawn by parts as the app draws them (geometry/cloth/babylon.js): read in place from the store's draw buffer on the
// GPU, uploaded on the CPU. What its entries take out of the model's meshes, or its Wearables hide, is left out of them.
import { createGeometry } from '../../../exports/runtime/geometry.js';
import { knitted } from '../../geometry/cloth/knit.js';
import { FABRICS } from '../../geometry/cloth/fabrics.js';
import { beneathOf } from '../../wearables/beneath.js';
import { layered, unlayered } from './layers.js';
import { skinOf, partOf, litAsSeen, upload, skinnedAs, intoOf, wireToStore, unwire, hairMaterial } from '../../geometry/cloth/babylon.js';

const B = () => globalThis.BABYLON;
const deviceOf = (engine) => (engine.isWebGPU ? engine._device : engine.webGLVersion >= 2 ? engine._gl : null);
const skinnedOf = (meshes) => meshes.filter((m) => m.skeleton && m.getTotalVertices?.() > 0 && m.isVerticesDataPresent(B().VertexBuffer.MatricesWeightsKind));

// a Wearable's look: its mesh's material with the baked maps of its PNG files
function lookOf(name, like, { albedo, normal }, scene) {
  const map = (png) => new (B().Texture)(`data:${name} ${png.length}`, scene, { invertY: false, buffer: png });
  const m = like.clone(name);
  if ('albedoTexture' in m) m.albedoTexture = map(albedo); else m.diffuseTexture = map(albedo);
  if (normal) m.bumpTexture = map(normal);
  return litAsSeen(m);
}

// loaded: the model as the game loaded it (its meshes); build(until) makes it while `until()` allows, whether any is left;
// step(dt) once its bones are posed, before the scene draws
// (give(mesh, indices): its triangles drawn, as the model's pieces rebase them)
export function babylonBody(character, loaded, scene, give = (mesh, indices) => mesh.setIndices(indices)) {
  const V = B().VertexBuffer, skinned = skinnedOf(loaded.meshes), byName = new Map(skinned.map((m) => [m.name, m]));
  const meshes = skinned.map((mesh) => ({ name: mesh.name, indices: mesh.getIndices(), positions: mesh.getVerticesData(V.PositionKind), normals: mesh.getVerticesData(V.NormalKind),
    joints: mesh.getVerticesData(V.MatricesIndicesKind), weights: mesh.getVerticesData(V.MatricesWeightsKind), uvs: mesh.getVerticesData(V.UVKind), mirrored: mesh.computeWorldMatrix(true).determinant() < 0, bones: mesh.skeleton.bones.map((b) => b.name) }));
  const engine = scene.getEngine(), g = createGeometry(character, meshes, deviceOf(engine), null, {}, scene), skins = new Map();
  let shown = false;
  // its parts, and the model's meshes with what they leave out
  function show() {
    for (const m of skinned) { const left = g.left(m.name); if (left) give(m, left); }
    for (const [k, p] of g.parts().entries()) {
      const s = g.applied()[k].state, source = byName.get(p.mesh), name = `${p.mesh} ${p.name}`;
      s.part = partOf(name, source, scene, p.vertices, p.indices, p.uvs);
      s.part.material = p.colour ? hairMaterial(name, p.colour, source.material, scene) : p.albedo ? lookOf(name, source.material, p, scene) : source.material;
      if (p.albedo && p.rest) skinned.forEach((m, i) => layered(m, beneathOf({ positions: p.rest, indices: p.indices, faces: p.faces }, meshes[i].positions)));
      if (p.albedo) knitted(s.part, (s.fabric ?? FABRICS[g.applied()[k].settings?.fabric])?.stitch, p);
      Object.assign(s.part, { sideOrientation: source.sideOrientation, isVisible: true });
      if (s.rigid && !s.items.length) { skinnedAs(s, source); g.applied()[k].kind = { ...g.applied()[k].kind, step: null }; }
    }
    shown = true;
  }
  return {
    build(until = null) {
      const left = g.build(until);
      if (!shown && g.made()) show();
      return left;
    },
    step(dt) {
      if (!shown) return;
      const pool = g.applied().find((a) => a.state.cloth)?.state.cloth.body.pool;
      if (pool?.device) intoOf(pool, engine);
      // (read only while the Body takes its binds from Babylon's skin)
      g.step(dt, (name) => skins.set(name, skinOf(byName.get(name), skins.get(name))).get(name));
      for (const { state: s } of g.applied()) {
        if (s.skinned) continue;
        if (s.stored) wireToStore(s, pool.into, s.stored);
        else { unwire(s); upload(s); }
      }
    },
    // what it runs on and what a frame costs
    run: () => g.run(),
    edit: (name, settings, fabric) => g.edit(name, settings, fabric),
    cloth: (name) => g.cloth(name),
    // out of the scene, the model's meshes whole again
    dispose() {
      g.drop();
      for (const { state: s } of g.applied()) s.part?.dispose();
      for (const [k, m] of skinned.entries()) { give(m, meshes[k].indices); unlayered(m); }
    },
  };
}
