// A Wearable worn by a Body, made once as a pure job (a page, a worker or Node): its mesh subdivided and evened, posed to
// the Body's bind joints, sized and wrapped onto the smoothed surface of the pieces it covers, skinned from them, held at
// its openings, and its look baked from them. Plain arrays in and out.
import { chainsOf, partNamed } from '../motion/bones.js';
import { subdivided, evened, reposed, lengthsFitted, coveredBy, coveredSurface, wrapped, skinned, normalsOf, openingsOf, shouldersOf, pinsOf, figured, POSED_BY } from './fit.js';
import { unbanded, banded, trued, undersized, clearOf, riding, laidOut, ribbed, raglan, cutOver, spread } from './trims.js';
import { bakeLook } from './bake.js';
import { joined } from './joined.js';
import { bodyColliders } from '../geometry/cloth/asset.js';
import { surfaceOf } from './surface.js';
import { readWearable } from './mesh.js';
import { regionOn } from './region.js';
export { wornAsset } from './worn-asset.js';

// the Body's areas a Wearable may hide, each the Skeleton chains' bones that skin it
const armBone = (k) => (c) => [c.left_arm?.bones[k], c.right_arm?.bones[k]];
export const AREAS = {
  torso: { label: 'Torso', bones: (c) => c.spine?.bones ?? [] },
  shoulders: { label: 'Shoulders', bones: armBone(0) },
  upper_arms: { label: 'Upper Arms', bones: armBone(1) },
  forearms: { label: 'Forearms', bones: armBone(2) },
  hips: { label: 'Hips', bones: (c) => c.pelvis?.bones ?? [] },
};
const JOINTS = [...POSED_BY, 'Head', 'LeftHip', 'RightHip'], UP = [0, 1, 0], AHEAD = [0, 0, 1];

// wornOn of a job's input (input.js): { body, bytes (the Wearable's file), wearable, images, form (the bytes and Wearable it
// is cut over) }; a region's (region.js) as it is
export function wornFrom({ body, bytes, wearable, images, form }) {
  const out = wearable.source?.mesh ? regionOn(body, wearable) : wornOn(body, readWearable(bytes), wearable, images, form && wornOn(body, readWearable(form.bytes), form.wearable).mesh);
  out.hidden = Object.fromEntries(Object.entries(out.hidden).map(([k, v]) => [k, Uint8Array.from(v)]));
  return out;
}

// body: { meshes: [{ name, positions, indices, normals, joints, weights, uvs }], skeleton: { names, parents }, binds:
// each joint's bind position (xyz flat) }; garment: readWearable's; wearable: the datablock; images: the covered mesh's
// { albedo } (RGBA { data, w, h }) by mesh name, or none. Gives the fitted mesh ({ positions, uvs, indices,
// normals, joints, weights, pins }), the covered vertices by mesh name, the body under it (capsules) and the baked look
export function wornOn(body, garment, wearable, images = {}, form = null) {
  const { skeleton, binds } = body, at = (b) => [binds[3 * b], binds[3 * b + 1], binds[3 * b + 2]];
  const to = Object.fromEntries(JOINTS.map((r) => [r, partNamed(skeleton, r)]).filter(([, b]) => b >= 0).map(([r, b]) => [r, at(b)]));
  const chains = chainsOf(skeleton), areas = new Set(wearable.hides.flatMap((a) => AREAS[a].bones(chains)).filter(Boolean).map((n) => skeleton.names.indexOf(n)));
  const merged = mergedOf(body.meshes), covered = coveredBy(merged, (j) => areas.has(j)), fit = wearable.fit;
  const surface = coveredSurface(merged, covered, fit.smoothing), points = [], hidden = Object.fromEntries(merged.ranges.map(([name, from, count]) => [name, covered.subarray(from, from + count)]));
  if (fit.to === 'skin') {
    const part = joined(subdivided(reposed(garment, to), fit.subdivide), garment, merged, covered, surface, to.Neck, fit.offset, images);
    for (const v of part.stained) covered[v] = 1;
    const positions = Float32Array.from(figured(part.positions, part.normals, to, fit));
    return bodyPart({ ...part, positions, normals: Float32Array.from(normalsOf(positions, part.indices)) }, hidden);
  }
  for (let v = 0; v < covered.length; v++) if (covered[v]) points.push(merged.positions[3 * v], merged.positions[3 * v + 1], merged.positions[3 * v + 2]);
  if (!points.length) throw new Error('It has nothing to be fitted to: no separate piece of this model is mostly the parts it hides');
  const { mesh: plain, bands } = unbanded(garment), trimmed = banded(evened(subdivided(plain, fit.subdivide)), bands, wearable.trim.layers);
  const loose = wrapped(lengthsFitted(reposed(trimmed, to), Float64Array.from(points), to, fit.longer), surface, fit);
  const under = { positions: merged.positions, indices: merged.indices.filter((_, t) => !covered[merged.indices[t - (t % 3)]]) };
  // (what stays drawn on her trunk under it, as the waist of her shorts, it is cut over too: hair and limbs are no form)
  const trunk = new Set([...(chains.pelvis?.bones ?? []), ...(chains.spine?.bones ?? [])].map((b) => skeleton.names.indexOf(b))), on = (v) => [0, 1, 2, 3].reduce((s, k) => s + (trunk.has(merged.joints[4 * v + k]) ? merged.weights[4 * v + k] : 0), 0) > 0.5;
  const over = { positions: merged.positions, indices: under.indices.filter((_, k, all) => [0, 1, 2].every((e) => on(all[k - (k % 3) + e]))) };
  const level = trued(loose, UP, under), shaped = laidOut(spread(form ? cutOver(level, { ...form, over, tubes: tubesOf(form, skeleton, chains) }, tubesOf(level), [UP, ...['Left', 'Right'].map((s) => unit(to[`${s}Shoulder`], to[`${s}Wrist`]))], fit) : level), wearable.trim.ribs);
  const { joints, weights } = riding(shaped, skinned(shaped, surface), skinned(shaped, { ...merged, soft: merged.positions, triangles: under.indices }));
  const relaxed = spared(relaxedOf(shaped.positions, joints, weights, skeleton, binds, chains, (fit.arms * Math.PI) / 180), shaped, to, fit);
  const pins = pinsOf(shaped, [...openingsOf(shaped, to), shouldersOf(shaped, relaxed)], wearable.holds);
  const mesh = { positions: Float32Array.from(shaped.positions), uvs: Float32Array.from(shaped.uvs), indices: Uint32Array.from(shaped.indices),
    normals: Float32Array.from(normalsOf(shaped.positions, shaped.indices)), joints, weights, pins: Float32Array.from(pins),
    relaxed: undersized(shaped, relaxed, wearable.trim, under, UP), layers: shaped.layers };
  return { mesh, hidden, under: collidersOf(merged, binds, skeleton, chains), look: wearable.look === 'covered' ? lookOf(shaped, level.positions, merged, hidden, body.meshes, images, wearable.trim.raglan) : null };
}

// the way from b to a
const unit = (a, b) => { const d = a.map((v, e) => v - b[e]), l = Math.hypot(...d) || 1; return d.map((v) => v / l); };
// how much of each vertex its body, its left arm and its right carry: of a garment by its mesh's arms, of a skinned part by
// its joints from the shoulder on
function tubesOf({ arms, joints, weights }, skeleton, chains) {
  const n = (arms ?? joints).length / 4, of = (chain) => new Set((chain?.bones.slice(1) ?? []).map((b) => skeleton.names.indexOf(b))), limbs = arms ? null : [of(chains.left_arm), of(chains.right_arm)];
  const arm = [0, 1].map((s) => Float64Array.from({ length: n }, (_, v) => Math.min(1, arms ? arms[4 * v + 2 * s] + arms[4 * v + 2 * s + 1] : [0, 1, 2, 3].reduce((a, k) => a + (limbs[s].has(joints[4 * v + k]) ? weights[4 * v + k] : 0), 0))));
  return [Float64Array.from({ length: n }, (_, v) => Math.max(0, 1 - arm[0][v] - arm[1][v])), ...arm];
}

// A part of the body itself, moving with the skin: nothing of it simulated, and the Body's cloth kept off it
function bodyPart({ positions, uvs, indices, normals, joints, weights, look, like }, hidden) {
  const mesh = { positions, uvs, indices, normals, joints, weights, pins: new Float32Array(positions.length / 3), relaxed: positions.slice(), layers: new Float32Array(0) };
  return { mesh, hidden, under: bodyColliders([mesh]), colliders: bodyColliders([]), look, like, rigid: true, body: true, items: [] };
}

// Its rest shape longer and wider than it hangs (under 0 shorter and narrower): its body down from under its arms and round
// its middle, its sleeves out with it, each sleeve along and round itself from the shoulder. So the cloth has length and width
// to fold and gather with; what is drawn stays as it was fitted. Its bands keep their girth, the width easing in from them, as a sleeve's own
// does from the body it is sewn to
export function spared(R, m, to, { spare, spareWidth, spareSleeves, spareSleeveWidth, arms: down }) {
  if (!spare && !spareWidth && !spareSleeves && !spareSleeveWidth) return R;
  const [trunk, ...arms] = tubesOf(m), clear = clearOf(m), off = clearOf(m, (v) => trunk[v] > 0.5);
  const from = to.LeftShoulder[1] - 0.3 * (to.LeftShoulder[1] - to.Hips[1]), lean = (down * Math.PI) / 180, out = Float32Array.from(R), n = R.length / 3, sum = trunk.reduce((s, w) => s + w, 0);
  const middle = [0, 1, 2].map((e) => trunk.reduce((s, w, v) => s + w * R[3 * v + e], 0) / sum), wider = (p, e) => (e === 1 ? 0 : spareWidth * (p[e] - middle[e]));
  const sleeves = ['Left', 'Right'].map((side) => { const at = to[`${side}Shoulder`]; return { at, way: [Math.sign(at[0]) * Math.cos(lean), -Math.sin(lean), 0] }; });
  for (let v = 0; v < n; v++) {
    const p = [R[3 * v], R[3 * v + 1], R[3 * v + 2]];
    out[3 * v + 1] += trunk[v] * spare * Math.min(0, p[1] - from);
    for (let e = 0; e < 3; e++) out[3 * v + e] += trunk[v] * clear[v] * wider(p, e);
    sleeves.forEach(({ at, way }, s) => {
      const along = Math.max(0, way.reduce((l, w, e) => l + w * (p[e] - at[e]), 0));
      for (let e = 0; e < 3; e++) out[3 * v + e] += arms[s][v] * ((1 - off[v]) * clear[v] * wider(p, e) + off[v] * (wider(at, e) + spareSleeves * along * way[e] + clear[v] * spareSleeveWidth * (p[e] - at[e] - along * way[e])));
    });
  }
  return out;
}

// The vertices in a relaxed pose, where a garment hangs without strain: each upper arm lowered to `down` below level
// (radians), its limb turning with it, skinned as they are bound
function relaxedOf(P, joints, weights, skeleton, binds, chains, down) {
  const n = skeleton.names.length, turn = new Array(n).fill(null), at = (b) => [binds[3 * b], binds[3 * b + 1], binds[3 * b + 2]];
  for (const chain of [chains.left_arm, chains.right_arm]) {
    const arm = skeleton.names.indexOf(chain?.bones[1]), elbow = skeleton.names.indexOf(chain?.bones[2]);
    if (arm < 0 || elbow < 0) continue;
    const pivot = at(arm), d = at(elbow).map((v, e) => v - pivot[e]), l = Math.hypot(...d), axis = [d[2], 0, -d[0]], la = Math.hypot(...axis);
    if (!la) continue;
    const by = { pivot, axis: axis.map((v) => v / la), angle: Math.asin(d[1] / l) + down };
    for (let b = 0; b < n; b++) for (let p = b; p >= 0; p = skeleton.parents[p]) if (p === arm) { turn[b] = by; break; }
  }
  const out = new Float32Array(P.length);
  for (let v = 0; v < P.length / 3; v++) {
    const p = [P[3 * v], P[3 * v + 1], P[3 * v + 2]];
    for (let k = 0; k < 4; k++) {
      const w = weights[4 * v + k], t = turn[joints[4 * v + k]], q = w && t ? rotated(p, t) : p;
      for (let e = 0; e < 3; e++) out[3 * v + e] += w * q[e];
    }
  }
  return out;
}
// (p turned by angle about an axis through a pivot, Rodrigues)
function rotated(p, { pivot, axis: [x, y, z], angle }) {
  const v = p.map((c, e) => c - pivot[e]), c = Math.cos(angle), s = Math.sin(angle), dot = x * v[0] + y * v[1] + z * v[2];
  const cr = [y * v[2] - z * v[1], z * v[0] - x * v[2], x * v[1] - y * v[0]];
  return v.map((ve, e) => pivot[e] + ve * c + cr[e] * s + [x, y, z][e] * dot * (1 - c));
}

// The body under it, for its cloth to keep off in place of the pieces it hides, as cloth solvers collide (NvCloth,
// Chaos): a tapered capsule along each bone of the torso, neck and arms, each end the largest sphere inscribed in the
// Body's walls about the bone there (its surface facing across the bone, not along it: no cap inside the body), the
// pieces it hides where there is no skin, and a sphere at each side of the chest, at its most forward. A limb's ends
// stand in from its joints by their radius, clear of the skin the joint bends. A torso section, upright in the bind pose and wider than it is deep, is three columns across, each centred
// in its own depth. { joints, ends, radii (each end's) }.
const SLAB = 0.02, NUB = 1e-4, ACROSS = [-1, 0, 1], WALL = 0.7, COLUMN = 0.03, BUST = [0.04, 0.14], STEP = 0.005;
function collidersOf(merged, binds, skeleton, chains) {
  const walls = wallsOf(merged), at = (b) => [binds[3 * b], binds[3 * b + 1], binds[3 * b + 2]], bone = (name) => skeleton.names.indexOf(name);
  const arms = [chains.left_arm, chains.right_arm].filter(Boolean).flatMap((c) => [[c.bones[1], c.bones[2]], [c.bones[2], c.bones[3]]]);
  const spine = [...(chains.pelvis?.bones ?? []), ...(chains.spine?.bones ?? []), chains.head?.bones[0]].filter(Boolean), torso = spine.slice(0, -1).map((b, i) => [b, spine[i + 1]]);
  const out = { joints: [], ends: [], radii: [] }, add = (j, a, b, r0, r1 = r0) => { out.joints.push(j); out.ends.push(...a, ...b); out.radii.push(r0, r1); };
  const inscribed = (p, axis) => walls(axis).closest(...p, 0.5).distance;
  // (a torso station's centres across its section, of the vertices torso bones lead: its middle, and its sides by its
  // width less its depth)
  const trunk = new Set(torso.flat().map(bone)), leads = (v) => { let k = 0; for (let c = 1; c < 4; c++) if (merged.weights[4 * v + c] > merged.weights[4 * v + k]) k = c; return trunk.has(merged.joints[4 * v + k]); };
  const across = (p) => {
    const x = [], z = [];
    for (let v = 0; v < merged.positions.length / 3; v++) if (Math.abs(merged.positions[3 * v + 1] - p[1]) < SLAB && leads(v)) { x.push(merged.positions[3 * v]); z.push(merged.positions[3 * v + 2]); }
    if (x.length < 8) return [p];
    const mid = (a) => (Math.min(...a) + Math.max(...a)) / 2, half = (a) => (Math.max(...a) - Math.min(...a)) / 2, side = Math.max(0, half(x) - half(z));
    return ACROSS.map((k) => { const cx = mid(x) + k * side, column = z.filter((_, i) => Math.abs(x[i] - cx) < COLUMN); return [cx, p[1], mid(column.length ? column : z)]; });
  };
  const chain = (joint, a, b, centres) => {
    const ends = [centres(a), centres(b)];
    ends[0].forEach((c, k) => {
      const d = ends[1][k] ?? ends[1][0], axis = [0, 1, 2].reduce((m, e) => (Math.abs(b[e] - a[e]) > Math.abs(b[m] - a[m]) ? e : m), 0);
      add(joint, c, d, inscribed(c, axis), inscribed(d, axis));
    });
  };
  for (const [a, b] of torso) chain(bone(a), at(bone(a)), at(bone(b)), across);
  for (const [a, b] of arms) {
    const p = at(bone(a)), q = at(bone(b)), axis = [0, 1, 2].reduce((m, e) => (Math.abs(q[e] - p[e]) > Math.abs(q[m] - p[m]) ? e : m), 0), length = Math.hypot(...q.map((v, e) => v - p[e]));
    const inset = (from, to) => { const r = Math.min(inscribed(from, axis), length / 3), c = from.map((v, e) => v + ((to[e] - from[e]) * r) / length); return [c, inscribed(c, axis)]; };
    const [c, rc] = inset(p, q), [d, rd] = inset(q, p);
    add(bone(a), c, d, rc, rd);
  }
  // (each side of the chest: the sphere touching its most forward point there, as large as fits inside the body)
  const chest = spine.at(-2), lowest = at(bone(spine.at(-3))), surface = surfaceOf(merged.positions, merged.indices), leg = chains.left_leg?.bones ?? [];
  const ahead = Math.sign(at(bone(leg.at(-1)))[2] - at(bone(leg.at(-2)))[2]) || 1;
  for (const side of [-1, 1]) {
    let front = null;
    for (let v = 0; v < merged.positions.length / 3; v++) {
      const [x, y, z] = merged.positions.subarray(3 * v, 3 * v + 3);
      if (leads(v) && y > lowest[1] && y < at(bone(chest))[1] + SLAB && side * x > BUST[0] && side * x < BUST[1] && (!front || ahead * z > ahead * front[2])) front = [x, y, z];
    }
    if (!front) continue;
    let best = 0;
    for (let r = STEP; r < 0.15; r += STEP) if (surface.closest(front[0], front[1], front[2] - ahead * r, 0.5).distance >= r - STEP) best = r;
    const c = [front[0], front[1], front[2] - ahead * best];
    add(bone(chest), c, [c[0], c[1] + NUB, c[2]], best);
  }
  const head = chains.head?.bones; if (head?.length > 1) chain(bone(head[0]), at(bone(head[0])), at(bone(head[1])), (p) => [p]);
  return { joints: Int32Array.from(out.joints), ends: Float64Array.from(out.ends), radii: Float64Array.from(out.radii) };
}
// the surface's walls about each axis (x, y or z): its triangles facing across it, for closest point queries
function wallsOf({ positions: P, indices: I }) {
  const by = [];
  return (axis) => (by[axis] ??= surfaceOf(P, Uint32Array.from(Array.from({ length: I.length / 3 }, (_, t) => t).filter((t) => {
    const [a, b, c] = [0, 1, 2].map((k) => 3 * I[3 * t + k]), u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], w = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    return Math.abs(n[axis]) < WALL * (Math.hypot(...n) || 1);
  }).flatMap((t) => [I[3 * t], I[3 * t + 1], I[3 * t + 2]]))));
}
// every mesh as one: positions, indices, joints and weights, and where each lies in it
function mergedOf(meshes) {
  const total = meshes.reduce((s, m) => s + m.positions.length / 3, 0), positions = new Float64Array(3 * total), normals = new Float64Array(3 * total), joints = new Float64Array(4 * total), weights = new Float64Array(4 * total), indices = [], ranges = [];
  let from = 0;
  for (const m of meshes) {
    const n = m.positions.length / 3;
    positions.set(m.positions, 3 * from); if (m.normals) normals.set(m.normals, 3 * from); joints.set(m.joints, 4 * from); weights.set(m.weights, 4 * from);
    for (const i of m.indices) indices.push(i + from);
    ranges.push([m.name, from, n]); from += n;
  }
  return { positions, normals, joints, weights, indices: Uint32Array.from(indices), ranges, uvs: meshes.map((m) => m.uvs) };
}
// the look baked from the mesh it covers most, from where it lay on that before it was cut (`lying`)
function lookOf(shaped, lying, merged, hidden, meshes, images, seams) {
  const [name] = merged.ranges.reduce((best, r) => (sum(hidden[r[0]]) > sum(hidden[best[0]]) ? r : best));
  const mesh = meshes.find((m) => m.name === name), own = images[name];
  if (!own?.albedo || !mesh.uvs || !sum(hidden[name])) return null;
  const covered = hidden[name], indices = [];
  for (let t = 0; t < mesh.indices.length; t += 3) if (covered[mesh.indices[t]] && covered[mesh.indices[t + 1]] && covered[mesh.indices[t + 2]]) indices.push(mesh.indices[t], mesh.indices[t + 1], mesh.indices[t + 2]);
  const source = { positions: mesh.positions, normals: mesh.normals, uvs: mesh.uvs, indices: Uint32Array.from(indices) };
  // (its bands are their own, not what they cover)
  const look = bakeLook({ ...shaped, positions: lying, indices: shaped.indices.filter((_, t, all) => shaped.layers[all[t - (t % 3)]] === 1) }, source, own);
  return ribbed(seams ? raglan(look, shaped, UP, AHEAD) : look, shaped);
}
const sum = (a) => a.reduce((s, x) => s + x, 0);
