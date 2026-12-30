// A look (scenes/look.js) in a Babylon scene: its sky, fog, lights and shadows, and its materials by name. The 3D
// Viewport draws its worlds with it, and an exported level's look.json is applied to its loaded glTF with applyLook.
import { toEngine } from '../../motion/handedness.js';
import { toSRGB } from '../../scenes/look.js';

const B = () => globalThis.BABYLON, colour = (c) => (typeof c === 'number' ? new (B().Color3)(c, c, c) : B().Color3.FromArray(c));

// a lit colour with a world-space grid: 1 m lines and faint 5 cm lines, per pixel from the surface's world position
let WorldGridPlugin = null;
const gridPlugin = () => (WorldGridPlugin ??= class extends B().MaterialPluginBase {
  constructor(material) { super(material, 'WorldGrid', 200, { WORLD_GRID: false }); this._enable(true); }
  prepareDefines(defines) { defines.WORLD_GRID = true; }
  getClassName() { return 'WorldGridPlugin'; }
  isCompatible() { return true; }
  getCustomCode(shaderType, language) {
    if (shaderType !== 'fragment') return null;
    return language === B().ShaderLanguage.WGSL ? GRID_WGSL : {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        float worldGridLine(vec2 p, float cell) { vec2 c = p / cell; vec2 d = abs(fract(c - 0.5) - 0.5) / max(fwidth(c), vec2(1e-4)); return 1.0 - clamp(min(d.x, d.y), 0.0, 1.0); }
        float worldGrid(vec3 p, vec3 n) { vec3 a = abs(n); vec2 q = a.y >= max(a.x, a.z) ? p.xz : (a.x >= a.z ? p.zy : p.xy); vec2 f = fwidth(q / 0.05); float fine = clamp(1.5 - max(f.x, f.y) * 2.0, 0.0, 1.0); return max(worldGridLine(q, 1.0) * 0.25, worldGridLine(q, 0.05) * 0.1 * fine); }`,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: 'diffuseColor *= 1.0 - worldGrid(vPositionW, normalize(vNormalW));',
    };
  }
});
const GRID_WGSL = {
  CUSTOM_FRAGMENT_DEFINITIONS: `
    fn worldGridLine(p: vec2f, cell: f32) -> f32 { let c = p / cell; let d = abs(fract(c - 0.5) - 0.5) / max(fwidth(c), vec2f(1e-4)); return 1.0 - clamp(min(d.x, d.y), 0.0, 1.0); }
    fn worldGrid(p: vec3f, n: vec3f) -> f32 { let a = abs(n); let q = select(select(p.xy, p.zy, a.x >= a.z), p.xz, a.y >= max(a.x, a.z)); let f = fwidth(q / 0.05); let fine = clamp(1.5 - max(f.x, f.y) * 2.0, 0.0, 1.0); return max(worldGridLine(q, 1.0) * 0.25, worldGridLine(q, 0.05) * 0.1 * fine); }`,
  CUSTOM_FRAGMENT_UPDATE_DIFFUSE: 'diffuseColor *= 1.0 - worldGrid(fragmentInputs.vPositionW, normalize(fragmentInputs.vNormalW));',
};

// a look's material `name`, made once per scene: (name) => material
export function materialsOf(scene, { materials }) {
  const made = {};
  return (name) => (made[name] ??= materialOf(scene, name, materials[name]));
}
function materialOf(scene, name, { colour: c = [1, 1, 1], specular = 1, alpha = 1, grid, emissive, unlit, wireframe, twoSided }) {
  const m = Object.assign(new (B().StandardMaterial)(name, scene), { diffuseColor: colour(c), specularColor: colour(specular), alpha, disableLighting: !!unlit, wireframe: !!wireframe, backFaceCulling: !twoSided });
  if (emissive) m.emissiveColor = colour(emissive);
  if (grid) new (gridPlugin())(m);
  return m;
}

// cascaded shadows from the sun in a quality (scenes/look.js SHADOW_QUALITIES), or none
export const shadowsFor = (sun, q) => q && Object.assign(new (B().CascadedShadowGenerator)(q.size, sun), { numCascades: q.cascades, shadowMaxZ: q.far, usePercentageCloserFiltering: q.soft,
  lambda: 0.85, cascadeBlendPercentage: 0.15, stabilizeCascades: true, bias: 0.0015, normalBias: 0.01 });

// the look's sky, fog and lights in the scene: { sun, shadows }
export function lightLook(scene, { background, fog, ambient, sun, shadows, exposure }) {
  scene.clearColor = colour(background).toColor4(1);
  if (fog) Object.assign(scene, { fogMode: B().Scene.FOGMODE_EXP2, fogDensity: fog.density, fogColor: colour(fog.colour) });
  scene.imageProcessingConfiguration.exposure = exposure;
  new (B().HemisphericLight)('sky', new (B().Vector3)(0, 1, 0), scene).intensity = ambient;
  if (!sun) return { sun: null, shadows: null };
  const light = Object.assign(new (B().DirectionalLight)('sun', B().Vector3.FromArray(sun.direction), scene), { intensity: sun.intensity, diffuse: colour(sun.colour) });
  return { sun: light, shadows: shadowsFor(light, shadows) };
}

// points adrift, the same each run, in a box ROOM m wide kept about a place and under `level`: each stays where it lies in
// the water and comes round the far side as the box leaves it
const ROOM = 12;
function motesOf(scene, { motes, colour: tint }) {
  if (!motes) return null;
  let seed = 7; const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const lie = Float32Array.from({ length: 3 * motes }, () => next() * ROOM), at = new Float32Array(lie), mesh = new (B().Mesh)('motes', scene), data = new (B().VertexData)();
  Object.assign(data, { positions: at, indices: Array.from({ length: motes }, (_, i) => i) }); data.applyToMesh(mesh, true);
  const material = Object.assign(new (B().StandardMaterial)('motes', scene), { disableLighting: true, emissiveColor: colour(tint.map((c) => 0.5 + 0.5 * c)), pointsCloud: true, pointSize: 2.5, alpha: 0.55 });
  Object.assign(mesh, { material, isPickable: false, alwaysSelectAsActiveMesh: true }); mesh.setEnabled(false);
  const about = (p, level) => {
    [p.x, p.y, p.z].forEach((c, k) => { for (let i = k; i < at.length; i += 3) at[i] = c + ((((lie[i] - c) % ROOM) + ROOM) % ROOM) - ROOM / 2; });
    for (let i = 1; i < at.length; i += 3) if (at[i] > level) at[i] = -1e4;
    mesh.updateVerticesData(B().VertexBuffer.PositionKind, at);
  };
  return { mesh, about };
}

// under a water surface (`waterAt(x, z)`: its level there, or null) the camera sees the look's underwater fog and colour in
// place of the sky's, as a diver does, and its motes adrift about it, so its own way and speed show; a function that
// stops it
export function underwaterLook(scene, { underwater }, waterAt) {
  if (!underwater) return null;
  const sky = { clearColor: scene.clearColor.clone(), fogMode: scene.fogMode, fogDensity: scene.fogDensity, fogColor: scene.fogColor.clone() };
  const sea = { clearColor: colour(underwater.colour).toColor4(1), fogMode: B().Scene.FOGMODE_EXP2, fogDensity: underwater.density, fogColor: colour(underwater.colour) };
  const motes = motesOf(scene, underwater);
  let under = false;
  const seen = scene.onBeforeRenderObservable.add(() => {
    const at = scene.activeCamera?.globalPosition, level = at && waterAt(at.x, at.z), now = level != null && at.y < level;
    if (now !== under) { under = now; Object.assign(scene, now ? sea : sky); motes?.mesh.setEnabled(now); }
    if (now) motes?.about(at, level);
  });
  return () => { scene.onBeforeRenderObservable.remove(seen); if (under) Object.assign(scene, sky); };
}

// a loaded glTF level drawn in its look.json's look (its sun in canonical axes): each mesh in its material's look by name,
// its vertex colours back from linear, and the solids taking shadows and, but the ground, casting them
export function applyLook(scene, json) {
  const look = { ...json, sun: json.sun && { ...json.sun, direction: toEngine(json.sun.direction) } }, lit = lightLook(scene, look), material = materialsOf(scene, look);
  for (const m of scene.meshes) {
    const name = m.material?.name, extras = m.metadata?.gltf?.extras;
    if (!look.materials[name]) { m.isVisible = false; continue; }
    m.material = material(name);
    const colours = m.getVertexBuffer(B().VertexBuffer.ColorKind), size = colours?.getSize();
    if (colours) m.setVerticesData(B().VertexBuffer.ColorKind, m.getVerticesData(B().VertexBuffer.ColorKind).map((c, i) => (i % size === 3 ? c : toSRGB(c))), false, size);
    m.receiveShadows = !!extras?.collider;
    if (extras?.collider && !extras.tags.includes('ground')) lit.shadows?.addShadowCaster(m);
  }
  return lit;
}
