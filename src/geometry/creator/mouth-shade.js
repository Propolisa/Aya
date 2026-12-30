// The inside of a mouth, lit through its lips and by nothing else: how much of the room a place sees is the exact share of its view that the opening fills (Lambert's
// sum over a polygon's edges), a lamp reaches it where the way to that goes through the opening, and what comes in goes on from wall to wall. And what is there: teeth of
// ivory over a warmer core that shows by the gum, glassy at their edges and ribbed a little across; gums that are pale and stippled at the teeth and red and smooth beyond; a rough tongue.
import { bindShown, SHOWN } from './handed-light.js';
import { developed } from './light-room.js';
import { linear } from '../aya/complexion.js';
import { wholeTeeth } from '../aya/teeth.js';
import { CELLS, HASH, NOISE, wgsl } from './dialect.js';

const B = () => globalThis.BABYLON, EDGES = 12, PARTS = 0.005, ROWS = ['moAt', 'moAcross', 'moAhead', 'moHigh', 'moDeep', 'moLook', 'moMore', 'moTooth', 'moGum', 'moTurn0', 'moTurn1', 'moTurn2'];
export const MOUTH_IS = 'moIs', MOUTH_LIES = 'moLies';
const LIT = `float moOut(vec3 p) { vec3 d = p - uniforms.moAt.xyz; float x = dot(d, uniforms.moAcross.xyz) / uniforms.moAcross.w; float high = clamp((dot(d, uniforms.moHigh.xyz) - uniforms.moAt.w) / max(uniforms.moHigh.w - uniforms.moAt.w, 0.0005), 0.0, 1.0); return smoothstep(-0.009, 0.004, dot(d, uniforms.moAhead.xyz) - mix(uniforms.moAhead.w, uniforms.moDeep.x, high) * max(0.0, 1.0 - x * x)); }
float moSeen(vec3 p, vec3 n) {
  float sum = 0.0; vec3 a = normalize(uniforms.moLips[${EDGES - 1}].xyz - p); for (int k = 0; k < ${EDGES}; k++) { vec3 b = normalize(uniforms.moLips[k].xyz - p); vec3 c = cross(a, b); float s = length(c); sum = sum + atan(s, dot(a, b)) * dot(c, n) / max(s, 0.000001); a = b; }
  return mix(clamp(sum / 6.2831853, 0.0, 1.0), 1.0, moOut(p));
}
float moThrough(vec3 p, vec3 l, float soft) {
  vec3 u = normalize(cross(l, abs(l.y) * vec3(1.0, 0.0, 0.0) + (1.0 - abs(l.y)) * vec3(0.0, 1.0, 0.0))); vec3 v = cross(l, u); vec3 last = uniforms.moLips[${EDGES - 1}].xyz - p; vec2 a = vec2(dot(last, u), dot(last, v)); float near = 1.0; float inside = -1.0; float far = 0.0; float all = 0.0;
  for (int k = 0; k < ${EDGES}; k++) { vec3 q = uniforms.moLips[k].xyz - p; vec2 b = vec2(dot(q, u), dot(q, v)); float w1 = 1.0 / (dot(b, b) + 0.000001); far = far + w1 * abs(dot(q, l)); all = all + w1; vec2 e = b - a; vec2 w = -a; near = min(near, length(w - e * clamp(dot(w, e) / max(dot(e, e), 0.0000000001), 0.0, 1.0))); if ((a.y > 0.0) != (b.y > 0.0) && 0.0 < a.x - a.y * e.x / e.y) { inside = -inside; } a = b; }
  float edge = soft * max(far / all, 0.003); return mix(smoothstep(0.0, 0.3, dot(l, uniforms.moAhead.xyz)) * smoothstep(-edge, edge, inside * near), 1.0, moOut(p));
}
vec3 moBounced(float open, vec3 colour) { return vec3(open) / (vec3(1.0) - 0.75 * colour * (1.0 - open)); }`;
// (teeth-card.js tells `is`: how high on its tooth a place is, how far across, how much more tooth than gum, how open; `lies`: its shade, its kind, how far in or out, how far under the
// gum's edge; what is neither, its own colour and whether it is the tongue, and where it rests, under -999)
const LOOKS = `float moWave(vec3 p) { return skNoise(p) - 0.5; }
vec3 moSlope(vec3 p, vec3 often) { vec3 q = p * often; float e = 0.12; vec4 h = vec4(0.0); for (int k = 0; k < 4; k++) { h[k] = skNoise(q + e * vec3(float(k == 1), float(k == 2), float(k == 3))); } return (h.yzw - vec3(h.x)) / e; }
float moLooked(vec3 rest, vec4 is, vec4 lies) {
  vec4 look = uniforms.moLook; vec4 more = uniforms.moMore; float wet = look.w; vec3 seed = vec3(17.3, 5.1, 9.7) * more.y; moOpen = clamp(is.w, 0.0, 1.0); moSoft = vec3(0.35, 0.16, 0.1); moBehind = 1.0;
  if (lies.w < -999.0) { vec3 q = lies.xyz; moAlbedo = is.rgb; moOpen = 1.0; moBehind = mix(0.07, 1.0, more.z * more.z); moFacing = 0.0; float tongue = is.w; moSloped = 0.12 * moSlope(q, vec3(0.7)); moRough = mix(0.55, 0.26, wet); if (tongue < 0.01) { return moRough; }
    // (a tongue: a nap of pale tips, a red one here and there between them, a furrow down its middle; and spit over it, in waves of its own, drawn up about each tip that stands out of it, so it glints there)
    vec4 nap = skCells(q * 3.1, 0.9); vec4 red = skCells(q * 0.36 + vec3(5.0), 0.9); float furrow = exp(-q.x * q.x / 2.4); float film = smoothstep(0.0, 0.45, wet); float tip = smoothstep(0.62, 0.2, nap.x); float dot1 = smoothstep(0.24, 0.12, red.x) * smoothstep(0.5, 0.6, red.z);
    vec3 own = is.rgb * vec3(1.12, 1.15, 1.15) * (1.0 + 0.35 * moWave(q * 0.45)); own = mix(own, vec3(0.8, 0.5, 0.48), 0.1 * tip * (1.0 - dot1)); own = mix(own, vec3(0.72, 0.16, 0.17), 0.7 * dot1); own *= 1.0 - 0.28 * furrow; moAlbedo = mix(moAlbedo, own, tongue);
    moSloped += tongue * (mix(0.3, 0.5, film) * moSlope(q, vec3(3.0)) + mix(0.3, 0.7, film) * moSlope(q, vec3(0.55, 0.4, 0.55))); moRough = mix(moRough, mix(0.5, 0.12, film), tongue); return moRough; }
  float h = is.x; float u = is.y; float kind = lies.y; float under = lies.w; float own = lies.x - 0.5; vec3 p = rest + seed; float front = 1.0 - smoothstep(1.0, 2.0, kind);
  moFacing = mix(0.16, 0.5, front); float s = clamp(look.x + 0.13 * smoothstep(0.4, 1.0, kind) * (1.0 - 0.5 * smoothstep(1.2, 2.2, kind)) + 0.12 * own, 0.0, 1.0); vec3 ivory = mix(mix(vec3(0.88, 0.84, 0.75), vec3(0.84, 0.71, 0.52), smoothstep(0.0, 0.45, s)), vec3(0.47, 0.31, 0.15), smoothstep(0.42, 1.0, s)); if (uniforms.moTooth.w > 0.5) { ivory = uniforms.moTooth.rgb * (0.94 + 0.12 * lies.x); }
  ivory *= mix(vec3(1.0), vec3(1.0, 0.85, 0.68), (0.35 + 0.65 * s) * smoothstep(0.55, 0.0, h)) * (1.0 + 0.07 * moWave(p * vec3(0.6, 0.25, 0.6)) + 0.03 * moWave(p * vec3(3.0, 0.5, 3.0)));
  // (the edge has no core behind it, but for a thin line at its very end)
  float lobes = 0.05 * cos(9.4 * u) + 0.08 * moWave(p * vec3(1.1, 0.4, 1.1)); float glass = look.y * front * smoothstep(0.7, 0.96, h + lobes) * (1.0 - 0.6 * smoothstep(0.985, 1.02, h)); float sides = 0.45 * look.y * front * smoothstep(0.78, 1.05, abs(u)) * smoothstep(0.35, 0.7, h); ivory = mix(ivory, ivory * vec3(0.56, 0.6, 0.66), clamp(1.1 * glass + sides, 0.0, 0.85));
  float creep = look.z * (1.0 - moOpen * 0.4) * clamp(1.1 * smoothstep(2.2, 0.0, -under) + 1.2 * smoothstep(0.66, 1.02, abs(u)) + 0.9 * (1.0 - front) * smoothstep(0.75, 0.55, moOpen), 0.0, 1.0) * (0.55 + 0.9 * skNoise(p * vec3(2.2, 0.9, 2.2))); ivory = mix(ivory, vec3(0.13, 0.065, 0.025), clamp(0.75 * creep, 0.0, 0.9));
  float deep = more.x; vec3 flesh = mix(mix(vec3(0.78, 0.4, 0.36), vec3(0.6, 0.2, 0.18), smoothstep(0.0, 0.4, deep)), vec3(0.13, 0.055, 0.045), smoothstep(0.4, 1.0, deep)); if (uniforms.moGum.w > 0.5) { flesh = uniforms.moGum.rgb; }
  float tight = 1.0 - smoothstep(3.0, 6.5, under); float veins = pow(clamp(1.0 - 5.0 * abs(moWave(p * vec3(0.9, 0.35, 0.9))), 0.0, 1.0), 3.0); flesh *= mix(mix(vec3(0.92, 0.66, 0.66), vec3(0.8, 0.4, 0.42), 0.5 * veins), vec3(1.05, 1.08, 1.06), tight) * (1.0 + 0.16 * moWave(p * 0.8)); flesh = mix(flesh, flesh * vec3(0.95, 0.72, 0.72), smoothstep(0.7, 0.0, under));
  float tooth = smoothstep(-0.02, 0.04, is.z); moAlbedo = mix(flesh, ivory, tooth); moSoft = mix(moSoft, vec3(0.62, 0.54, 0.44), tooth);
  vec3 dimples = moSlope(p, vec3(2.6)); vec3 ribs = moSlope(p, vec3(0.35, 3.2, 0.35)); vec3 lumps = moSlope(p, vec3(0.55, 0.22, 0.55)); moSloped = mix(0.2 * tight * dimples + 0.1 * lumps, 0.022 * ribs + 0.07 * lumps + 0.018 * moSlope(p, vec3(5.0)), tooth);
  moRough = mix(mix(0.52, 0.2, wet), mix(0.36, 0.085, wet) + 0.05 * skNoise(p * 1.4) + 0.2 * creep, tooth); return moRough;
}`;
const SEEN = { vMoAt: 'vec3', vMoRest: 'vec3', vMoIs: 'vec4', vMoLies: 'vec4' }, GIVEN = { [MOUTH_IS]: 'vec4', [MOUTH_LIES]: 'vec4' }, OWN = { moLight: 'vec3', moPlace: 'vec3', moAlbedo: 'vec3', moSloped: 'vec3', moSoft: 'vec3', moRough: 'float', moOpen: 'float', moBehind: 'float', moFacing: 'float' }, each = (all, write) => Object.entries(all).map(([n, type]) => write(n, type)).join('\n');
// (light handed on over them is worked out by WebGPU alone)
const FRAGMENT = (gl) => { const say = gl ? (s) => s.replaceAll('uniforms.', '') : wgsl, given = (n) => (gl ? n : `fragmentInputs.${n}`); return {
  CUSTOM_FRAGMENT_BEGIN: `${gl ? 'precision highp float; precision highp int;' : `#ifdef AYAHANDED\n${SHOWN.varyings}\n${SHOWN.room.varying}\n${SHOWN.fragment}\n#endif`}\n${each(SEEN, (n, t) => (gl ? `varying ${t} ${n};` : `varying ${n}: ${t}f;`))}\n${ROWS.map((n) => (gl ? `uniform vec4 ${n};` : `uniform ${n}: vec4f;`)).join('\n')}\n${gl ? `uniform vec4 moLips[${EDGES}];` : `uniform moLips: array<vec4f, ${EDGES}>;`}\n${each(OWN, (n, t) => (gl ? `${t} ${n};` : `var<private> ${n}: ${t === 'float' ? 'f32' : `${t}f`};`))}\n${HASH(gl)}${say(NOISE)}${say(CELLS)}\n${say(LIT)}\n${say(LOOKS)}`,
  CUSTOM_FRAGMENT_MAIN_BEGIN: `moRough = moLooked(1000.0 * ${given('vMoRest')}, ${given('vMoIs')}, ${given('vMoLies')});`, CUSTOM_FRAGMENT_UPDATE_ALBEDO: 'surfaceAlbedo = moAlbedo;', CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: 'metallicRoughness.g = moRough;',
  // (a lining is one sheet, seen from within the mouth alone: its back would show through the lips it lies behind)
  CUSTOM_FRAGMENT_BEFORE_LIGHTS: say(`if (${given('vMoLies')}.w < -999.0 && dot(normalW, viewDirectionW) < 0.0) { if (dot(normalW, viewDirectionW) < -0.1) { discard; } normalW = -normalW; } vec3 moTilt = vec3(dot(uniforms.moTurn0.xyz, moSloped), dot(uniforms.moTurn1.xyz, moSloped), dot(uniforms.moTurn2.xyz, moSloped)); normalW = normalize(normalW - moTilt + normalW * dot(moTilt, normalW)); moPlace = ${given('vMoAt')}; float moMirror = moThrough(moPlace, reflect(-viewDirectionW, normalW), 0.45) * (0.25 + 0.75 * moOpen) * moBehind; moLight = moBounced(max(moSeen(moPlace, normalW), moFacing) * (0.45 + 0.55 * moOpen), surfaceAlbedo) * moBehind;`) + (gl ? '' : '\n#ifdef AYAHANDED\nmoLight = mix(moLight, moBounced(max(moSeen(moPlace, normalW), moFacing), surfaceAlbedo) * fragmentInputs.vHdRoom * moBehind, fragmentInputs.vHdNear.w);\n#endif\n'),
  CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: '#if defined(REFLECTION) && !defined(UNLIT)\nfinalIrradiance *= moLight; finalRadianceScaled *= moMirror;\n#endif',
  '!return specTerm\\*info\\.attenuation\\*info\\.NdotL\\*lightColor;': 'return specTerm * info.NdotL * moThrough(moPlace, info.L, 0.7) * info.attenuation * lightColor;',
  // (light goes into them and comes out a little further on, so none has a hard edge of shade; and front teeth that are seen at all face what lights whoever sees them, however little the lips part)
  '!return diffuseTerm\\*info\\.attenuation\\*info\\.NdotL\\*lightColor;?': `\n${say('vec3 moGot = max(moThrough(moPlace, info.L, 0.7), moFacing) * (0.55 + 0.45 * moOpen) * max(vec3(0.0), (vec3(info.NdotLUnclamped) + moSoft) / ((vec3(1.0) + moSoft) * (vec3(1.0) + moSoft)));')}\n${gl ? '' : '#ifdef AYAHANDED\nmoGot = mix(moGot, handedOf(info.L).rgb, fragmentInputs.vHdNear.w);\n#endif\n'}return diffuseTerm*info.attenuation*lightColor*moBehind*moGot;`,
}; };
const VERTEX = (gl) => { const from = (n) => (gl ? n : `vertexInputs.${n}`), to = (n) => (gl ? n : `vertexOutputs.${n}`); return {
  CUSTOM_VERTEX_DEFINITIONS: `${gl ? '' : `#ifdef AYAHANDED\n${SHOWN.vertex}\n${SHOWN.varyings}\n${SHOWN.room.varying}\n#endif`}\n${each(GIVEN, (n, t) => (gl ? `attribute ${t} ${n};` : `attribute ${n}: ${t}f;`))}\n${each(SEEN, (n, t) => (gl ? `varying ${t} ${n};` : `varying ${n}: ${t}f;`))}`,
  CUSTOM_VERTEX_MAIN_END: `${gl ? '' : `\n#ifdef AYAHANDED\n${SHOWN.main} ${SHOWN.room.main}\n#endif\n`}${to('vMoAt')} = (${gl ? 'world * vec4' : 'mesh.world * vec4f'}(${from('position')}, 1.0)).xyz; ${to('vMoRest')} = ${from('position')}; ${to('vMoIs')} = ${from(MOUTH_IS)}; ${to('vMoLies')} = ${from(MOUTH_LIES)};`,
}; };
// the opening of lips as they stand in `world`, for what asks through it
function openingOf(lips, ahead, world) {
  const V = B().Vector3, at = lips.map((p) => V.TransformCoordinates(V.FromArray(p), world)), [left, right] = [at[0], at[EDGES / 2]], middle = V.Center(left, right), across = right.subtract(left), wide = across.length() / 2, normal = V.Zero(); across.normalize();
  // (lips drawn into a tight smile may cross, and an opening told by such an outline is none: each point over is kept a little over the one under it)
  const up = V.TransformNormal(V.Up(), world).normalize(); for (let k = 1; k < EDGES / 2; k++) { const [over, under] = [at[k], at[EDGES - k]], less = PARTS - V.Dot(over.subtract(under), up); if (less > 0) { over.addInPlace(up.scale(less / 2)); under.subtractInPlace(up.scale(less / 2)); } }
  // (the way out of the opening, by its edges' own sum; it is gone round so that this comes toward the room)
  at.forEach((p, k) => normal.addInPlace(V.Cross(p.subtract(middle), at[(k + 1) % EDGES].subtract(middle)))); const out = V.TransformNormal(V.FromArray(ahead), world); out.subtractInPlace(across.scale(V.Dot(out, across))).normalize(); if (V.Dot(normal, out) < 0) at.reverse(); const high = V.Cross(out, across), mids = [at[3], at[9]].map((p) => p.subtract(middle)).sort((p, q) => V.Dot(p, high) - V.Dot(q, high)), [low, top] = mids.map((p) => [V.Dot(p, high), V.Dot(p, out)]);
  return { moLips: at.flatMap((p) => [p.x, p.y, p.z, 0]), moAt: [middle.x, middle.y, middle.z, low[0]], moHigh: [high.x, high.y, high.z, top[0]], moDeep: [top[1], 0, 0, 0], moAcross: [across.x, across.y, across.z, wide], moAhead: [out.x, out.y, out.z, low[1]] };
}
/** how much of a lamp comes to a place of a mouth through its lips, for the light handed on over teeth and gums (handed-light.js `shade`): the same text, asked of each point; rows(lips, ahead, stand): what it is told, `stand` from where the lips lie to the jaw's own rest */
export const THROUGH = { text: `struct Lips { moLips: array<vec4f, ${EDGES}>, moAt: vec4f, moHigh: vec4f, moDeep: vec4f, moAcross: vec4f, moAhead: vec4f };\n@group(0) @binding(9) var<uniform> gate: Lips;\n${wgsl(LIT).replaceAll('uniforms.', 'gate.')}\nfn shade(p: vec3f, n: vec3f, l: vec3f, broad: f32) -> f32 { return moThrough(p, l, 0.35 + broad / 0.6); }`, floats: 4 * (EDGES + 5), rows(lips, ahead, stand) { const o = openingOf(lips, ahead, stand); return Float32Array.from([...o.moLips, ...o.moAt, ...o.moHigh, ...o.moDeep, ...o.moAcross, ...o.moAhead]); } };
let Mouth = null;
const pluginClass = () => class MouthPlugin extends B().MaterialPluginBase {
  constructor(material) { super(material, 'AyaMouth', 182, { AYAMOUTH: true, AYAHANDED: false }); this.lips = null; this.parted = 1; this.teeth = wholeTeeth(); this.handed = false; this.registerForExtraEvents = true; this._enable(true); }
  getClassName() { return 'MouthPlugin'; }
  isCompatible() { return true; }
  prepareDefines(defines) { defines.AYAHANDED = !!this.handed; }
  getAttributes(attributes) { attributes.push(MOUTH_IS, MOUTH_LIES); }
  getUniforms() { return { externalUniforms: [...ROWS, ...SHOWN.lamps, 'moLips'] }; }
  hardBindForSubMesh(ubo, scene, engine, subMesh) {
    if (this.handed) bindShown(subMesh.effect, engine, subMesh.getMesh().handed); if (!this.lips) return; const { effect } = subMesh, world = subMesh.getMesh().getWorldMatrix(), { moLips, ...rows } = openingOf(this.lips, this.ahead, world); effect.setArray4('moLips', moLips); for (const [n, row] of Object.entries(rows)) effect.setFloat4(n, ...row);
    const t = this.teeth, m = world.m, colour = (n, hex) => effect.setFloat4(n, ...(hex ? [...linear(hex), 1] : [0, 0, 0, 0])); effect.setFloat4('moLook', t.shade, t.clear, t.stains, t.wet); effect.setFloat4('moMore', t.gums, t.own % 97, this.parted, 0); colour('moTooth', t.toothColour); colour('moGum', t.gumColour); for (let r = 0; r < 3; r++) { const l = Math.hypot(m[r], m[4 + r], m[8 + r]) || 1; effect.setFloat4(`moTurn${r}`, m[r] / l, m[4 + r] / l, m[8 + r] / l, 0); }
  }
  getCustomCode(type, language) { const gl = language !== B().ShaderLanguage.WGSL; return type === 'vertex' ? VERTEX(gl) : type === 'fragment' ? FRAGMENT(gl) : null; }
};
/** a material that is a mouth's inside; `tell({ lips, ahead, teeth, parted })` how its teeth look, how far they are parted beside the lips, which is how much of what is behind them is lit, and where its lips' line runs now: its corner, the points over it to the other, and those under it back, and which way the face looks */
export function mouthMaterial(name, scene) {
  const material = Object.assign(new (B().PBRMaterial)(name, scene), { metallic: 0, roughness: 0.32, specularIntensity: 0.7, backFaceCulling: false, fogEnabled: false, enableSpecularAntiAliasing: true }); Mouth ??= pluginClass(); const plugin = new Mouth(material);
  return Object.assign(developed(material), { now: () => plugin, tell(now) { if ('handed' in now && !!now.handed !== !!plugin.handed) plugin.markAllDefinesAsDirty(); Object.assign(plugin, now); } });
}
/** which of the points along each lip's line go round its opening, of `n` */
export const ringOf = ({ upper, lower }) => { const at = (l, k) => l[Math.round((k * (l.length - 1)) / 6)]; return [...[0, 1, 2, 3, 4, 5, 6].map((k) => at(upper, k)), ...[5, 4, 3, 2, 1].map((k) => at(lower, k))]; };
