// A Wearable's mesh file (public/wearables, made by scripts/import-wearable.mjs) as plain arrays: positions (m), UVs,
// triangles (quads as pairs when `quads`), each vertex's share of each arm bone (left upper, left lower, right upper,
// right lower; the rest its torso's), the joints it was made over (Aya's names, m), its credit, its own images and the shirt
// painted on it: its colour, and its armhole [x, y, radius] and neckline [y, radius in front, behind] as seen from the front, m.
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, TYPES = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array };

export function readWearable(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), length = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))), bin = bytes.subarray(28 + length);
  const slice = (v) => bin.slice(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
  const accessor = (i) => { const a = json.accessors[i], T = TYPES[a.componentType]; return new T(slice(json.bufferViews[a.bufferView]).buffer, a.byteOffset ?? 0, a.count * SIZES[a.type]); };
  const p = json.meshes[0].primitives[0], { joints, quads, shirt, ...credit } = json.asset.extras;
  const images = (json.images ?? []).map((image) => slice(json.bufferViews[image.bufferView]));
  return { positions: Float64Array.from(accessor(p.attributes.POSITION)), uvs: Float64Array.from(accessor(p.attributes.TEXCOORD_0)), arms: Float64Array.from(accessor(p.attributes._ARMS)),
    indices: Uint32Array.from(accessor(p.indices)), quads, joints, credit, shirt: shirt ?? null, images: { albedo: images[0] ?? null, normal: images[1] ?? null } };
}
