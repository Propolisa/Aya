// GNM's head (Google LLC, Apache 2.0) from its full model, as the mocap engines read it (read: a model file's name to its
// bytes): its skin over the face laid on the canonical face (eye widths, x to the face's left, y up), as
// scripts/gnm-light.mjs keeps it light, and a GNM expression as a cage's offsets.
import { gnmFile } from '../mocap/engines.js';
import { CANONICAL, IRISES, meshType, qrot } from './face-cage.js';
import { turnBetween } from './turn.js';

export const EXPRESSIONS = 383;
const text = new TextDecoder(), json = async (bytes) => JSON.parse(text.decode(await bytes));

// GNM's arrays by name, each a Float32Array over the one buffer
async function loaded(read) {
  const [meta, mesh, bin] = await Promise.all([json(read(gnmFile('gnm/gnm.json'))), json(read(gnmFile('gnm/mesh.json'))), read(gnmFile('gnm/gnm.bin'))]);
  const arrays = Object.fromEntries(Object.entries(meta.arrays).map(([name, { offset, shape }]) => [name, new Float32Array(bin, offset, shape.reduce((a, b) => a * b, 1))]));
  return { arrays, vertices: meta.arrays.template.shape[0], skin: mesh.parts.skin.map((i) => mesh.remap[i]) };
}

// the similarity taking points `a` onto `b` (pairs): p -> s R (p - ca) + cb
function similarity(a, b) {
  const mean = (ps) => [0, 1, 2].map((k) => ps.reduce((s, p) => s + p[k], 0) / ps.length), ca = mean(a), cb = mean(b);
  const A = a.map((p) => p.map((v, k) => v - ca[k])), Bc = b.map((p) => p.map((v, k) => v - cb[k])), q = turnBetween(A, Bc);
  const s = A.reduce((t, p, i) => t + qrot(q, p).reduce((u, v, k) => u + v * Bc[i][k], 0), 0) / A.reduce((t, p) => t + p[0] ** 2 + p[1] ** 2 + p[2] ** 2, 0);
  return { q, s, ca, cb, at: (p) => qrot(q, p.map((v, k) => v - ca[k])).map((v, k) => s * v + cb[k]) };
}
const nearest = (p, ps) => { let best = 0, d = Infinity; ps.forEach((q, i) => { const e = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2; if (e < d) { d = e; best = i; } }); return best; };

// The cage mesh type of GNM's head: `vertices` its points' GNM vertices, `basis` the expression basis, `place` the
// similarity laying GNM's space on the canonical face
export async function gnmCage(read) {
  const { arrays, vertices, skin } = await loaded(read), T = arrays.template, J = arrays.template_joints;
  const point = (v) => [T[3 * v], T[3 * v + 1], T[3 * v + 2]], skinVerts = [...new Set(skin)], skinPoints = skinVerts.map(point);
  // (laid on from the irises and the nose's tip, then each MediaPipe point and its nearest skin vertex, a few times)
  const eyes = [2, 3].map((j) => [J[3 * j], J[3 * j + 1], J[3 * j + 2]]).sort((a, b) => a[0] - b[0]);
  const tip = skinPoints.reduce((best, p) => (p[2] > best[2] ? p : best));
  let place = similarity([...eyes, tip], [CANONICAL[IRISES.Right], CANONICAL[IRISES.Left], CANONICAL[1]]);
  const face = CANONICAL.slice(0, 468);
  for (let i = 0; i < 4; i++) {
    const laid = skinPoints.map(place.at);
    place = similarity(face.map((p) => skinPoints[nearest(p, laid)]), face);
  }
  // (the whole head's skin, down its neck: what the face moves, under the chin too)
  const keep = skinVerts, index = new Map(keep.map((v, i) => [v, i]));
  const canonical = keep.map((v) => place.at(point(v)));
  const triangles = [];
  for (let t = 0; t < skin.length; t += 3) if (index.has(skin[t]) && index.has(skin[t + 1]) && index.has(skin[t + 2])) triangles.push([index.get(skin[t]), index.get(skin[t + 1]), index.get(skin[t + 2])]);
  return meshType('gnm', 'GNM head', canonical, triangles, { vertices: Int32Array.from(keep), basis: arrays.expression_basis, template: T, count: vertices, place });
}

// A GNM expression (383 coefficients) as the cage's offsets: canonical frame, eye widths, xyz per point
export function gnmOffsets(head, expression, out = new Float32Array(head.vertices.length * 3)) {
  const { vertices, basis, count, place } = head, n = vertices.length, d = new Float64Array(3 * n), stride = count * 3;
  for (let k = 0; k < EXPRESSIONS; k++) {
    const e = expression[k]; if (!e || Math.abs(e) < 1e-5) continue;
    const row = k * stride;
    for (let i = 0; i < n; i++) { const b = row + 3 * vertices[i]; d[3 * i] += e * basis[b]; d[3 * i + 1] += e * basis[b + 1]; d[3 * i + 2] += e * basis[b + 2]; }
  }
  for (let i = 0; i < n; i++) { const m = qrot(place.q, [d[3 * i], d[3 * i + 1], d[3 * i + 2]]); out[3 * i] = place.s * m[0]; out[3 * i + 1] = place.s * m[1]; out[3 * i + 2] = place.s * m[2]; }
  return out;
}

