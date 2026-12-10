// Onion Skins, on each 3D Viewport instance (viewport/instances.js): ghosts of the followed Character's motion a few frames before
// and after the frame shown, fading with their distance in time. Drawn as lines, as Babylon's sphere and spurs, or as
// the Character is: its mesh, each ghost a thin instance posed from a texture of the ghosts' bone matrices (Babylon's
// baked vertex animation), so all ghosts of a mesh draw in one call on WebGL and WebGPU. Buffers grow with the count
// and are reused. Ghosts sit on steps of their spacing along the branch by default, so a scrub within a step keeps them
// all; each ghost's pose is kept by its frame and only the ghosts not shown before are posed. Several tracks can show
// at once (setTracks), each a chain around a moment of its own, told apart by its tone. The Sprite Sheet
// (sprite-sheet.js) lays the same ghosts out in cells, each placed by one matrix blended from the world.
import { ghostFrames } from '@/timeline/tree.js';
import { field, CONTACTS } from '@/timeline/frame.js';
import { ghostPose, previewPose } from '@/engines/babylon/index.js';
import { SHOWN, eachView } from '../viewport/instances.js';
import { overlays, shown, ONION_SHADING } from './overlays.js';
import { ghostShade, multiplied, toned } from './ghost-shade.js';
import { sheetShows, sheetView, handedOver, startSpriteSheet, stepSheet } from './sprite-sheet.js';
import { cellOf, offsetsFrom, placement, sheetTurn, transform } from './sheet.js';

const B = () => window.BABYLON;
// (the nearest ghost's opacity in each look, the wireframe's many edges faint)
const OPACITY = { mesh: 0.55, flat: 0.7, blueprint: 0.8, solid: 0.7, bone: 0.9, wireframe: 0.05, outline: 0.95 };
const SPHERE = 0.05, SPUR = 0.18, DISC = { radius: 0.07, lift: 0.01, least: 0.05 };

// The tracks an instance's ghosts show (view.tracks): [{ id, label, tone, history?, at? }], each a chain (history(): a
// view as shownHistory gives, by default the instance's) around a moment (at(view): s, by default the frame shown), told apart by its tone
// (a hue turn in degrees, or a colour: '#rrggbb' or a theme token '--name'). A track with a span (span(): { from, to },
// s) shows its ghosts spread over that span instead, paused or not (a playtest report's range). A ghost's pose is kept
// by its track's id and its frame, so a track showing another tree takes a new id.
// (Play's: the Timeline's compared branches, a playtest report's range)
const play = () => eachView().find((v) => v.play);
export const setTracks = (list = [SHOWN]) => { const v = play(); if (v) v.tracks = list.length ? list : [SHOWN]; };
export const onionTracks = () => play()?.tracks ?? [SHOWN];
// (while the clock plays the ghosts snap to their steps, so they hold still between them)
export const snapped = (view) => overlays.onionSnap || view.playing();
const trackTime = (view, track, h) => track.at?.(h) ?? h.time(view.shownAt(h));
// each track's chain with the time its ghosts are around: [[track, h, t]]
const tracksOf = (view) => view.tracks.map((track) => [track, track.history?.() ?? view.history()]).filter(([, h]) => h?.count).map(([track, h]) => [track, h, trackTime(view, track, h)]);
// the tracks shown, each with its chain and the frame its ghosts are around: [{ track, h, s }]
export const trackViews = (view) => tracksOf(view).map(([track, h, t]) => ({ track, h, s: h.frameAt(t) }));

// The frames the ghosts show around time t of a chain (across its fork points): [{ key (its frame), pose (packed as the
// Timeline packs it), side (-1 before, 1 after), d (its distance in steps, 0 nearest to 1 farthest) }]
// (snapped to steps, each ghost shaded by how far in time it is and faded over the half step where it comes or goes, so
// none changes at once as the steps pass)
function framesAround(view, h, t) {
  const counts = { [-1]: overlays.onionBefore, 1: overlays.onionAfter }, snap = snapped(view), clamp = (x) => Math.max(0, Math.min(1, x));
  return ghostFrames(h, t, { before: counts[-1], after: counts[1], every: overlays.onionEvery, snap }).map(({ key, s, side, rank }) => {
    const n = counts[side], far = snap ? Math.abs(h.time(s) - t) / overlays.onionEvery : rank;
    return { key, pose: h.pose(s), side, d: n > 1 ? clamp((far - (snap ? 0.5 : 1)) / (n - 1)) : 0, edge: snap ? clamp(2 * Math.min(far, n - far)) : 1 };
  });
}

// The frames spread evenly over a span of a chain, as many as the ghosts before and after together, the older the
// fainter, all in the past colour
function framesOver(h, { from, to }) {
  const n = Math.max(2, overlays.onionBefore + overlays.onionAfter), seen = new Set();
  const frames = Array.from({ length: n }, (_, k) => h.frameAt(from + ((to - from) * k) / (n - 1))).filter((s) => !seen.has(s) && seen.add(s));
  return frames.map((s, k) => ({ key: `${h.owner(s).id}:${s}`, pose: h.pose(s), side: -1, d: frames.length > 1 ? 1 - k / (frames.length - 1) : 0 }));
}

// The frames a sprite sheet's band shows around time t: the frame at t (offset 0, side 0) and as many either side as
// the grid holds, each with its offset from it
function sheetFrames(view, h, t, { before, after }) {
  const at = h.frameAt(t), near = ghostFrames(h, t, { before: before + 1, after, every: overlays.onionEvery, snap: snapped(view) }).filter((f) => f.s !== at);
  const offsets = offsetsFrom(near, at), spread = (n) => Math.max(1, n - 1);
  return [{ key: `${h.owner(at).id}:${at}`, s: at }, ...near].map((f) => ({ ...f, offset: offsets.get(f) ?? 0 })).filter((f) => f.offset >= -before && f.offset <= after)
    .map(({ key, s, offset }) => ({ key, pose: h.pose(s), side: Math.sign(offset), d: (Math.abs(offset) - 1) / spread(offset < 0 ? before : after), offset, time: h.time(s) }));
}

const css = (token) => getComputedStyle(document.documentElement).getPropertyValue(token).trim().slice(0, 7);
const rgb = (hex) => B().Color3.FromHexString(hex).asArray();
export const palette = () => ({ past: rgb(css('--onion-before')), future: rgb(css('--onion-after')), neutral: rgb(css('--onion-neutral')) });
export const toneOf = (tone) => (typeof tone === 'string' ? rgb(tone.startsWith('--') ? css(tone) : tone) : tone);
export const shading = () => Object.fromEntries(Object.entries(ONION_SHADING).map(([key, name]) => [name, overlays[key]]));

// The ghosts' materials share a plugin: the blend (multiply drawn white where the ghost is clear, so it darkens only as
// much as it shows) and the outline's parts: its hull (the posed mesh pushed out along its normals by `hull` m in the
// world), its mask (each ghost's coverage in a channel of its own, ghost i in channel i % 4) and the hull kept to
// outside its own ghost's coverage (`self`, the mask texture), so no ghost hides another's outline; and the mesh
// recoloured in its ghost's colour, shaded as lit (each ghost's colour and id an instance attribute, onionGhost); and
// the blueprint: a grid of cubes fixed to the bind pose (the vertex's place before skinning, so it deforms with the
// pose), its lines `blueprint` [cell, half the line's width, m a bind unit holds] in the ghost's colour on the fill
let Ghost = null;
const GLSL = {
  vertexDefinitions: 'attribute vec4 onionGhost;\nvarying vec4 vOnionGhost;',
  vertexEnd: 'vOnionGhost = onionGhost;',
  hull: 'worldPos.xyz += normalize(mat3(finalWorld) * normalUpdated) * onionHull;',
  fragmentDefinitions: 'varying vec4 vOnionGhost;\n#ifdef ONION_SELF\nuniform sampler2D onionMask;\n#endif',
  bit: 'vec4 onionBit = vec4(equal(vec4(mod(floor(vOnionGhost.a + 0.5), 4.0)), vec4(0.0, 1.0, 2.0, 3.0)));',
  self: 'if (dot(texelFetch(onionMask, ivec2(gl_FragCoord.xy), 0), onionBit) > 0.5) discard;',
  mask: (c) => `${c} = onionBit;`,
  recolour: (c) => `${c} = vec4(vOnionGhost.rgb * (0.3 + dot(${c}.rgb, vec3(0.2126, 0.7152, 0.0722))), ${c}.a);`,
  multiply: (c) => `${c} = vec4(mix(vec3(1.0), ${c}.rgb, ${c}.a), 1.0);`,
  bindDefinitions: 'varying vec3 vOnionBind;',
  bindEnd: 'vOnionBind = position;',
  blueprintDefinitions: 'uniform vec4 onionBlueprint;\nuniform vec3 onionFill;',
  blueprint: `vec3 onionCells = vOnionBind * onionBlueprint.z / onionBlueprint.x, onionAway = abs(onionCells - floor(onionCells + 0.5)) * onionBlueprint.x, onionSoft = fwidth(onionCells) * onionBlueprint.x;
vec3 onionLines = 1.0 - smoothstep(vec3(onionBlueprint.y) - onionSoft, vec3(onionBlueprint.y) + onionSoft, onionAway);
baseColor.rgb = mix(onionFill, vOnionGhost.rgb, max(onionLines.x, max(onionLines.y, onionLines.z)));`,
};
const WGSL = {
  vertexDefinitions: 'attribute onionGhost: vec4f;\nvarying vOnionGhost: vec4f;',
  vertexEnd: 'vertexOutputs.vOnionGhost = vertexInputs.onionGhost;',
  hull: 'worldPos = vec4f(worldPos.xyz + normalize((finalWorld * vec4f(normalUpdated, 0.0)).xyz) * uniforms.onionHull, worldPos.w);',
  fragmentDefinitions: 'varying vOnionGhost: vec4f;\n#ifdef ONION_SELF\nvar onionMaskSampler: sampler;\nvar onionMask: texture_2d<f32>;\n#endif',
  bit: 'let onionBit = select(vec4f(0.0), vec4f(1.0), vec4f(floor(fragmentInputs.vOnionGhost.a + 0.5) % 4.0) == vec4f(0.0, 1.0, 2.0, 3.0));',
  self: 'if (dot(textureLoad(onionMask, vec2i(fragmentInputs.position.xy), 0), onionBit) > 0.5) { discard; }',
  mask: (c) => `${c} = onionBit;`,
  recolour: (c) => `${c} = vec4f(fragmentInputs.vOnionGhost.rgb * (0.3 + dot(${c}.rgb, vec3f(0.2126, 0.7152, 0.0722))), ${c}.a);`,
  multiply: (c) => `${c} = vec4f(mix(vec3f(1.0), ${c}.rgb, ${c}.a), 1.0);`,
  bindDefinitions: 'varying vOnionBind: vec3f;',
  bindEnd: 'vertexOutputs.vOnionBind = vertexInputs.position;',
  blueprint: `let onionCells = fragmentInputs.vOnionBind * uniforms.onionBlueprint.z / uniforms.onionBlueprint.x;
let onionAway = abs(onionCells - floor(onionCells + 0.5)) * uniforms.onionBlueprint.x;
let onionSoft = fwidth(onionCells) * uniforms.onionBlueprint.x;
let onionLines = 1.0 - smoothstep(vec3f(uniforms.onionBlueprint.y) - onionSoft, vec3f(uniforms.onionBlueprint.y) + onionSoft, onionAway);
baseColor = vec4f(mix(uniforms.onionFill, fragmentInputs.vOnionGhost.rgb, max(onionLines.x, max(onionLines.y, onionLines.z))), baseColor.a);`,
};
const when = (define, code) => `#ifdef ${define}\n${code}\n#endif`;
const ghostPlugin = () => (Ghost ??= class extends B().MaterialPluginBase {
  constructor(material, options) {
    super(material, 'OnionGhost', 200, { ONION_HULL: false, ONION_ID: false, ONION_MASK: false, ONION_SELF: false, ONION_RECOLOUR: false, ONION_MULTIPLY: false, ONION_BLUEPRINT: false });
    this._enable(true); Object.assign(this, { hull: 0, mask: false, self: null, recolour: false, multiply: false, blueprint: null, fill: [1, 1, 1] }, options);
  }
  prepareDefinesBeforeAttributes(defines) {
    Object.assign(defines, { ONION_HULL: this.hull > 0, ONION_ID: this.ided(), ONION_MASK: this.mask, ONION_SELF: !!this.self, ONION_RECOLOUR: this.recolour, ONION_MULTIPLY: this.multiply, ONION_BLUEPRINT: !!this.blueprint });
    if (this.hull > 0) defines._needNormals = true;
  }
  isCompatible() { return true; }
  getClassName() { return 'OnionGhostPlugin'; }
  ided() { return this.mask || this.recolour || !!this.self || !!this.blueprint; }
  getAttributes(attributes) { if (this.ided()) attributes.push('onionGhost'); }
  getSamplers(samplers) { samplers.push('onionMask'); }
  getUniforms() {
    return { ubo: [{ name: 'onionHull', size: 1, type: 'float' }, { name: 'onionBlueprint', size: 4, type: 'vec4' }, { name: 'onionFill', size: 3, type: 'vec3' }], vertex: 'uniform float onionHull;', fragment: GLSL.blueprintDefinitions };
  }
  bindForSubMesh(ubo) {
    ubo.updateFloat('onionHull', this.hull); if (this.self) ubo.setTexture('onionMask', this.self);
    if (this.blueprint) { ubo.updateFloat4('onionBlueprint', ...this.blueprint, 0); ubo.updateFloat3('onionFill', ...this.fill); }
  }
  getCustomCode(type, language) {
    const L = language === B().ShaderLanguage.WGSL ? WGSL : GLSL, c = this._material.getClassName().startsWith('PBR') ? 'finalColor' : 'color';
    return type === 'vertex'
      ? { CUSTOM_VERTEX_DEFINITIONS: [when('ONION_ID', L.vertexDefinitions), when('ONION_BLUEPRINT', L.bindDefinitions)].join('\n'), CUSTOM_VERTEX_MAIN_END: [when('ONION_ID', L.vertexEnd), when('ONION_BLUEPRINT', L.bindEnd)].join('\n'),
        CUSTOM_VERTEX_UPDATE_WORLDPOS: when('ONION_HULL', L.hull) }
      : { CUSTOM_FRAGMENT_DEFINITIONS: [when('ONION_ID', L.fragmentDefinitions), when('ONION_BLUEPRINT', L.bindDefinitions)].join('\n'), CUSTOM_FRAGMENT_MAIN_BEGIN: when('ONION_ID', `${L.bit}\n${when('ONION_SELF', L.self)}`),
        CUSTOM_FRAGMENT_UPDATE_DIFFUSE: when('ONION_BLUEPRINT', L.blueprint),
        CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: [when('ONION_MASK', L.mask(c)), when('ONION_RECOLOUR', L.recolour(c)), when('ONION_MULTIPLY', L.multiply(c))].join('\n') };
  }
});

// every ghost material, blended as the Blend setting asks (lines have no plugin: their colours are multiplied ahead)
const blended = new Set(), ALPHA = { normal: 'ALPHA_COMBINE', add: 'ALPHA_ADD', multiply: 'ALPHA_MULTIPLY' };
function ghostly(material, options) {
  if (material.getClassName() !== 'ShaderMaterial') new (ghostPlugin())(material, options);
  blended.add(material);
  return material;
}
function blend(material, mode) {
  material.alphaMode = B().Constants[ALPHA[mode]];
  const p = material.pluginManager?.getPlugin('OnionGhost'), multiply = mode === 'multiply';
  if (p && p.multiply !== multiply) { p.multiply = multiply; p.markAllDefinesAsDirty(); }
}
const forget = (material) => { blended.delete(material); flats.delete(material); blueprints.delete(material); material.dispose(); };
const ghostMaterial = (s, name, options) => ghostly(Object.assign(new (B().StandardMaterial)(name, s), { specularColor: B().Color3.Black(), transparencyMode: B().Material.MATERIAL_ALPHABLEND }), options);

// a buffer of `size` floats per item kept for `room` items, grown (doubled) only when more are asked
function grown(buffer, size, n) {
  return buffer && buffer.length >= size * n ? buffer : new Float32Array(size * Math.max(n, 2 * (buffer?.length ?? 0) / size, 8));
}
// a mesh's thin instances set from buffers by name ({ matrix: [16, Float32Array], color: [4, ...] }), n of them shown
// (none: the mesh disabled, as a mesh with no thin instances draws itself; set: the buffers each mesh was given)
const set = new WeakMap();
// (the rendering group the ghosts draw in, over the sprite sheet's white while it shows, unfogged there)
const layer = { group: 0, fog: true };
const layered = (mesh) => Object.assign(mesh, { renderingGroupId: layer.group, applyFog: layer.fog });
function setInstances(mesh, buffers, n) {
  layered(mesh).setEnabled(n > 0);
  if (!n) return;
  const given = set.get(mesh) ?? set.set(mesh, {}).get(mesh);
  for (const [kind, [size, data]] of Object.entries(buffers)) {
    if (given[kind] !== data) { mesh.thinInstanceSetBuffer(kind, data, size, false); given[kind] = data; }
  }
  // (counted first: an update uploads as many instances as are counted)
  mesh.thinInstanceCount = n;
  for (const kind of Object.keys(buffers)) mesh.thinInstanceBufferUpdated(kind);
}

// a ghost's colour and opacity in a look, as its blend draws them
const multiplying = () => overlays.onionBlend === 'multiply';
const rgba = ({ r, g, b }, alpha) => (multiplying() ? [...multiplied([r, g, b], alpha), 1] : [r, g, b, alpha]);

// the bones as lines: one line system, its vertices rewritten in place
function linesDrawer(s) {
  let mesh = null, positions = null, tints = null;
  return (ghosts, parents) => {
    const bones = parents.flatMap((p, j) => (p < 0 ? [] : [[p, j]])), n = ghosts.length * bones.length;
    if (!mesh && !n) return;
    if (!mesh || positions.length < 6 * n) {
      if (mesh) { blended.delete(mesh.material); mesh.dispose(); }
      positions = grown(null, 6, n); tints = new Float32Array(positions.length / 3 * 4);
      const room = positions.length / 6, zero = B().Vector3.Zero();
      mesh = B().MeshBuilder.CreateLineSystem('onion skin bones', { lines: Array.from({ length: room }, () => [zero, zero]), colors: Array.from({ length: room }, () => [new (B().Color4)(), new (B().Color4)()]), updatable: true, useVertexAlpha: true }, s);
      Object.assign(mesh, { isPickable: false, layerMask: 1, alwaysSelectAsActiveMesh: true });
      ghostly(mesh.material); blend(mesh.material, overlays.onionBlend);
    }
    positions.fill(0); tints.fill(0);
    let v = 0;
    for (const g of ghosts) {
      const tint = rgba(g.colour, OPACITY.bone * g.alpha);
      for (const [p, j] of bones) for (const k of [p, j]) { positions.set(g.joints.subarray(3 * k, 3 * k + 3), 3 * v); tints.set(tint, 4 * v++); }
    }
    mesh.updateVerticesData(B().VertexBuffer.PositionKind, positions);
    mesh.updateVerticesData(B().VertexBuffer.ColorKind, tints);
    layered(mesh).setEnabled(n > 0);
  };
}

// Babylon's sphere and spurs: a sphere at each joint and a spur from it to each child, two thin-instanced meshes
function spheresDrawer(s) {
  const material = ghostMaterial(s, 'onion skin spheres');
  const sphere = B().MeshBuilder.CreateSphere('onion skin joints', { diameter: 1, segments: 8 }, s), spur = B().MeshBuilder.CreateCylinder('onion skin spurs', { height: 1, diameterTop: 0, diameterBottom: 1, tessellation: 4 }, s);
  spur.bakeTransformIntoVertices(B().Matrix.Translation(0, 0.5, 0));
  for (const m of [sphere, spur]) { Object.assign(m, { material, isPickable: false, layerMask: 1, alwaysSelectAsActiveMesh: true }); m.setEnabled(false); }
  const up = B().Vector3.Up(), at = new (B().Vector3)(), to = new (B().Vector3)(), size = new (B().Vector3)(), turn = new (B().Quaternion)(), matrix = new (B().Matrix)();
  let joints = { matrix: null, color: null }, spurs = { matrix: null, color: null };
  const put = (buffers, i, colour, alpha) => { matrix.copyToArray(buffers.matrix, 16 * i); buffers.color.set([colour.r, colour.g, colour.b, alpha], 4 * i); };
  return (ghosts, parents) => {
    const J = parents.length, bones = parents.filter((p) => p >= 0).length;
    joints = { matrix: grown(joints.matrix, 16, ghosts.length * J), color: grown(joints.color, 4, ghosts.length * J) };
    spurs = { matrix: grown(spurs.matrix, 16, ghosts.length * bones), color: grown(spurs.color, 4, ghosts.length * bones) };
    let a = 0, b = 0;
    for (const g of ghosts) {
      const alpha = OPACITY.solid * g.alpha;
      for (let j = 0; j < J; j++) {
        at.fromArray(g.joints, 3 * j); size.setAll(SPHERE);
        B().Matrix.ComposeToRef(size, B().Quaternion.Identity(), at, matrix); put(joints, a++, g.colour, alpha);
        const p = parents[j]; if (p < 0) continue;
        at.fromArray(g.joints, 3 * p); to.fromArray(g.joints, 3 * j).subtractInPlace(at);
        const length = to.length(); if (length < 1e-6) { size.setAll(0); B().Matrix.ComposeToRef(size, B().Quaternion.Identity(), at, matrix); put(spurs, b++, g.colour, 0); continue; }
        B().Quaternion.FromUnitVectorsToRef(up, to.scaleInPlace(1 / length), turn); size.set(length * SPUR, length, length * SPUR);
        B().Matrix.ComposeToRef(size, turn, at, matrix); put(spurs, b++, g.colour, alpha);
      }
    }
    setInstances(sphere, { matrix: [16, joints.matrix], color: [4, joints.color] }, a);
    setInstances(spur, { matrix: [16, spurs.matrix], color: [4, spurs.color] }, b);
  };
}

// an unlit material in the instances' colours
const flat = (s, name, more = {}, options) => Object.assign(ghostMaterial(s, name, options), { disableLighting: true, diffuseColor: B().Color3.Black(), emissiveColor: B().Color3.White(), ...more });
// the Flat Colour look: unlit, exactly the instances' colours; lit, those colours with the scene's diffuse shading
const flats = new Set(), blueprints = new Set();
const lightFlat = (material, lit) => Object.assign(material, { disableLighting: !lit, diffuseColor: lit ? B().Color3.White() : B().Color3.Black(), emissiveColor: lit ? B().Color3.Black() : B().Color3.White() });

// the Blueprint's grid as the settings ask, in the bind pose's units (bindScale: m a unit holds)
function drawBlueprint(material) {
  const p = material.pluginManager.getPlugin('OnionGhost');
  Object.assign(p, { blueprint: [overlays.onionBlueprintCell, overlays.onionBlueprintLine / 2, material.bindScale ?? 1], fill: rgb(css('--blueprint-fill')) });
}
// m a unit of a model's bind pose holds: its standing height in the world (a frame's joints, head to ankles, and a
// little for the skull and soles) over the bind pose's tallest extent, on its largest mesh (the body)
function bindScale(meshes, joints) {
  const ys = joints.filter((_, k) => k % 3 === 1), body = meshes.reduce((a, b) => (b.getTotalVertices() > a.getTotalVertices() ? b : a));
  const { minimum, maximum } = B().extractMinAndMax(body.getVerticesData('position'), 0, body.getTotalVertices());
  return (1.12 * (Math.max(...ys) - Math.min(...ys))) / Math.max(...maximum.subtract(minimum).asArray());
}

// How the Character's meshes are drawn as ghosts: layers of copies, each its own material, drawn in order
// (mesh: its own materials see-through; flat: one flat colour; blueprint: a grid fixed to the body; wireframe: its edges; outline: the hull around each ghost outside its own
// coverage, so a nearer ghost never hides a farther one's outline)
// (the outline's width, m; the order the layers draw in after the scene; each look's opacity and how far its colour
// takes the ghost's)
const OUTLINE = 0.012, ORDER = 1000;
const MESH_LOOKS = {
  mesh: () => [(m) => m.material && ghostly(Object.assign(m.material.clone(`onion skin ${m.material.name}`), { transparencyMode: B().Material.MATERIAL_ALPHABLEND, needDepthPrePass: true }), { recolour: true })],
  flat: (s) => { const one = flat(s, 'onion skin flat', { needDepthPrePass: true }); flats.add(one); return [() => one]; },
  blueprint: (s) => { const one = flat(s, 'onion skin blueprint', { needDepthPrePass: true }, { blueprint: [1, 0, 1] }); flats.add(one); blueprints.add(one); return [() => one]; },
  wireframe: (s) => { const wire = flat(s, 'onion skin wireframe', { wireframe: true }); return [() => wire]; },
  outline: (s) => { const hull = flat(s, 'onion skin outline', { cullBackFaces: false, disableDepthWrite: true }, { hull: OUTLINE }); return [() => hull]; },
};

// The outline ghosts' coverage, drawn before the scene into a texture of a channel per ghost that their hull reads
function outlineMask(s, meshes, hull) {
  const engine = s.getEngine(), size = () => ({ width: engine.getRenderWidth(), height: engine.getRenderHeight() });
  const texture = new (B().RenderTargetTexture)('onion skin outline mask', size(), s, { generateMipMaps: false, generateDepthBuffer: false, samplingMode: B().Texture.NEAREST_SAMPLINGMODE });
  const resized = engine.onResizeObservable.add(() => texture.resize(size()));
  const material = Object.assign(new (B().StandardMaterial)('onion skin outline mask', s), { disableLighting: true, disableDepthWrite: true, transparencyMode: B().Material.MATERIAL_ALPHABLEND, alphaMode: B().Constants.ALPHA_ONEONE_ONEONE });
  new (ghostPlugin())(material, { mask: true });
  Object.assign(texture, { renderList: meshes, clearColor: new (B().Color4)(0, 0, 0, 0), renderParticles: false, renderSprites: false });
  texture.setMaterialForRendering(meshes, material);
  const self = hull.pluginManager.getPlugin('OnionGhost'); self.self = texture; self.markAllDefinesAsDirty();
  const targets = s.customRenderTargets, show = (on) => { const at = targets.indexOf(texture); if (on && at < 0) targets.push(texture); else if (!on && at >= 0) targets.splice(at, 1); };
  return { show, dispose: () => { show(false); engine.onResizeObservable.remove(resized); texture.dispose(); material.dispose(); } };
}

// The Character's own meshes as ghosts: a copy of each skinned mesh per layer, sharing its geometry, one thin instance
// a ghost, each posed by its row of a texture of bone matrices (made again only for a new model; a ghost's row kept
// while the ghost is)
function meshDrawer(s, look) {
  let bound = null, ghosts = [], materials = [], manager = null, texture = null, mask = null, bake = null, matrices = [], settings = null, tints = null, ids = null, rows = new WeakMap();
  function dispose() {
    ghosts.forEach((g) => g.dispose()); materials.forEach(forget); texture?.dispose(); manager?.dispose(); mask?.dispose();
    ghosts = []; materials = []; matrices = []; texture = manager = mask = bake = settings = tints = ids = null; bound = null; rows = new WeakMap();
  }
  function make(next, joints) {
    dispose(); bound = next;
    const skinned = next.model.meshes.filter((m) => m.skeleton && m.getTotalVertices?.() > 0), layers = MESH_LOOKS[look](s);
    manager = new (B().BakedVertexAnimationManager)(s);
    ghosts = layers.flatMap((materialOf, layer) => skinned.map((m) => {
      const g = m.clone(`onion skin ${look} ${m.name}`, m.parent, true), material = materialOf(m) ?? null;
      if (material && !materials.includes(material)) { materials.push(material); blend(material, overlays.onionBlend); }
      g.setEnabled(false);
      // (a ghost never keeps the Character's outline, which the compare sets: drawn over the ghosts it hides their colour)
      return Object.assign(g, { skeleton: m.skeleton, material, alphaIndex: ORDER + layer, bakedVertexAnimationManager: manager, isVisible: true, isPickable: false, alwaysSelectAsActiveMesh: true, receiveShadows: false, renderOutline: false, renderOverlay: false });
    }));
    if (look === 'outline') mask = outlineMask(s, ghosts, materials[0]);
    if (look === 'blueprint') drawBlueprint(Object.assign(materials[0], { bindScale: bindScale(ghosts, joints) }));
  }
  return (shown, p) => {
    if (bound !== (p?.bound ?? null)) { dispose(); if (p?.bound && shown.length) make(p.bound, shown[0].base.joints); }
    const skeleton = ghosts[0]?.skeleton, n = shown.length;
    if (!skeleton) return;
    mask?.show(n > 0);
    if (!n) return ghosts.forEach((g) => g.setEnabled(false));
    const per = 16 * (skeleton.bones.length + 1), source = bound.model.meshes.find((m) => m.skeleton === skeleton);
    if (!bake || bake.length < per * n) {
      bake = grown(null, per, n); texture?.dispose();
      texture = B().RawTexture.CreateRGBATexture(bake, per / 4, bake.length / per, s, false, false, B().Texture.NEAREST_SAMPLINGMODE, B().Constants.TEXTURETYPE_FLOAT);
      manager.texture = texture;
    }
    matrices = ghosts.map((g, k) => grown(matrices[k], 16, n)); settings = grown(settings, 4, n); tints = grown(tints, 4, n); ids = grown(ids, 4, n);
    const rowOf = (g) => {
      ghostPose(p.bound, g.rot, g.at, g.heading, p.world.ground, g.contacts);
      skeleton.prepare(true);
      return rows.set(g.base, Float32Array.from(skeleton.getTransformMatrices(source))).get(g.base);
    };
    const opacity = OPACITY[look], own = look === 'mesh' || look === 'blueprint';
    shown.forEach((g, i) => {
      bake.set(rows.get(g.base) ?? rowOf(g), per * i);
      ghosts.forEach((m, k) => inMesh(m, g.place).copyToArray(matrices[k], 16 * i));
      settings.set([i, i, 0, 0], 4 * i); ids.set([g.colour.r, g.colour.g, g.colour.b, i], 4 * i);
      const alpha = (g.current ? 1 : opacity) * g.alpha;
      tints.set(own ? [1, 1, 1, alpha] : [g.colour.r, g.colour.g, g.colour.b, alpha], 4 * i);
    });
    texture.update(bake);
    ghosts.forEach((g, k) => setInstances(g, { matrix: [16, matrices[k]], bakedVertexAnimationSettingsInstanced: [4, settings], color: [4, tints], onionGhost: [4, ids] }, n));
  };
}
// a placement in the world (a ghost's on the sprite sheet) as a thin instance of a mesh takes it: in the mesh's own space
let lift = null;
function inMesh(mesh, place) {
  if (!place) return B().Matrix.IdentityReadOnly;
  lift ??= { place: new (B().Matrix)(), inverse: new (B().Matrix)(), both: new (B().Matrix)(), out: new (B().Matrix)() };
  const world = mesh.getWorldMatrix();
  B().Matrix.FromArrayToRef(place, 0, lift.place); world.invertToRef(lift.inverse);
  world.multiplyToRef(lift.place, lift.both); lift.both.multiplyToRef(lift.inverse, lift.out);
  return lift.out;
}

// where each ghost's feet hold the ground, as the Contacts overlay marks them: one thin-instanced disc
function contactsDrawer(s) {
  const disc = B().MeshBuilder.CreateDisc('onion skin contacts', { radius: DISC.radius, tessellation: 24 }, s), material = ghostMaterial(s, 'onion skin contacts');
  Object.assign(material, { disableLighting: true, emissiveColor: B().Color3.White(), backFaceCulling: false });
  Object.assign(disc, { material, isPickable: false, layerMask: 1, alwaysSelectAsActiveMesh: true }); disc.setEnabled(false);
  disc.bakeTransformIntoVertices(B().Matrix.RotationX(Math.PI / 2));
  const sides = () => CONTACTS.map((c) => rgb(css(c.startsWith('Left') ? '--left' : '--right')));
  let buffers = { matrix: null, color: null };
  return (ghosts, names, ground) => {
    const feet = CONTACTS.map((c) => names.indexOf(c)), tone = sides();
    buffers = { matrix: grown(buffers.matrix, 16, ghosts.length * feet.length), color: grown(buffers.color, 4, ghosts.length * feet.length) };
    let n = 0;
    for (const g of ghosts) feet.forEach((j, k) => {
      const held = g.contacts[CONTACTS[k]] ?? 0;
      if (j < 0 || held <= DISC.least) return;
      const [x, y, z] = g.joints.subarray(3 * j, 3 * j + 3);
      B().Matrix.TranslationToRef(x, (ground(x, z) ?? y) + DISC.lift, z, B().TmpVectors.Matrix[0]);
      B().TmpVectors.Matrix[0].copyToArray(buffers.matrix, 16 * n);
      buffers.color.set([...toned(tone[k], g.tone), held * OPACITY.mesh * g.alpha], 4 * n++);
    });
    setInstances(disc, { matrix: [16, buffers.matrix], color: [4, buffers.color] }, n);
  };
}

// a frame as a ghost: its joints where the Character's model draws them (as the live one's are drawn), root and pose,
// and contacts by name
function ghostOf(layout, pose, p) {
  const rot = layout.offsets.rot && field(layout, pose, 'rot'), contact = field(layout, pose, 'contact');
  const g = { joints: Float32Array.from(field(layout, pose, 'joints')), rot: rot && Float32Array.from(rot), at: Array.from(field(layout, pose, 'at')), heading: field(layout, pose, 'heading')[0], base: field(layout, pose, 'base')[0],
    contacts: Object.fromEntries(CONTACTS.map((c, k) => [c, contact[k]])) };
  if (p?.bound && g.rot) {
    const motion = Array.from({ length: g.joints.length / 3 }, (_, k) => Array.from(g.joints.subarray(3 * k, 3 * k + 3)));
    g.joints = Float32Array.from(p.bound.jointsOf(previewPose(p.bound, g.rot, g.at, g.heading, p.world.ground, g.contacts, true), motion).flat());
  }
  return g;
}
const same = (a, b) => a.length === b.length && a.every((v, k) => v === b[k]);

// what the ghosts are drawn as now: the mesh (with bones and contacts as its overlays ask), its wireframe or outline,
// spheres or lines; lines where there is no mesh to draw
function looks(p, style) {
  const meshed = !!p?.bound, mesh = style === 'character' && meshed && shown('mesh'), flat = style === 'flat' && meshed, blueprint = style === 'blueprint' && meshed, wireframe = style === 'wireframe' && meshed, outline = style === 'outline' && meshed;
  const lines = style === 'lines' || (style === 'character' && (!mesh || shown('skeleton'))) || (['flat', 'blueprint', 'wireframe', 'outline'].includes(style) && !meshed);
  return { mesh, flat, blueprint, wireframe, outline, contacts: mesh && shown('contacts'), lines, spheres: style === 'spheres' };
}

// a ghost of a frame of a track, shaded by its side, distance and the track's tone (on the sprite sheet, the frame
// shown in the sheet's own ink)
function shaded(f, base, colours, settings) {
  const tone = toneOf(f.track.tone), current = f.side === 0;
  const { colour: [r, g, b], alpha } = current ? { colour: toned(rgb(css('--sheet-current')), tone), alpha: 1 } : ghostShade({ side: f.side, d: f.d, tone }, colours, settings);
  return { ...base, base, colour: { r, g, b }, alpha: alpha * (f.edge ?? 1), tone, current };
}

// A ghost on the sprite sheet: its cell in its track's band, the point above the ground under its hips there, turned
// as the sheet and the orbit ask, blended from the world by the view's e; it fades in with the sheet unless the onion
// skins showed already, and the frame shown takes over from the Character
function onSheet(g, f, view, band, shownHeading, ghostsShown) {
  const [x, y, z] = g.joints, ground = Number.isFinite(g.base) ? g.base : y - view.middle;
  const turn = sheetTurn({ heading: g.heading, shownHeading, align: view.align, sheet: view.sheet, orbit: view.orbit });
  const place = placement([x, ground + view.middle, z], view.at(cellOf(f.offset + view.shift, band, view.grid)), turn, view.e);
  const joints = new Float32Array(g.joints.length);
  for (let k = 0; k < joints.length; k += 3) joints.set(transform(place, g.joints.subarray(k, k + 3)), k);
  return { ...g, joints, place, alpha: g.alpha * (g.current ? handedOver(view.e) : ghostsShown ? 1 : view.e) };
}
// the time under each cell, as the sheet's labels draw it
function labelled(sheet, frames, view, bands) {
  const labels = frames.map((f) => { const [x, y] = view.px(cellOf(f.offset + view.shift, bands.get(f.track), view.grid)); return { x, y: y + view.cell / 2, time: f.time.toFixed(2), current: f.side === 0, tone: f.track.tone }; });
  if (JSON.stringify(labels) !== JSON.stringify(sheet.labels)) sheet.labels = labels;
}

// The ghosts made again only when what they show changes: checked each frame against what they were made from. A
// ghost's pose is kept by its track and frame while it stays shown (fresh: how many the last change posed).
export function startOnionSkins(instance) {
  const s = instance.scene;
  const draw = { lines: linesDrawer(s), spheres: spheresDrawer(s), contacts: contactsDrawer(s), ...Object.fromEntries(Object.keys(MESH_LOOKS).map((look) => [look, meshDrawer(s, look)])) };
  const stats = { ms: 0, ghosts: 0, made: 0, fresh: 0, tracks: 0 };
  let placed = [], frames = [], placing = '', made = [], kept = new Map(), keptFor = [];
  const nothing = { mesh: false, flat: false, blueprint: false, wireframe: false, outline: false, contacts: false, lines: false, spheres: false };
  startSpriteSheet(instance);
  s.onBeforeRenderObservable.add(() => {
    stepSheet(instance);
    const layout = instance.layout(), source = instance.source(), p = instance.followed(), sheets = sheetShows(instance), { tracks } = instance;
    const spans = tracks.some((track) => track.span?.());
    const on = (sheets || spans || (shown('onion') && overlays.onionGhosts)) && !!instance.history()?.count && source?.layout.kind === layout?.kind;
    const look = on ? { ...looks(p, sheets ? overlays.onionSheetStyle : overlays.onionStyle), ...(sheets && { contacts: false }) } : nothing;
    const views = on ? tracksOf(instance) : [];
    const view = on && sheets ? sheetView(instance, views.length) : null, first = Math.max(0, views.findIndex(([track]) => track.shown));
    const bands = new Map(views.map(([track], k) => [track, k - first]));
    const where = on ? [tracks, ...views.flatMap(([track, h, t]) => [h, h.end, ...(track.span ? Object.values(track.span() ?? {}) : [t])]), overlays.onionBefore, overlays.onionAfter, overlays.onionEvery, snapped(instance), view?.grid.before, view?.grid.after] : [false];
    if (!same(where, placed)) {
      placed = where;
      const around = (track, h, t) => (view ? sheetFrames(instance, h, t, view.grid) : track.span?.() ? framesOver(h, track.span()) : framesAround(instance, h, t));
      frames = views.flatMap(([track, h, t]) => around(track, h, t).map((f) => ({ ...f, track, id: `${track.id}/${f.key}` })));
      placing = frames.map((f) => `${f.id} ${f.side} ${f.d} ${f.edge}`).join();
    }
    const key = [instance.tree(), layout, p, placing, view?.key, ...Object.values(look), ...Object.keys(ONION_SHADING).map((k) => overlays[k])];
    if (same(key, made)) return;
    const started = performance.now(), colours = palette(), settings = shading(), next = new Map();
    made = key;
    for (const m of blended) blend(m, overlays.onionBlend);
    for (const m of flats) lightFlat(m, overlays.onionLit);
    for (const m of blueprints) drawBlueprint(m);
    if (!same(keptFor, [key[0], layout])) kept = new Map();
    let fresh = 0;
    for (const f of frames) next.set(f.id, kept.get(f.id) ?? next.get(f.id) ?? (fresh++, ghostOf(layout, f.pose, p)));
    kept = next; keptFor = [key[0], layout];
    Object.assign(layer, { group: view ? view.group : 0, fog: !view });
    const headings = new Map(frames.filter((f) => f.side === 0).map((f) => [f.track, kept.get(f.id).heading]));
    const ghosts = frames.map((f) => shaded(f, kept.get(f.id), colours, settings)).map((g, k) => (view ? onSheet(g, frames[k], view, bands.get(frames[k].track), headings.get(frames[k].track), shown('onion')) : g));
    if (view) labelled(instance.sheet, frames, view, bands);
    const only = (shows) => (shows ? ghosts : []);
    draw.lines(only(look.lines), source?.parents ?? []);
    draw.spheres(only(look.spheres), source?.parents ?? []);
    for (const kind of Object.keys(MESH_LOOKS)) draw[kind](only(look[kind]), p);
    draw.contacts(only(look.contacts), source?.names ?? [], instance.world().ground);
    Object.assign(stats, { ms: performance.now() - started, ghosts: ghosts.length, made: stats.made + 1, fresh, tracks: views.length, look: Object.keys(look).filter((k) => look[k]).join('+') || 'none' });
  }, undefined, true);
  if (instance.play) globalThis.aya = { ...globalThis.aya, onionSkins: () => ({ ...stats }), setOnionTracks: setTracks, onionPlugin: ghostPlugin };
}
