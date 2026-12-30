// What lies under a garment drawn a little further back than it is (wearables/beneath.js), so a garment that has come to lie in it is seen before it all the same; hands and arms before the garment stay before it
const B = () => globalThis.BABYLON, BENEATH = 'ayaBeneath', BACK = 0.02;
const GL = { CUSTOM_VERTEX_DEFINITIONS: `#ifdef AYALAYERS\nattribute float ${BENEATH};\n#endif`, CUSTOM_VERTEX_MAIN_END: `#ifdef AYALAYERS\nif (${BENEATH} > 0.0) { vec4 ayaFar = viewProjection * vec4(worldPos.xyz + normalize(worldPos.xyz - vEyePosition.xyz) * ${BACK} * ${BENEATH}, 1.0); gl_Position.z = ayaFar.z / ayaFar.w * gl_Position.w; }\n#endif` };
const WGSL = { CUSTOM_VERTEX_DEFINITIONS: `#ifdef AYALAYERS\nattribute ${BENEATH}: f32;\n#endif`, CUSTOM_VERTEX_MAIN_END: `#ifdef AYALAYERS\nif (vertexInputs.${BENEATH} > 0.0) { let ayaFar = scene.viewProjection * vec4f(worldPos.xyz + normalize(worldPos.xyz - scene.vEyePosition.xyz) * ${BACK} * vertexInputs.${BENEATH}, 1.0); vertexOutputs.position.z = ayaFar.z / ayaFar.w * vertexOutputs.position.w; }\n#endif` };
let Layers = null; const has = new WeakSet();
const pluginClass = () => class LayersPlugin extends B().MaterialPluginBase {
  constructor(material) { super(material, 'AyaLayers', 195, { AYALAYERS: false }); this._enable(true); }
  getClassName() { return 'LayersPlugin'; }
  isCompatible() { return true; }
  // (its material may be other meshes' too)
  prepareDefines(defines, scene, mesh) { defines.AYALAYERS = mesh.isVerticesDataPresent(BENEATH); }
  getAttributes(attributes, scene, mesh) { if (mesh.isVerticesDataPresent(BENEATH)) attributes.push(BENEATH); }
  getCustomCode(type, language) { return type !== 'vertex' ? null : language === B().ShaderLanguage.WGSL ? WGSL : GL; }
};
/** a mesh drawn further back where it lies `beneath` a garment, a share a vertex; where it is under several, by the most */
export function layered(mesh, beneath) {
  if (!mesh.material || !beneath.some(Boolean)) return; const was = mesh.getVerticesData(BENEATH); mesh.setVerticesData(BENEATH, was ? beneath.map((v, i) => Math.max(v, was[i])) : beneath, false, 1);
  if (!has.has(mesh.material)) { has.add(mesh.material); Layers ??= pluginClass(); new Layers(mesh.material); }
}
/** as it was, under nothing */
export const unlayered = (mesh) => { if (!mesh.isDisposed() && mesh.isVerticesDataPresent(BENEATH)) mesh.removeVerticesData(BENEATH); };
