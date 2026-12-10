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
  getCustomCode(shaderType) {
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        float worldGridLine(vec2 p, float cell) { vec2 c = p / cell; vec2 d = abs(fract(c - 0.5) - 0.5) / max(fwidth(c), vec2(1e-4)); return 1.0 - clamp(min(d.x, d.y), 0.0, 1.0); }
        float worldGrid(vec3 p, vec3 n) { vec3 a = abs(n); vec2 q = a.y >= max(a.x, a.z) ? p.xz : (a.x >= a.z ? p.zy : p.xy); vec2 f = fwidth(q / 0.05); float fine = clamp(1.5 - max(f.x, f.y) * 2.0, 0.0, 1.0); return max(worldGridLine(q, 1.0) * 0.25, worldGridLine(q, 0.05) * 0.1 * fine); }`,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: 'diffuseColor *= 1.0 - worldGrid(vPositionW, normalize(vNormalW));',
    };
  }
});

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
