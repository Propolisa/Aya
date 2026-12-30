// A Wearable's fit input (worn.js wornFrom) read from a model loaded in Babylon: its skinned meshes, its Skeleton and
// bind joints, its meshes' own maps as RGBA, and the Wearable's file. The page reads the model it shows; an export, which
// may run where none is shown, loads the model on a scene of its own (offPageInput).
import { wearableFileOf } from './index.js';
import { fileOf as modelFileOf } from '../models/index.js';
import { builtIn } from '../core/doc.js';
import { fittedOf } from './kept.js';
import { skeletonOf as fitSkeletonOf } from '../geometry/collider-fit.js';
import { madeOf } from '../geometry/build.js';

const B = () => globalThis.BABYLON;

function skeletonOf(mesh) {
  const bones = mesh.skeleton.bones, count = Math.max(...bones.map((b) => b.getIndex())) + 1, names = new Array(count).fill(''), parents = new Array(count).fill(-1), binds = new Float64Array(3 * count);
  for (const b of bones) {
    const i = b.getIndex(), at = b.getAbsoluteInverseBindMatrix().clone().invert();
    names[i] = b.name; parents[i] = b.getParent()?.getIndex() ?? -1; binds.set([at.m[12], at.m[13], at.m[14]], 3 * i);
  }
  return { skeleton: { names, parents }, binds };
}
// a map's RGBA as drawn
export async function shownPixels(texture) {
  if (!texture) return null;
  const { width: w, height: h } = texture.getSize(), read = await texture.readPixels();
  const data = read instanceof Uint8Array || read instanceof Uint8ClampedArray ? new Uint8ClampedArray(read.buffer, read.byteOffset, 4 * w * h) : Uint8ClampedArray.from(read, (v) => v * 255);
  return { data, w, h };
}

// meshes: [{ name, mesh (Babylon's), positions, indices, normals, joints, weights, uvs }]; file(key): a Wearable mesh's
// file, by its key; pixels(texture) its RGBA { data, w, h }. `form`: the Wearable it is cut over, as this input has it
export async function inputOf(meshes, wearable, file, pixels) {
  const bytesOf = async ({ mesh }) => (mesh ? new Uint8Array(await file(mesh)) : null), over = wearable.fit?.over && fittedOf(builtIn('wearables', wearable.fit.over), wearable.shape);
  const images = {};
  if (wearable.look !== 'own' && !wearable.source?.mesh) for (const m of meshes) {
    const material = m.mesh.material, albedo = material?.albedoTexture ?? material?.diffuseTexture;
    if (albedo) images[m.name] = { albedo: await pixels(albedo) };
  }
  const body = { meshes: meshes.map(({ name, positions, indices, normals, joints, weights, uvs }) => ({ name, positions, indices: Uint32Array.from(indices), normals, joints, weights, uvs })), ...skeletonOf(meshes[0].mesh) };
  return { body, bytes: await bytesOf(wearable), wearable, images, form: over ? { bytes: await bytesOf(over), wearable: over } : null };
}

// the skinned meshes of a model as loaded
export const skinnedOf = (meshes) => meshes.filter((m) => m.skeleton && m.getTotalVertices?.() > 0 && m.isVerticesDataPresent(B().VertexBuffer.MatricesWeightsKind));
/** a model's skinned meshes and bind-pose skeleton as plain arrays, as a Collider is fitted to them, or null without any */
export function fitModelOf(meshes, trianglesOf = (m) => m.getIndices()) {
  const V = B().VertexBuffer, skinned = skinnedOf(meshes);
  if (!skinned.length) return null;
  const bones = skinned[0].skeleton.bones, names = [], parent = [], binds = new Float64Array(16 * bones.length);
  for (const b of bones) {
    const j = b.getIndex();
    names[j] = b.name;
    parent[j] = b.getParent()?.getIndex() ?? -1;
    binds.set(b.getAbsoluteInverseBindMatrix().m, 16 * j);
  }
  const plain = skinned.map((m) => ({ name: m.name, bones: names, positions: madeOf(m)[0], normals: madeOf(m)[1], indices: trianglesOf(m), joints: m.getVerticesData(V.MatricesIndicesKind), weights: m.getVerticesData(V.MatricesWeightsKind) }));
  return { meshes: plain, skeleton: fitSkeletonOf(names, parent, binds) };
}

// a model's skinned meshes as plain arrays and its skeleton, loaded apart on a scene of its own: read(path) gives a file of
// the app's public folder; use(meshes, skeleton) is answered while it is loaded
export async function modelMeshes(model, read, use, built = (bytes) => bytes) {
  await (await import('../engines/babylon/index.js')).useBabylon();
  const V = B().VertexBuffer, scene = new (B().Scene)(new (B().NullEngine)());
  try {
    const { meshes } = await B().SceneLoader.ImportMeshAsync('', '', built(await read(modelFileOf(model))), scene, null, '.glb');
    const plain = skinnedOf(meshes).map((mesh) => ({ name: mesh.name, mesh, indices: mesh.getIndices(), positions: mesh.getVerticesData(V.PositionKind), normals: mesh.getVerticesData(V.NormalKind),
      joints: mesh.getVerticesData(V.MatricesIndicesKind), weights: mesh.getVerticesData(V.MatricesWeightsKind), uvs: mesh.getVerticesData(V.UVKind) }));
    return await use(plain, plain.length ? skeletonOf(plain[0].mesh).skeleton : null);
  } finally { scene.getEngine().dispose(); }
}

// the same for the model of key `model` loaded apart, `built` its file as its Body has it built (export/built-model.js): decode(bytes, mime) an image's RGBA { data, w, h }
export const offPageInput = (model, wearable, { read, decode, built }) => modelMeshes(model, read, async (plain) =>
  inputOf(plain, wearable, (key) => read(wearableFileOf(key)), (t) => (t?._buffer ? decode(t._buffer, t._mimeType) : null)), built);
