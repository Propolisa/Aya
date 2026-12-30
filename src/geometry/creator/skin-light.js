// How light meets a skin: in round a curve and through what is thin, two sheens, a down of fuzz at its edge, and of the room what is
// open to it. One text for a body's live skin (skin-shade.js) and for a baked one in a game (engines/babylon/skin.js). Each works out
// GLOBALS for a pixel first, and answers for its lamps' shade: fieldUp, fieldLamp, fieldThrough.
export const GLOBALS = [['float', ['skNear', 'skWide', 'skThick', 'skCurve', 'skCloth', 'skHem', 'skRough', 'skGloss', 'skThrough', 'skBroad', 'skMirror', 'skOpen', 'skOil', 'skTight', 'skShare', 'skFuzz', 'skDull', 'skBent', 'skDown', 'skWet', 'skTook', 'skPast']], ['vec3', ['skAlbedo', 'skSlope', 'skSmooth', 'skAir', 'skHere', 'skFacing', 'skWorldX', 'skWorldY', 'skWorldZ', 'skSees']]];
// (a panel lights what faces it as a lamp would, but for the little its far sides lean away, and only the edge of its shade is soft; what goes round a curve in the skin is taken from where it came in)
export const LIT = `
vec3 skPanel(vec3 n, float s) { vec3 soft = (n + vec3(s)) * (n + vec3(s)) / (4.0 * max(s, 0.001)); return mix(n, soft, step(abs(n), vec3(s))) * (0.5 + 0.5 * sqrt(1.0 - s * s)); }
// (how much of a lamp a relief that leans by skBent, the square of its tangent, still sees where the skin under it turns away: Estevez, Lecocq and Stein 2019)
float skGrazed(float around) { float c = clamp(around, 0.001, 1.0); return step(0.001, around) * 2.0 / (1.0 + sqrt(1.0 + min(1.0, 0.125 * skBent) * (1.0 - c * c) / (c * c))); }
// (a crease's shade, as deep as its openness has it and in the colours light spreads by under the skin about it, red the farthest: the shares its slopes are softened by)
vec3 skCreased(float much) { return vec3(1.0) - much * (1.0 - skNear) * vec3(0.44, 1.11, 1.55); }
// (what the down on a skin catches of a lamp)
vec3 skFuzzed(vec3 l, float around) { float behind = max(0.0, -dot(l, skSees)); return skDown * min(vec3(0.5, 0.45, 0.38), 1.2 * skAlbedo) * (0.35 + 1.4 * behind * behind) * smoothstep(-0.45, 0.2, around) / max(skAlbedo, vec3(0.04)); }
vec3 skLit(vec3 term, vec3 l, float straight) {
  float around = dot(skSmooth, l); float leans = straight * mix(1.0, skGrazed(skPanel(vec3(around), min(0.95, skBroad / 0.6)).x), step(0.0, straight)); vec3 n = mix(vec3(leans), vec3(around), vec3(0.8, 0.5, 0.3)); vec3 w = clamp(1.2 * skCurve * vec3(1.82, 1.02, 0.65), vec3(0.0), vec3(0.8)) * skThrough; vec3 d = max(vec3(0.0), (skPanel(n, min(0.95, skBroad / 0.6)) + w) / ((vec3(1.0) + w) * (vec3(1.0) + w)));
  float thick = skThick; float past = 1.0; if (fieldUp()) { vec3 way = vec3(dot(l, skWorldX), dot(l, skWorldY), dot(l, skWorldZ)); if (around > -0.35) { past = fieldLamp(skHere, skFacing, way, 0.03 + 0.55 * skBroad); d = d * vec3(pow(past, 0.7), past, pow(past, 1.12)); } if (around < 0.1) { thick = fieldThrough(skHere, skFacing, way); } } skPast = past; if (fieldUp() && around <= -0.35) { skPast = 0.0; }
  vec3 t = vec3(0.6, 0.4, 0.32) * exp(-thick / vec3(3.63, 2.04, 1.29)) * 0.5 * (1.0 - smoothstep(-0.5, 0.0, around)) * skThrough; float edge = skDown; vec3 fuzz = skFuzzed(l, around); return term * ((1.0 - edge) * (d * skCreased(0.36) + t) + fuzz);
}
`;
// (how the renderer's lights are met: light comes in round a curve and through what is thin, the sheen lies in the same shade, the sheen is two, one tight and one broad, and what the light of all round reaches is what is open)
const BROAD = 'min(1.0,alphaG*2.6)';
export const MET = {
  '!return diffuseTerm\\*info\\.attenuation\\*info\\.NdotL\\*lightColor;?': '\n#ifdef AYAHANDED\nlet skHere1=skLit(vec3f(diffuseTerm),info.L,info.NdotLUnclamped)*info.attenuation*lightColor;skPassed=skPassed*info.attenuation*lightColor;return skHere1;\n#else\nreturn skLit(vec3(diffuseTerm),info.L,info.NdotLUnclamped)*info.attenuation*lightColor;\n#endif\n',
  // (what is handed on has met its shade where it fell, so none is laid over it again; written apart from what is searched for, as Babylon puts a text at the first place that reads so)
  '!diffuseBase\\+=info\\.diffuse\\*shadow;': '\n#ifdef AYAHANDED\ndiffuseBase += info.diffuse * shadow + skPassed; skPassed = vec3f(0.0);\n#else\ndiffuseBase += info.diffuse * shadow;\n#endif\n',
  '!specTerm\\*info\\.attenuation\\*info\\.NdotL\\*lightColor;\\}\\n?#if defined\\(AREALIGHTUSED\\) && defined\\(AREALIGHTSUPPORTED\\)\\n(vec3|fn) computeAreaSpecular': `skPast*skGloss*(0.7*specTerm+0.3*fresnel*normalDistributionFunction_TrowbridgeReitzGGX(NdotH,${BROAD})*smithVisibility_GGXCorrelated(info.NdotL,info.NdotV,${BROAD}))*info.attenuation*info.NdotL*lightColor;}\n#if defined(AREALIGHTUSED) && defined(AREALIGHTSUPPORTED)\n$1 computeAreaSpecular`,
  '!return mix\\(groundColor,lightColor,info\\.NdotL\\);': 'return mix(groundColor,lightColor,info.NdotL)*skAir;',
};
// (what Babylon calls the room's mirroring: 8.6 has it in its flesh's own answer, 8.32 by itself)
const mirrors = () => { const [whole, part] = globalThis.BABYLON.Engine.Version.split('.').map(Number); return whole > 8 || (whole === 8 && part >= 32) ? 'colorSpecularEnvironmentReflectance' : 'subSurfaceOut.specularEnvironmentReflectance'; };
// (the room's light and its reflection; u(name): a uniform as the language names it)
export const ROOM = (gl, u) => `#if defined(REFLECTION) && !defined(UNLIT)\nfinalIrradiance *= skAir * (1.0 - skDown); finalIrradiance += skAir * reflectionOut.environmentIrradiance * min(${gl ? 'vec3' : 'vec3f'}(0.5, 0.45, 0.38), 1.2 * skAlbedo) * skDown;\n#ifdef REFLECTIONMAP_3D\n${gl ? 'float' : 'let'} skLod = log2(${u('vReflectionMicrosurfaceInfos')}.x * skTight + 0.001) * ${u('vReflectionMicrosurfaceInfos')}.y + ${u('vReflectionMicrosurfaceInfos')}.z; ${gl ? 'vec3 skGlint = textureLod(reflectionSampler, reflectionOut.reflectionCoords, max(0.0, skLod)).rgb' : 'let skGlint = textureSampleLevel(reflectionSampler, reflectionSamplerSampler, reflectionOut.reflectionCoords, max(0.0, skLod)).rgb'} * ${u('vReflectionInfos')}.x; finalRadianceScaled = mix(skGlint * ${mirrors()} * ${u('vLightingIntensity')}.z, finalRadianceScaled, mix(skShare, 1.0, skCloth));\n#endif\nfinalRadianceScaled *= (1.0 - skDull) * mix(skMirror, 0.85, skWet) * mix(1.0, 1.5, clamp(skOil, 0.0, 1.0));\n#endif`;
