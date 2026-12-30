// A baked face's skin and eyes in a Babylon.js game, lit as Aya lights a body's (geometry/creator/skin-light.js): a plugin on the
// model's own PBR material, which keeps its colour, relief and shadows. `values` holds roughness, how open a place is close by and
// further off; `flesh` its curve, how thin it is and how much of its sheen is the broad one; both as the bake wrote them.
import { wgsl } from '../../geometry/creator/dialect.js';
import { GLOBALS, LIT, MET, ROOM } from '../../geometry/creator/skin-light.js';

const B = () => globalThis.BABYLON;
// (the bake's scales: a curve this strong and flesh THICK mm deep fill their channels)
export const SCALES = { curve: 0.12, thick: 12 };
const TIGHT = 0.28, FUZZ = 0.35, NO_FIELD = `bool fieldUp() { return false; }
float fieldLamp(vec3 p, vec3 n, vec3 way, float broad) { return 1.0; }
float fieldThrough(vec3 p, vec3 n, vec3 way) { return 9.0; }
`;
const stubs = (gl) => (gl ? NO_FIELD : 'fn fieldUp() -> bool { return false; }\nfn fieldLamp(p: vec3f, n: vec3f, way: vec3f, broad: f32) -> f32 { return 1.0; }\nfn fieldThrough(p: vec3f, n: vec3f, way: vec3f) -> f32 { return 9.0; }\n');
const fragment = (gl) => {
  const say = gl ? (s) => s : wgsl, u = (n) => (gl ? n : `uniforms.${n}`), uv = gl ? 'vMainUV1' : 'fragmentInputs.vMainUV1', from = (n) => (gl ? `texture(${n}, ${uv})` : `textureSample(${n}, ${n}Sampler, ${uv})`);
  const globals = GLOBALS.flatMap(([t, names]) => names.map((n) => (gl ? `${t} ${n};` : `var<private> ${n}: ${wgsl(t)};`))).join(' '), textures = gl ? 'uniform sampler2D skValues; uniform sampler2D skFlesh; uniform vec4 skLook;' : 'var skValuesSampler: sampler;\nvar skValues: texture_2d<f32>;\nvar skFleshSampler: sampler;\nvar skFlesh: texture_2d<f32>;\nuniform skLook: vec4f;';
  return { CUSTOM_FRAGMENT_DEFINITIONS: `${textures}\n${globals}\n${stubs(gl)}\n${say(LIT)}`,
    CUSTOM_FRAGMENT_MAIN_BEGIN: say(`vec4 skV = ${from('skValues')}; vec4 skF = ${from('skFlesh')}; skRough = clamp(skV.r, 0.08, 1.0); skNear = skV.g; skWide = skV.b; skCurve = skF.r * ${SCALES.curve.toFixed(2)}; skThick = skF.g * ${SCALES.thick.toFixed(1)}; skShare = skF.b; skTight = ${TIGHT}; skFuzz = ${u('skLook')}.z; skThrough = ${u('skLook')}.x; skBroad = ${u('skLook')}.y; skOil = 0.0; skWet = 0.0; skDull = 0.0; skCloth = 0.0; skGloss = clamp(0.25 + 0.9 * skNear * (0.4 + 0.6 * skWide), 0.0, 1.0); vec3 skIn = vec3(skWide * (0.45 + 0.55 * skNear)); skAir = pow(skIn, vec3(0.72, 1.0, 1.12)); skMirror = skNear * (0.3 + 0.7 * skWide); skWorldX = vec3(1.0, 0.0, 0.0); skWorldY = vec3(0.0, 1.0, 0.0); skWorldZ = vec3(0.0, 0.0, 1.0);`),
    CUSTOM_FRAGMENT_UPDATE_ALBEDO: 'skAlbedo = surfaceAlbedo;', CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: 'metallicRoughness.g = skRough;', CUSTOM_FRAGMENT_BEFORE_LIGHTS: 'skSmooth = normalW; skSees = viewDirectionW; skFacing = normalW;', CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: ROOM(gl, u), ...MET };
};
let Skin = null;
const pluginClass = () => class BakedSkinPlugin extends B().MaterialPluginBase {
  constructor(material, { values, flesh, through = 1, broad = 0, fuzz = FUZZ }) { super(material, 'BakedSkin', 180, { AYABAKEDSKIN: true }); this.of = { values, flesh, through, broad, fuzz }; this.registerForExtraEvents = true; this._enable(true); }
  getClassName() { return 'BakedSkinPlugin'; }
  isCompatible() { return true; }
  prepareDefines(defines) { defines.AYABAKEDSKIN = true; defines._needUVs = true; defines.MAINUV1 = true; }
  getSamplers(samplers) { samplers.push('skValues', 'skFlesh'); }
  getUniforms() { return { externalUniforms: ['skLook'] }; }
  isReadyForSubMesh() { return this.of.values.isReady() && this.of.flesh.isReady(); }
  hardBindForSubMesh(ubo, scene, engine, subMesh) { const { values, flesh, through, broad, fuzz } = this.of, { effect } = subMesh; effect.setTexture('skValues', values); effect.setTexture('skFlesh', flesh); effect.setFloat4('skLook', through, broad, fuzz, 0); }
  getCustomCode(type, language) { return type === 'fragment' ? fragment(language !== B().ShaderLanguage.WGSL) : null; }
};
/** a baked face's PBR material made to be lit as skin: values and flesh its textures; through how strongly light goes in (0 to 1), broad how wide the lamps are, fuzz the down at its edge */
export function bakedSkin(material, of) { Skin ??= pluginClass(); new Skin(material, of); return material; }
