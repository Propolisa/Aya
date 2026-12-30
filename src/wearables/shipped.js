// A Wearable fitted to a Body as a game's package carries it, written by an export (export/worn.js) and read by the
// runtime (readPackage): one container of its fitted mesh and the Body's vertices it hides, with the capsules under it,
// its Cloth values and whether it has a baked look in the header. That look ships beside it as PNG files.
import { readContainer } from '../motion/model.js';

export const WORN = 0x4e524f57, MESH = ['positions', 'uvs', 'indices', 'normals', 'joints', 'weights', 'pins', 'relaxed', 'layers'];

export function readWorn(bytes) {
  const { header, arrays } = readContainer(bytes, (json) => json, WORN), capsules = ({ joints, ends, radii }) => ({ joints: Int32Array.from(joints), ends: Float64Array.from(ends), radii: Float64Array.from(radii) });
  return { mesh: Object.fromEntries(MESH.map((k) => [k, arrays[k]])), hidden: Object.fromEntries(header.hidden.map((n, i) => [n, arrays[`hidden${i}`]])),
    under: capsules(header.under), colliders: header.colliders && capsules(header.colliders), cloth: header.cloth, look: header.look, like: header.like, rigid: !!header.rigid, body: !!header.body, items: header.items ?? [], ...(header.sleeves && { sleeves: header.sleeves }) };
}
