// A Body's collider: one SDF scene in the SDF core's format, kept in the bind pose of the model it lies on, each shape
// bound to a bone. A Collider entry's scene names each shape's bone by its node id; without one, the capsules fitted per
// joint are round cones; worn gear's colliders join after either as a hard union. Engine-neutral: each step every shape
// is placed by its bone's skin matrix (a world point taken into the bind pose before the shape's own moves) and the scene
// compiled, a program the store collides with as the scene draws, whatever shapes and combinations it holds.
import { compile } from '@propolisa/sdf/program.js';
import { CATALOGUE } from '@propolisa/sdf/catalogue.js';
import { BOUNDS } from '@propolisa/sdf/bounds.js';

const MIRROR = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const isWarp = (op) => CATALOGUE[op]?.kind === 'warp';

/** a scene's shapes ({ id, name, op, a, sphere }), each with where its own origin (a round cone's first end) lies in
 * the scene, back out through its moves and placements, and its parents', and the sphere bounding it there */
export function shapesOf(scene) {
  const shapes = [];
  const visit = (node, outer) => {
    const warps = [...outer, ...(node.modifiers ?? [])];
    if (CATALOGUE[node.op]?.kind === 'shape') {
      let bound = [0, 0, 0, 0];
      try { bound = BOUNDS[node.op]?.(node.args) ?? bound; } catch { /* (a shape short of arguments: its origin alone) */ }
      shapes.push({ id: node.id, name: node.name ?? node.op, op: node.op, a: warps.reduceRight(outOf, node.args.a ?? [0, 0, 0]), sphere: [...warps.reduceRight(outOf, bound.slice(0, 3)), bound[3]] });
    }
    (node.children ?? []).forEach((c) => visit(c, warps));
  };
  visit(scene, []);
  return { shapes };
}
// (a point in a warp's own space back in the space it was given: a move's or a placement's, other warps left as they are)
function outOf(p, { op, args }) {
  if (op === 'opTranslate') return p.map((v, k) => v + args.t[k]);
  if (op !== 'opTransform') return p;
  const m = args.transform, q = [0, 1, 2].map((k) => p[k] - m[12 + k]);
  // (the inverse of its 3x3 by the adjugate)
  const c = (r, k) => m[4 * k + r], det = c(0, 0) * (c(1, 1) * c(2, 2) - c(1, 2) * c(2, 1)) - c(0, 1) * (c(1, 0) * c(2, 2) - c(1, 2) * c(2, 0)) + c(0, 2) * (c(1, 0) * c(2, 1) - c(1, 1) * c(2, 0));
  const cof = (r, k) => { const rs = [0, 1, 2].filter((x) => x !== r), ks = [0, 1, 2].filter((x) => x !== k); return ((r + k) % 2 ? -1 : 1) * (c(rs[0], ks[0]) * c(rs[1], ks[1]) - c(rs[0], ks[1]) * c(rs[1], ks[0])); };
  return [0, 1, 2].map((r) => [0, 1, 2].reduce((sum, k) => sum + (cof(k, r) / det) * q[k], 0));
}

/** a Collider entry's scene as a part of a collider ({ scene, jointOf(node), mirror }), and an issue for what it leaves
 * out: shapes with no bone, and ops whose field is no distance. mirror reads it as an engine reading glTF as it is does */
export function authoredPart(settings, jointOf, mirror = false) {
  const joint = (node) => jointOf(settings.bones[node.id]) ?? -1;
  let issue = null;
  const visit = (node) => {
    for (const op of [node.op, ...(node.modifiers ?? []).map((m) => m.op)]) if (!CATALOGUE[op]?.safe) issue ??= `${node.name ?? node.op}: ${CATALOGUE[op]?.title ?? op} does not collide`;
    if (CATALOGUE[node.op]?.kind === 'shape' && joint(node) < 0) issue ??= `${node.name ?? node.op}: no bone`;
    (node.children ?? []).forEach(visit);
  };
  visit(settings.scene);
  return { scene: settings.scene, jointOf: joint, mirror, issue };
}

/** capsules in the bind pose ({ joints, ends (6 each), radii (2 each), collider?, blend? }) as a part of a collider:
 * round cones folded as capsulesScene folds them */
export function conesPart({ joints, ends, radii, collider = [], blend = [] }) {
  const capsules = Float64Array.from({ length: 8 * joints.length }, (_, i) => (i % 8 < 6 ? ends[6 * (i >> 3) + (i % 8)] : radii[2 * (i >> 3) + (i % 8) - 6]));
  return { scene: capsulesScene(capsules, collider, blend, joints), jointOf: (node) => node.joint ?? -1, mirror: false };
}

/** parts as one collider, the first's surface and every other's hard: { scene, joints, slots, mirror? } with each shape a
 * slot's (its node id the slot, each slot a joint), placed each step by placedProgram. The slots of joints in `last` come after
 * the rest, from `lets` on: what a garment's body is let by */
export function bodyCollider(parts, last = new Set()) {
  const joints = [], slotOf = new Map(), places = [];
  const slot = (j) => {
    if (!slotOf.has(j)) { slotOf.set(j, joints.length); joints.push(j); places.push({ op: 'opTransform', args: { transform: MIRROR.map((v, k) => (k % 5 ? 0 : 1)) } }); }
    return slotOf.get(j);
  };
  // (warps above a shape go down to it, after its place, as they take its point in order; what has no bone is left out)
  const visit = (node, part, warps) => {
    const own = node.modifiers ?? [], down = [...warps, ...own.filter((m) => isWarp(m.op))], kept = own.filter((m) => !isWarp(m.op));
    if (CATALOGUE[node.op]?.kind === 'shape') {
      const j = part.jointOf(node);
      if (j < 0) return null;
      const s = slot(j);
      return { ...node, id: s, modifiers: [places[s], ...(part.mirror ? [{ op: 'opTransform', args: { transform: MIRROR } }] : []), ...down, ...kept] };
    }
    const children = (node.children ?? []).map((c) => visit(c, part, down)).filter(Boolean);
    return children.length ? { ...node, modifiers: kept, children } : null;
  };
  if (last.size) { const met = new Set(), meet = (node, part) => { if (CATALOGUE[node.op]?.kind === 'shape') met.add(part.jointOf(node)); (node.children ?? []).forEach((c) => meet(c, part)); }; parts.forEach((p) => meet(p.scene, p)); [...met].filter((j) => j >= 0 && !last.has(j)).forEach(slot); }
  const lets = last.size ? joints.length : Infinity;
  const scenes = parts.map((p) => visit(p.scene, p, [])).filter(Boolean);
  const scene = scenes.length ? { id: -1, op: 'opUnion', args: {}, material: {}, modifiers: [], children: scenes } : null;
  return scene && { scene, joints: Int32Array.from(joints), places, parts, lets };
}

// a skin's matrix (16 column-major at o) inverted, then moved by origin: a world point relative to origin into the bind pose
function bindOf(skin, o, origin, out) {
  const m = skin, a = m[o], b = m[o + 1], c = m[o + 2], d = m[o + 4], e = m[o + 5], f = m[o + 6], g = m[o + 8], h = m[o + 9], i = m[o + 10];
  const det = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e);
  const inv = [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d];
  const t = [m[o + 12] - origin[0], m[o + 13] - origin[1], m[o + 14] - origin[2]];
  for (let col = 0; col < 3; col++) for (let r = 0; r < 3; r++) out[4 * col + r] = inv[3 * col + r] / det;
  for (let r = 0; r < 3; r++) out[12 + r] = -(out[r] * t[0] + out[4 + r] * t[1] + out[8 + r] * t[2]);
  out[3] = out[7] = out[11] = 0; out[15] = 1;
  return out;
}

/** the collider's scene placed by skins (16 numbers a slot: its joint's bind-to-world matrix), in the frame of origin */
export function placedScene(collider, skins, origin = [0, 0, 0]) {
  // (a refill takes a list it saw last for unmoved, so each place's two lists take turns)
  const spares = (collider.spares ??= collider.places.map(() => new Array(16)));
  collider.places.forEach((p, s) => { const next = spares[s]; spares[s] = p.args.transform; p.args.transform = bindOf(skins, 16 * s, origin, next); });
  return collider.scene;
}
/** the same compiled: the program the store takes */
export const placedProgram = (collider, skins, origin) => compile(placedScene(collider, skins, origin));
/** a copy of the placed scene, for a view that keeps it */
export const placedCopy = (collider, skins) => structuredClone(placedScene(collider, skins));

/** each slot's skin matrix from a skin of every joint's (16 numbers each) into out */
export function slotSkins({ joints }, skin, out = new Float64Array(16 * joints.length)) {
  for (let s = 0; s < joints.length; s++) for (let e = 0; e < 16; e++) out[16 * s + e] = skin[16 * joints[s] + e];
  return out;
}

/** capsules (8 numbers each: two ends and their radii) as an SDF scene: each collider's blended capsules folded in order,
 * each by its own blend, the rest a hard union; joints, given, names each shape's joint */
export function capsulesScene(capsules, collider = [], blend = [], joints = null) {
  let id = 1;
  // (a capsule whose ends meet is a sphere of its first radius)
  const cone = (k) => {
    const a = Array.from(capsules.subarray(8 * k, 8 * k + 3)), b = Array.from(capsules.subarray(8 * k + 3, 8 * k + 6)), r1 = capsules[8 * k + 6], joint = joints?.[k];
    if (a[0] === b[0] && a[1] === b[1] && a[2] === b[2]) return { id: ++id, op: 'sdSphere', args: { r: r1 }, material: {}, modifiers: [{ id: ++id, op: 'opTranslate', args: { t: a } }], children: [], joint };
    return { id: ++id, op: 'sdRoundCone', args: { a, b, r1, r2: capsules[8 * k + 7] }, material: {}, modifiers: [], children: [], joint };
  };
  const union = (op, k, children) => ({ id: ++id, op, args: op === 'opSmoothUnion' ? { k } : {}, material: {}, modifiers: [], children });
  const runs = new Map(), hard = [];
  for (let k = 0; k < capsules.length / 8; k++) {
    if (!blend[k]) { hard.push(cone(k)); continue; }
    // (a capsule folds into what its collider's capsules before it made, by its own blend)
    const was = runs.get(collider[k] ?? 0);
    runs.set(collider[k] ?? 0, was ? union('opSmoothUnion', blend[k], [was, cone(k)]) : cone(k));
  }
  return union('opUnion', 0, [...runs.values(), ...hard]);
}

/** the collider's fitted capsules (conesPart's) placed by skins, 8 numbers each (two ends, then their radii scaled as
 * the joint is), for a view that draws capsules */
export function placedCapsules(collider, skins) {
  const out = [], slots = new Map(Array.from(collider.joints, (j, s) => [j, 16 * s]));
  const at = (o, p) => [0, 1, 2].map((e) => skins[o + e] * p[0] + skins[o + 4 + e] * p[1] + skins[o + 8 + e] * p[2] + skins[o + 12 + e]);
  const visit = (node) => {
    const o = slots.get(node.joint), s = o === undefined ? 0 : Math.hypot(skins[o], skins[o + 1], skins[o + 2]);
    if (node.op === 'sdRoundCone' && s) out.push(...at(o, node.args.a), ...at(o, node.args.b), s * node.args.r1, s * node.args.r2);
    if (node.op === 'sdSphere' && s) { const c = at(o, node.modifiers[0].args.t); out.push(...c, ...c, s * node.args.r, s * node.args.r); }
    (node.children ?? []).forEach(visit);
  };
  collider.parts.forEach((p) => visit(p.scene));
  return Float64Array.from(out);
}
