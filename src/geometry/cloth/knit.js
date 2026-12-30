// The fine detail of a knit, too fine for its mesh, written by its own simulation. Each frame the cloth is drawn laid out
// flat by its UVs into two small textures: its normals, read back smoothed so a sharp fold's light never steps from triangle
// to triangle, and its squeeze, how far its surface is stretched now against at rest, each way. Where that is read back, creases rise where the yarn is squeezed, along that way and as deep as it is, and lie flat as it lets go.
// Over them its stitches, a stockinette of `stitch` m columns, lying in the fabric and stretching with it, fading out as
// they pass a pixel's size so they never shimmer. GLSL and WGSL.
const B = () => globalThis.BABYLON;
const KNIT = 'Knit', REST = 'knitRest', WAYS = 4, SIZE = 256;
// (SPAN: m of fabric a unit of its UVs is taken as, for the patterns; CREASE: m a crease is across, DEEP how steep one
// gets, SQUEEZE the squeeze it starts at and is full at; STITCH how steep a stitch is; SMOOTH the mips the
// squeeze and the normals are read at; DENSE the UVs a m2 past which they only pick a colour, as a band's do; INSIDE the light that reaches the inside of a garment, INSET how much
// further back that inside is drawn, m, so a tight fold shows the side that belongs outside)
const SPAN = '1.2', CREASE = '0.03', DEEP = '0.24', SQUEEZE = ['0.05', '0.18'], STITCH = '0.28', SMOOTH = ['2.0', '1.7'], DENSE = '4.0', INSIDE = '0.5', INSET = '0.03';

// ---- laid out by its UVs: its squeeze, [across, skew, down] of the strain, or its normals, and 1 where there is cloth, so a
// smoothed read divides by how much cloth it covers
const flatFragment = (V3, V4, dx, dy, p, r, out) => { const l = (n, v) => (V3 === 'vec3' ? `vec3 ${n} = ${v};` : `let ${n} = ${v};`); return `${l('u', `${dx}(${p})`)} ${l('v', `${dy}(${p})`)} ${l('ru', `${dx}(${r})`)} ${l('rv', `${dy}(${r})`)} ${out} = ${V4}(clamp(0.5 * ${V3}((dot(u, u) - dot(ru, ru)) / max(dot(ru, ru), 1e-12), (dot(u, v) - dot(ru, rv)) / max(length(ru) * length(rv), 1e-12), (dot(v, v) - dot(rv, rv)) / max(dot(rv, rv), 1e-12)), ${V3}(-0.5), ${V3}(0.5)), 1.0);`; };
const FLAT = {
  gl: {
    vertex: `precision highp float; attribute vec3 position; attribute vec3 normal; attribute vec2 uv; attribute vec4 ${REST}; varying vec3 vP; varying vec3 vN; varying vec4 vRest; void main() { vP = position; vN = normal; vRest = ${REST}; gl_Position = vec4(uv * 2.0 - 1.0, 0.5, 1.0); }`,
    fragment: (body) => `precision highp float; varying vec3 vP; varying vec3 vN; varying vec4 vRest; void main() { if (vRest.w < 0.0) discard; ${body} }`,
    squeeze: flatFragment('vec3', 'vec4', 'dFdx', 'dFdy', 'vP', 'vRest.xyz', 'gl_FragColor'), normals: 'gl_FragColor = vec4(normalize(vN), 1.0);',
  },
  wgsl: {
    vertex: `attribute position: vec3f; attribute normal: vec3f; attribute uv: vec2f; attribute ${REST}: vec4f; varying vP: vec3f; varying vN: vec3f; varying vRest: vec4f; @vertex fn main(input: VertexInputs) -> FragmentInputs { vertexOutputs.vP = vertexInputs.position; vertexOutputs.vN = vertexInputs.normal; vertexOutputs.vRest = vertexInputs.${REST}; vertexOutputs.position = vec4f(vertexInputs.uv * 2.0 - 1.0, 0.5, 1.0); }`,
    fragment: (body) => `varying vP: vec3f; varying vN: vec3f; varying vRest: vec4f; @fragment fn main(input: FragmentInputs) -> FragmentOutputs { if (fragmentInputs.vRest.w < 0.0) { discard; } ${body} }`,
    squeeze: flatFragment('vec3f', 'vec4f', 'dpdx', 'dpdy', 'fragmentInputs.vP', 'fragmentInputs.vRest.xyz', 'fragmentOutputs.color'), normals: 'fragmentOutputs.color = vec4f(normalize(fragmentInputs.vN), 1.0);',
  },
};
function flatMap(part, of) {
  const scene = part.getScene(), { RenderTargetTexture, ShaderMaterial, ShaderLanguage, Texture, Constants, Color4 } = B(), wgsl = scene.getEngine().isWebGPU, text = FLAT[wgsl ? 'wgsl' : 'gl'];
  const map = new RenderTargetTexture(`${part.name} ${of}`, SIZE, scene, { generateMipMaps: true, type: Constants.TEXTURETYPE_HALF_FLOAT, samplingMode: Texture.TRILINEAR_SAMPLINGMODE, generateDepthBuffer: false });
  const flat = new ShaderMaterial(map.name, scene, { vertexSource: text.vertex, fragmentSource: text.fragment(text[of]) }, { attributes: ['position', 'normal', 'uv', REST], uniforms: [], shaderLanguage: wgsl ? ShaderLanguage.WGSL : ShaderLanguage.GLSL });
  Object.assign(flat, { backFaceCulling: false, disableDepthWrite: true }); Object.assign(map, { clearColor: new Color4(0, 0, 0, 0), renderList: [part], wrapU: 0, wrapV: 0 });
  map.setMaterialForRendering(part, flat); scene.customRenderTargets.push(map);
  part.onDisposeObservable.add(() => { scene.customRenderTargets = scene.customRenderTargets.filter((t) => t !== map); map.dispose(); flat.dispose(); });
  return map;
}

// ---- its shading, one text for both languages: V2, V3, F types, L a local, IN(x) an input, DX and DY the derivatives
const code = (gl) => {
  const [F, V2, V3, V4, L, DX, DY, IN] = gl ? ['float', 'vec2', 'vec3', 'vec4', (t, n) => `${t} ${n}`, 'dFdx', 'dFdy', (n) => n] : ['f32', 'vec2f', 'vec3f', 'vec4f', (t, n) => `var ${n}: ${t}`, 'dpdx', 'dpdy', (n) => `fragmentInputs.${n}`];
  const fn = (t, name, args, body) => (gl ? `${t} ${name}(${args.map(([a, n]) => `${a} ${n}`).join(', ')}) { ${body} }` : `fn ${name}(${args.map(([a, n]) => `${n}: ${a}`).join(', ')}) -> ${t} { ${body} }`);
  const defs = [
    gl ? 'varying vec2 vKnitUV;\nvarying float vKnitInland;\nuniform float knitStitch;\nuniform vec2 knitDepth;\nuniform sampler2D knitMap;\nuniform sampler2D knitNormals;' : 'varying vKnitUV: vec2f;\nvarying vKnitInland: f32;\nuniform knitStitch: f32;\nuniform knitDepth: vec2f;\nvar knitMapSampler: sampler;\nvar knitMap: texture_2d<f32>;\nvar knitNormalsSampler: sampler;\nvar knitNormals: texture_2d<f32>;',
    fn(F, 'knitHash', [[V2, 'p']], 'return fract(sin(dot(p, ' + V2 + '(127.1, 311.7))) * 43758.5453);'),
    fn(F, 'knitNoise', [[V2, 'p']], `${L(V2, 'i')} = floor(p); ${L(V2, 'f')} = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(knitHash(i), knitHash(i + ${V2}(1.0, 0.0)), f.x), mix(knitHash(i + ${V2}(0.0, 1.0)), knitHash(i + ${V2}(1.0, 1.0)), f.x), f.y);`),
    // (a stitch: two legs of yarn leaning into a V, row on row)
    fn(F, 'knitStitches', [[V2, 'p']], `${L(F, 'x')} = abs(fract(p.x) - 0.5) * 2.0; ${L(F, 'y')} = fract(p.y * 1.35 + x * 0.75); ${L(F, 'leg')} = sin(3.14159 * y); return leg * sqrt(max(0.0, 1.0 - (2.0 * x - 1.0) * (2.0 * x - 1.0)));`),
  ].join('\n');
  const read = (map, mip) => (gl ? `textureLod(${map}, vKnitUV, ${mip})` : `textureSampleLevel(${map}, ${map}Sampler, fragmentInputs.vKnitUV, ${mip})`);
  const crease = (k) => {
    const a = (Math.PI * k) / WAYS, [c, s] = [Math.cos(a), Math.sin(a)], n = (v) => v.toFixed(5), dir = `${V2}(${n(c)}, ${n(s)})`;
    return `kg += ${dir} * (smoothstep(${SQUEEZE[0]}, ${SQUEEZE[1]}, -(ke.x * ${n(c * c)} + 2.0 * ke.y * ${n(c * s)} + ke.z * ${n(s * s)})) * ${DEEP} * (0.2 + knitNoise(km * 14.0 + ${k}.7)) * cos(dot(kq, ${dir}) * ${n(2 * Math.PI)} / ${CREASE} + 9.0 * knitNoise(km * 7.0 + ${k}.3)));`;
  };
  // (where its UVs are pinched to a line, as at a band's fold, there is nothing to lay a pattern by)
  const main = `${L(F, 'knitFaces')} = 1.0; ${L(F, 'knitLight')} = mix(${INSIDE}, 1.0, smoothstep(-0.6, -0.2, dot(normalW, viewDirectionW))); { ${L(V3, 'kx')} = ${DX}(${IN('vPositionW')}.xyz); ${L(V3, 'ky')} = ${DY}(${IN('vPositionW')}.xyz); ${L(V2, 'ux')} = ${DX}(${IN('vKnitUV')}); ${L(V2, 'uy')} = ${DY}(${IN('vKnitUV')}); ${L(F, 'kd')} = ux.x * uy.y - uy.x * ux.y;
    ${L(V2, 'km')} = ${IN('vKnitUV')} * ${SPAN}; ${L(F, 'kw')} = max(length(${DX}(km)), length(${DY}(km))); ${L(V4, 'kt')} = ${read('knitMap', SMOOTH[0])}; ${L(V4, 'kn4')} = ${read('knitNormals', SMOOTH[1])};
    ${L(V3, 'kgn')} = normalize(${IN('vNormalW')}); ${L(V3, 'ksn')} = normalize(kn4.xyz + kgn * 1e-4); if (abs(kd) < ${DENSE} * length(cross(kx, ky))) { normalW = normalize(normalW + (ksn - kgn) * smoothstep(0.2, 0.6, dot(ksn, kgn)) * max(0.0, ${IN('vKnitInland')})); }
    ${L(V3, 'kn')} = normalize(cross(kx, ky)); kn *= sign(dot(kn, viewDirectionW)); knitFaces = mix(1.0, dot(kn, normalW), smoothstep(0.1, 0.3, dot(kn, viewDirectionW)));
    if (abs(kd) > 0.05 * length(cross(kx, ky)) && abs(kd) > 1e-14) {
      ${L(V3, 'tu')} = normalize((kx * uy.y - ky * ux.y) * sign(kd)); ${L(V3, 'tv')} = normalize((ky * ux.x - kx * uy.x) * sign(kd)); ${L(V3, 'ke')} = kt.xyz / max(kt.w, 0.05); ${L(V2, 'kg')} = ${V2}(0.0, 0.0);
      ${L(V2, 'kq')} = km + 0.012 * ${V2}(knitNoise(km * 24.0), knitNoise(km * 24.0 + 17.0));
      ${Array.from({ length: WAYS }, (_, k) => crease(k)).join('\n      ')}
      kg *= 1.0 - smoothstep(0.25, 0.6, kw / ${CREASE});
      ${L(F, 'ks')} = ${gl ? '' : 'uniforms.'}knitStitch;
      if (ks > 0.0 && kw < 0.6 * ks) { ${L(V2, 'kp')} = km / ks; ${L(F, 'kh')} = knitStitches(kp); kg += ${V2}(knitStitches(kp + ${V2}(0.06, 0.0)) - kh, knitStitches(kp + ${V2}(0.0, 0.06)) - kh) * (${STITCH} / 0.3 * (1.0 - smoothstep(0.15, 0.6, kw / ks))); }
      normalW = normalize(normalW - tu * kg.x - tv * kg.y);
    } }`;
  const back = `${gl ? 'gl_FragDepth' : 'fragmentOutputs.fragDepth'} = ${IN(gl ? 'gl_FragCoord' : 'position')}.z + (1.0 - smoothstep(-0.3, 0.0, knitFaces)) * (${gl ? '' : 'uniforms.'}knitDepth.x * (1.0 / (1.0 / ${IN(gl ? 'gl_FragCoord' : 'position')}.w + ${INSET}) - ${IN(gl ? 'gl_FragCoord' : 'position')}.w) + ${gl ? '' : 'uniforms.'}knitDepth.y * ${INSET});`;
  const lit = (colour) => `${colour} = ${V4}(${colour}.rgb * knitLight, ${colour}.a);`;
  return { CUSTOM_FRAGMENT_DEFINITIONS: defs, CUSTOM_FRAGMENT_BEFORE_LIGHTS: main, CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `#ifdef PBR\n${lit('finalColor')}\n#else\n${lit('color')}\n#endif`, CUSTOM_FRAGMENT_MAIN_END: back };
};
const VERTEX = { gl: { CUSTOM_VERTEX_DEFINITIONS: `attribute vec4 ${REST};\nvarying vec2 vKnitUV;\nvarying float vKnitInland;`, CUSTOM_VERTEX_MAIN_END: `vKnitUV = uv; vKnitInland = ${REST}.w;` },
  wgsl: { CUSTOM_VERTEX_DEFINITIONS: `attribute ${REST}: vec4f;\nvarying vKnitUV: vec2f;\nvarying vKnitInland: f32;`, CUSTOM_VERTEX_MAIN_END: `vertexOutputs.vKnitUV = vertexInputs.uv; vertexOutputs.vKnitInland = vertexInputs.${REST}.w;` } };

let Knit = null;
const pluginClass = () => class KnitPlugin extends B().MaterialPluginBase {
  constructor(material, stitch, squeeze, normals) { super(material, KNIT, 190, { KNIT: true }); Object.assign(this, { stitch, squeeze, normals, registerForExtraEvents: true }); this._enable(true); }
  getClassName() { return 'KnitPlugin'; }
  isCompatible() { return true; }
  getAttributes(attributes) { attributes.push(REST); }
  getSamplers(samplers) { samplers.push('knitMap', 'knitNormals'); }
  getUniforms() { return { externalUniforms: ['knitStitch', 'knitDepth'] }; }
  // (knitDepth: how a depth moves with 1 / the distance ahead, and with that distance where the view has no perspective)
  hardBindForSubMesh(ubo, scene, engine, { effect }) {
    const m = scene.getProjectionMatrix().m, half = engine.isNDCHalfZRange ? 1 : 0.5;
    effect.setFloat('knitStitch', this.stitch); effect.setFloat2('knitDepth', m[11] ? half * m[14] : 0, m[11] ? 0 : half * Math.abs(m[10])); effect.setTexture('knitMap', this.squeeze); effect.setTexture('knitNormals', this.normals);
  }
  getCustomCode(type, language) { const gl = language !== B().ShaderLanguage.WGSL; return type === 'vertex' ? VERTEX[gl ? 'gl' : 'wgsl'] : type === 'fragment' ? code(gl) : null; }
};
// how far in from the edge of its piece of the UVs each vertex lies, 0 at it to 1 RINGS edges in: nearer, a smoothed read
// takes in the piece beside it; -1 where it does not face out, as a thick cloth's inner side, which has the same UVs
const RINGS = 2;
function inland(vertices, indices, faces) {
  const outer = (i) => !faces || faces[i] === 1, edges = new Map(), out = Float32Array.from({ length: vertices }, (_, i) => (outer(i) ? 1 : -1)), sides = [[0, 1], [1, 2], [2, 0]], each = (f) => { for (let t = 0; t < indices.length; t += 3) if ([0, 1, 2].every((k) => outer(indices[t + k]))) for (const [a, b] of sides) f(indices[t + a], indices[t + b]); }, key = (a, b) => Math.min(a, b) * vertices + Math.max(a, b);
  each((a, b) => edges.set(key(a, b), (edges.get(key(a, b)) ?? 0) + 1)); each((a, b) => { if (edges.get(key(a, b)) === 1) out[a] = out[b] = 0; });
  for (let ring = 1; ring < RINGS; ring++) each((a, b) => { out[a] = Math.min(out[a], out[b] + 1 / RINGS); out[b] = Math.min(out[b], out[a] + 1 / RINGS); });
  return out;
}
// a part drawn as a knit of `stitch` m stitches, given where its vertices lie at rest, its UVs and its triangles
export function knitted(part, stitch, { rest, uvs, indices, faces }) {
  if (!stitch || !rest || !uvs) return part;
  const within = inland(rest.length / 3, indices, faces); part.setVerticesData(REST, Float32Array.from({ length: 4 * within.length }, (_, k) => (k % 4 < 3 ? rest[3 * (k >> 2) + (k % 4)] : within[k >> 2])), false, 4);
  // (yarn is matte)
  if ('metallic' in part.material) Object.assign(part.material, { metallic: 0, roughness: 1, metallicTexture: null });
  Knit ??= pluginClass(); new Knit(part.material, stitch, flatMap(part, 'squeeze'), flatMap(part, 'normals'));
  return part;
}
