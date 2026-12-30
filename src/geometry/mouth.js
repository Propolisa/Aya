// Procedural Mouth: GNM's teeth, gums and tongue (clips/gnm-head.js) set in the mouth the face cage finds, seen only
// through the lips' opening as procedural eyes are through theirs: a cap over the opening marks where it is seen, the cap
// clears the depth there so a dark mouth draws over whatever the model has inside, and the teeth and tongue in it, moved by the face's GNM
// expression as GNM moves its own (the jaw opening, the tongue).
import { z } from 'zod';
import { MEDIAPIPE, cageFrame, deformCage, inverse3, normalsOf, qrot, seamSides, weldOf } from '../clips/face-cage.js';
import { GNM, INSIDE } from '../clips/gnm-head.js';
import { gnmExpressions, jawSides, movesOf } from '../clips/gnm-face.js';
import { turnBetween } from '../clips/turn.js';
import { defineGeometry } from './registry.js';

const B = () => globalThis.BABYLON, C = () => B().Constants, MARK = 0x40;
const Colour = (title, description) => z.string().regex(/^#[0-9a-f]{6}$/i).meta({ title, description, subtype: 'color' });
// MediaPipe's inner lip line, from the right corner along the upper lip and back along the lower, and the mouth's points
// a Character's mouth is found from; its chin
const LIPS = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];
const MOUTH = [61, 291, 0, 17, 13, 14, 37, 267, 84, 314, 2, 164], CHIN = 152;
// how far ahead of the lips' edges the opening sits, in face sizes: just enough to stay before the skin it spans
const LINING = 0.004;
// how far behind her own lips' edges the opening sits, in face sizes, so her lips always cover it where they are
const BEHIND = 0.012;

// the similarity taking the canonical face's mouth onto the cage's (a cage of any mesh type): p -> s q p + t
function mouthPlace(cage, mesh) {
  const a = MOUTH.map((i) => mesh.canonical[mesh.from[i]]), b = MOUTH.map((i) => cage[mesh.from[i]]);
  const mean = (ps) => [0, 1, 2].map((k) => ps.reduce((s, p) => s + p[k], 0) / ps.length), ca = mean(a), cb = mean(b);
  const A = a.map((p) => p.map((v, k) => v - ca[k])), Bc = b.map((p) => p.map((v, k) => v - cb[k])), q = turnBetween(A, Bc);
  const s = Math.sqrt(Bc.reduce((t, p) => t + p[0] ** 2 + p[1] ** 2 + p[2] ** 2, 0) / A.reduce((t, p) => t + p[0] ** 2 + p[1] ** 2 + p[2] ** 2, 0));
  return { q, s, at: (p) => qrot(q, p.map((v, k) => v - ca[k])).map((v, k) => s * v + cb[k]) };
}
// a part's mesh: its points placed, its triangles
// a teeth part as its gum (its largest piece) and its teeth (the rest), each its points with its own triangles
const split = new WeakMap();
function gumsAndTeeth(part) {
  if (split.has(part)) return split.get(part);
  const t = part.triangles, root = Int32Array.from({ length: part.points.length / 3 }, (_, i) => i), find = (v) => { while (root[v] !== v) v = root[v] = root[root[v]]; return v; };
  for (let i = 0; i < t.length; i += 3) { root[find(t[i + 1])] = find(t[i]); root[find(t[i + 2])] = find(t[i]); }
  const count = new Map(); for (let v = 0; v < root.length; v++) count.set(find(v), (count.get(find(v)) ?? 0) + 1);
  const gum = [...count].reduce((a, b) => (b[1] > a[1] ? b : a))[0], pick = (isGum) => { const out = []; for (let i = 0; i < t.length; i += 3) if ((find(t[i]) === gum) === isGum) out.push(t[i], t[i + 1], t[i + 2]); return { ...part, triangles: out }; };
  const both = [pick(true), pick(false)]; split.set(part, both);
  return both;
}
// GNM's point at an inner lip's point (k: its place in LIPS), on its own lip where the jaw tells them apart: shut, the
// upper and lower lips' points meet
function lipOf(i, k) {
  const sides = jawSides(GNM), want = k === 0 || k === 10 ? 0 : k < 10 ? 1 : -1, at = GNM.canonical[GNM.from[i]];
  if (!sides || !want) return GNM.from[i];
  let best = GNM.from[i], bd = Infinity;
  GNM.canonical.forEach((q, g) => { if (sides[g] !== want) return; const d = Math.hypot(q[0] - at[0], q[1] - at[1], q[2] - at[2]); if (d < bd) { bd = d; best = g; } });
  return best;
}
// each INSIDE part's points at rest (flat, the model's space): from a cage's inside when it holds them all, else GNM's
// own laid by the mouth's place
function basesOf(inside, parts, at) {
  const flat = inside && (typeof inside[0] === 'number' ? inside : inside.flat()), counts = INSIDE.map((n) => parts[n].points.length), whole = flat?.length === counts.reduce((a, b) => a + b, 0);
  let from = 0;
  const laid = (pts) => { const out = new Float32Array(pts.length); for (let i = 0; i < pts.length; i += 3) out.set(at.at([pts[i], pts[i + 1], pts[i + 2]]), i); return out; };
  return Object.fromEntries(INSIDE.map((n, i) => { const out = whole ? Float32Array.from(flat.slice(from, from + counts[i])) : laid(parts[n].points); from += counts[i]; return [n, out]; }));
}
// The skin's lip edges where they meet (its upper lip's left to right, then its lower lip's back), each where the
// skin lies as played, in the model's space; null until the rig has bound the skin. The cap is made again over them.
function skinLips(part) {
  const cap = part.cap, rig = cap.bound?.faceRig; if (!rig?.cage || !rig.meshes || rig.mesh === MEDIAPIPE) return null;
  // (the skin is the mesh whose lips meet, found again as the cage is bound again)
  if (cap.lipsFor !== rig.cage || (cap.lips && cap.lips.binding !== cap.lips.skin.binding)) { cap.lipsFor = rig.cage; unlined(cap); cap.lips = null; for (const m of rig.meshes) if (!cap.lips && m.binding?.verts.length) cap.lips = lipsOf(rig, m, part.mesh); if (cap.lips) lined(cap); }
  const l = cap.lips; if (!l) return null;
  const skin = l.skin;
  const { rest, geom, out } = skin, inv = inverse3(Array.from(skin.into)), played = (v) => { const d = [0, 1, 2].map((k) => out[3 * v + k] - geom[3 * v + k]); return [0, 1, 2].map((r) => rest[3 * v + r] + inv[3 * r] * d[0] + inv[3 * r + 1] * d[1] + inv[3 * r + 2] * d[2]); };
  const edges = shut(Array.from(l.order, played), l.upper, rig.frame);
  cap.open = Math.max(0, partedBy(edges, l.upper, cap.box) - (l.modelled ??= partedBy(Array.from(l.order, (v) => [0, 1, 2].map((k) => rest[3 * v + k])), l.upper, cap.box)));
  return [...tucked(edges, l.upper, cap.box), past(edges[0], edges[edges.length - 1], -1, cap.box), past(edges[l.upper - 1], edges[l.upper], 1, cap.box)];
}
// how far apart the lips' edges are at most, face sizes
function partedBy(edges, upper, f) {
  const flat = edges.map((p) => inFrame(f, p)), lower = flat.slice(upper);
  return Math.max(...flat.slice(0, upper).map(([x, y]) => y - lower.reduce((a, q) => (Math.abs(q[0] - x) < Math.abs(a[0] - x) ? q : a))[1]));
}
// (the opening reaches a little behind each lip from its edge, less toward the corners, so no gap shows between them, and
// no farther ahead than its points beside, so none shows through a lip)
const TUCK = 0.03;
// (how thick the lips are before the teeth, about 4 mm)
const THICK = 0.05;
function tucked(edges, upper, f) {
  const flat = edges.map((p) => inFrame(f, p)), xs = flat.map((q) => q[0]), left = Math.min(...xs), right = Math.max(...xs);
  return edges.map((p, i) => { const by = Math.min(TUCK, 0.3 * Math.min(xs[i] - left, right - xs[i])), beside = [i - 1, i + 1].filter((j) => flat[j] && j < upper === i < upper), ahead = Math.max(0, ...beside.map((j) => flat[i][2] - flat[j][2])), up = qrot(f.q, [0, (i < upper ? by : -by) * f.size, -ahead * f.size]); return p.map((v, k) => v + up[k]); });
}
// (a point past a corner of the mouth, out and back from its lips' last points there, hidden in her cheek)
function past(a, b, side, f) {
  const q = inFrame(f, a.map((v, k) => (v + b[k]) / 2));
  return qrot(f.q, [q[0] + side * CELL * 3, q[1], q[2] - CELL * 4]).map((v, k) => v * f.size + f.centre[k]);
}
// (where the lower lip's edge has come up past the upper's, the lips are shut: it is set on the upper's there)
function shut(points, upper, f) {
  const back = [f.q[0], -f.q[1], -f.q[2], -f.q[3]], flat = points.map((p) => qrot(back, p.map((v, k) => v - f.centre[k])));
  const top = flat.slice(0, upper), at = (x) => { for (let i = 1; i < top.length; i++) if (x <= top[i][0]) { const t = (x - top[i - 1][0]) / (top[i][0] - top[i - 1][0] || 1); return top[i - 1][1] + Math.max(0, Math.min(1, t)) * (top[i][1] - top[i - 1][1]); } return top[top.length - 1][1]; };
  return points.map((p, i) => { if (i < upper) return p; const q = flat[i], y = at(q[0]); return q[1] <= y ? p : qrot(f.q, [q[0], y, q[2]]).map((v, k) => v + f.centre[k]); });
}
// (each lip's edge across the mouth as seen from ahead: per column the lowest point of the upper lip that faces ahead, the
// highest of the lower; ordered round the mouth)
function lipsOf(rig, skin, capMesh) {
  const indices = ownIndices(skin.mesh), { skin: side, rim } = seamSides(rig.cage, skin.rest, rig.mesh, indices).sides.find((s) => s.rim) ?? {}; if (!side) return null;
  const f = rig.frame, back = [f.q[0], -f.q[1], -f.q[2], -f.q[3]], turn = (d) => qrot(back, d), flat = (v) => turn([0, 1, 2].map((k) => skin.rest[3 * v + k] - f.centre[k])).map((u) => u / f.size);
  const normals = normalsOf(skin.rest, indices, f.centre), facing = (v) => turn([normals[3 * v], normals[3 * v + 1], normals[3 * v + 2]])[2] > 0.2;
  // (only points near the cage's lips: the lining behind them faces ahead too)
  const lips = LIPS.map((i) => turn([0, 1, 2].map((k) => rig.cage[rig.mesh.from[i]][k] - f.centre[k])).map((u) => u / f.size)), span = (k) => lips.map((q) => q[k]);
  const [left, right, low, high, deep] = [Math.min(...span(0)) - 0.08, Math.max(...span(0)) + 0.08, Math.min(...span(1)) - 0.06, Math.max(...span(1)) + 0.06, Math.min(...span(2)) - 0.08];
  const near = (q) => q[0] >= left && q[0] <= right && q[1] >= low && q[1] <= high && q[2] >= deep;
  // (a column with none at the edge itself left out: past both its neighbours, away from the other lip)
  const level = (s) => ([, q], i, all) => !all[i - 1] || !all[i + 1] || s * q[1] - Math.max(s * all[i - 1][1][1], s * all[i + 1][1][1]) < CELL;
  const front = (s) => { const best = new Map(); for (let v = 0; v < side.length; v++) if (side[v] === s && facing(v)) { const q = flat(v); if (!near(q)) continue; const b = Math.round(q[0] / 0.03); if (!best.has(b) || s * (best.get(b)[1][1] - q[1]) > 0) best.set(b, [v, q]); } return [...best.values()].sort((a, b) => a[1][0] - b[1][0]).filter(level(s)).map(([v]) => v); };
  const upper = front(1), lower = front(-1).reverse(); if (upper.length < 3 || lower.length < 3) return null;
  const order = Int32Array.from([...upper, ...lower]);
  const n = order.length;
  const U = upper.length, corners = [n, 0, n - 1, n + 1, U - 1, U];
  Object.assign(new (B().VertexData)(), { positions: new Array(3 * (n + 2)).fill(0), indices: [...zipped(upper.map(flat), lower.map(flat)), ...corners] }).applyToMesh(capMesh, true);
  return { skin, side, rim, binding: skin.binding, order, upper: upper.length };
}
// triangles joining the upper lip's edge (points left to right) to the lower's (right to left), across the mouth
function zipped(upper, lower) {
  const U = upper.length, L = lower.length, low = (j) => U + L - 1 - j, out = [];
  for (let i = 0, j = 0; i < U - 1 || j < L - 1;) {
    if (j === L - 1 || (i < U - 1 && upper[i + 1][0] < lower[L - 2 - j][0])) { out.push(i, i + 1, low(j)); i++; } else { out.push(i, low(j + 1), low(j)); j++; }
  }
  return out;
}
// The teeth's fronts as seen from ahead, in the cage's frame: per cell across the face, the front-most of the teeth and
// gums there (face sizes); `column` the front-most per column across, the arch's front; `height` their lowest and highest
const CELL = 0.02, GAP = 0.01, key = (x, y) => (x + 512) * 1024 + y + 512, cellOf = (q) => key(Math.floor(q[0] / CELL), Math.floor(q[1] / CELL));
function frontOf(meshes, f) {
  const cells = new Map(), column = new Map(), height = [Infinity, -Infinity];
  for (const mesh of meshes) {
    const P = mesh.getVerticesData('position');
    for (let i = 0; i < P.length; i += 3) {
      const q = inFrame(f, [P[i], P[i + 1], P[i + 2]]), k = cellOf(q), c = Math.floor(q[0] / CELL);
      if (!(cells.get(k) >= q[2])) cells.set(k, q[2]);
      if (!(column.get(c) >= q[2])) column.set(c, q[2]);
      height[0] = Math.min(height[0], q[1]); height[1] = Math.max(height[1], q[1]);
    }
  }
  return { cells, column, height };
}
const inFrame = (f, p) => qrot(f.back, p.map((v, k) => v - f.centre[k])).map((u) => u / f.size);
// (how far ahead a point must go to be clear of the teeth, in face sizes: the front-most of its cell and its neighbours,
// the cell its own, else where it is)
function behind(front, q, [x, y] = [Math.floor(q[0] / CELL), Math.floor(q[1] / CELL)]) {
  let z = -Infinity;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const c = front.cells.get(key(x + i, y + j)); if (c > z) z = c; }
  return z + GAP - q[2];
}
// Her lips' skin kept in front of the teeth as the cage moves it: each lip moved ahead, whole, per column across by as
// much as its deepest point there is behind the teeth where it is now, past how far behind them it is at rest, less with
// height away from that point (`into` turning the move into the mesh's own space). A smile slides the corners back
// along the arch, clear of the teeth there.
const REACH = 0.12;
function touchLips(cap, rig, m, moves) {
  const l = cap.lips; if (!l || l.skin !== m || !m.into || !cap.front) return;
  const t = (l.touch ??= touchingOf(l, cap, moves.length));
  deformCage(t.sub, rig.frame, moves, m.rest, t.at, null, t.turned, rig.mesh);
  const f = cap.box, M = m.into, deepest = new Map(), points = Array.from(t.sub.verts, (v) => inFrame(f, [t.at[3 * v], t.at[3 * v + 1], t.at[3 * v + 2]]));
  points.forEach((q, i) => { const d = behind(cap.front, q) - t.slack[i], k = `${t.side[i]},${Math.floor(q[0] / CELL)}`; if (d > 0 && !(deepest.get(k)?.[0] >= d)) deepest.set(k, [d, q[1]]); });
  if (!deepest.size) return;
  points.forEach((q, i) => {
    const x = q[0] / CELL - 0.5, c = Math.round(x); let d = 0;
    // (each column's push whole over it, gone two columns off)
    for (let n = -2; n <= 2; n++) { const [by, y] = deepest.get(`${t.side[i]},${c + n}`) ?? [0, 0]; d = Math.max(d, by * Math.exp(-(((q[1] - y) / REACH) ** 2)) * Math.min(1, Math.max(0, (2 - Math.abs(c + n - x)) / 1.5))); }
    if (!d) return;
    const v = t.sub.verts[i], [a, b, cz] = qrot(f.q, [0, 0, d * f.size]);
    for (let k = 0; k < 3; k++) m.out[3 * v + k] += M[3 * k] * a + M[3 * k + 1] * b + M[3 * k + 2] * cz;
  });
}
// (her lips' points across the teeth, before the arch's front at rest, the binding's entries for them alone)
function touchingOf(l, cap, count) {
  const b = l.binding, rest = l.skin.rest, js = [];
  b.verts.forEach((v, j) => { const q = inFrame(cap.box, [rest[3 * v], rest[3 * v + 1], rest[3 * v + 2]]), z = cap.still.column.get(Math.floor(q[0] / CELL)); if (l.side[v] && z !== undefined && q[2] > z - 2 * GAP) js.push(j); });
  // (how far behind the teeth each point already is at rest: never pushed for, so her rest is kept as modelled and the
  // push grows smoothly from it)
  const at = js.map((j) => { const v = b.verts[j]; return inFrame(cap.box, [rest[3 * v], rest[3 * v + 1], rest[3 * v + 2]]); });
  const slack = Float32Array.from(at, (q) => Math.max(0, behind(cap.still, q)));
  return { sub: subBinding(b, js), side: Int8Array.from(js, (j) => l.side[b.verts[j]]), slack, at: Float32Array.from(rest), turned: new Float32Array(count) };
}
const subBinding = (b, js) => ({ verts: Int32Array.from(js, (j) => b.verts[j]), tri: Int32Array.from(js, (j) => b.tri[j]), bary: Float32Array.from(js.flatMap((j) => [b.bary[3 * j], b.bary[3 * j + 1], b.bary[3 * j + 2]])), weight: Float32Array.from(js, (j) => b.weight[j]) });
// Her own mouth's lining, not drawn while the mouth is (its triangles left out of her skin's), so only her lips are ever
// before the opening: what lies behind her lips' edges or faces back into the mouth, from where her lips meet deep
// inside; her skin's own triangles, kept on it to put back
const ownIndices = (mesh) => mesh.metadata?.ownIndices ?? mesh.getIndices();
function lined(cap) {
  const { skin, side, rim, order, upper } = cap.lips, mesh = skin.mesh, own = ownIndices(mesh), rest = skin.rest, n = rest.length / 3, f = cap.box;
  const flat = Array.from({ length: n }, (_, v) => inFrame(f, [rest[3 * v], rest[3 * v + 1], rest[3 * v + 2]])), edge = Array.from(order, (v) => flat[v]), left = Math.min(...edge.map((e) => e[0])), right = Math.max(...edge.map((e) => e[0]));
  // (how far ahead a point and a triangle face, outward as the skin's normals)
  const normals = normalsOf(rest, own, f.centre), facing = (v) => qrot(f.back, [normals[3 * v], normals[3 * v + 1], normals[3 * v + 2]]), faces = (v) => facing(v)[2];
  // (how far ahead each lip's own edge lies at x)
  const lips = [edge.slice(0, upper), edge.slice(upper).reverse()], edgeAt = (lip, x) => { const i = Math.max(1, lip.findIndex((e) => e[0] >= x)), [a, b] = [lip[i - 1], lip[i]]; return a[2] + Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0] || 1))) * (b[2] - a[2]); };
  const flatFace = ([a, b, c]) => (flat[b][0] - flat[a][0]) * (flat[c][1] - flat[a][1]) - (flat[b][1] - flat[a][1]) * (flat[c][0] - flat[a][0]);
  const triangles = []; for (let t = 0; t < own.length; t += 3) triangles.push([own[t], own[t + 1], own[t + 2]]);
  const wound = Math.sign(triangles.reduce((a, t) => a + (t.every((v) => side[v] && faces(v) > 0.2) ? Math.sign(flatFace(t)) : 0), 0));
  // (past the mouth's corners, what faces back across the mouth)
  const inner = Uint8Array.from(side, (s, v) => { const q = flat[v]; if (!s) return 0; if (q[0] < left || q[0] > right) return facing(v)[0] * Math.sign(q[0]) < -0.1; return q[2] < edgeAt(lips[s > 0 ? 0 : 1], q[0]) - 2 * GAP || faces(v) < -0.1; });
  // (over her skin, points split at a seam of its texture as one)
  const same = weldOf(flat.flat(), own);
  const next = Array.from({ length: n }, () => []); for (const t of triangles) for (let a = 0; a < 3; a++) next[same[t[a]]].push(same[t[(a + 1) % 3]], same[t[(a + 2) % 3]]);
  const lining = new Uint8Array(n), todo = [], take = (v) => { if (!lining[v] && inner[v]) { lining[v] = 1; todo.push(v); } };
  for (let v = 0; v < n; v++) if (rim[v] && inner[v]) take(same[v]);
  while (todo.length) next[todo.pop()].forEach(take);
  const hidden = (t) => { const on = t.filter((v) => lining[same[v]]).length; return on === 3 || (on > 0 && wound * flatFace(t) < 0); };
  mesh.metadata = { ...mesh.metadata, ownIndices: own }; mesh.setIndices(triangles.filter((t) => !hidden(t)).flat());
  cap.within = withinOf(mesh);
}
// the inner side of her skin, seen through her mouth, dark: the skin drawn again, its outer side culled, before the opening
function withinOf(skin) {
  const mesh = skin.clone('skin within', skin.parent), material = new (B().StandardMaterial)('skin within', skin.getScene());
  Object.assign(material, { disableLighting: true, emissiveColor: B().Color3.FromArray(DARK), alpha: 0.999, forceDepthWrite: true, backFaceCulling: true, cullBackFaces: false, sideOrientation: skin.material.sideOrientation });
  return Object.assign(mesh, { material, alphaIndex: 1009, isPickable: false });
}
function unlined(cap) {
  cap.within?.dispose(false, true); cap.within = null;
  const mesh = cap.lips?.skin.mesh, own = mesh?.metadata?.ownIndices; if (!own) return;
  mesh.setIndices(own); delete mesh.metadata.ownIndices;
}
// (how far into the mouth, behind its front teeth, its light falls to a third: a cavity's own shadow, face sizes)
const FALL = 0.15;
// (a tooth's tint from its gum line, where dentin shows through warm, to its edge, translucent and grey; its crown's
// height in face sizes)
const NECK = [1, 0.95, 0.86], EDGE = [0.86, 0.9, 0.95], CROWN = 0.11;
// (enamel scatters light within a tooth, so its faces up and down are lit nearer to its front: how much of their own way
// they are lit by)
const SCATTER = 0.35;
// a part's mesh, each point shaded by how deep in the mouth (the frame `box`) it is behind `front`, and tinted by `tint`
function partMesh(name, points, triangles, scene, box, front, tint = null) {
  const mesh = new (B().Mesh)(name, scene), normals = [], colors = [];
  B().VertexData.ComputeNormals(points, triangles, normals, { useRightHandedSystem: true });
  if (tint) { const ahead = qrot(box.q, [0, 0, 1 - SCATTER]); normals.forEach((v, i) => { normals[i] = v * SCATTER + ahead[i % 3]; }); }
  for (let i = 0; i < points.length; i += 3) { const p = [points[i], points[i + 1], points[i + 2]], lit = Math.exp(-Math.max(0, front - inFrame(box, p)[2]) / FALL); colors.push(...(tint?.(p) ?? [1, 1, 1]).map((c) => c * lit), 1); }
  Object.assign(new (B().VertexData)(), { positions: points, indices: triangles, normals, colors }).applyToMesh(mesh, true);
  return mesh;
}
const CAP_VERTEX = 'precision highp float; attribute vec3 position; uniform mat4 worldViewProjection; void main() { gl_Position = worldViewProjection * vec4(position, 1.0); }';
const CAP_FRAGMENT = 'precision highp float; void main() { gl_FragColor = vec4(0.0); }';
// (the mouth's inside where no light falls)
const DARK = [0.05, 0.02, 0.02];
const FAR_FRAGMENT = `precision highp float; void main() { gl_FragDepth = 0.99999; gl_FragColor = vec4(${DARK.join()}, 1.0); }`;
// the cap marking the opening, the mouth's dark inside, and its parts' material: seen only where the cap marked
function materials(scene, s) {
  // (the cap marks the opening where nothing of the face is before it; then, where it marked, all is dark, its depth the far
  // plane, so the parts draw over the model's own lining but never over its lips)
  const capOf = (name, fragmentSource, depth, write, func, op) => {
    const m = new (B().ShaderMaterial)(name, scene, { vertexSource: CAP_VERTEX, fragmentSource }, { attributes: ['position'], uniforms: ['worldViewProjection'], needAlphaBlending: true });
    Object.assign(m, { disableColorWrite: !write, backFaceCulling: false, depthFunction: depth, disableDepthWrite: !write, forceDepthWrite: write });
    Object.assign(m.stencil, { enabled: true, func, funcRef: MARK, funcMask: MARK, mask: MARK, opStencilFail: C().KEEP, opDepthFail: C().KEEP, opStencilDepthPass: op });
    return m;
  };
  const cap = capOf('mouth opening', CAP_FRAGMENT, C().LEQUAL, false, C().ALWAYS, C().REPLACE), far = capOf('mouth far', FAR_FRAGMENT, C().ALWAYS, true, C().EQUAL, C().KEEP);
  // (lit less the deeper in the mouth they are: `shade` of the light; wound as glTF's, so the other side culled)
  const seen = (name, colour, roughness, depth, shade = 1) => {
    const m = new (B().PBRMaterial)(name, scene);
    Object.assign(m, { metadata: { shade }, directIntensity: shade, environmentIntensity: shade, albedoColor: B().Color3.FromHexString(colour), metallic: 0, roughness, transparencyMode: 2, alpha: 1, forceDepthWrite: true, backFaceCulling: true, cullBackFaces: false, depthFunction: depth });
    Object.assign(m.stencil, { enabled: true, func: C().EQUAL, funcRef: MARK, funcMask: MARK, mask: 0, opStencilFail: C().KEEP, opDepthFail: C().KEEP, opStencilDepthPass: C().KEEP });
    return m;
  };
  // (the inside: its far side only, behind the teeth)
  const inside = seen('mouth inside', s.inside, 1, C().ALWAYS);
  return { cap, far, inside, teeth: seen('teeth', s.teeth, 0.3, C().LEQUAL, 0.85), gums: seen('gums', s.gums, 0.45, C().LEQUAL, 0.6), tongue: seen('tongue', s.tongue, 0.6, C().LEQUAL, 0.7) };
}

// a tooth point's tint by how far it lies from its jaw's gum (`points` the jaw's, the gum's triangles naming its own)
function crownTint(points, gums, size) {
  const gum = [...new Set(gums.triangles)].map((v) => [points[3 * v], points[3 * v + 1], points[3 * v + 2]]);
  return (p) => { const d = Math.min(...gum.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]))) / size, t = Math.min(1, d / CROWN) ** 2; return NECK.map((c, k) => c + (EDGE[k] - c) * t); };
}

defineGeometry({
  kind: 'mouth', label: 'Procedural Mouth', cage: true,
  dispose({ parts }) { const cap = parts[0]?.cap; cap?.bound?.faceRig?.after.delete(cap.follow); unlined(cap ?? {}); },
  describe: "Set GNM's teeth, gums and tongue in the mouth the face cage finds, seen through the lips as they part, the lower jaw turning as the face's chin drops",
  settings: z.object({
    size: z.number().min(0.6).max(1.4).default(1).meta({ title: 'Size', description: 'The teeth and tongue against the size that fits the mouth', step: 0.01, precision: 2 }),
    depth: z.number().min(-0.3).max(0.3).default(0).meta({ title: 'Depth', description: 'How far forward the teeth sit, in eye widths', step: 0.01, precision: 2 }),
    teeth: Colour('Teeth', 'The teeth colour').default('#d6ccb9'),
    gums: Colour('Gums', 'The gums colour').default('#c27a78'),
    tongue: Colour('Tongue', 'The tongue colour').default('#b45a5e'),
    inside: Colour('Inside', "The mouth's dark inside").default('#2a1012'),
  }),
  parts({ cage, inside: fitted, mesh, settings, scene, place, bound }) {
    if (!GNM) return [];
    const { parts } = GNM, at = mouthPlace(cage, mesh), m = materials(scene, settings), forward = qrot(at.q, [0, 0, settings.depth * at.s]);
    // (each part's points about the mouth's middle, scaled by size; lower ones turned about the hinge as the jaw opens)
    const middle = MOUTH.slice(0, 4).map((i) => mesh.canonical[mesh.from[i]]).reduce((a, p) => a.map((v, k) => v + p[k] / 4), [0, 0, 0]);
    // (each part where GNM fitted it with the cage, else GNM's own laid in the mouth; GNM's moves turned into the mouth's place)
    // (GNM's moves turned into the model as the cage's frame turns them, as the skin's are)
    const bases = basesOf(fitted, parts, at), pivot = at.at(middle), frame = cageFrame(cage, mesh);
    const placed = (base, moved = null) => { const out = new Float32Array(base.length); for (let i = 0; i < base.length; i += 3) { const m = moved ? qrot(frame.q, [moved[i], moved[i + 1], moved[i + 2]]) : [0, 0, 0]; for (let k = 0; k < 3; k++) out[i + k] = pivot[k] + (base[i + k] + frame.size * m[k] - pivot[k]) * settings.size + forward[k]; } return out; };
    const identity = { at: [0, 0, 0], across: [1, 0, 0], up: [0, 1, 0], ahead: [0, 0, 1], size: 1 }, box = { ...frame, back: [frame.q[0], -frame.q[1], -frame.q[2], -frame.q[3]] };
    const incisors = placed(bases.upper_teeth_and_gums), front = Math.max(...Array.from({ length: incisors.length / 3 }, (_, i) => inFrame(box, [incisors[3 * i], incisors[3 * i + 1], incisors[3 * i + 2]])[2]));
    const made = (name, part, base, material, tint) => {
      const mesh3 = partMesh(name, placed(base), part.triangles, scene, box, front, tint);
      Object.assign(mesh3, { material, alphaIndex: 1012, isPickable: false }); place(mesh3, identity);
      return { mesh: mesh3, part, base, moves: new Float32Array(part.points.length) };
    };
    // (the opening: a fan over the inner lips from their middle, moved as the face moves them)
    // (the rim at rest where the cage's lips meet, moved as GNM moves each lip's own points)
    const lips = LIPS.map((i, k) => lipOf(i, k)), rim = LIPS.map((i) => cage[mesh.from[i]]), centre = rim.reduce((a, p) => a.map((v, k) => v + p[k] / rim.length), [0, 0, 0]);
    const cap = new (B().Mesh)('mouth opening', scene);
    Object.assign(new (B().VertexData)(), { positions: [...centre, ...rim.flat()], indices: rim.flatMap((_, i) => [0, 1 + i, 1 + ((i + 1) % rim.length)]) }).applyToMesh(cap, true);
    // (always drawn: its points change each frame, its bounds do not follow them)
    Object.assign(cap, { material: m.cap, alphaIndex: 1010, isPickable: false, alwaysSelectAsActiveMesh: true }); place(cap, identity);
    const far = Object.assign(cap.clone('mouth far', cap.parent), { material: m.far, alphaIndex: 1010.5 });
    // (the dark inside: a sphere behind the teeth, wider than the mouth)
    const inside = B().MeshBuilder.CreateSphere('mouth inside', { diameter: 1, segments: 12 }, scene);
    Object.assign(inside, { material: m.inside, alphaIndex: 1011, isPickable: false });
    place(inside, { ...identity, at: at.at(middle.map((v, k) => v + [0, -0.05, -0.45][k])), size: 0.9 * at.s });
    const under = lips.map((g) => GNM.vertices[g]);
    const jaws = ['upper', 'lower'].flatMap((jaw) => { const n = `${jaw}_teeth_and_gums`, [gums, teeth] = gumsAndTeeth(parts[n]); return [made(`${jaw} gums`, gums, bases[n], m.gums), made(`${jaw} teeth`, teeth, bases[n], m.teeth, crownTint(placed(bases[n]), gums, frame.size))]; });
    const teeth = jaws.map((j) => j.mesh);
    return [{ cap: { rim, frame: at, under, moves: new Float32Array(3 * LIPS.length), bound, lips: null, teeth, box, still: frontOf(teeth, box) }, placed, mesh: cap }, { mesh: far }, { mesh: inside },
      ...jaws,
      made('tongue', parts.tongue, bases.tongue, m.tongue)];
  },
  draw({ parts }, look) {
    const placed = parts[0]?.placed, x = gnmExpressions(), c = look.components; if (!placed) return look.face;
    for (const p of parts) if (p.part && x && (c || p.moved)) { p.mesh.updateVerticesData('position', placed(p.base, c ? movesOf(x, c, p.part.gnm, p.moves) : null)); p.moved = !!c; }
    const cap = parts[0].cap, rig = cap.bound?.faceRig;
    // (her lips kept in front of the teeth as they are now)
    cap.front = frontOf(cap.teeth, cap.box);
    if (rig) rig.touch = (m, moves) => touchLips(cap, rig, m, moves);
    const opened = () => {
      // (the skin's own lip edges as the cage moves them, else the cage's inner lips as GNM moves them)
      const { rim, frame, under } = cap, lips = skinLips(parts[0]), m = !lips && c && x ? movesOf(x, c, under, cap.moves) : null;
      const moved = lips ?? rim.map((q, n) => (m ? q.map((v, k) => v + frame.s * qrot(frame.q, [m[3 * n], m[3 * n + 1], m[3 * n + 2]])[k]) : q));

      // (a little ahead of the lips, so the lining just inside them is drawn over)
      const out = qrot(frame.q, [0, 0, (lips ? -BEHIND : LINING) * frame.s]), ahead = (q) => q.map((v, k) => v + out[k]);
      // (lit through her lips' opening, a slit as deep as they are thick)
      if (lips) for (const { mesh: { material } } of parts) if (material.metadata) material.directIntensity = material.environmentIntensity = (material.metadata.shade * cap.open) / Math.hypot(cap.open, THICK);
      parts[0].mesh.updateVerticesData('position', lips ? moved.flatMap(ahead) : [...ahead(moved[5].map((v, k) => (v + moved[15][k]) / 2)), ...moved.flatMap(ahead)]);
    };
    opened();
    if (rig) { rig.after.delete(cap.follow); rig.after.add((cap.follow = opened)); }
    return look.face;
  },
});
