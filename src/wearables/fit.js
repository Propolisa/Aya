// A Wearable fitted to a Body in its bind pose, as garment pipelines fit a pattern to an avatar: its mesh subdivided
// (Catmull-Clark, its UVs kept) and evened to cells, posed from the skeleton it was made over onto the Body's, wrapped onto
// a smoothed copy of the Body's surface it covers at an offset and relaxed, so its rest shape is smooth; skinned from that
// surface; its openings found and held; and the Body's vertices under it found. Plain arrays, no engine: a page, a worker or Node fit
// the same. A mesh: { positions, uvs, arms, indices, quads } (mesh.js); a Body surface: { positions, indices, joints,
// weights } in bind space, as one mesh of the Body's.
import { weld } from '../geometry/cloth/asset.js';
import { surfaceOf } from './surface.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => scale(a, 1 / (Math.hypot(...a) || 1)), at = (p, i) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];

// ---- subdivision: its faces (quads from their pairs of triangles), each level a Catmull-Clark step on its welded
// positions with its UVs and arm shares carried linearly, a vertex for each position and UV the new faces pair
const facesOf = (m) => {
  const I = m.indices, out = [];
  if (m.quads) for (let t = 0; t < I.length; t += 6) out.push([I[t], I[t + 1], I[t + 2], I[t + 5]]);
  else for (let t = 0; t < I.length; t += 3) out.push([I[t], I[t + 1], I[t + 2]]);
  return out;
};
export function subdivided(mesh, levels = 1) {
  let m = mesh;
  for (let k = 0; k < levels; k++) m = catmullClark(m);
  return m;
}
function catmullClark(m) {
  const faces = facesOf(m), { of, count: W } = weld(m.positions), P = new Float64Array(3 * W), A = new Float64Array(4 * W);
  for (let v = 0; v < of.length; v++) { for (let e = 0; e < 3; e++) P[3 * of[v] + e] = m.positions[3 * v + e]; for (let e = 0; e < 4; e++) A[4 * of[v] + e] = m.arms[4 * v + e]; }
  const edges = new Map(), list = [], edgeOf = (a, b) => edges.get(Math.min(a, b) * W + Math.max(a, b));
  faces.forEach((f, fi) => f.forEach((v, k) => {
    const a = of[v], b = of[f[(k + 1) % f.length]], key = Math.min(a, b) * W + Math.max(a, b);
    if (!edges.has(key)) { edges.set(key, list.length); list.push({ a, b, faces: [] }); }
    list[edges.get(key)].faces.push(fi);
  }));
  const E = list.length, F = faces.length, N = W + E + F, Q = new Float64Array(3 * N), QA = new Float64Array(4 * N);
  const mean = (ids, src, n, into, o) => { for (const i of ids) for (let e = 0; e < n; e++) into[n * o + e] += src[n * i + e] / ids.length; };
  faces.forEach((f, fi) => { mean(f.map((v) => of[v]), P, 3, Q, W + E + fi); mean(f.map((v) => of[v]), A, 4, QA, W + E + fi); });
  const fsum = new Float64Array(3 * W), fcount = new Int32Array(W), esum = new Float64Array(3 * W), ecount = new Int32Array(W), rim = Array.from({ length: W }, () => []);
  faces.forEach((f, fi) => f.forEach((v) => { for (let e = 0; e < 3; e++) fsum[3 * of[v] + e] += Q[3 * (W + E + fi) + e]; fcount[of[v]]++; }));
  list.forEach(({ a, b, faces: fs }, i) => {
    const o = W + i, inside = fs.length === 2;
    for (let e = 0; e < 3; e++) {
      const mid = (P[3 * a + e] + P[3 * b + e]) / 2;
      Q[3 * o + e] = inside ? (P[3 * a + e] + P[3 * b + e] + Q[3 * (W + E + fs[0]) + e] + Q[3 * (W + E + fs[1]) + e]) / 4 : mid;
      esum[3 * a + e] += mid; esum[3 * b + e] += mid;
    }
    for (let e = 0; e < 4; e++) QA[4 * o + e] = (A[4 * a + e] + A[4 * b + e]) / 2;
    ecount[a]++; ecount[b]++;
    if (!inside) { rim[a].push(b); rim[b].push(a); }
  });
  for (let a = 0; a < W; a++) {
    const n = ecount[a];
    for (let e = 0; e < 3; e++) {
      const p = P[3 * a + e];
      Q[3 * a + e] = rim[a].length === 2 ? (P[3 * rim[a][0] + e] + 6 * p + P[3 * rim[a][1] + e]) / 8 : rim[a].length ? p : (fsum[3 * a + e] / fcount[a] + (2 * esum[3 * a + e]) / n + (n - 3) * p) / n;
    }
    for (let e = 0; e < 4; e++) QA[4 * a + e] = A[4 * a + e];
  }
  // (the new faces, a vertex each position and UV)
  const out = { positions: [], uvs: [], arms: [], indices: [] }, made = new Map();
  const vertex = (q, u, v) => {
    const key = `${q}|${Math.round(u * 1e6)}|${Math.round(v * 1e6)}`;
    if (!made.has(key)) { made.set(key, out.positions.length / 3); out.positions.push(Q[3 * q], Q[3 * q + 1], Q[3 * q + 2]); out.uvs.push(u, v); out.arms.push(QA[4 * q], QA[4 * q + 1], QA[4 * q + 2], QA[4 * q + 3]); }
    return made.get(key);
  };
  const uv = (v) => [m.uvs[2 * v], m.uvs[2 * v + 1]], mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  faces.forEach((f, fi) => {
    const n = f.length, fuv = f.map(uv).reduce((s, x) => [s[0] + x[0] / n, s[1] + x[1] / n], [0, 0]);
    for (let k = 0; k < n; k++) {
      const v = f[k], next = f[(k + 1) % n], prev = f[(k + n - 1) % n];
      const c = [vertex(of[v], ...uv(v)), vertex(W + edgeOf(of[v], of[next]), ...mid(uv(v), uv(next))), vertex(W + E + fi, ...fuv), vertex(W + edgeOf(of[prev], of[v]), ...mid(uv(prev), uv(v)))];
      out.indices.push(c[0], c[1], c[2], c[0], c[2], c[3]);
    }
  });
  return { ...m, positions: Float64Array.from(out.positions), uvs: Float64Array.from(out.uvs), arms: Float64Array.from(out.arms), indices: Uint32Array.from(out.indices), quads: true };
}

// ---- evening: the places of a trim's thin rows, its lip and its fabric folded under join into cells of cloth (CELL of the
// median edge), as doubled fabric flips over as it moves and thin rows follow what they are fitted to too loosely: along
// the shortest edges first, while the mesh stays one surface (the link condition, the outside a neighbour at a rim)
const CELL = 0.6, OUTSIDE = -1;
export function evened(m) {
  const { of, count } = weld(m.positions), near = neighboursOf(of, count, m.indices), rim = rimsOf(of, count, m.indices), P = new Float64Array(3 * count), A = new Float64Array(4 * count);
  for (let v = 0; v < of.length; v++) { P.set(at(m.positions, v), 3 * of[v]); A.set(m.arms.subarray(4 * v, 4 * v + 4), 4 * of[v]); }
  const apart = (a, b) => Math.hypot(...sub(at(P, a), at(P, b))), edges = near.flatMap((list, a) => Array.from(list, (b) => [a, b, apart(a, b)])).filter(([a, b]) => a < b).sort((x, y) => x[2] - y[2]), cell = CELL * edges[edges.length >> 1][2];
  const cellOf = Int32Array.from({ length: count }, (_, i) => i), places = Array.from({ length: count }, (_, i) => [i]), links = near.map((list, i) => new Set(rim[i].length ? [...list, OUTSIDE] : list));
  for (const [a, b, length] of edges) {
    if (length > cell) break;
    const i = cellOf[a], j = cellOf[b]; if (i === j) continue;
    const shared = [...links[i]].filter((k) => links[j].has(k)).length, fits = places[i].every((p) => places[j].every((q) => apart(p, q) <= cell));
    if (shared !== 2 || !fits) continue;
    for (const k of links[j]) if (k !== i) { links[i].add(k); links[k]?.delete(j); links[k]?.add(i); }
    links[i].delete(j); places[i].push(...places[j]);
    for (const p of places[j]) cellOf[p] = i;
  }
  const positions = new Float64Array(m.positions.length), arms = new Float64Array(m.arms.length), indices = [];
  const middle = (own, all, n) => Array.from({ length: n }, (_, e) => own.reduce((s, p) => s + all[n * p + e], 0) / own.length);
  for (let v = 0; v < of.length; v++) { const own = places[cellOf[of[v]]]; positions.set(middle(own, P, 3), 3 * v); arms.set(middle(own, A, 4), 4 * v); }
  for (let t = 0; t < m.indices.length; t += 3) { const corners = m.indices.subarray(t, t + 3); if (new Set(Array.from(corners, (v) => cellOf[of[v]])).size === 3) indices.push(...corners); }
  return { ...m, positions, arms, indices: Uint32Array.from(indices) };
}

// ---- posing: from the joints it was made over (`from`) onto a Body's (`to`), each by Aya's names in their own space.
// Its torso by the frame of hips, neck and shoulders (scaled to the Body's length and width), each arm bone turned and
// stretched from its joint onto the Body's, its vertices by their share of each arm bone
const ARM_BONES = [['LeftShoulder', 'LeftElbow'], ['LeftElbow', 'LeftWrist'], ['RightShoulder', 'RightElbow'], ['RightElbow', 'RightWrist']];
export const POSED_BY = ['Hips', 'Neck', ...new Set(ARM_BONES.flat())];
function frameOf(j) {
  const up = sub(j.Neck, j.Hips), wide = sub(j.LeftShoulder, j.RightShoulder), u = unit(up), side = unit(sub(wide, scale(u, dot(wide, u))));
  return { origin: j.Hips, axes: [side, u, cross(side, u)], sizes: [Math.hypot(...wide), Math.hypot(...up)] };
}
// the turn taking unit a onto unit b, as a function of a vector (Rodrigues)
function turn(a, b) {
  const axis = cross(a, b), s = Math.hypot(...axis), c = dot(a, b);
  if (s < 1e-9) return c > 0 ? (v) => v : (v) => scale(v, -1);
  const k = scale(axis, 1 / s);
  return (v) => add(add(scale(v, c), scale(cross(k, v), s)), scale(k, dot(k, v) * (1 - c)));
}
export function reposed(m, to) {
  const from = m.joints, f = frameOf(from), t = frameOf(to), wide = t.sizes[0] / f.sizes[0], long = t.sizes[1] / f.sizes[1], deep = (wide + long) / 2;
  const torso = (p) => { const d = sub(p, f.origin), l = [dot(d, f.axes[0]) * wide, dot(d, f.axes[1]) * long, dot(d, f.axes[2]) * deep]; return add(t.origin, add(add(scale(t.axes[0], l[0]), scale(t.axes[1], l[1])), scale(t.axes[2], l[2]))); };
  const bones = ARM_BONES.map(([head, tail]) => {
    const a = sub(from[tail], from[head]), b = sub(to[tail], to[head]), along = unit(a), r = turn(along, unit(b)), stretch = Math.hypot(...b) / Math.hypot(...a);
    return (p) => { const d = sub(p, from[head]), x = dot(d, along); return add(to[head], r(add(scale(along, x * stretch), scale(sub(d, scale(along, x)), wide)))); };
  });
  const n = m.positions.length / 3, out = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) {
    const p = at(m.positions, i), shares = [0, 1, 2, 3].map((k) => m.arms[4 * i + k]), rest = Math.max(0, 1 - shares.reduce((s, w) => s + w, 0));
    let q = scale(torso(p), rest);
    shares.forEach((w, k) => { if (w > 0) q = add(q, scale(bones[k](p), w)); });
    out.set(q, 3 * i);
  }
  return { ...m, positions: out };
}
// its lengths fitted to what it covers (`points`, xyz flat), as posed on joints `to`: its torso stretched along the
// spine to span what it covers between the shoulders (collar to hem), each arm along itself to reach as far toward
// the wrist (its cuff), each part by its share
const SLEEVE = 0.15;
export function lengthsFitted(m, points, to, longer = 0) {
  const n = m.positions.length / 3, k = points.length / 3, out = Float64Array.from(m.positions), share = (i, s) => m.arms[4 * i + s] + m.arms[4 * i + s + 1];
  const span = (count, take, along) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < count; i++) { const x = take(i); if (x !== null) { lo = Math.min(lo, x); hi = Math.max(hi, x); } } return [lo, hi]; };
  const { origin, axes: [side, up], sizes: [width] } = frameOf(to), across = (p) => Math.abs(dot(sub(p, origin), side)) < width / 2, height = (p) => dot(sub(p, origin), up);
  const [clo, chi] = span(k, (i) => (across(at(points, i)) ? height(at(points, i)) : null));
  const [glo, ghi] = span(n, (i) => (share(i, 0) + share(i, 2) < 0.5 && across(at(out, i)) ? height(at(out, i)) : null));
  const lift = (x) => clo - longer + ((x - glo) * (chi - clo + longer)) / (ghi - glo) - x, shoulder = height(to.LeftShoulder);
  for (let i = 0; i < n; i++) {
    const arm = Math.min(1, share(i, 0) + share(i, 2)), d = (1 - arm) * lift(height(at(out, i))) + arm * lift(shoulder);
    out.set(add(at(out, i), scale(up, d)), 3 * i);
  }
  for (const [s, from, toward] of [[0, to.LeftShoulder, to.LeftWrist], [2, to.RightShoulder, to.RightWrist]]) {
    const a = unit(sub(toward, from)), reach = (p) => { const d = sub(p, from), t = dot(d, a); return t > 0 && Math.hypot(...sub(d, scale(a, t))) < SLEEVE ? t : null; };
    const [, cmax] = span(k, (i) => reach(at(points, i))), [, gmax] = span(n, (i) => (share(i, s) > 0.5 ? reach(at(out, i)) : null)), stretch = cmax / gmax;
    for (let i = 0; i < n; i++) { const t = dot(sub(at(out, i), from), a), w = share(i, s); if (t > 0 && w > 0) out.set(add(at(out, i), scale(a, t * (stretch - 1) * w)), 3 * i); }
  }
  return { ...m, positions: out };
}

// ---- a welded surface's neighbours, area weighted vertex normals, and smoothing
export function neighboursOf(of, count, indices) {
  const sets = Array.from({ length: count }, () => new Set());
  for (let t = 0; t < indices.length; t += 3) for (let k = 0; k < 3; k++) { const a = of[indices[t + k]], b = of[indices[t + (k + 1) % 3]]; if (a !== b) { sets[a].add(b); sets[b].add(a); } }
  return sets.map((s) => Int32Array.from(s));
}
export function normalsOf(positions, indices, count = positions.length / 3, of = null) {
  const n = new Float64Array(3 * count), id = (v) => (of ? of[v] : v);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t + k]), face = cross(sub(at(positions, b), at(positions, a)), sub(at(positions, c), at(positions, a)));
    for (const v of [a, b, c]) for (let e = 0; e < 3; e++) n[3 * id(v) + e] += face[e];
  }
  for (let i = 0; i < count; i++) n.set(unit(at(n, i)), 3 * i);
  return n;
}
// Taubin's smoothing (a step in, then out), which takes away detail without shrinking the whole
function smoothed(P, near, iterations, pinned = null) {
  let p = Float64Array.from(P);
  const step = (factor) => {
    const next = Float64Array.from(p);
    for (let i = 0; i < near.length; i++) {
      if (pinned?.[i] || !near[i].length) continue;
      for (let e = 0; e < 3; e++) { let s = 0; for (const j of near[i]) s += p[3 * j + e]; next[3 * i + e] += factor * (s / near[i].length - p[3 * i + e]); }
    }
    p = next;
  };
  for (let k = 0; k < iterations; k++) { step(0.5); step(-0.53); }
  return p;
}

// ---- what it covers: each connected piece of the Body's meshes (a garment of its own, a part of its skin) most of whose
// vertices are skinned mostly by the joints of the areas it hides; that surface smoothed, for its shape without creases
export function coveredBy(body, inAreas) {
  const { positions, indices, joints, weights } = body, n = positions.length / 3, { of, count } = weld(positions);
  const parent = Int32Array.from({ length: count }, (_, i) => i), find = (x) => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
  for (let t = 0; t < indices.length; t += 3) for (let k = 1; k < 3; k++) parent[find(of[indices[t + k]])] = find(of[indices[t]]);
  const votes = new Map();
  for (let v = 0; v < n; v++) {
    let k = 0; for (let c = 1; c < 4; c++) if (weights[4 * v + c] > weights[4 * v + k]) k = c;
    const r = find(of[v]), [yes, all] = votes.get(r) ?? [0, 0]; votes.set(r, [yes + (inAreas(joints[4 * v + k]) ? 1 : 0), all + 1]);
  }
  return Uint8Array.from({ length: n }, (_, v) => { const [yes, all] = votes.get(find(of[v])); return yes * 2 > all ? 1 : 0; });
}
export function coveredSurface(body, covered, smoothing) {
  const { positions, indices } = body, n = positions.length / 3, keep = [];
  for (let t = 0; t < indices.length; t += 3) if (covered[indices[t]] && covered[indices[t + 1]] && covered[indices[t + 2]]) keep.push(indices[t], indices[t + 1], indices[t + 2]);
  const { of, count } = weld(positions), welded = new Float64Array(3 * count);
  for (let v = 0; v < n; v++) welded.set(at(positions, v), 3 * of[v]);
  const smooth = smoothed(welded, neighboursOf(of, count, keep), smoothing), soft = new Float64Array(3 * n);
  for (let v = 0; v < n; v++) soft.set(at(smooth, of[v]), 3 * v);
  const triangles = Uint32Array.from(keep);
  return { ...body, soft, triangles, normals: normalsOf(soft, triangles, count, of), of };
}

// ---- the fit: drawn toward the covered surface's smoothed shape, `offset` out along its normal, by a smooth field of
// moves (non-rigid ICP: each vertex toward its nearest point there, and each point there pulling its nearest vertex, so a
// sleeve keeps its tube as it settles into another, each pair only where both face within ALIKE, so an opening hangs past
// the covered one's fold or cap instead of following it under), stiff at first and looser
// each round but never loose enough to take on the folds under it; then relaxed `relax` times along itself, so its
// triangles even out, and smoothed as many times without shrinking, its openings' rims along themselves
const ROUNDS = 10, STIFF = 80, LOOSE = 12, ALIKE = Math.cos(Math.PI / 4);
export function wrapped(m, covered, { offset, relax }) {
  const { of, count } = weld(m.positions), near = neighboursOf(of, count, m.indices), rim = rimsOf(of, count, m.indices), triangles = weldedTriangles(of, m.indices);
  const surface = surfaceOf(covered.soft, covered.triangles), P = new Float64Array(3 * count);
  for (let v = 0; v < of.length; v++) P.set(at(m.positions, v), 3 * of[v]);
  const points = [...new Set(Array.from(covered.triangles, (v) => covered.of[v]))], where = new Float64Array(3 * covered.of.length);
  covered.of.forEach((w, v) => where.set(at(covered.soft, v), 3 * w));
  for (let round = 0; round < ROUNDS; round++) {
    const move = new Float64Array(3 * count), pulls = new Float64Array(count), normals = normalsOf(P, triangles), alike = (a, b) => dot(a, b) > ALIKE;
    for (let i = 0; i < count; i++) {
      const c = surface.closest(P[3 * i], P[3 * i + 1], P[3 * i + 2]); if (c.triangle < 0) continue;
      const nc = surfaceNormal(covered, c); if (!alike(nc, at(normals, i))) continue;
      move.set(sub(add(c.point, scale(nc, offset)), at(P, i)), 3 * i); pulls[i] = 1;
    }
    const garment = surfaceOf(P, triangles);
    for (const w of points) {
      const q = at(where, w), c = garment.closest(...q); if (c.triangle < 0) continue;
      const t = c.triangle, j = triangles[3 * t + [c.u, c.v, c.w].indexOf(Math.max(c.u, c.v, c.w))], nq = unit(at(covered.normals, w));
      if (!alike(nq, at(normals, j))) continue;
      const d = sub(add(q, scale(nq, offset)), at(P, j));
      for (let e = 0; e < 3; e++) move[3 * j + e] += d[e];
      pulls[j]++;
    }
    for (let i = 0; i < count; i++) if (pulls[i]) for (let e = 0; e < 3; e++) move[3 * i + e] /= pulls[i];
    const field = smoothedField(move, near, Math.max(LOOSE, Math.round(STIFF / (round + 1))));
    for (let i = 0; i < 3 * count; i++) P[i] += field[i];
  }
  const along = near.map((list, i) => (rim[i].length ? Int32Array.from(rim[i]) : list));
  for (let k = 0; k < relax; k++) {
    const normals = normalsOf(P, triangles), next = Float64Array.from(P);
    for (let i = 0; i < count; i++) {
      const d = [0, 1, 2].map((e) => { let s = 0; for (const j of along[i]) s += P[3 * j + e]; return 0.5 * (s / along[i].length - P[3 * i + e]); }), n = at(normals, i), tangent = rim[i].length ? d : sub(d, scale(n, dot(d, n)));
      for (let e = 0; e < 3; e++) next[3 * i + e] += tangent[e];
    }
    P.set(next);
  }
  P.set(smoothed(P, along, relax));
  const positions = new Float64Array(m.positions.length);
  for (let v = 0; v < of.length; v++) positions.set(at(P, of[v]), 3 * v);
  return { ...m, positions, welded: { of, count, near, rim } };
}
const weldedTriangles = (of, indices) => Uint32Array.from(indices, (v) => of[v]);
// a field of moves averaged over neighbours `passes` times: the wider, the more rigidly the whole moves
export function smoothedField(move, near, passes) {
  let f = move;
  for (let k = 0; k < passes; k++) {
    const next = new Float64Array(f.length);
    for (let i = 0; i < near.length; i++) for (let e = 0; e < 3; e++) { let s = f[3 * i + e]; for (const j of near[i]) s += f[3 * j + e]; next[3 * i + e] = s / (near[i].length + 1); }
    f = next;
  }
  return f;
}
const surfaceNormal = (s, c) => {
  const t = c.triangle, [a, b, d] = [0, 1, 2].map((k) => s.of[s.triangles[3 * t + k]]);
  return unit(add(add(scale(at(s.normals, a), c.u), scale(at(s.normals, b), c.v)), scale(at(s.normals, d), c.w)));
};
// each welded vertex's neighbours along the mesh's open edges (its openings' rims)
function rimsOf(of, count, indices) {
  const uses = new Map(), rim = Array.from({ length: count }, () => []);
  for (let t = 0; t < indices.length; t += 3) for (let k = 0; k < 3; k++) { const a = of[indices[t + k]], b = of[indices[t + (k + 1) % 3]], key = Math.min(a, b) * count + Math.max(a, b); uses.set(key, (uses.get(key) ?? 0) + 1); }
  for (const [key, n] of uses) if (n === 1) { const a = Math.floor(key / count), b = key % count; rim[a].push(b); rim[b].push(a); }
  return rim;
}

// ---- its skin: each vertex the covered surface's joints and weights where it lies over it, smoothed `passes` times
// over its neighbours, the four strongest kept
export function skinned(m, covered, passes = 4) {
  const { of, count, near } = m.welded, surface = surfaceOf(covered.soft, covered.triangles), maps = new Array(count);
  for (let v = 0; v < of.length; v++) {
    const i = of[v]; if (maps[i]) continue;
    const c = surface.closest(m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]), map = new Map();
    [c.u, c.v, c.w].forEach((b, k) => { const s = covered.triangles[3 * c.triangle + k]; for (let e = 0; e < 4; e++) map.set(covered.joints[4 * s + e], (map.get(covered.joints[4 * s + e]) ?? 0) + b * covered.weights[4 * s + e]); });
    maps[i] = map;
  }
  let now = maps;
  for (let k = 0; k < passes; k++) now = now.map((map, i) => {
    const next = new Map(); for (const [j, w] of map) next.set(j, w / 2);
    for (const n of near[i]) for (const [j, w] of now[n]) next.set(j, (next.get(j) ?? 0) + w / 2 / near[i].length);
    return next;
  });
  const joints = new Float32Array(4 * of.length), weights = new Float32Array(4 * of.length);
  for (let v = 0; v < of.length; v++) {
    const best = [...now[of[v]]].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = best.reduce((s, [, w]) => s + w, 0) || 1;
    best.forEach(([j, w], k) => { joints[4 * v + k] = j; weights[4 * v + k] = w / sum; });
  }
  return { joints, weights };
}

// ---- its openings: each rim loop's vertices (welded), named by the Body's joint nearest its middle
const OPENINGS = { collar: ['Neck', 'Head'], cuffs: ['LeftWrist', 'RightWrist', 'LeftElbow', 'RightElbow'], hem: ['Hips', 'LeftHip', 'RightHip'] };
export function openingsOf(m, to) {
  const { rim } = m.welded, seen = new Set(), loops = [], P = weldedPositions(m);
  for (let s = 0; s < rim.length; s++) {
    if (!rim[s].length || seen.has(s)) continue;
    const loop = [], stack = [s];
    while (stack.length) { const i = stack.pop(); if (seen.has(i)) continue; seen.add(i); loop.push(i); stack.push(...rim[i]); }
    const middle = scale(loop.reduce((c, i) => add(c, at(P, i)), [0, 0, 0]), 1 / loop.length);
    const name = Object.entries(OPENINGS).map(([opening, js]) => [opening, Math.min(...js.filter((j) => to[j]).map((j) => Math.hypot(...sub(middle, to[j]))))]).sort((a, b) => a[1] - b[1])[0][0];
    loops.push({ opening: name, vertices: loop });
  }
  return loops;
}
const weldedPositions = (m) => { const P = new Float64Array(3 * m.welded.count); m.welded.of.forEach((i, v) => P.set(at(m.positions, v), 3 * i)); return P; };
// where it rests on the shoulders: its places facing up within STEEP of level as it hangs (its positions there) with none of
// it over them (OVER m higher, within BESIDE across), as an armpit's folds have
const STEEP = Math.cos((35 * Math.PI) / 180), OVER = 0.03, BESIDE = 0.02;
export function shouldersOf(m, hanging) {
  const { of, count } = m.welded, normals = normalsOf(hanging, m.indices, count, of), P = weldedPositions({ ...m, positions: hanging }), all = [...Array(count).keys()];
  const covered = (i) => all.some((j) => P[3 * j + 1] > P[3 * i + 1] + OVER && Math.hypot(P[3 * j] - P[3 * i], P[3 * j + 2] - P[3 * i + 2]) < BESIDE);
  return { opening: 'shoulders', vertices: all.filter((i) => normals[3 * i + 1] > STEEP && !covered(i)) };
}
// A body's figure, by the half width between its shoulders, down from them: a `bust` standing that far out (m), on each
// side round and fullest at BUST (across, down), easing out ABOVE it further than BELOW and BESIDE it, as weight hangs; and
// drawn in by `waist` (m) at WAIST, easing out by RIBS over it and HIPS under it, SIDES of that at its sides and SPINE of it
// at the back
const BUST = [0.44, 0.86], ABOVE = 0.52, BELOW = 0.3, ACROSS = 0.36, WAIST = 1.72, RIBS = 0.55, HIPS = 0.6, SIDES = 0.5, SPINE = 0.3;
export function figured(positions, normals, to, { bust, waist }) {
  if (!bust && !waist) return positions;
  const { LeftShoulder: l, RightShoulder: r, Hips: hips } = to, half = Math.abs(l[0] - r[0]) / 2, middle = scale(add(l, r), 0.5), out = Float64Array.from(positions), hump = (y, over, under) => Math.exp(-((y / (y < 0 ? over : under)) ** 2));
  for (let i = 0; i < out.length; i += 3) {
    const x = (out[i] - middle[0]) / half, y = (middle[1] - out[i + 1]) / half, facing = Math.max(0, normals[i + 2]); if (Math.abs(x) > 1) continue;
    const full = Math.min(1, [-1, 1].reduce((s, side) => s + Math.exp(-(((x - side * BUST[0]) / ACROSS) ** 2)), 0));
    const inward = waist * hump(y - WAIST, RIBS, HIPS), ahead = out[i + 2] - hips[2], far = Math.hypot(out[i] - middle[0], ahead) || 1;
    out[i] -= (SIDES * inward * (out[i] - middle[0])) / far; out[i + 2] += bust * hump(y - BUST[1], ABOVE, BELOW) * full * Math.min(1, 2 * facing) - (inward * ahead * (ahead < 0 ? SPINE : 1)) / far;
  }
  return out;
}
// how far each vertex may move, as a share of the cloth's Max Distance: at each place that holds, as far as it slides
// there, up to its held distance along the cloth, then easing to all of it at its reach
export function pinsOf(m, loops, holds) {
  const { of, count, near } = m.welded, P = weldedPositions(m), free = new Float64Array(count).fill(1);
  for (const { opening, held = 0, reach, slide = 0 } of holds) {
    const d = new Float64Array(count).fill(Infinity), queue = [];
    for (const l of loops) if (l.opening === opening) for (const i of l.vertices) { d[i] = 0; queue.push(i); }
    // (Dijkstra over the edges, a plain scan: the meshes are small)
    const done = new Uint8Array(count);
    while (queue.length) {
      let best = 0; for (let k = 1; k < queue.length; k++) if (d[queue[k]] < d[queue[best]]) best = k;
      const i = queue.splice(best, 1)[0]; if (done[i]) continue; done[i] = 1;
      if (d[i] > reach) continue;
      for (const j of near[i]) { const dj = d[i] + Math.hypot(...sub(at(P, i), at(P, j))); if (dj < d[j]) { d[j] = dj; queue.push(j); } }
    }
    for (let i = 0; i < count; i++) { const x = Math.min(1, Math.max(0, d[i] - held) / (reach - held)); free[i] = Math.min(free[i], slide + (1 - slide) * x * x); }
  }
  return Float64Array.from(of, (i) => free[i]);
}
