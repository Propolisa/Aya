// Cloth assets: what the solver (solver.js) steps, built once from a skinned mesh and a pin map (or from a strand's
// points), as Chaos Cloth builds its asset. Plain loops over typed arrays, no engine: a page, a worker, Node or the C#
// runtime build the same. Space: the mesh's bind space (its vertices as the file has them), which each joint's skin
// matrix (bind space to world, column-major) carries into the world.
//
// An asset: n particles, each a welded vertex with its rest place, its skin (4 joints and weights), its pin (0 follows
// the skin exactly, 1 is free up to Max Distance) and inverse mass (0 when pinned); edges and bend pairs as distance
// constraints with rest lengths; tethers (each free particle's nearest held one along the cloth and how far, Chaos's
// long range attachment); its triangles; and for drawing, each render vertex's particle and the mesh triangles it takes.
import { layersOf } from './solid.js';

const QUANTUM = 1e5, DENSITY = 0.25, LINEAR = 0.02, LEAST_MASS = 1e-5, SLIVER = 0.1, APART = -0.7;

// each vertex's weld (vertices at one place share one, glTF splitting them at UV and normal seams; the ends of a
// triangle edge no longer than `short`, given, as one too unless their surfaces face apart, as a thin solid's two sides
// do), numbered in order of their first vertex: { of, count }
export function weld(positions, indices = null, short = 0) {
  const n = positions.length / 3, q = new Int32Array(3 * n), order = [];
  for (let i = 0; i < 3 * n; i++) q[i] = Math.round(positions[i] * QUANTUM);
  for (let i = 0; i < n; i++) order.push(i);
  order.sort((a, b) => q[3 * a] - q[3 * b] || q[3 * a + 1] - q[3 * b + 1] || q[3 * a + 2] - q[3 * b + 2] || a - b);
  const root = Int32Array.from({ length: n }, (_, i) => i), find = (v) => { while (root[v] !== v) v = root[v] = root[root[v]]; return v; };
  const join = (u, v) => { const a = find(u), b = find(v); if (a !== b) root[Math.max(a, b)] = Math.min(a, b); };
  for (let k = 1; k < n; k++) {
    const v = order[k], u = order[k - 1];
    if (q[3 * u] === q[3 * v] && q[3 * u + 1] === q[3 * v + 1] && q[3 * u + 2] === q[3 * v + 2]) join(u, v);
  }
  if (indices && short > 0) {
    const facing = facingOf(positions, indices, find);
    for (let t = 0; t < indices.length; t += 3) for (let k = 0; k < 3; k++) {
      const u = indices[t + k], v = indices[t + (k + 1) % 3], a = 3 * find(u), b = 3 * find(v);
      const along = facing[a] * facing[b] + facing[a + 1] * facing[b + 1] + facing[a + 2] * facing[b + 2];
      if (distance(positions, u, v) <= short && along > APART * Math.hypot(facing[a], facing[a + 1], facing[a + 2]) * Math.hypot(facing[b], facing[b + 1], facing[b + 2])) join(u, v);
    }
  }
  const of = new Int32Array(n), number = new Map();
  for (let v = 0; v < n; v++) { const r = find(v); if (!number.has(r)) number.set(r, number.size); of[v] = number.get(r); }
  return { of, count: number.size };
}
// (each place's area-weighted face normal, at its weld root)
function facingOf(positions, indices, find) {
  const out = new Float64Array(positions.length), d = (v, w, c) => positions[3 * w + c] - positions[3 * v + c];
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
    const n = [d(a, b, 1) * d(a, c, 2) - d(a, b, 2) * d(a, c, 1), d(a, b, 2) * d(a, c, 0) - d(a, b, 0) * d(a, c, 2), d(a, b, 0) * d(a, c, 1) - d(a, b, 1) * d(a, c, 0)];
    for (const v of [a, b, c]) for (let e = 0; e < 3; e++) out[3 * find(v) + e] += n[e];
  }
  return out;
}
// (the median length of a mesh's triangle edges)
function medianEdge(positions, indices) {
  const l = [];
  for (let t = 0; t < indices.length; t += 3) for (let k = 0; k < 3; k++) l.push(distance(positions, indices[t + k], indices[t + (k + 1) % 3]));
  l.sort((a, b) => a - b);
  return l[l.length >> 1] ?? 0;
}

const sub = (p, a, b) => [p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// a hinge's dihedral angle at the edge c to d between its far corners' faces a c d and b d c, as the store measures it
function hingeAngle(p, a, b, c, d) {
  const e = sub(p, d, c), n1 = cross(sub(p, c, a), e), n2 = cross(e, sub(p, d, b));
  return Math.atan2(dot(cross(n1, n2), e) / Math.sqrt(dot(e, e)), dot(n1, n2));
}
// (and its weight |e|² / (A1 + A2))
function hingeWeight(p, a, b, c, d) {
  const e = sub(p, d, c), n1 = cross(sub(p, c, a), e), n2 = cross(e, sub(p, d, b));
  return (2 * dot(e, e)) / (Math.sqrt(dot(n1, n1)) + Math.sqrt(dot(n2, n2)));
}
const distance = (p, a, b) => Math.hypot(p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2]);

// The asset of a skinned mesh's region a pin map paints: { positions, indices, joints, weights, normals? } as the mesh
// holds them (4 joints and weights a vertex) and pins (a weight a vertex, 0 to 1). The mesh's own normals, given, are
// its skinned normals, so its seam with the rest of the mesh shades as one; else they come from its triangles. Its particles are the welded vertices of
// every triangle with a painted corner: those painted move, the rest hold it to the skin. Its lengths at rest are
// `relaxed`'s, given: the same vertices in a relaxed pose, where a garment hangs without strain. How it is folded at rest is as
// it lies in positions: skinned into the relaxed pose an armpit folds over, and would hold itself shut. An edge under a tenth
// of its median edge closes to one particle, so a sliver's edges, a fraction of a millimetre long, never count as strain.
// `whole`: a mesh that is all cloth (a Wearable), every triangle taken and its unpainted particles held.
// `layers`: how many layers of its fabric each vertex is (solid.js), as a doubled band's.
export function clothAsset({ positions, indices, joints, weights, normals = null, relaxed = null, layers = null }, pins, { whole = false } = {}) {
  const vertices = positions.length / 3, welded = weld(positions, indices, SLIVER * medianEdge(positions, indices)), pinOf = new Float64Array(welded.count);
  for (let v = 0; v < vertices; v++) pinOf[welded.of[v]] = Math.max(pinOf[welded.of[v]], Math.min(1, Math.max(0, pins[v])));
  const taken = [], particleOf = new Int32Array(welded.count).fill(-1), firstVertex = [];
  for (let t = 0; t < indices.length; t += 3) {
    if (whole || pinOf[welded.of[indices[t]]] > 0 || pinOf[welded.of[indices[t + 1]]] > 0 || pinOf[welded.of[indices[t + 2]]] > 0) taken.push(t / 3);
  }
  for (const t of taken) for (let k = 0; k < 3; k++) {
    const v = indices[3 * t + k], w = welded.of[v];
    if (particleOf[w] < 0) { particleOf[w] = firstVertex.length; firstVertex.push(v); }
  }
  const n = firstVertex.length, rest = new Float64Array(3 * n), lengthsFrom = relaxed && new Float64Array(3 * n), pin = new Float64Array(n), skinJoints = new Int32Array(4 * n), skinWeights = new Float64Array(4 * n);
  firstVertex.forEach((v, i) => {
    for (let c = 0; c < 3; c++) { rest[3 * i + c] = positions[3 * v + c]; if (lengthsFrom) lengthsFrom[3 * i + c] = relaxed[3 * v + c]; }
    for (let c = 0; c < 4; c++) { skinJoints[4 * i + c] = joints[4 * v + c]; skinWeights[4 * i + c] = weights[4 * v + c]; }
    pin[i] = pinOf[welded.of[v]];
  });
  const own = normals && new Float64Array(3 * n);
  if (own) for (let v = 0; v < vertices; v++) { const i = particleOf[welded.of[v]]; if (i >= 0) for (let c = 0; c < 3; c++) own[3 * i + c] += normals[3 * v + c]; }
  // (a triangle a weld closed up is drawn but not simulated)
  const kept = [], plies = [];
  for (const t of taken) {
    const a = particleOf[welded.of[indices[3 * t]]], b = particleOf[welded.of[indices[3 * t + 1]]], c = particleOf[welded.of[indices[3 * t + 2]]];
    if (a !== b && b !== c && a !== c) { kept.push(a, b, c); plies.push(layersOf({ indices, layers }, t)); }
  }
  const triangles = Int32Array.from(kept);
  const vertexParticle = new Int32Array(vertices).fill(-1), drawn = [];
  for (const t of taken) for (let c = 0; c < 3; c++) { const v = indices[3 * t + c]; if (vertexParticle[v] < 0) { vertexParticle[v] = particleOf[welded.of[v]]; drawn.push(v); } }
  return built({ rest, relaxed: lengthsFrom, pin, joints: skinJoints, weights: skinWeights, triangles, plies, chain: null, normals: own }, { vertexParticle, vertices: Int32Array.from(drawn), triangles: Int32Array.from(taken) });
}

// The asset of strands (a braid's chain, a head's guides): points in bind space, `each` a strand from its root, all
// skinned to one joint, the first `held` of each pinned to it (two hold its root's direction)
export function strandAsset(points, joint, held = 2, each = points.length / 3) {
  const n = points.length / 3, rest = Float64Array.from(points), pin = new Float64Array(n), joints = new Int32Array(4 * n), weights = new Float64Array(4 * n);
  for (let i = 0; i < n; i++) { pin[i] = i % each < held ? 0 : 1; joints[4 * i] = joint; weights[4 * i] = 1; }
  return built({ rest, pin, joints, weights, triangles: new Int32Array(0), chain: each }, null);
}

// The asset of strands that bend and twist as rods, hanging at rest just as they lie, as `hung` lays them out (rods.js hungRods,
// a job of its own for a whole head): as strandAsset; `rests` how hard each point is held where it lies, 1/s²
export function rodAsset(points, joint, each, { masses, rods }, rests = null, held = 2) {
  return Object.assign(strandAsset(points, joint, held, each), { rods, rests, inverseMass: masses.map((m) => (m > 0 ? 1 / m : 0)) });
}

// how much stiffer to bend than one layer a hinge between two triangles of a and b layers is: layers
// knitted together slide on each other, so each bends for itself; the two sides bending in turn
const bothPlies = (a, b) => 2 / (1 / a + 1 / b);

// the constraints, masses, normals and tethers of particles and their triangles (or strands of `chain` points each)
function built(p, drawing) {
  const n = p.pin.length, edgeList = [], bendList = [], hingeList = [], stiffer = new Map(), beside = new Map(), mass = new Float64Array(n), normals = new Float64Array(3 * n);
  if (p.chain) {
    const along = (i, k) => (i % p.chain) + k < p.chain;
    for (let i = 0; i < n; i++) if (along(i, 1)) { edgeList.push(i, i + 1); const l = distance(p.rest, i, i + 1) * LINEAR / 2; mass[i] += l; mass[i + 1] += l; }
    for (let i = 0; i < n; i++) if (along(i, 2)) bendList.push(i, i + 2);
  } else {
    const opposite = new Map(), tri = p.triangles;
    for (let t = 0; t < tri.length; t += 3) {
      const face = cross(sub(p.rest, tri[t + 1], tri[t]), sub(p.rest, tri[t + 2], tri[t])), area = Math.hypot(face[0], face[1], face[2]) / 2;
      for (let k = 0; k < 3; k++) {
        const a = tri[t + k], b = tri[t + (k + 1) % 3], c = tri[t + (k + 2) % 3], key = Math.min(a, b) * n + Math.max(a, b);
        mass[a] += (area * DENSITY * p.plies[t / 3]) / 3;
        if (!p.normals) for (let e = 0; e < 3; e++) normals[3 * a + e] += face[e];
        beside.set(key, [...(beside.get(key) ?? []), p.plies[t / 3]]);
        const far = opposite.get(key);
        if (far === undefined) { opposite.set(key, [c, p.plies[t / 3]]); edgeList.push(Math.min(a, b), Math.max(a, b)); } else if (far) { hingeList.push(far[0], c, a, b); stiffer.set(key, bothPlies(far[1], p.plies[t / 3])); opposite.set(key, null); }
      }
    }
  }
  if (p.normals) normals.set(p.normals);
  for (let i = 0; i < n; i++) { const l = Math.hypot(normals[3 * i], normals[3 * i + 1], normals[3 * i + 2]) || 1; for (let e = 0; e < 3; e++) normals[3 * i + e] /= l; }
  const inverseMass = new Float64Array(n), shape = p.relaxed ?? p.rest;
  for (let i = 0; i < n; i++) inverseMass[i] = p.pin[i] > 0 ? 1 / Math.max(LEAST_MASS, mass[i]) : 0;
  const moving = (list, width = 2) => { const out = []; for (let k = 0; k < list.length; k += width) { let free = false; for (let e = 0; e < width; e++) free ||= inverseMass[list[k + e]] > 0; if (free) for (let e = 0; e < width; e++) out.push(list[k + e]); } return Int32Array.from(out); };
  const edges = moving(edgeList), bends = moving(bendList), lengths = (pairs) => { const out = new Float64Array(pairs.length / 2); for (let k = 0; k < out.length; k++) out[k] = distance(shape, pairs[2 * k], pairs[2 * k + 1]); return out; };
  // (how much harder to stretch than one layer each edge is: as many times as the layers it lies between)
  const edgeWeights = Float64Array.from({ length: edges.length / 2 }, (_, k) => { const plies = beside.get(Math.min(edges[2 * k], edges[2 * k + 1]) * n + Math.max(edges[2 * k], edges[2 * k + 1])) ?? [1]; return plies.reduce((s, x) => s + x, 0) / plies.length; });
  const hinges = moving(hingeList, 4), hingeAngles = new Float64Array(hinges.length / 4), hingeWeights = new Float64Array(hinges.length / 4);
  for (let h = 0; h < hingeAngles.length; h++) {
    const a = hinges[4 * h], b = hinges[4 * h + 1], c = hinges[4 * h + 2], d = hinges[4 * h + 3];
    hingeAngles[h] = hingeAngle(p.rest, a, b, c, d); hingeWeights[h] = hingeWeight(shape, a, b, c, d) * stiffer.get(Math.min(c, d) * n + Math.max(c, d));
  }
  const tethers = tethered(n, shape, p.pin, edges);
  return { count: n, rest: p.rest, normals, pin: p.pin, inverseMass, joints: p.joints, weights: p.weights, triangles: p.triangles, edges, edgeLengths: lengths(edges), edgeWeights, bends, bendLengths: lengths(bends), hinges, hingeAngles, hingeWeights,
    tetherTo: tethers.to, tetherLengths: tethers.lengths, reference: referenceOf(p.joints, p.weights, inverseMass), drawing };
}

// each free particle's nearest held particle along the cloth's edges and how far (Dijkstra from every one held: pinned, or
// GRIPPED at most and no freer than those beside it); -1 where none reaches
const GRIPPED = 0.25;
function tethered(n, rest, pin, edges) {
  const start = [], next = [], to = [], at = new Float64Array(n).fill(Infinity), from = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  for (let i = 0; i < n; i++) start.push(-1);
  const link = (a, b) => { to.push(b); next.push(start[a]); start[a] = to.length - 1; };
  for (let k = 0; k < edges.length; k += 2) { link(edges[k], edges[k + 1]); link(edges[k + 1], edges[k]); }
  const heap = [], push = (d, i) => { heap.push([d, i]); let c = heap.length - 1; while (c > 0) { const up = (c - 1) >> 1; if (heap[up][0] <= heap[c][0]) break; const s = heap[up]; heap[up] = heap[c]; heap[c] = s; c = up; } };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; const s = heap[m]; heap[m] = heap[c]; heap[c] = s; c = m; } }
    return top;
  };
  const held = Uint8Array.from(pin, (v) => v <= GRIPPED);
  for (let k = 0; k < edges.length; k += 2) { const a = edges[k], b = edges[k + 1]; if (pin[a] !== pin[b]) held[pin[a] > pin[b] ? a : b] = 0; }
  for (let i = 0; i < n; i++) if (held[i]) { at[i] = 0; from[i] = i; push(at[i], i); }
  while (heap.length) {
    const [d, i] = pop(); if (done[i]) continue; done[i] = 1;
    for (let e = start[i]; e >= 0; e = next[e]) {
      const j = to[e], dj = d + distance(rest, i, j);
      if (dj < at[j]) { at[j] = dj; from[j] = from[i]; push(dj, j); }
    }
  }
  const lengths = new Float64Array(n);
  for (let i = 0; i < n; i++) lengths[i] = !held[i] && from[i] >= 0 ? at[i] : 0;
  for (let i = 0; i < n; i++) if (held[i]) from[i] = -1;
  return { to: from, lengths };
}
// the joint skinning the most of the free particles: the frame the cloth's inertia is taken in
function referenceOf(joints, weights, inverseMass) {
  const sum = new Map();
  for (let i = 0; i < inverseMass.length; i++) if (inverseMass[i] > 0) for (let c = 0; c < 4; c++) sum.set(joints[4 * i + c], (sum.get(joints[4 * i + c]) ?? 0) + weights[4 * i + c]);
  let best = joints.length ? joints[0] : 0, most = -1;
  for (const [j, w] of sum) if (w > most || (w === most && j < best)) { best = j; most = w; }
  return best;
}

// Body colliders, as engines fit a physics asset: a tapered capsule for each joint that most of enough of the body's
// vertices follow (cloth vertices left out by `skip`), in bind space: { joints, ends (a and b, 6 each), radii (at a and b,
// 2 each) }. Its axis the vertices' principal one, from end to end of them; its radius along it the straight line that
// best follows, slice by slice, the distance most of them lie within, so its surface follows the skin's taper.
const FEWEST = 24, MOST_WITHIN = 0.9, SLICES = 6, SLICE_FEWEST = 3;
export function bodyColliders(meshes) {
  const byJoint = new Map();
  for (const { positions, joints, weights, skip } of meshes) {
    for (let v = 0; v < positions.length / 3; v++) {
      if (skip && skip[v]) continue;
      let best = 0; for (let c = 1; c < 4; c++) if (weights[4 * v + c] > weights[4 * v + best]) best = c;
      if (weights[4 * v + best] < 0.5) continue;
      const j = joints[4 * v + best], list = byJoint.get(j) ?? [];
      list.push(positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]); byJoint.set(j, list);
    }
  }
  const ids = [...byJoint.keys()].sort((a, b) => a - b), out = { joints: [], ends: [], radii: [] };
  for (const j of ids) { const c = capsuleOf(byJoint.get(j)); if (c) { out.joints.push(j); out.ends.push(...c.a, ...c.b); out.radii.push(...c.r); } }
  return { joints: Int32Array.from(out.joints), ends: Float64Array.from(out.ends), radii: Float64Array.from(out.radii) };
}
function capsuleOf(p) {
  const n = p.length / 3; if (n < FEWEST) return null;
  const c = [0, 0, 0]; for (let i = 0; i < n; i++) for (let e = 0; e < 3; e++) c[e] += p[3 * i + e] / n;
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) for (let r = 0; r < 3; r++) for (let s = 0; s < 3; s++) m[3 * r + s] += (p[3 * i + r] - c[r]) * (p[3 * i + s] - c[s]);
  let axis = [0.577, 0.577, 0.577];
  for (let k = 0; k < 32; k++) { const a = [0, 1, 2].map((r) => m[3 * r] * axis[0] + m[3 * r + 1] * axis[1] + m[3 * r + 2] * axis[2]), l = Math.hypot(a[0], a[1], a[2]) || 1; axis = [a[0] / l, a[1] / l, a[2] / l]; }
  let lo = Infinity, hi = -Infinity; const along = [], off = [];
  for (let i = 0; i < n; i++) {
    const d = [p[3 * i] - c[0], p[3 * i + 1] - c[1], p[3 * i + 2] - c[2]], t = d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2];
    lo = Math.min(lo, t); hi = Math.max(hi, t); along.push(t); off.push(Math.hypot(d[0] - axis[0] * t, d[1] - axis[1] * t, d[2] - axis[2] * t));
  }
  return { a: [0, 1, 2].map((e) => c[e] + axis[e] * lo), b: [0, 1, 2].map((e) => c[e] + axis[e] * hi), r: taper(along, off, lo, hi) };
}
// the radius at lo and hi: a line fitted by least squares, each slice weighted by its points, to the distance most of
// each slice's points lie within (one radius when too few slices hold enough)
function taper(along, off, lo, hi) {
  const within = (list) => { list.sort((a, b) => a - b); return list[Math.min(list.length - 1, Math.floor(list.length * MOST_WITHIN))]; };
  const step = (hi - lo) / SLICES || 1, slices = Array.from({ length: SLICES }, () => ({ t: 0, offs: [] }));
  along.forEach((t, i) => { const s = slices[Math.min(SLICES - 1, Math.floor((t - lo) / step))]; s.t += t; s.offs.push(off[i]); });
  const fit = slices.filter((s) => s.offs.length >= SLICE_FEWEST).map((s) => ({ w: s.offs.length, t: s.t / s.offs.length, r: within(s.offs) }));
  if (fit.length < 2) { const r = within([...off]); return [r, r]; }
  const W = fit.reduce((a, s) => a + s.w, 0), mt = fit.reduce((a, s) => a + s.w * s.t, 0) / W, mr = fit.reduce((a, s) => a + s.w * s.r, 0) / W;
  const slope = fit.reduce((a, s) => a + s.w * (s.t - mt) * (s.r - mr), 0) / (fit.reduce((a, s) => a + s.w * (s.t - mt) ** 2, 0) || 1);
  return [lo, hi].map((t) => Math.max(1e-3, mr + slope * (t - mt)));
}
