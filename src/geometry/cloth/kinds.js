// Cloth and Braid on Babylon: geometry kinds that simulate part of a model as it plays, as Blender's Cloth modifier with
// a pin group and Chaos Cloth do. The skinned mesh is the target, the cloth a bounded deviation from it, and nothing
// feeds back into the motion. Their settings, assets and frames are engine-neutral (simulation.js); here a Cloth's
// region is taken out of the skinned mesh and drawn by a part, a Braid's tubes are drawn, and each frame's solved
// positions are written to them. Every entry keeps off the body's capsules, fitted from the model's own vertices.
import { defineGeometry, geometryKinds } from '../registry.js';
import { geometryBlocks } from '../blocks.js';
import { mapIssue } from './map.js';
import { z } from 'zod';
import { authoredPart } from '../collider.js';
import { probedStore, useSimulationGpu, drawCloth, drawShare, drawPool } from './solver.js';
import { clothProbe, probeValues } from './probe.js';
import { heat } from '../../playground/skin.js';
import { ClothSettings, BraidSettings, bodyIn, dropState, stepState, solveBodies, drawnState } from './simulation.js';
import { skinOf, partOf, upload as uploaded, intoOf, wireToStore, unwire, hairMaterial } from './babylon.js';
import { stackColliders, clothOf, regionPart, regionDrawing, entryState, drawRegion, rootJoint, braidPart, drawBraid, drawnInStore, storedDraw } from './stack.js';

const B = () => globalThis.BABYLON;
// (the scene's engine runs its pools on the GPU: WebGPU's device, or WebGL 2's context, so drawing reads the store with no copy)
useSimulationGpu((engine) => (engine?.isWebGPU ? engine._device : engine?.webGLVersion >= 2 ? engine._gl : null));

// ---- the model as the engine has it: its skinned meshes as plain arrays (stack.js), read once an apply, and its skin now
const skinnedMeshes = (bound) => bound.model.meshes.filter((m) => m.skeleton && m.getTotalVertices?.() > 0 && m.isVerticesDataPresent(B().VertexBuffer.MatricesWeightsKind));
const meshList = (bound) => skinnedMeshes(bound).map((m) => ({ name: m.name, vertices: m.getTotalVertices() }));
export { skinOf, partOf };
export function plainMeshes(ctx) {
  const V = B().VertexBuffer;
  return (ctx.shared.meshes ??= skinnedMeshes(ctx.bound).map((mesh) => ({ name: mesh.name, key: mesh, mesh, indices: ctx.own(mesh),
    positions: mesh.getVerticesData(V.PositionKind), normals: mesh.getVerticesData(V.NormalKind), joints: mesh.getVerticesData(V.MatricesIndicesKind), weights: mesh.getVerticesData(V.MatricesWeightsKind),
    uvs: mesh.getVerticesData(V.UVKind), mirrored: mesh.computeWorldMatrix(true).determinant() < 0, bones: boneNames(mesh.skeleton) })));
}
// (each skin joint's bone name, by the index its vertices give)
function boneNames(skeleton) {
  const names = [];
  for (const b of skeleton.bones) names[b.getIndex()] = b.name;
  return names;
}
// (with what the stack's worn entries cover: a kind's under(ctx, entry) gives it, when it has it)
const underOf = (ctx) => ctx.edits.filter((e) => e.enabled !== false).map((e) => geometryKinds.get(e.kind)?.under?.(ctx, e)).filter(Boolean);
const bodyOf = (ctx) => (ctx.shared.body ??= stackColliders(plainMeshes(ctx), ctx.edits, underOf(ctx)));
const assetOf = (ctx) => clothOf(plainMeshes(ctx), ctx.settings);
// (a state in the Body's share of the scene's pool, its group bit by its place in the stack, carried from what the entry was, so a settings
// change goes on without a pop; the engine's own beside it)
export const stateOf = (ctx, asset, own) => entryState((ctx.shared.cloths ??= bodyIn(ctx.scene, bodyOf(ctx))), ctx.edits, ctx.name, asset, ctx.was?.state, own);
// (the debug view: the probed value a particle as its vertices' colour, unlit, the part's own material back when off)
let probeMaterial = null;
function colourBy(s, field) {
  const V = B().VertexBuffer, d = s.asset.drawing;
  if (!field) { if (s.shading) { s.part.material = s.shading; s.part.removeVerticesData(V.ColorKind); s.shading = null; } return; }
  const store = probedStore(s.cloth); if (!store) return;
  const values = probeValues(store.W, store.at, field, (s.probed ??= new Float32Array(s.asset.count))), colours = (s.colours ??= new Float32Array(4 * s.vertices));
  for (let k = 0; k < s.vertices; k++) { const v = values[d.vertexParticle[d.vertices[k]]]; if (v < 0) colours.set([0.35, 0.35, 0.35, 1], 4 * k); else heat(v, colours, 4 * k); }
  probeMaterial ??= Object.assign(new (B().StandardMaterial)('cloth probe', s.part.getScene()), { disableLighting: true, emissiveColor: B().Color3.White(), diffuseColor: B().Color3.Black(), specularColor: B().Color3.Black(), backFaceCulling: false });
  if (!s.shading) { s.shading = s.part.material; s.part.material = probeMaterial; s.part.setVerticesData(V.ColorKind, colours, true, 4); } else s.part.updateVerticesData(V.ColorKind, colours);
}

const shown = (s) => { s.part.isVisible = s.mesh.isVisible; s.part.visibility = s.mesh.visibility; };
const upload = (s) => { uploaded(s); shown(s); };
// ---- a cloth drawn where its pool steps, on the GPU, from the store's draw buffer (babylon.js)
function drawOnGpu(s, settings, alpha) {
  const pool = s.cloth.body.pool, scene = s.part.getScene(), into = intoOf(pool, scene.getEngine());
  drawShare(s.cloth, s.share, s.thick);
  drawPool(pool, scene.getFrameId(), into.raw, alpha);
  wireToStore(s, into, storedDraw(s, settings.distance));
  shown(s);
}

// a region simulated as cloth: stepped, solved and settled in its Body's pool, its solved particles written to the part's
// vertices, its normals outward in the world (a mirrored mesh's triangles turn the other way there): the skin's own
// where pinned, so the seam with the model shades as one surface
export const clothMotion = {
  step: stepState, solve: solveBodies, settle: drawnState, dispose: (a) => a.state && dropState(a.state),
  draw(a, look) {
    const s = a.state; if (!s) return look.face;
    if (drawnInStore(s)) drawOnGpu(s, a.settings, look.alpha ?? 1);
    else { unwire(s); drawRegion(s, look.alpha ?? 1); upload(s); }
    colourBy(s, clothProbe.field);
    return look.face;
  },
};

defineGeometry({
  kind: 'cloth', label: 'Cloth', fades: true, settings: ClothSettings,
  describe: 'Simulate the part of the model its map paints as cloth as it plays: painted vertices swing, settle and keep off the body, up to Max Distance from where the skin puts them',
  issue: (ctx) => mapIssue(ctx.settings.map, meshList(ctx.bound)) ?? (assetOf(ctx)?.asset.count ? null : 'Its map paints nothing: Paint it on the model'),
  // the painted region's triangles taken out of its mesh: its part draws them
  edit(ctx) {
    const found = assetOf(ctx); if (!found?.asset.count) return [];
    const { LeaveOutBlock } = geometryBlocks(), { asset } = found, { mesh } = found.mesh, own = ctx.own(mesh), left = [];
    for (const t of asset.drawing.triangles) left.push(own[3 * t], own[3 * t + 1], own[3 * t + 2]);
    const graph = new (B().NodeGeometry)(`cloth ${ctx.name}`), source = new (B().MeshBlock)('model'), cut = new LeaveOutBlock('cloth region'), out = new (B().GeometryOutputBlock)('out');
    Object.assign(source, { mesh }); cut.left = left;
    source.geometry.connectTo(cut.geometry); cut.output.connectTo(out.geometry); graph.outputBlock = out;
    return [{ mesh, graph }];
  },
  // the region as a mesh of its own, in the mesh's material, its vertices the solved particles
  parts(ctx) {
    const found = assetOf(ctx); if (!found?.asset.count) return [];
    const { asset } = found, { mesh, mirrored } = found.mesh, drawn = regionPart(found.mesh, asset);
    const part = partOf(`cloth ${ctx.name}`, mesh, ctx.scene, drawn.vertices, drawn.indices, drawn.uvs);
    // (its faces front as its mesh's: its triangles turned where the mesh is mirrored, the mesh's side kept)
    Object.assign(part, { material: mesh.material, sideOrientation: mesh.sideOrientation });
    ctx.state = stateOf(ctx, asset, { mesh, part, mirrored, vertices: drawn.vertices });
    drawCloth(ctx.state.cloth, regionDrawing(found.mesh, asset));
    return [{ mesh: part, shared: true }];
  },
  ...clothMotion,
});

// ---- braids: three strands woven down a chain from a root on the model, simulated as a strand

// a Collider: the shape cloth keeps off, authored as an SDF scene on the model's bind pose in place of the capsules fitted
// from its vertices
export const ColliderSettings = z.object({
  // the scene, as the SDF editor saves it
  scene: z.any().default(() => ({ id: 1, op: 'opSmoothUnion', name: 'Collider', args: { k: 0.03 }, material: {}, modifiers: [], children: [] })),
  // each shape's bone, by its node id
  bones: z.record(z.string(), z.string()).default({}),
  // its parts that turn on their own, as a jaw does: a group of the scene by name, where its hinge lies and the axis a turn
  // about opens it by, in the bind pose
  hinges: z.array(z.object({ part: z.string(), at: z.array(z.number()).length(3), axis: z.array(z.number()).length(3) })).default([]),
});
defineGeometry({
  kind: 'collider', label: 'Collider', settings: ColliderSettings,
  describe: 'The shape cloth keeps off: shapes on the bones, blended where they meet, in place of the capsules fitted from the model',
  issue(ctx) {
    const names = plainMeshes(ctx).find((m) => m.bones.length)?.bones ?? [];
    return authoredPart(ctx.settings, (name) => (name == null ? null : names.indexOf(name))).issue;
  },
  // (the Body's collider as its cloth has it, and the skin that places it each step, for the view and its tools)
  parts(ctx) {
    const meshes = plainMeshes(ctx), colliders = bodyOf(ctx);
    if (meshes.length && colliders) ctx.state = { mesh: meshes[0].mesh, colliders, skin: null };
    return [];
  },
  step: (s, frame) => { s.skin = frame.skin; },
  solve: () => {},
  settle: () => 0,
});

defineGeometry({
  kind: 'braid', label: 'Braid', fades: true, settings: BraidSettings,
  describe: 'Add a braid hanging from a point on the model: three strands woven down a chain simulated as a strand, so it swings, settles and keeps off the body and the entries it lies on',
  issue: (ctx) => (skinnedMeshes(ctx.bound).length ? null : 'The model has no skinned mesh to grow it from'),
  parts(ctx) {
    const s = ctx.settings, root = rootJoint(plainMeshes(ctx), s.root); if (!root) return [];
    const { asset, coloured, ...drawn } = braidPart(s, root), { mesh } = root.mesh;
    const part = partOf(`braid ${ctx.name}`, mesh, ctx.scene, drawn.vertices, drawn.indices, drawn.uvs);
    part.material = coloured ? hairMaterial(`braid ${ctx.name}`, s.colour || '#2a1c15', mesh.material, ctx.scene) : mesh.material;
    ctx.state = stateOf(ctx, asset, { mesh, part, joint: root.joint, vertices: drawn.vertices });
    ctx.state.reach = s.width * 2;
    return [{ mesh: part, shared: !coloured }];
  },
  step: stepState, solve: solveBodies, settle: drawnState, dispose: (a) => a.state && dropState(a.state),
  draw(a, look) {
    const s = a.state; if (!s) return look.face;
    drawBraid(s, a.settings, look.alpha ?? 1);
    upload(s);
    return look.face;
  },
});
