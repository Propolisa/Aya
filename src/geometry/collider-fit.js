// Fits a Collider's scene to a model, engine-neutral: shapes on its bones from the vertices each bone carries, in its bind
// pose. A fit gives { scene, bones } for ColliderSettings, plain shapes the SDF editor and the store both read.
// Smoothing is a strategy: one blend for every shape, or a blend sized by each shape's radius. Shapes with one blend sit
// under one smooth union; runs of different blends nest, left first, so the scene folds them as the store does.
import { compile, distanceOf } from '@propolisa/sdf';
import { partNamed } from '../motion/bones.js';
import { CONTROLS, DETAILS, fitBody } from './aya/index.js';

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.sqrt(dot(a, a));
const quantile = (xs, q) => { const s = Float64Array.from(xs).sort(); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; };
const round = (v) => Math.round(v * 1e5) / 1e5;

/** the bind-pose skeleton as { names, parent, at }, each joint's place the origin of its inverse bind matrix's inverse
 * (binds: column-major 4x4s, one a joint) */
export function skeletonOf(names, parent, binds) {
  const at = names.map((_, j) => {
    const m = binds.subarray(16 * j, 16 * j + 16), A = [[m[0], m[4], m[8]], [m[1], m[5], m[9]], [m[2], m[6], m[10]]], b = [-m[12], -m[13], -m[14]];
    const det = (M) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
    const D = det(A);
    return [0, 1, 2].map((c) => det(A.map((row, r) => row.map((v, k) => (k === c ? b[r] : v)))) / D);
  });
  return { names, parent, at };
}

/** a model's meshes with the parts of the body worn on it ({ mesh, hidden (each mesh's vertices it hides, by name) }) in
 * place of what they hide, each as the model alone gives it (`seen`): the body as it is under its clothes */
export function bodySeen(meshes, worn) {
  if (!worn.length) return meshes; const parts = worn.map((p) => p.seen ?? p);
  return [...meshes.map((m) => {
    const vertices = Array.from({ length: m.positions.length / 3 }, (_, v) => v).filter((v) => !parts.some((p) => p.hidden[m.name]?.[v])), to = new Map(vertices.map((v, k) => [v, k])), indices = [];
    for (let t = 0; t < m.indices.length; t += 3) { const c = [0, 1, 2].map((k) => to.get(m.indices[t + k])); if (!c.includes(undefined)) indices.push(...c); }
    const take = (a, n) => Float32Array.from({ length: n * vertices.length }, (_, i) => a[n * vertices[Math.floor(i / n)] + (i % n)]);
    return { ...m, indices, positions: take(m.positions, 3), normals: take(m.normals, 3), joints: take(m.joints, 4), weights: take(m.weights, 4) };
  }).filter((m) => m.positions.length), ...parts.map((p) => ({ name: 'Body Part', bones: meshes[0].bones, ...p.mesh }))];
}

// each joint's vertices: those whose largest weight, at least half, is that joint's
export function vertsByJoint(meshes) {
  const out = new Map();
  for (const { positions, joints, weights } of meshes) {
    for (let v = 0; v < positions.length / 3; v++) {
      let best = 0;
      for (let c = 1; c < 4; c++) if (weights[4 * v + c] > weights[4 * v + best]) best = c;
      if (weights[4 * v + best] < 0.5) continue;
      const j = joints[4 * v + best];
      (out.get(j) ?? out.set(j, []).get(j)).push([positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]]);
    }
  }
  return out;
}

const radiusOf = ({ args }) => Math.min(args.r1 ?? args.r, args.r2 ?? args.r);
export const SMOOTHING = {
  // one blend everywhere
  uniform: ({ k }) => () => k,
  // a blend a share of the smaller radius, so fingers blend finely and the torso broadly
  radius: ({ k }) => (shape) => round(k * radiusOf(shape)),
};

// each bone carrying enough skin: its joint, its axis (to its children's mean, a leaf continuing its parent), and its
// vertices as along (on the axis from the joint) and off (from the axis), those further than spread times the median off
// the axis (hair, gear) left out, and what hangs past a bone's children
function boneSkins(meshes, skeleton, { spread = 2.5, min = 12, only = null } = {}) {
  const { names, parent, at } = skeleton, children = names.map(() => []);
  parent.forEach((p, j) => p >= 0 && children[p].push(j));
  const out = [];
  for (const [j, vs] of vertsByJoint(meshes)) {
    if (vs.length < min || !names[j] || (only && names[j] !== only)) continue;
    const tip = children[j].length ? children[j].map((c) => at[c]).reduce((s, q) => s.map((v, i) => v + q[i] / children[j].length), [0, 0, 0]) : null;
    const toward = tip ? sub(tip, at[j]) : parent[j] >= 0 ? sub(at[j], at[parent[j]]) : [0, 1, 0];
    const bone = len(toward) || 1, dir = toward.map((v) => v / bone);
    const along = vs.map((q) => dot(sub(q, at[j]), dir)), off = vs.map((q, i) => len(sub(sub(q, at[j]), dir.map((d) => d * along[i]))));
    const limit = spread * quantile(off, 0.5), reach = tip ? 1.15 * bone : Infinity;
    const kept = vs.map((_, i) => i).filter((i) => off[i] <= limit && along[i] <= reach);
    if (kept.length < min) continue;
    out.push({ j, name: names[j], origin: at[j], dir, verts: kept.map((i) => vs[i]), along: kept.map((i) => along[i]), off: kept.map((i) => off[i]) });
  }
  return out;
}
const MATERIAL = { r: 0.55, g: 0.75, b: 0.95, a: 1 };
const shortName = (bone) => bone.replace(/^.*:/, '');

/** round cones on the bones: each lies along its bone, its span and radii what its vertices fill.
 * smoothing: { kind (a SMOOTHING), k }; min: fewest vertices a bone needs for a shape */
export const fitBones = (meshes, skeleton, options = {}) => fitted(coneShapes(meshes, skeleton, options), options);
function coneShapes(meshes, skeleton, options = {}) {
  return boneSkins(meshes, skeleton, options).map(({ name, origin, dir, along: t, off: o }) => {
    const lo = quantile(t, 0.02), hi = quantile(t, 0.98), mid = (lo + hi) / 2;
    const near = o.filter((_, i) => t[i] <= mid), far = o.filter((_, i) => t[i] > mid);
    let r1 = quantile(near.length ? near : o, 0.9), r2 = quantile(far.length ? far : o, 0.9);
    // (ends at least a centimetre apart, and neither sphere holding the other, so the cone has a side)
    const from = Math.min(mid - 0.005, lo + r1 * 0.5), to = Math.max(mid + 0.005, hi - r2 * 0.5), most = 0.9 * (to - from);
    if (Math.abs(r2 - r1) > most) [r1, r2] = r1 > r2 ? [r2 + most, r2] : [r1, r1 + most];
    const a = origin.map((v, i) => v + dir[i] * from), b = origin.map((v, i) => v + dir[i] * to);
    return { op: 'sdRoundCone', name: shortName(name), bone: name, args: { a: a.map(round), b: b.map(round), r1: round(r1), r2: round(r2) }, material: MATERIAL, modifiers: [] };
  });
}

/** tapered boxes on the bones: each stands along its bone, its cross section turned to the skin's widest spread about
 * the axis, its base's and top's half sizes and its top's offset what the near and far halves of its vertices fill,
 * rounded by a share of its narrower side: rounded rectangular sections, as a waist or a chest */
export const fitBoxes = (meshes, skeleton, options = {}) => fitted(boxShapes(meshes, skeleton, options), options);
function boxShapes(meshes, skeleton, { rounding = 0.35, ...options } = {}) {
  return boneSkins(meshes, skeleton, options).map(({ name, origin, dir: y, verts, along: t }) => {
    // (the section's axes: the principal direction of the vertices' offsets across the axis, and y cross it)
    const across = verts.map((q, i) => sub(sub(q, origin), y.map((d) => d * t[i])));
    let x = Math.abs(y[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
    x = sub(x, y.map((d) => d * dot(x, y)));
    for (let k = 0; k < 12; k++) {
      const m = [0, 0, 0];
      for (const c of across) { const w = dot(c, x); for (let e = 0; e < 3; e++) m[e] += w * c[e]; }
      const l = len(sub(m, y.map((d) => d * dot(m, y)))) || 1;
      x = sub(m, y.map((d) => d * dot(m, y))).map((v) => v / l);
    }
    const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    const u = across.map((c) => dot(c, x)), w = across.map((c) => dot(c, z));
    const lo = quantile(t, 0.02), hi = quantile(t, 0.98), h = Math.max(hi - lo, 0.01), mid = (lo + hi) / 2;
    // each half's centre and half sizes, at its middle height; the base and top follow the line through them
    const half = (keep) => {
      const iu = u.filter((_, i) => keep(t[i])), iw = w.filter((_, i) => keep(t[i])), it = t.filter(keep);
      const cu = (quantile(iu, 0.05) + quantile(iu, 0.95)) / 2, cw = (quantile(iw, 0.05) + quantile(iw, 0.95)) / 2;
      return { at: quantile(it, 0.5), c: [cu, cw], s: [quantile(iu.map((v) => Math.abs(v - cu)), 0.9), quantile(iw.map((v) => Math.abs(v - cw)), 0.9)] };
    };
    const near = half((v) => v <= mid), far = half((v) => v > mid), span = far.at - near.at || 1;
    const atHeight = (v, f, n) => n + (f - n) * ((v - near.at) / span);
    const base = [0, 1].map((i) => Math.max(0.005, atHeight(lo, far.s[i], near.s[i]))), top = [0, 1].map((i) => Math.max(0.005, atHeight(hi, far.s[i], near.s[i])));
    const c0 = [0, 1].map((i) => atHeight(lo, far.c[i], near.c[i])), c1 = [0, 1].map((i) => atHeight(hi, far.c[i], near.c[i]));
    // (the rounding grows the ends too: the box stands r in from each)
    const r = Math.min(rounding * Math.min(...base, ...top), 0.45 * h);
    // (the box's own space: its base's centre the origin, y up its axis; the scene keeps the map from the world into it)
    const o = origin.map((v, i) => v + y[i] * (lo + r) + x[i] * c0[0] + z[i] * c0[1]);
    const R = [x, y, z], transform = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, ...R.map((a) => -dot(a, o)), 1];
    return { op: 'sdTaperedBox', name: shortName(name), bone: name, material: MATERIAL,
      args: { b1: base.map((v) => round(v - r)), b2: top.map((v) => round(v - r)), o: [round(c1[0] - c0[0]), round(c1[1] - c0[1])], h: round(h - 2 * r), r: round(r) },
      modifiers: [{ op: 'opTransform', args: { transform: transform.map(round) } }] };
  });
}

// ---- medial spheres: the largest ball inside the skin touching each sampled vertex (shrinking ball, Ma et al. 2012),
// the fewest that cover the skin chosen greedily, each on the bone that carries most of what it covers

// the skin's vertices with their outward normals and the joint that carries each most
// (less what the bones' fits leave out as hair and gear, so they grow no balls)
function skinPoints(meshes, dropped) {
  const ps = [], ns = [], js = [];
  for (const { positions, normals, joints, weights } of meshes) {
    for (let v = 0; v < positions.length / 3; v++) {
      let best = 0;
      for (let c = 1; c < 4; c++) if (weights[4 * v + c] > weights[4 * v + best]) best = c;
      const n = [normals[3 * v], normals[3 * v + 1], normals[3 * v + 2]], l = len(n);
      if (!l || dropped.has(`${positions[3 * v]},${positions[3 * v + 1]},${positions[3 * v + 2]}`)) continue;
      ps.push([positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]]); ns.push(n.map((x) => x / l)); js.push(joints[4 * v + best]);
    }
  }
  return { ps, ns, js };
}
// the nearest of points to a place, other than one, by a grid of cells h wide
function nearestOf(points, h) {
  const cell = (p) => p.map((x) => Math.floor(x / h)), key = (x, y, z) => ((x + 4096) * 8192 + (y + 4096)) * 8192 + (z + 4096), grid = new Map();
  points.forEach((p, i) => { const k = key(...cell(p)); (grid.get(k) ?? grid.set(k, []).get(k)).push(i); });
  return (c, not, far) => {
    const [cx, cy, cz] = cell(c);
    let best = -1, bestD = Infinity;
    for (let ring = 0; (ring - 1) * h <= Math.min(far, Math.sqrt(bestD)); ring++) {
      // (the ring's shell of cells alone)
      for (let x = cx - ring; x <= cx + ring; x++) for (let y = cy - ring; y <= cy + ring; y++) {
        const side = Math.abs(x - cx) === ring || Math.abs(y - cy) === ring;
        for (let z = cz - ring; z <= cz + ring; z += side || !ring ? 1 : 2 * ring) {
          for (const i of grid.get(key(x, y, z)) ?? []) {
            if (i === not) continue;
            const p = points[i], dx = p[0] - c[0], dy = p[1] - c[1], dz = p[2] - c[2], d = dx * dx + dy * dy + dz * dz;
            if (d < bestD) [best, bestD] = [i, d];
          }
        }
      }
    }
    return best;
  };
}

export const fitSpheres = (meshes, skeleton, options = {}) => fitted(sphereShapes(meshes, skeleton, options), options);
function sphereShapes(meshes, skeleton, { count = 64, least = 0.012, samples = 2500, slack = 0.15 } = {}) {
  const key = (q) => q.join(','), bones = boneSkins(meshes, skeleton), joints = vertsByJoint(meshes);
  const dropped = new Set(bones.flatMap((b) => { const kept = new Set(b.verts.map(key)); return joints.get(b.j).map(key).filter((k) => !kept.has(k)); }));
  const { ps, ns, js } = skinPoints(meshes, dropped), nearest = nearestOf(ps, 0.06), step = Math.max(1, Math.floor(ps.length / samples));
  const picked = ps.map((_, i) => i).filter((i) => i % step === 0), balls = [];
  for (const i of picked) {
    const p = ps[i], n = ns[i];
    let r = 0.25;
    for (let k = 0; k < 40; k++) {
      const c = p.map((x, e) => x - n[e] * r), q = nearest(c, i, r);
      if (q < 0 || len(sub(ps[q], c)) >= r - 1e-5) break;
      const d = sub(p, ps[q]), along = dot(n, d), next = along > 1e-9 ? dot(d, d) / (2 * along) : 0;
      if (!(next < r)) break;
      r = next;
    }
    // (inside the skin only: the centre behind its nearest vertex, as a normal turned inward grows a ball outside)
    const c = p.map((x, e) => x - n[e] * r), q = nearest(c, i, 0.25), inside = q < 0 || dot(ns[q], sub(c, ps[q])) < 0;
    if (r >= least && r < 0.25 && inside) balls.push({ c, r });
  }
  // (each ball covers the sampled vertices within slack of its surface; the one covering most of the rest taken each
  // time, each ball's count of the rest kept as vertices are covered)
  const covers = balls.map(({ c, r }) => {
    const reach = (r * (1 + slack) + 0.005) ** 2, out = [];
    for (const i of picked) { const p = ps[i], x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2]; if (x * x + y * y + z * z <= reach) out.push(i); }
    return out;
  });
  const coveredBy = new Map(), fresh = covers.map((cv) => cv.length), covered = new Set(), chosen = [];
  covers.forEach((cv, b) => cv.forEach((i) => (coveredBy.get(i) ?? coveredBy.set(i, []).get(i)).push(b)));
  while (chosen.length < count) {
    let best = -1;
    fresh.forEach((f, b) => { if (f > (best < 0 ? 2 : fresh[best])) best = b; });
    if (best < 0) break;
    for (const i of covers[best]) if (!covered.has(i)) { covered.add(i); for (const b of coveredBy.get(i)) fresh[b]--; }
    chosen.push(best);
  }
  return chosen.map((b, k) => {
    const votes = new Map();
    for (const i of covers[b]) votes.set(js[i], (votes.get(js[i]) ?? 0) + 1);
    const joint = [...votes].sort((x, y) => y[1] - x[1])[0][0], bone = skeleton.names[joint];
    return { op: 'sdSphere', name: `${bone.replace(/^.*:/, '')} ${k + 1}`, bone, args: { r: round(balls[b].r) }, material: { r: 0.55, g: 0.75, b: 0.95, a: 1 }, modifiers: [{ op: 'opTranslate', args: { t: balls[b].c.map(round) } }] };
  });
}

/** each bone's shapes from whichever fit lies closer to the skin that bone carries (the mean distance, as the store
 * folds them, from a third of its vertices): round cones where a limb is a cone, medial spheres where the body is not */
export function fitBest(meshes, skeleton, options = {}) {
  const blendOf = blending(options), byBone = (shapes) => Map.groupBy(shapes, (s) => s.bone);
  const candidates = [coneShapes, boxShapes, sphereShapes].map((shapes) => byBone(shapes(meshes, skeleton, options)));
  // (each kind scored on the same skin, what the bone carries without hair and gear: a bone with none keeps nothing)
  const skin = new Map(boneSkins(meshes, skeleton, options).map((b) => [b.name, b.verts]));
  const error = (shapes, vs) => {
    const distance = distanceOf(compile(sceneOf(shapes, blendOf).scene));
    let sum = 0, n = 0;
    for (let v = 0; v < vs.length; v += 3) { sum += Math.abs(distance(...vs[v])); n++; }
    return n ? sum / n : Infinity;
  };
  const picked = [...skin.keys()].flatMap((bone) => {
    const vs = skin.get(bone);
    const ranked = candidates.map((c) => c.get(bone) ?? []).filter((c) => c.length).map((shapes) => ({ shapes, error: error(shapes, vs) }));
    return ranked.length ? ranked.reduce((a, b) => (b.error < a.error ? b : a)).shapes : [];
  });
  return sceneOf(picked, blendOf);
}

/** one shape of a kind ('sdRoundCone', 'sdTaperedBox' or 'sdSphere') fitted to the skin one bone carries, or null
 * where it carries too little; a sphere is the medial ball of that bone's nearest to near (a point) */
export function shapeOn(op, meshes, skeleton, bone, near = null) {
  const kinds = { sdRoundCone: coneShapes, sdTaperedBox: boxShapes, sdSphere: sphereShapes };
  const shapes = kinds[op]?.(meshes, skeleton, { only: bone, count: 256 }).filter((s) => s.bone === bone) ?? [];
  const centre = (s) => s.modifiers[0]?.args.t ?? [0, 0, 0];
  const { bone: _, ...shape } = near && shapes.length > 1 ? shapes.reduce((a, b) => (len(sub(centre(b), near)) < len(sub(centre(a), near)) ? b : a)) : (shapes[0] ?? {});
  return shapes.length ? shape : null;
}

// Aya fitted to a model (aya/): options { detail, controls, kept (its head fitted before, src/models/heads.js), exact }
export const fitAya = (meshes, skeleton, { detail, controls, kept, exact } = {}) => fitBody(meshes, skeleton, (n) => partNamed({ names: skeleton.names, parents: skeleton.parent }, n), { detail, controls, kept, exact });
export { CONTROLS as AYA_CONTROLS, DETAILS as AYA_DETAILS };

// the ways Fit Collider fits a Collider
export const FIT_METHODS = {
  bones: { label: 'Round Cones on Bones', describe: 'A round cone along each bone, as wide as the vertices it carries; hair and gear far from the bone left out', fit: fitBones },
  boxes: { label: 'Tapered Boxes on Bones', describe: 'A tapered box along each bone, its rounded section turned to the skin it carries: close on rounded rectangular sections such as a waist or a chest', fit: fitBoxes },
  best: { label: 'Best per Bone', describe: 'For each bone, its round cone, its tapered box or its medial spheres, whichever lies closest to the skin it carries', fit: fitBest },
  aya: { label: 'Aya', describe: "Aya's body: round cones named for the bones and muscles they are, at three levels of detail, fitted to any humanoid, realistic or stylised, and an artist's to turn by its controls; its jaw is a part of its own with a hinge", fit: fitAya },
  spheres: { label: 'Medial Spheres', describe: 'The fewest spheres inside the skin that fill it, each on the bone carrying most of what it covers; any skinned mesh, whatever its skeleton', fit: fitSpheres },
};

const blending = ({ smoothing = { kind: 'uniform', k: 0.03 } }) => SMOOTHING[smoothing.kind](smoothing);
const fitted = (shapes, options) => sceneOf(shapes, blending(options));

// the shapes under smooth unions, runs of one blend under one, nested left first; ids numbered as the editor numbers them
function sceneOf(shapes, blendOf) {
  let next = 1;
  const bones = {}, runs = [];
  for (const s of shapes) {
    const k = blendOf(s), run = runs.at(-1);
    if (run?.k === k) run.shapes.push(s); else runs.push({ k, shapes: [s] });
  }
  const node = ({ bone, ...shape }) => { const id = ++next; bones[id] = bone; return { ...shape, id, modifiers: shape.modifiers.map((m) => ({ ...m, id: ++next })) }; };
  const union = (k, children) => ({ id: 0, op: 'opSmoothUnion', name: 'Collider', args: { k }, material: {}, modifiers: [], children });
  let scene = runs.length ? union(runs[0].k, runs[0].shapes.map(node)) : union(0.03, []);
  for (const run of runs.slice(1)) scene = union(run.k, [scene, ...run.shapes.map(node)]);
  // (unions numbered last-made first, so the root is 1)
  const unions = [];
  for (let n = scene; n?.op === 'opSmoothUnion'; n = n.children[0]) unions.push(n);
  unions.forEach((u, i) => (u.id = i ? ++next : 1));
  return { scene, bones };
}
