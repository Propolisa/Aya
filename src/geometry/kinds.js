// Geometry kinds: what a Character's geometry stack can do to its model, each a Babylon Node Geometry graph (with Aya's
// blocks, blocks.js) and settings of its own, as layer kinds are for motion. A kind's edit(ctx) returns, for each of the
// model's meshes it changes, the graph whose output that mesh takes; parts(ctx) the meshes it adds (each parented to a
// bone); step(parts, look, settings) moves them each frame by its input (see gaze) and returns the face to play. Nothing writes the model's file: the stack is
// applied over the loaded copy and taken off again (geometry.js).
import { z } from 'zod';
import { cageFrame, qrot, CANONICAL, EYE_RIMS, EYE_CORNERS, IRISES } from '../clips/face-cage.js';
import { geometryBlocks } from './blocks.js';
import { eyeTextures } from './eye-texture.js';

const B = () => globalThis.BABYLON;
export const geometryKinds = new Map();
/** @param {{ kind: string, label: string, describe: string, settings: import('zod').ZodObject, edit?: Function, parts?: Function, step?: Function }} k */
export const defineGeometry = (k) => geometryKinds.set(k.kind, k);

const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b) => a.map((v, i) => v + b[i]), scale = (a, s) => a.map((v) => v * s);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], mean = (ps) => scale(ps.reduce(add, [0, 0, 0]), 1 / ps.length);
const Colour = (title, description) => z.string().regex(/^#[0-9a-f]{6}$/i).meta({ title, description, subtype: 'color' });

// ---- procedural eyes: the model's own eyes cut out round the face cage's eye rims, an eyeball set in each, turned by the
// face's irises. Each eye from its rim (model space, the cage's): its middle, the face's axes, its opening's width
// (the eyeball's radius against half its opening's width, so it fills the corners; just inside the lids by FIT; a real
// eye's radius, for how far an iris's move turns it)
const BALL = 1.05, FIT = 0.98, EYE = 0.42;
// how far behind its rim's middle an eyeball of `radius` sits so that every rim point (the lids' margins) lies just
// outside it, the lids always in front of it
function setBack(rim, centre, ahead, radius) {
  const nearest = (t) => Math.min(...rim.map((q) => Math.hypot(...sub(q, add(centre, scale(ahead, -t))))));
  let lo = 0, hi = 4 * radius;
  if (nearest(lo) >= radius) return 0;
  for (let k = 0; k < 40; k++) { const t = (lo + hi) / 2; if (nearest(t) >= radius) hi = t; else lo = t; }
  return hi;
}
const clampUnit = (v) => Math.max(-1, Math.min(1, v));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => scale(a, 1 / Math.hypot(...a));
// the way an eye looks: its opening's pitch (its rim's plane's normal, by Newell's method), turned neither in nor out
// (the face's across taken from it: an opening faces a little out to the temple, the eye straight ahead)
const facing = (points, forward, across) => {
  const n = points.reduce((a, p, i) => add(a, cross(p, points[(i + 1) % points.length])), [0, 0, 0]), level = unit(sub(n, scale(across, dot(n, across))));
  return dot(level, forward) < 0 ? scale(level, -1) : level;
};
// (both eyes look one way: their openings' facings averaged)
function eyesOf(cage, s) {
  const f = cageFrame(cage), face = qrot(f.q, [1, 0, 0]), rims = Object.values(EYE_RIMS).map((rim) => facing(rim.map((i) => cage[i]), qrot(f.q, [0, 0, 1]), face));
  const ahead = unit(add(...rims)), up = unit(cross(ahead, face)), across = cross(up, ahead);
  return Object.entries(EYE_RIMS).map(([side, rim]) => {
    const centre = mean(rim.map((i) => cage[i])), [outer, inner] = EYE_CORNERS[side].map((i) => cage[i]), width = Math.hypot(...sub(outer, inner));
    const radius = (BALL * width * s.size) / 2, back = setBack(rim.map((i) => cage[i]), centre, ahead, radius / FIT);
    return { side, frame: f, rim: rim.map((i) => cage[i]), centre, across, up, ahead, width, radius, ball: add(centre, scale(ahead, -back + radius * s.depth)),
      polygon: rim.map((i) => { const d = scale(sub(cage[i], centre), 1 + s.margin); return [dot(d, across), dot(d, up)]; }) };
  });
}
// ---- gaze. The per frame input a kind's step is given: { face, shapes, target }: the face's offsets (canonical, eye
// widths; null when none plays), its blend shapes, and a world point to look at (a tracked object, a query's result)
// (an eye turns further across than up and down: radians each way)
const TURN = [0.6, 0.4], clampTo = (limit) => (v) => Math.max(-limit, Math.min(limit, v)), [across, upDown] = TURN.map(clampTo);
// the eyes' yaw and pitch from the face: each iris moved from its corners' middle, else its eye look shapes, the two
// averaged (eyes turn together)
const gazeOf = (look) => { const [r, l] = ['Right', 'Left'].map((side) => tracked(side, look)); return [(r[0] + l[0]) / 2, (r[1] + l[1]) / 2, 0]; };
function tracked(side, { face, shapes }) {
  const [o, i] = EYE_CORNERS[side], k = IRISES[side];
  if (face) {
    const radius = EYE * Math.hypot(...sub(CANONICAL[o], CANONICAL[i])), d = [0, 1].map((c) => face[3 * k + c] - (face[3 * o + c] + face[3 * i + c]) / 2);
    return [across(Math.asin(Math.max(-1, Math.min(1, d[0] / radius)))), -upDown(Math.asin(Math.max(-1, Math.min(1, d[1] / radius)))), 0];
  }
  // (Right is the model's right; a look in turns it toward the nose, to its left)
  const at = (name) => shapes?.[`eyeLook${name}${side}`] ?? 0, inward = side === 'Right' ? 1 : -1;
  return [TURN[0] * inward * (at('In') - at('Out')), TURN[1] * (at('Down') - at('Up')), 0];
}
// an eyeball turned from its rest toward a world point, as far as an eye turns
function aimed(p, target) {
  const world = p.mesh.parent.getWorldMatrix(), toward = B().Vector3.TransformNormal(B().Vector3.FromArray(target).subtract(p.mesh.getAbsolutePosition()), world.clone().invert()).normalize();
  const ahead = B().Vector3.Forward(false).applyRotationQuaternion(p.rest).normalize(), turn = new (B().Quaternion)();
  B().Quaternion.FromUnitVectorsToRef(ahead, toward, turn);
  const angle = 2 * Math.acos(Math.min(1, Math.abs(turn.w)));
  return (angle > TURN[0] ? B().Quaternion.Slerp(B().Quaternion.Identity(), turn, TURN[0] / angle) : turn).multiply(p.rest);
}
// the eyes turned by what they look by, and the face to play: its lids following a gaze it does not carry
function turned(eyes, look, settings) {
  const target = settings.look === 'target' && look.target, turn = target ? null : B().Quaternion.RotationYawPitchRoll(...gazeOf(look));
  for (const p of eyes) p.mesh.rotationQuaternion = target ? aimed(p, target) : p.rest.multiply(turn);
  const up = upOf(eyes[0]);
  return (target || !look.face) && Math.abs(up) > 1e-3 ? lidsFollow(look.face, up) : look.face;
}
// how far up an eyeball looks from its rest (radians)
const upOf = (p) => Math.asin(B().Vector3.Forward(false).applyRotationQuaternion(B().Quaternion.Inverse(p.rest).multiply(p.mesh.rotationQuaternion)).y);
// The lids following the eyes up and down as real lids do, on a face that does not carry the gaze itself (a target's or
// the eye look shapes', not a tracked face's, whose lids already follow): each rim point raised by the eye's turn up,
// most at its middle, the lower lid half as much. Offsets as a face's (canonical, eye widths)
const LIDS = [0.6, 0.3];
function lidsFollow(face, up) {
  const out = face ? Float32Array.from(face) : new Float32Array(CANONICAL.length * 3);
  for (const [side, rim] of Object.entries(EYE_RIMS)) {
    const [o, i] = EYE_CORNERS[side], rise = Math.sin(up) * EYE * Math.hypot(...sub(CANONICAL[o], CANONICAL[i])), half = rim.length / 2;
    // (the rim from its outer corner: its upper lid first, then its lower)
    rim.forEach((k, j) => { if (j % half) out[3 * k + 1] += rise * LIDS[+(j > half)] * Math.sin((Math.PI * (j % half)) / half); });
  }
  return out;
}

// ---- clipping: an eyeball drawn exactly where its opening is seen. A cap over the opening (a smooth curve through its
// rim, a little forward) marks the stencil where nothing is in front of it, drawing nothing; the eyeball is drawn there
// and only there, over whatever lies behind the cap, so the opening's edge is the cap's and lids, hair and a face over
// it (a flat anime face) hide it. Both are drawn after the opaque scene, cap first.
const MARK = 0x80, C = () => B().Constants;
// the opening's cap, and each eyeball's material: the face's own (so it is lit as the skin is) with the eye's texture, wet
// and with no maps of the skin's
const skinOf = (rest) => rest.map((r) => r.mesh.material).find((m) => m && !m.needAlphaBlending?.() && !m.needAlphaTesting?.() && (m.albedoTexture || m.diffuseTexture));
function clipMaterials(scene, rest) {
  const cap = new (B().StandardMaterial)('eye opening', scene), skin = skinOf(rest);
  Object.assign(cap, { disableColorWrite: true, disableDepthWrite: true, backFaceCulling: false, transparencyMode: 2 });
  Object.assign(cap.stencil, { enabled: true, func: C().ALWAYS, funcRef: MARK, funcMask: MARK, mask: MARK, opStencilFail: C().KEEP, opDepthFail: C().KEEP, opStencilDepthPass: C().REPLACE });
  const ball = (name, texture) => {
    const m = skin?.clone(name) ?? new (B().StandardMaterial)(name, scene);
    for (const map of ['bumpTexture', 'metallicTexture', 'reflectivityTexture', 'microSurfaceTexture', 'ambientTexture', 'specularTexture', 'emissiveTexture', 'opacityTexture']) if (map in m) m[map] = null;
    if ('albedoTexture' in m) Object.assign(m, { albedoTexture: texture, albedoColor: B().Color3.White(), metallic: 0, roughness: 0.12 });
    else Object.assign(m, { diffuseTexture: texture, diffuseColor: B().Color3.White(), specularColor: new (B().Color3)(0.35, 0.35, 0.35), specularPower: 128 });
    Object.assign(m, { transparencyMode: 2, alpha: 1, forceDepthWrite: true, backFaceCulling: true, depthFunction: C().ALWAYS });
    Object.assign(m.stencil, { enabled: true, func: C().EQUAL, funcRef: MARK, funcMask: MARK, mask: 0, opStencilFail: C().KEEP, opDepthFail: C().KEEP, opStencilDepthPass: C().KEEP });
    return m;
  };
  return { cap, ball };
}
// a closed curve through points (Catmull-Rom), `steps` points between each two
const smoothLoop = (ps, steps) => ps.flatMap((p1, i) => {
  const [p0, p2, p3] = [-1, 1, 2].map((d) => ps[(i + d + ps.length) % ps.length]);
  return Array.from({ length: steps }, (_, s) => { const t = s / steps, t2 = t * t, t3 = t2 * t;
    return p1.map((_, k) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3)); });
});
// the cap: a fan over its rim's smooth curve, from the rim's middle, in the model's space; with a face playing (offsets,
// canonical), its rim moved as the face rig moves the lids' margins
const STEPS = 4;
function capPositions(e, face) {
  const rim = face ? EYE_RIMS[e.side].map((k, j) => add(e.rim[j], qrot(e.frame.q, [0, 1, 2].map((c) => face[3 * k + c] * e.frame.size)))) : e.rim;
  const out = (q) => q.map((v, k) => v + e.ahead[k] * e.radius * 0.05);
  return [...out(mean(rim)), ...smoothLoop(rim, STEPS).flatMap(out)];
}
function capOf(e, scene) {
  const count = e.rim.length * STEPS, indices = Array.from({ length: count }, (_, i) => [0, 1 + i, 1 + ((i + 1) % count)]).flat();
  const mesh = new (B().Mesh)(`${e.side.toLowerCase()} eye opening`, scene);
  Object.assign(new (B().VertexData)(), { positions: capPositions(e, null), indices }).applyToMesh(mesh, true);
  return mesh;
}

defineGeometry({
  kind: 'eyes', label: 'Procedural Eyes',
  describe: "Cut the model's eyes out round the face cage's eye rims and set eyeballs in their place, made from its own eyes' texture, seen only through their openings and turned by the face's tracked irises",
  settings: z.object({
    texture: z.enum(['model', 'drawn']).default('model').meta({ title: 'Texture', description: "Where the eyeball's look comes from",
      descriptions: { model: "The model's own eye: its iris's size and pattern, its pupil and sclera read from its texture (drawn when none is found)", drawn: 'Drawn from the colours and sizes below' } }),
    colour: Colour('Iris', 'The iris colour').default('#6b4a2b'),
    sclera: Colour('Sclera', 'The white of the eye').default('#d6cfc4'),
    iris: z.number().min(0.08).max(0.5).default(0.2).meta({ title: 'Iris Size', description: "The iris's radius, a share of its eye opening's width", step: 0.01, precision: 2 }),
    pupil: z.number().min(0.1).max(0.8).default(0.34).meta({ title: 'Pupil Size', description: "The pupil's radius, a share of the iris's", step: 0.01, precision: 2 }),
    size: z.number().min(0.5).max(1.5).default(1).meta({ title: 'Eyeball Size', description: 'The eyeball against the size that fits its opening', step: 0.01, precision: 2 }),
    depth: z.number().min(-0.5).max(0.5).default(0).meta({ title: 'Depth', description: 'How far the eyeball sits forward of where it fits just inside the lids, in eyeball radii', step: 0.01, precision: 2 }),
    margin: z.number().min(-0.3).max(0.5).default(0).meta({ title: 'Cut Margin', description: 'How much wider than the eye rim the cut reaches, a share of the opening', step: 0.01, precision: 2 }),
    look: z.enum(['tracking', 'target', 'ahead']).default('tracking').meta({ title: 'Look', description: 'What turns the eyes',
      descriptions: { tracking: "The face that plays: the camera's or a face Clip's irises, else its eye look shapes", target: 'The point its gaze target gives (a tracked object, a query), else tracking', ahead: 'Straight ahead, still' } }),
  }),
  // each mesh's triangles inside the eye openings left out, from the rims forward a little to two eyeballs deep behind
  edit({ cage, settings, rest }) {
    const { CutInsideBlock } = geometryBlocks(), regions = eyesOf(cage, settings).map((e) => ({ centre: e.centre, across: e.across, up: e.up, ahead: e.ahead, polygon: e.polygon, reach: [e.radius * 2.2, e.radius * 0.6] }));
    return rest.map(({ mesh, rest: positions }) => {
      const graph = new (B().NodeGeometry)(`eyes cut ${mesh.name}`), source = new (B().MeshBlock)('model'), cut = new CutInsideBlock('eye openings'), out = new (B().GeometryOutputBlock)('out');
      Object.assign(source, { mesh }); Object.assign(cut, { positions, regions });
      source.geometry.connectTo(cut.geometry); cut.output.connectTo(out.geometry); graph.outputBlock = out;
      return { mesh, graph };
    });
  },
  // an eyeball per eye: a sphere with planar UVs and a cornea, its texture the model's eye's or drawn, set behind its rim
  // and seen only through its opening
  parts(ctx) {
    const { cage, settings, scene, place } = ctx, { FaceOnUVBlock } = geometryBlocks(), { cap, ball } = clipMaterials(scene, ctx.rest);
    const eyes = eyesOf(cage, settings), textures = eyeTextures(eyes, settings, ctx);
    return eyes.flatMap((e, k) => {
      const graph = new (B().NodeGeometry)(`eyeball ${e.side}`), sphere = new (B().SphereBlock)('ball'), uv = new FaceOnUVBlock('face on'), out = new (B().GeometryOutputBlock)('out');
      sphere.segments.value = 24; sphere.diameter.value = 1; Object.assign(uv, { bulge: 0.08, within: (settings.iris * e.width * 1.1) / e.radius });
      sphere.geometry.connectTo(uv.geometry); uv.output.connectTo(out.geometry); graph.outputBlock = out; graph.build();
      const mesh = graph.createMesh(`${e.side.toLowerCase()} eyeball`, scene), opening = capOf(e, scene);
      mesh.material = ball(`${e.side.toLowerCase()} eye`, textures[k]);
      Object.assign(opening, { material: cap, alphaIndex: 1000, isPickable: false }); Object.assign(mesh, { alphaIndex: 1001, isPickable: false });
      place(mesh, { at: e.ball, across: e.across, up: e.up, ahead: e.ahead, size: 2 * e.radius });
      place(opening, { at: [0, 0, 0], across: [1, 0, 0], up: [0, 1, 0], ahead: [0, 0, 1], size: 1 });
      const eyeball = { mesh, side: e.side, rest: mesh.rotationQuaternion.clone() };
      // (at rest it looks where the model's own iris sits in its opening, as a lid covers the iris's top)
      textures.read.then((best) => { if (best?.shift) eyeball.rest = eyeball.rest.multiply(B().Quaternion.RotationYawPitchRoll(Math.asin(clampUnit(best.shift[0] * (e.side === best.side ? 1 : -1) / e.radius)), -Math.asin(clampUnit(best.shift[1] / e.radius)), 0)); });
      return [eyeball, { mesh: opening, cap: e }];
    });
  },
  // each eyeball turned by what it looks by (see look)
  // (and the face to play returned: its lids following a gaze it does not carry; each cap kept on its lids)
  step(parts, look, settings) {
    const face = settings.look === 'ahead' ? look.face : turned(parts.filter((q) => q.side), look, settings);
    for (const p of parts.filter((q) => q.cap)) p.mesh.updateVerticesData('position', capPositions(p.cap, face));
    return face;
  },
});
