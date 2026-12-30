// A mesh joined to the Body's own skin: a part of the body its model lacks under its modelled clothes (a torso and arms).
// Posed to the Body's joints it keeps its own shape: each limb and the waist are sized to the Body's where its skin ends
// (the wrists) or something is worn (a waistband), the whole is eased inside what it covers without taking its folds, and
// its surface is joined to the skin at the neck and the wrists and passes beneath the waistband. There its weights,
// shading and colour are the Body's own. Plain arrays, as fit.js.
import { weld } from '../geometry/cloth/asset.js';
import { neighboursOf, normalsOf, skinned, smoothedField } from './fit.js';
import { surfaceOf } from './surface.js';
import { bakeColours, sample } from './bake.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => scale(a, 1 / (Math.hypot(...a) || 1)), at = (p, i) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]], length = (a) => Math.hypot(...a), ease = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const mixed = (values, i, shares) => i.reduce((s, v, k) => add(s, scale(at(values, v), shares[k])), [0, 0, 0]);

// ---- a surface's closed open edges, each a loop of its points in order, with its middle and the area it faces with
function loopsOf(triangles, where) {
  const open = new Set(), next = new Map(), loops = [];
  for (let t = 0; t < triangles.length; t += 3) for (let k = 0; k < 3; k++) { const a = triangles[t + k], b = triangles[t + (k + 1) % 3]; if (!open.delete(`${b}>${a}`)) open.add(`${a}>${b}`); }
  for (const e of open) next.set(...e.split('>').map(Number));
  while (next.size) {
    const loop = [];
    for (let i = next.keys().next().value; next.has(i);) { loop.push(i); const j = next.get(i); next.delete(i); i = j; }
    const points = loop.map((i) => at(where, i)), middle = scale(points.reduce(add), 1 / points.length);
    loops.push({ vertices: loop, points, middle, facing: scale(points.reduce((s, p, k) => add(s, cross(sub(p, middle), sub(points[(k + 1) % points.length], middle))), [0, 0, 0]), 0.5) });
  }
  return loops;
}
// the Body's seams: of the edges it is left with, the nearest facing each opening of the mesh, within REACH of it (m) and
// with FACES of its area at least
const REACH = 0.25, FACES = 0.4;
const seamsOf = (rims, loops) => rims.map((rim) => {
  const area = length(rim.facing), axis = scale(rim.facing, 1 / area), off = (l) => length(sub(l.middle, rim.middle));
  const [seam] = loops.filter((l) => off(l) < REACH && Math.abs(dot(l.facing, axis)) > FACES * area).sort((a, b) => off(a) - off(b));
  return seam && { ...seam, axis: dot(sub(rim.middle, seam.middle), axis) < 0 ? scale(axis, -1) : axis, rim: rim.points };
}).filter(Boolean);

// ---- its proportions: about each seam but the neck's, its section there given the seam's middle and half sizes and its end
// brought LAP past where it meets the skin, easing out along the limb (an arm by its share of it) or up the trunk to
// nothing at LIMB or TRUNK, m
const LIMB = 0.42, TRUNK = 0.34;
function proportioned(P, triangles, arms, seams, collar) {
  const out = Float64Array.from(P);
  for (const s of seams) {
    if (s === collar) continue;
    const section = sectionOf(P, triangles, s), side = [0, 2].map((k) => section.reduce((sum, { corners: [a, b] }) => sum + arms[4 * a + k] + arms[4 * a + k + 1] + arms[4 * b + k] + arms[4 * b + k + 1], 0)), limb = side[0] + side[1] > section.length ? (side[0] > side[1] ? 0 : 2) : -1;
    const u = unit(cross(Math.abs(s.axis[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0], s.axis)), w = cross(s.axis, u), has = halves(section.map((q) => q.at), u, w), wants = halves(s.points, u, w), short = Math.max(0, s.meets + LAP - Math.min(...s.rim.map((p) => dot(sub(p, s.middle), s.axis))));
    for (let i = 0; i < P.length / 3; i++) {
      const p = at(P, i), d = sub(p, s.middle), along = Math.abs(dot(d, s.axis)), share = (1 - ease(along / (limb < 0 ? TRUNK : LIMB))) * (limb < 0 ? 1 - Math.min(1, arms[4 * i] + arms[4 * i + 1] + arms[4 * i + 2] + arms[4 * i + 3]) : Math.min(1, arms[4 * i + limb] + arms[4 * i + limb + 1]));
      for (let e = 0; e < 3; e++) out[3 * i + e] += share * short * s.axis[e];
      if (share > 0) [u, w].forEach((axis, k) => { const x = dot(p, axis), goal = wants[k].middle + (x - has[k].middle) * (wants[k].half / has[k].half); for (let e = 0; e < 3; e++) out[3 * i + e] += share * (goal - x) * axis[e]; });
    }
  }
  return out;
}
const halves = (points, ...axes) => axes.map((axis) => { const x = points.map((p) => dot(p, axis)), lo = Math.min(...x), hi = Math.max(...x); return { middle: (lo + hi) / 2, half: (hi - lo) / 2 }; });
// (where a seam's plane cuts the mesh, near it)
function sectionOf(P, triangles, { middle, axis }) {
  const cut = [], height = (i) => dot(sub(at(P, i), middle), axis);
  for (let t = 0; t < triangles.length; t++) {
    const a = triangles[t], b = triangles[t % 3 === 2 ? t - 2 : t + 1], x = height(a), y = height(b); if (x * y >= 0) continue;
    const p = add(at(P, a), scale(sub(at(P, b), at(P, a)), x / (x - y))); if (length(sub(p, middle)) < REACH) cut.push({ at: p, corners: [a, b] });
  }
  return cut;
}

// the Body's own surface about its seams: the pieces they end, welded, what is covered left out
function ownOf(body, covered, rims) {
  const { of, count } = weld(body.positions), where = new Float64Array(3 * count), normals = new Float64Array(3 * count), vertex = new Int32Array(count), left = [];
  of.forEach((w, v) => { where.set(at(body.positions, v), 3 * w); normals.set(add(at(normals, w), at(body.normals, v)), 3 * w); vertex[w] = v; });
  for (let t = 0; t < body.indices.length; t += 3) if (!covered[body.indices[t]] || !covered[body.indices[t + 1]] || !covered[body.indices[t + 2]]) left.push(of[body.indices[t]], of[body.indices[t + 1]], of[body.indices[t + 2]]);
  const seams = seamsOf(rims, loopsOf(left, where)), near = neighboursOf(Int32Array.from({ length: count }, (_, i) => i), count, left), reached = new Set(seams.flatMap((s) => s.vertices)), queue = [...reached];
  while (queue.length) for (const j of near[queue.pop()]) if (!reached.has(j)) { reached.add(j); queue.push(j); }
  const triangles = Uint32Array.from(left.flatMap((_, t) => (t % 3 === 0 && reached.has(left[t]) ? left.slice(t, t + 3) : [])));
  return { where, normals, vertex, triangles, seams };
}

// on skin it lies PROUD outside as far past the seam as the skin there takes the colour of what it was modelled under
// (`meets`), then sinks by SLOPE to TUCK beneath; it passes CLEAR beneath what is worn; its weights ease to the Body's own
// over BLEND and its shading over SHADE; LAP past where it meets it is cut away; m
const PROUD = 0.0004, SLOPE = 0.2, TUCK = 0.004, CLEAR = 0.003, BLEND = 0.03, SHADE = 0.03, STEP = 0.004, LAP = 0.02, CELL = 0.025;
// (the field easing it inside what it covers is WIDE passes over its neighbours, too wide to take on folds)
const ROUNDS = 12, SPREAD = 120, WIDE = 60, AWAY = { beneath: false, off: Infinity, corners: [] };

// m: a mesh as posed, painted: as it was before it was subdivided; body: the Body's meshes as one (worn.js mergedOf), covered: its vertices hidden; surface: that part
// smoothed (coveredSurface); neck: the neck's joint, whose seam's mesh is the Body's skin; offset: how far outside what it
// covers it may lie (below 0, inside); images: the meshes' maps by name. The mesh as fitted, its look baked, `like`, the
// mesh whose skin it takes, and `stained`, that skin's vertices it stands in for. Where the Body has a shape of its own,
// toward(p) the way from a place to its surface, it lies on that and not inside what it covers
export function joined(m, painted, body, covered, surface, neck, offset, images, toward = null, clothed = false) {
  const { of, count } = weld(m.positions), triangles = Uint32Array.from(m.indices, (v) => of[v]), near = neighboursOf(of, count, m.indices), arms = new Float64Array(4 * count);
  let P = new Float64Array(3 * count);
  of.forEach((i, v) => { P.set(at(m.positions, v), 3 * i); arms.set(m.arms.subarray(4 * v, 4 * v + 4), 4 * i); });
  const own = ownOf(body, covered, loopsOf(triangles, P)), meshAt = (s) => body.ranges.findIndex(([, from, n]) => own.vertex[s.vertices[0]] < from + n);
  if (!own.seams.length) throw new Error("The Body's own skin has no open edge to join it to: nothing of it is hidden there");
  const collar = own.seams.reduce((a, b) => (length(sub(b.middle, neck)) < length(sub(a.middle, neck)) ? b : a)), skinMesh = meshAt(collar);
  const [like, from] = body.ranges[skinMesh], map = images[like]?.albedo, shown = map ? skinColours(own, from, body.uvs[skinMesh], map) : [];
  const edges = own.seams.flatMap((s) => {
    const points = s.points.flatMap((p, k) => { const d = sub(s.points[(k + 1) % s.points.length], p), n = Math.ceil(length(d) / STEP); return Array.from({ length: n }, (_, i) => add(p, scale(d, i / n))); }), onSkin = meshAt(s) === skinMesh;
    // (skin stained by what it was modelled under it takes over as its own, so it tucks in right at the seam)
    // (`clothed`, it takes none over but lies over it past the stain: the body as its model has it, for what is fitted to that)
    const stain = onSkin ? stainOf(points, shown, clothed ? AS_SEEN : AS_WORN) : 0; s.meets = clothed ? stain : 0; return points.map((at) => ({ at, onSkin, meets: s.meets, stain }));
  });
  const skin = surfaceOf(own.where, own.triangles, CELL), cloth = surfaceOf(surface.soft, surface.triangles, CELL);
  // (a point by the Body's own surface, where that is near: its nearest place there, how far past the seam that lies and
  // how far off the seam the point is)
  const placeOf = (p) => {
    const c = skin.closest(...p, NEAR); if (c.triangle < 0) return AWAY;
    const corners = [0, 1, 2].map((k) => own.triangles[3 * c.triangle + k]), shares = [c.u, c.v, c.w], point = c.point;
    let past = Infinity, edge; for (const e of edges) { const d = length(sub(e.at, point)); if (d < past) { past = d; edge = e; } }
    return { point, corners, shares, past, beneath: past > STEP, onSkin: edge.onSkin, meets: edge.meets, off: length(sub(p, edge.at)), normal: unit(mixed(own.normals, corners, shares)) };
  };
  const goalOf = (c) => add(c.point, scale(c.normal, -(c.onSkin ? Math.min(TUCK, Math.max(-PROUD, SLOPE * (c.past - c.meets))) : CLEAR + Math.min(TUCK, SLOPE * c.past))));
  P = proportioned(P, triangles, arms, own.seams, collar);
  const ends = edges.map((e) => ({ at: e.at, goal: goalOf({ ...placeOf(e.at), past: 0 }) }));
  for (let round = 0; round < ROUNDS; round++) {
    const inward = new Float64Array(3 * count), move = new Float64Array(3 * count), held = new Uint8Array(count), hold = (i, d) => { move.set(d, 3 * i); held[i] = 1; }, normals = normalsOf(P, triangles);
    for (let i = 0; i < count; i++) {
      const p = at(P, i), c = placeOf(p);
      if (c.beneath) { const d = sub(goalOf(c), p); if (c.past < c.meets + LAP || dot(d, c.normal) < 0) hold(i, d); continue; }
      if (toward) { inward.set(toward(p), 3 * i); continue; }
      const f = cloth.closest(...p, 0.3, at(normals, i)); if (f.triangle < 0) continue;
      const n = unit(mixed(surface.normals, [0, 1, 2].map((k) => surface.of[surface.triangles[3 * f.triangle + k]]), [f.u, f.v, f.w])), out = dot(sub(p, f.point), n);
      if (out > offset) inward.set(scale(n, offset - out), 3 * i);
    }
    const eased = smoothedField(inward, near, WIDE);
    for (let i = 0; i < 3 * count; i++) P[i] += eased[i];
    // (and its surface drawn through each point of the seams)
    const mesh = surfaceOf(P, triangles, CELL), through = new Float64Array(4 * count);
    for (const e of ends) { const c = mesh.closest(...e.goal), d = sub(e.goal, c.point); [c.u, c.v, c.w].forEach((s, k) => { const j = 4 * triangles[3 * c.triangle + k]; for (let a = 0; a < 3; a++) through[j + a] += s * d[a]; through[j + 3] += s; }); }
    for (let i = 0; i < count; i++) if (through[4 * i + 3] > 0.1) hold(i, [0, 1, 2].map((e) => through[4 * i + e] / through[4 * i + 3]));
    const field = spread(move, held, near);
    for (let i = 0; i < 3 * count; i++) P[i] += field[i];
  }
  if (toward) P = laidOn(P, near, toward, placeOf);
  const out = dressed(m, { of, count, near, P, triangles }, body, own, surface, placeOf, !!toward); if (clothed) return { ...out, stained: map ? stained(body, from, body.uvs[skinMesh], edges, AS_SEEN) : [] };
  const clear = map ? clearSkin(edges, shown) : [], taken = map ? stained(body, from, body.uvs[skinMesh], edges) : [];
  const pieces = [toward && hemOf(out, own, body, own.seams.filter((s) => meshAt(s) === skinMesh), clear), map && stripOf(body, skinMesh, taken, clear, map)].filter(Boolean), low = (uvs) => Float32Array.from(uvs, (v, i) => (i % 2 ? BELOW * v : v)), alone = out.positions.length / 3;
  const all = [{ ...out, uvs: low(out.uvs), colours: coloursOf(out.positions, clear) }, ...celled(pieces)].reduce(joinedOf);
  return { ...all, like, stained: taken, own: alone, look: map ? bakeColours(all, all.colours, { ...painted, uvs: low(painted.uvs) }) : null };
}
// its points on the Body's own surface, easing onto it from the seams over MEETS, m, for it is near it all over by then, their moves evened so its rows stay as even as they were
const MEETS = 0.02, NEARER = 6;
function laidOn(P, near, toward, placeOf) {
  const move = new Float64Array(P.length), tucked = new Uint8Array(P.length / 3);
  for (let i = 0; i < P.length / 3; i++) {
    const p = at(P, i), c = placeOf(p), share = c.beneath ? 0 : ease(c.off / MEETS); tucked[i] = c.beneath; if (!share) continue;
    let q = p; for (let k = 0; k < NEARER; k++) q = add(q, toward(q)); move.set(scale(sub(q, p), share), 3 * i);
  }
  // (what lies beneath the skin at a seam stays there)
  const even = smoothedField(move, near, 1); return P.map((v, i) => (tucked[Math.floor(i / 3)] ? v : v + even[i]));
}
// moves held at some points spread smoothly to the rest: each the mean of its neighbours', SPREAD times over
function spread(move, held, near) {
  let f = move;
  for (let k = 0; k < SPREAD; k++) {
    const next = Float64Array.from(move);
    for (let i = 0; i < near.length; i++) if (!held[i]) for (let e = 0; e < 3; e++) { let s = 0; for (const j of near[i]) s += f[3 * j + e]; next[3 * i + e] = s / near[i].length; }
    f = next;
  }
  return f;
}

// the mesh as fitted, its weights what it covers', easing to the Body's own at the seams, its normals too
function dressed(m, { of, count, near, P, triangles }, body, own, surface, placeOf, sewn) {
  const n = of.length, positions = new Float64Array(3 * n), normals = new Float64Array(3 * n), faces = normalsOf(P, triangles);
  for (let v = 0; v < n; v++) positions.set(at(P, of[v]), 3 * v);
  const { joints, weights } = skinned({ positions, welded: { of, count, near } }, surface), places = Array.from({ length: count }, (_, i) => placeOf(at(P, i)));
  for (let v = 0; v < n; v++) {
    const c = places[of[v]], share = c.beneath ? 1 : 1 - ease(c.off / BLEND), shade = !c.onSkin ? 0 : c.beneath ? 1 : 1 - ease(c.off / SHADE), map = new Map();
    normals.set(shade ? unit(add(scale(at(faces, of[v]), 1 - shade), scale(c.normal, shade))) : at(faces, of[v]), 3 * v);
    for (let k = 0; k < 4; k++) map.set(joints[4 * v + k], (map.get(joints[4 * v + k]) ?? 0) + (1 - share) * weights[4 * v + k]);
    c.corners.forEach((w, j) => { const b = own.vertex[w]; for (let k = 0; k < 4; k++) map.set(body.joints[4 * b + k], (map.get(body.joints[4 * b + k]) ?? 0) + share * c.shares[j] * body.weights[4 * b + k]); });
    const best = [...map].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = best.reduce((s, [, w]) => s + w, 0);
    for (let k = 0; k < 4; k++) { joints[4 * v + k] = best[k]?.[0] ?? 0; weights[4 * v + k] = (best[k]?.[1] ?? 0) / sum; }
  }
  const mesh = { positions, normals, joints, weights, uvs: m.uvs, indices: m.indices }, sunk = trimmed(mesh, (t) => t.every((v) => places[of[v]].beneath && places[of[v]].past > places[of[v]].meets + LAP));
  return sewn ? largest(trimmed(mesh, (t) => t.some((v) => { const c = places[of[v]]; return c.onSkin && (c.beneath || c.off < HEM); }) || t.every((v) => places[of[v]].beneath && places[of[v]].past > LAP))) : sunk;
}
// a mesh without the triangles `gone`, nor the vertices they leave
function trimmed(m, gone) {
  const kept = Array.from(m.indices).flatMap((v, i, I) => (i % 3 || gone([I[i], I[i + 1], I[i + 2]]) ? [] : [I[i], I[i + 1], I[i + 2]])), vertices = [...new Set(kept)], to = new Map(vertices.map((v, k) => [v, k]));
  const take = (a, n) => Float32Array.from({ length: n * vertices.length }, (_, i) => a[n * vertices[Math.floor(i / n)] + (i % n)]);
  return { positions: take(m.positions, 3), normals: take(m.normals, 3), joints: take(m.joints, 4), weights: take(m.weights, 4), uvs: take(m.uvs, 2), indices: Uint32Array.from(kept, (v) => to.get(v)) };
}

// a mesh's largest piece, without the triangles that meet another at one point of its open edge alone
function largest(mesh) {
  for (let m = mesh; ;) {
    const { of, count } = weld(m.positions), near = neighboursOf(of, count, m.indices), piece = new Int32Array(count).fill(-1), sizes = [];
    for (let i = 0; i < count; i++) if (piece[i] < 0) { const queue = [i]; piece[i] = sizes.length; let size = 0; while (queue.length) { size++; for (const j of near[queue.pop()]) if (piece[j] < 0) { piece[j] = sizes.length; queue.push(j); } } sizes.push(size); }
    const main = sizes.indexOf(Math.max(...sizes)), open = new Set(), leaves = new Map(); for (let t = 0; t < m.indices.length; t += 3) for (let k = 0; k < 3; k++) { const a = of[m.indices[t + k]], b = of[m.indices[t + (k + 1) % 3]]; if (!open.delete(`${b}>${a}`)) open.add(`${a}>${b}`); }
    for (const e of open) { const a = +e.split('>')[0]; leaves.set(a, (leaves.get(a) ?? 0) + 1); }
    const out = trimmed(m, (t) => t.some((v) => piece[of[v]] !== main || leaves.get(of[v]) > 1)); if (out.indices.length === m.indices.length) return out; m = out;
  }
}
// ---- what sews its rim, cut HEM short of the skin's open edges, to them: a band between the two loops, triangle by
// triangle across the shorter way, its corners the rim's and the skin's own
const HEM = 0.01;
function hemOf(m, own, body, seams, clear) {
  const { of, count } = weld(m.positions), first = new Int32Array(count).fill(-1), corners = []; of.forEach((w, v) => { if (first[w] < 0) first[w] = v; });
  const where = new Float64Array(3 * count); first.forEach((v, w) => where.set(at(m.positions, v), 3 * w));
  const rims = loopsOf(Uint32Array.from(m.indices, (v) => of[v]), where), mine = (v) => ({ from: m, v }), theirs = (v) => ({ from: body, v });
  for (const seam of seams) {
    const off = (rim) => rim.points.reduce((s, p) => s + offOf(seam.points, p), 0) / rim.points.length, rim = rims.reduce((a, b) => (off(b) < off(a) ? b : a)); if (off(rim) > 3 * HEM) continue;
    const turned = dot(rim.facing, seam.facing) < 0, A = rim.vertices.map((w, k) => ({ p: rim.points[k], c: mine(first[w]) })), B = seam.vertices.map((w, k) => ({ p: seam.points[k], c: theirs(own.vertex[w]) })); if (turned) B.reverse();
    const start = B.reduce((least, b, k) => (length(sub(b.p, A[0].p)) < length(sub(B[least].p, A[0].p)) ? k : least), 0), a = (i) => A[i % A.length], b = (i) => B[(start + i) % B.length], across = (i, j) => length(sub(a(i).p, b(j).p));
    for (let i = 0, j = 0; i < A.length || j < B.length;) {
      if (j === B.length || (i < A.length && across(i + 1, j) < across(i, j + 1))) { corners.push(a(i + 1).c, a(i).c, b(j).c); i++; } else { corners.push(a(i).c, b(j).c, b(j + 1).c); j++; }
    }
  }
  return corners.length ? soupOf(corners, (positions) => coloursOf(positions, clear)) : null;
}
// triangles given corner by corner, each a vertex of a mesh
function soupOf(corners, colour) {
  const of = (key, k, T) => T.from({ length: k * corners.length }, (_, i) => { const { from, v } = corners[Math.floor(i / k)]; return from[key][k * v + (i % k)]; }), positions = of('positions', 3, Float32Array);
  return { positions, normals: of('normals', 3, Float32Array), joints: of('joints', 4, Uint16Array), weights: of('weights', 4, Float32Array), colours: colour(positions) };
}

// ---- its colour: the skin's own near the seams, past any stain there, each point the mean of those weighed by nearness
const NEAR = 0.06, SEEN = 0.09, BAND = 0.005, SETTLED = 14, SOFT = 0.01;
// the skin's own surface about the seams: each vertex's place and colour
const skinColours = (own, from, uvs, map) => [...new Set(own.triangles)].flatMap((w) => { const v = own.vertex[w] - from; return v < 0 || v >= uvs.length / 2 ? [] : [{ at: at(own.where, w), colour: sample(map, uvs[2 * v], uvs[2 * v + 1]) }]; });
const offOf = (points, p) => points.reduce((least, q) => Math.min(least, length(sub(q, p))), Infinity);
// how far past a seam's points its skin's colour settles: to within SETTLED (of 255) of what it is in the farther half of SEEN
function stainOf(points, shown, { reach, usual }) {
  const bands = Array.from({ length: Math.round(reach / BAND) }, () => []);
  for (const s of shown) { const k = Math.floor(offOf(points, s.at) / BAND); if (k < bands.length) bands[k].push(s.colour); }
  const clear = usual(bands.slice(bands.length / 2).flat());
  const last = bands.findLastIndex((list, k) => k < bands.length / 2 && list.length && usual(list).some((c, e) => Math.abs(c - clear[e]) > SETTLED));
  return Math.max(BAND, (last + 1) * BAND);
}
const appended = (a, b) => { const out = new a.constructor(a.length + b.length); out.set(a); out.set(b, a.length); return out; };
const joinedOf = (a, b) => ({ ...Object.fromEntries(['positions', 'normals', 'joints', 'weights', 'uvs', 'colours'].map((key) => [key, appended(a[key], b[key])])), indices: appended(a.indices, b.indices.map((v) => v + a.positions.length / 3)) });
// pieces given corner by corner, each two triangles a cell of the map's top, the mesh's own map BELOW it
const BELOW = 0.76, GAP = 0.12;
function celled(pieces) {
  const all = pieces.reduce((n, p) => n + Math.ceil(p.positions.length / 18), 0), across = Math.ceil(Math.sqrt(all / (1 - BELOW - 0.01))); let before = 0;
  return pieces.map((p) => {
    const n = p.positions.length / 3, uvs = new Float32Array(2 * n);
    for (let i = 0; i < n; i++) {
      const cell = before + Math.floor(i / 6), k = i % 6, [x, y] = [[0, 0], [1, 0], [0, 1], [1, 1], [0, 1], [1, 0]][k], shift = k < 3 ? 0 : GAP / 2;
      uvs[2 * i] = ((cell % across) + GAP + x * (1 - 2.5 * GAP) + shift) / across; uvs[2 * i + 1] = BELOW + 0.01 + (Math.floor(cell / across) + GAP + y * (1 - 2.5 * GAP) + shift) / across;
    }
    before += Math.ceil(n / 6); return { ...p, uvs, indices: Uint32Array.from({ length: n }, (_, i) => i) };
  });
}
// the model's skin that is stained, as pieces of this mesh: where it lies, moving as it does, in the clear skin's colour,
// easing to its own over FADE past the stain and wholly its own where the model's skin goes on
const FADE = 0.012;
function stripOf(body, mesh, taken, clear, map) {
  const [, from, n] = body.ranges[mesh], far = new Map(taken), uv = body.uvs[mesh], place = (v) => at(body.positions, v).join(), goesOn = new Set(), corners = [];
  for (let t = 0; t < body.indices.length; t += 3) { const c = [body.indices[t], body.indices[t + 1], body.indices[t + 2]]; if (c.some((v) => v < from || v >= from + n)) continue; if (c.every((v) => far.has(v))) corners.push(...c); else c.forEach((v) => goesOn.add(place(v))); }
  if (!corners.length) return null;
  return soupOf(corners.map((v) => ({ from: body, v })), (positions) => {
    const colours = coloursOf(positions, clear);
    corners.forEach((v, i) => { const own = sample(map, uv[2 * (v - from)], uv[2 * (v - from) + 1]), share = goesOn.has(place(v)) ? 1 : ease(far.get(v)); for (let e = 0; e < 3; e++) colours[3 * i + e] += share * (own[e] - colours[3 * i + e]); });
    return colours;
  });
}
// (a stain as what is drawn takes it over, and as a model's own skin is told by when a Body is fitted to it: how far it is looked for, what a band's usual colour is and how far past it skin goes with it)
const usualOf = (pick) => (list) => [0, 1, 2].map((e) => pick(list.map((c) => c[e]))), AS_WORN = { reach: SEEN, usual: usualOf((v) => v.sort((a, b) => a - b)[v.length >> 1]), fade: FADE }, AS_SEEN = { reach: NEAR, usual: usualOf((v) => v.reduce((s, x) => s + x, 0) / v.length), fade: STEP };
// each vertex stained or within FADE of it, and how far through that it lies, 0 in the stain to 1
function stained(body, from, uvs, edges, { fade } = AS_WORN) {
  const seams = edges.filter((e) => e.stain > BAND), out = [];
  for (let v = from; v < from + uvs.length / 2; v++) { const p = at(body.positions, v); const through = seams.reduce((least, e) => Math.min(least, Math.max(0, length(sub(e.at, p)) - e.stain) / fade), 1); if (through < 1) out.push([v, through]); }
  return out;
}
const clearSkin = (edges, shown) => { const by = Map.groupBy(edges.filter((e) => e.onSkin), (e) => e.stain); return [...by].flatMap(([meets, list]) => { const points = list.map((e) => e.at); return shown.filter((s) => { const d = offOf(points, s.at); return d > meets && d < meets + NEAR / 2; }); }); };
function coloursOf(positions, skin) {
  const out = new Float32Array(positions.length);
  for (let v = 0; v < out.length / 3; v++) {
    const p = at(positions, v), sum = [0, 0, 0, 0];
    for (const s of skin) { const d = sub(s.at, p), w = 1 / (dot(d, d) + SOFT ** 2) ** 2; for (let e = 0; e < 3; e++) sum[e] += w * s.colour[e]; sum[3] += w; }
    for (let e = 0; e < 3; e++) out[3 * v + e] = sum[e] / sum[3];
  }
  return out;
}
