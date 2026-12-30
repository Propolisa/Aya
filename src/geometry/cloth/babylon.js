// Cloth and Braid parts on Babylon, for the app's geometry kinds (kinds.js) and a game's Body (engines/babylon/body.js):
// a part drawn over its model, each frame's vertices uploaded from the host or read in place from the store's draw
// buffer, and the model's skin as the stack steps it. A part's state `s` is the stack's (stack.js entryState) with
// `part` its mesh.
const B = () => globalThis.BABYLON;

// each joint's skin matrix now (bind space to the world, column-major): the world of the mesh times the skeleton's own
export function skinOf(mesh, out = new Float64Array(0)) {
  mesh.computeWorldMatrix(true); mesh.skeleton.prepare(true);
  const m = mesh.skeleton.getTransformMatrices(mesh), w = mesh.getWorldMatrix().m, n = m.length / 16;
  if (out.length !== 16 * n) out = new Float64Array(16 * n);
  for (let j = 0; j < n; j++) for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[16 * j + 4 * c + r] = w[r] * m[16 * j + 4 * c] + w[4 + r] * m[16 * j + 4 * c + 1] + w[8 + r] * m[16 * j + 4 * c + 2] + w[12 + r] * m[16 * j + 4 * c + 3];
  return out;
}
// a part drawn over the model in the world, as its mesh is: its layers, shadows and lighting
export function partOf(name, source, scene, vertices, indices, uvs) {
  const part = new (B().Mesh)(name, scene);
  Object.assign(part, { layerMask: source.layerMask, receiveShadows: source.receiveShadows, alwaysSelectAsActiveMesh: true, isPickable: false, isVisible: false });
  scene.lights.map((l) => l.getShadowGenerator?.()).find(Boolean)?.addShadowCaster(part);
  Object.assign(new (B().VertexData)(), { positions: new Float32Array(3 * vertices), normals: new Float32Array(3 * vertices), indices, ...(uvs && { uvs }) }).applyToMesh(part, true);
  return part;
}
// a rigid part that shows whole, skinned by the engine as its mesh is, from here on
export function skinnedAs(s, source) {
  const V = B().VertexBuffer, { part } = s;
  for (const [kind, data] of [[V.PositionKind, s.rest], [V.NormalKind, s.normals], [V.MatricesIndicesKind, s.joints], [V.MatricesWeightsKind, s.weights]]) part.setVerticesData(kind, Float32Array.from(data), false);
  // (in its mesh's own space again, where its triangles were not turned: stack.js rigidPart)
  if (s.mirrored) part.setIndices(part.getIndices().map((_, i, all) => all[i % 3 ? i + 3 - 2 * (i % 3) : i]));
  Object.assign(part, { skeleton: source.skeleton, numBoneInfluencers: source.numBoneInfluencers });
  part.onBeforeRenderObservable.add(() => part.freezeWorldMatrix(s.bodyPart ? further(source, part.getScene().activeCamera) : source.getWorldMatrix()));
  s.skinned = true;
}
// a fabric's material, lit on the side it is seen from: a small fold shares its normals with the cloth about it, so they may
// face away and leave it black (what of a normal faces away mirrored alone, so nothing jumps at an outline)
let LitAsSeen = null;
const AS_SEEN = { glsl: 'normalW -= 2.0 * min(dot(normalW, viewDirectionW), 0.0) * viewDirectionW;', wgsl: 'normalW = normalW - 2.0 * min(dot(normalW, viewDirectionW), 0.0) * viewDirectionW;' };
export function litAsSeen(material) {
  LitAsSeen ??= class LitAsSeenPlugin extends B().MaterialPluginBase {
    constructor(m) { super(m, 'LitAsSeen', 200, { LIT_AS_SEEN: true }); this._enable(true); }
    getClassName() { return 'LitAsSeenPlugin'; }
    isCompatible() { return true; }
    getCustomCode(type, language) { return type === 'fragment' ? { CUSTOM_FRAGMENT_BEFORE_LIGHTS: language === B().ShaderLanguage.WGSL ? AS_SEEN.wgsl : AS_SEEN.glsl } : null; }
  };
  new LitAsSeen(material);
  return material;
}
// a part of the body drawn UNDER further from the camera along each line of sight (m): the same picture, but what is worn
// over it covers it even where it lies a little inside it (as each camera draws it, once that camera is placed)
const UNDER = 0.012;
function setBack(s) {
  const eye = s.part.getScene().activeCamera?.globalPosition, P = s.positions, out = (s.setBack ??= new Float32Array(P.length)); if (!eye) return P;
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i] - eye.x, y = P[i + 1] - eye.y, z = P[i + 2] - eye.z, far = 1 + UNDER / (Math.sqrt(x * x + y * y + z * z) || 1);
    out[i] = eye.x + x * far; out[i + 1] = eye.y + y * far; out[i + 2] = eye.z + z * far;
  }
  return out;
}
// (the same of a part the engine skins, as one: grown about the eye until its middle lies UNDER further off)
function further(source, camera) {
  const world = source.getWorldMatrix(), eye = camera?.globalPosition; if (!eye) return world;
  const by = UNDER / (B().Vector3.Distance(eye, source.getBoundingInfo().boundingSphere.centerWorld) || 1), k = 1 + by;
  return world.multiply(B().Matrix.FromValues(k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, -by * eye.x, -by * eye.y, -by * eye.z, 1));
}
// the host's vertices and normals into the part
export const upload = (s) => {
  const position = B().VertexBuffer.PositionKind;
  if (s.bodyPart) s.behind ??= s.part.onBeforeRenderObservable.add(() => s.part.updateVerticesData(position, setBack(s)));
  s.part.position.setAll(0); s.part.updateVerticesData(position, s.positions); s.part.updateVerticesData(B().VertexBuffer.NormalKind, s.normalsDrawn);
};

// ---- a cloth drawn where its pool steps, on the GPU: the store's draw prep writes a buffer of the scene's engine, which
// each part reads as its positions and normals (relative to its Body's origin, the part placed there). Babylon culls
// and casts shadows by the bounds its skin gives, grown by Max Distance; picking would see the skinned pose.
// (the pool's buffer, made anew when the parts' layout or the store changes)
export function intoOf(pool, engine) {
  const w = pool.points, { bytes } = w.drawFormat();
  // (kept while it fits, whatever else joins the pool or leaves it: a game may hold it)
  if (pool.into?.store === w.gpu && pool.into.bytes === bytes) return pool.into;
  pool.into?.buffer.dispose();
  const buffer = engine.isWebGPU
    ? new (B().StorageBuffer)(engine, bytes, B().Constants.BUFFER_CREATIONFLAG_VERTEX | B().Constants.BUFFER_CREATIONFLAG_READWRITE)
    : new (B().Buffer)(engine, new Float32Array(bytes / 4), true);
  // (WebGPU's wrapped in a Buffer the parts' vertex buffers do not own, so one replaced never releases the pool's)
  const data = engine.isWebGPU ? new (B().Buffer)(engine, buffer.getBuffer(), false) : buffer;
  return (pool.into = { bytes, store: w.gpu, buffer, data, raw: buffer.getBuffer().underlyingResource });
}
// the part reading its share of the pool's buffer, placed at its Body's origin in its bounds (stack.js storedDraw)
export function wireToStore(s, into, { origin, lo, hi }) {
  const part = s.part, engine = part.getScene().getEngine(), V = B().VertexBuffer, V3 = B().Vector3;
  const w = s.cloth.body.pool.points, base = w.drawBase(s.cloth.id);
  if (s.wired !== into || s.base !== base) {
    const f = w.drawFormat();
    for (const [kind, at] of [[V.PositionKind, f.position], [V.NormalKind, f.normal]])
      part.geometry.setVerticesBuffer(new V(engine, into.data, kind, { updatable: false, stride: f.stride, offset: at + base * f.stride, size: 3, useBytes: true }), s.vertices);
    s.wired = into; s.base = base;
  }
  part.position.set(origin[0], origin[1], origin[2]);
  part.setBoundingInfo(new (B().BoundingInfo)(V3.FromArray(lo), V3.FromArray(hi)));
  part.doNotSyncBoundingInfo = true;
}
// (back on the CPU: the part's own buffers again)
export function unwire(s) {
  if (!s.wired) return;
  const V = B().VertexBuffer;
  s.part.setVerticesData(V.PositionKind, s.positions, true);
  s.part.setVerticesData(V.NormalKind, s.normalsDrawn, true);
  s.part.doNotSyncBoundingInfo = false;
  s.wired = null;
}

// ---- hair in a colour, lit as the model is: its own material with no maps
const MAPS = ['albedoTexture', 'diffuseTexture', 'bumpTexture', 'metallicTexture', 'reflectivityTexture', 'microSurfaceTexture', 'ambientTexture', 'specularTexture', 'emissiveTexture', 'opacityTexture'];
export function hairMaterial(name, colour, like, scene) {
  const m = like?.clone(name) ?? new (B().StandardMaterial)(name, scene), c = B().Color3.FromHexString(colour);
  for (const map of MAPS) if (map in m) m[map] = null;
  if ('albedoColor' in m) Object.assign(m, { albedoColor: c.toLinearSpace(), metallic: 0, roughness: 0.6 }); else Object.assign(m, { diffuseColor: c, specularColor: new (B().Color3)(0.15, 0.15, 0.15), specularPower: 24 });
  return m;
}
