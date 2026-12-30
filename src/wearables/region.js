// A Wearable made from a region of a Body's mesh, as a quiver baked into a model is (wearables.extract): the pieces a
// selection picks, kept as that mesh's vertices with its fingerprint, so a changed model is reported rather than cut
// wrong. Worn, the region is its mesh as the model has it, rigid on its bone or cloth held at its seams, and the Body
// leaves it out. Plain arrays: the page, a worker and Node alike.
import { meshPieces } from '../motion/pieces.js';
import { boneNamed, chainsOf } from '../motion/bones.js';
import { mapOf } from '../motion/skeleton.js';
import { weld, bodyColliders } from '../geometry/cloth/asset.js';
import { neighboursOf, pinsOf } from './fit.js';

const BEHIND = -0.15, SMALL = 16, SEAM = 0.03, NONE = { joints: new Int32Array(0), ends: new Float64Array(0), radii: new Float64Array(0) };

// a mesh's vertex count and a hash of its positions, to a hundredth of a millimetre
export function fingerprintOf(positions) {
  let h = 0x811c9dc5;
  for (let i = 0; i < positions.length; i++) { h ^= Math.round(positions[i] * 1e5); h = Math.imul(h, 0x01000193); }
  return `${positions.length / 3}:${(h >>> 0).toString(16)}`;
}

// The selection rules, each of a model's pieces ({ id, vertices, centre, bone }) and pointsOf(id) (a piece's vertices'
// places): the pieces it picks and its items, each a list of piece ids. The quiver: of the pieces a chest bone moves
// behind the back, the largest, and the small ones as its arrows, each lower piece (a shaft) paired with the upper one
// (its fletching) its line passes nearest, the nearest first, in order across.
export const RULES = {
  quiver(pieces, pointsOf) {
    const behind = pieces.filter((p) => p.bone?.startsWith('Chest') && p.centre[2] < BEHIND), thin = behind.filter((p) => p.vertices < SMALL);
    const body = behind.filter((p) => p.vertices >= SMALL).sort((a, b) => b.vertices - a.vertices)[0];
    const ys = thin.map((p) => p.centre[1]), mid = (Math.min(...ys) + Math.max(...ys)) / 2, shafts = thin.filter((p) => p.centre[1] < mid), tops = thin.filter((p) => p.centre[1] >= mid);
    const pairs = shafts.flatMap((s) => { const line = lineOf(pointsOf(s.id)); return tops.map((t) => [s, t, line(t.centre)]); }).sort((a, b) => a[2] - b[2]), paired = new Map(), used = new Set();
    for (const [s, t] of pairs) if (!paired.has(s) && !used.has(t)) { paired.set(s, t); used.add(t); }
    const items = shafts.sort((a, b) => a.centre[0] - b.centre[0]).map((s) => [s.id, paired.get(s)?.id].filter(Boolean));
    return { pieces: [body?.id, ...items.flat()].filter(Boolean), items };
  },
};
// how far a point lies from the line through a piece's two points farthest apart
function lineOf(points) {
  let a = points[0], b = points[0];
  for (const p of points) for (const q of points) if (dist(p, q) > dist(a, b)) [a, b] = [p, q];
  const u = b.map((v, e) => v - a[e]), l = Math.hypot(...u) || 1;
  return (p) => { const d = p.map((v, e) => v - a[e]), t = d.reduce((s, v, e) => s + (v * u[e]) / l, 0); return Math.hypot(...d.map((v, e) => v - (t * u[e]) / l)); };
}
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

// each skin joint's canonical bone: its own, else its nearest mapped parent's
function canonicalOf({ names, parents }) {
  const map = mapOf(chainsOf({ names, parents }));
  return (j) => { for (let b = j; b >= 0; b = parents[b]) if (map[names[b]]) return map[names[b]]; return null; };
}
// the joint that moves most of these vertices
function mostOf({ joints, weights }, vertices) {
  const count = new Map();
  for (const v of vertices) { let k = 0; for (let c = 1; c < 4; c++) if (weights[4 * v + c] > weights[4 * v + k]) k = c; count.set(joints[4 * v + k], (count.get(joints[4 * v + k]) ?? 0) + 1); }
  return [...count].sort((a, b) => b[1] - a[1])[0][0];
}

// A Wearable's region values from a model's skinned meshes ([{ name, positions, indices, joints, weights }]) and its
// skeleton ({ names, parents }): the pieces picked (ids "<mesh>:<n>" as meshPieces gives them) and a rule's, on one mesh;
// rigid: bound wholly to the bone that moves most of it; held by: the Wearable it hangs from, whose region it is held to
// where it comes within SEAM of it, those seams moving with that Wearable's bone. { source, items, seams, bone }
export function extracted(meshes, skeleton, { pieces = [], rule = '', rigid = false, heldBy = null }) {
  const canonical = canonicalOf(skeleton), found = meshPieces(meshes.map((m) => ({ ...m, bone: canonical })));
  if (rule && !RULES[rule]) throw new Error(`no rule "${rule}"; there are ${Object.keys(RULES).join(', ')}`);
  const pointsOf = (id) => { const m = meshes[+id.split(':')[0]]; return found.members(id).map((v) => [m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]]); };
  const ruled = rule ? RULES[rule](found.list, pointsOf) : { pieces: [], items: [] }, picked = [...new Set([...ruled.pieces, ...pieces])];
  if (!picked.length) throw new Error('The selection picks no pieces');
  const k = picked[0].split(':')[0];
  if (picked.some((id) => id.split(':')[0] !== k)) throw new Error('The pieces picked lie on more than one mesh');
  const mesh = meshes[+k], vertices = picked.flatMap((id) => found.members(id)).sort((a, b) => a - b);
  if (!mesh || !vertices.length) throw new Error(`No pieces ${picked.join(', ')} on this model`);
  const near = heldBy?.source.mesh === mesh.name ? heldBy.source.vertices : [], at = (v) => [mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]];
  const seams = vertices.filter((v) => near.some((u) => Math.hypot(...at(v).map((x, e) => x - mesh.positions[3 * u + e])) < SEAM));
  return { source: { mesh: mesh.name, vertices, fingerprint: fingerprintOf(mesh.positions) }, items: ruled.items.map((ids) => ids.flatMap((id) => found.members(id))), seams,
    bone: rigid ? skeleton.names[mostOf(mesh, vertices)] : heldBy?.bone ?? '' };
}

// A region Wearable worn (wornFrom, as worn.js wornOn gives a fitted one): its mesh as the model has it, its joints and
// weights the model's but where its bone binds it, held at its seams by its holds (rigid: held whole), the Body's
// vertices it hides, no look but the model's, its items in its own vertices, and (rigid) a capsule fitted to the rest of
// it on its bone, for cloth to keep off
export function regionOn(body, wearable) {
  const { source } = wearable, mesh = body.meshes.find((m) => m.name === source.mesh);
  if (!mesh) throw new Error(`It was taken from the mesh "${source.mesh}", which this model does not have: extract it again`);
  const now = fingerprintOf(mesh.positions);
  if (now !== source.fingerprint) throw new Error(`It was taken from "${source.mesh}" as it was (${source.fingerprint}); the model's is now ${now}: extract it again`);
  const n = mesh.positions.length / 3, local = new Int32Array(n).fill(-1), count = source.vertices.length;
  source.vertices.forEach((v, k) => (local[v] = k));
  const indices = [];
  for (let t = 0; t < mesh.indices.length; t += 3) if (local[mesh.indices[t]] >= 0 && local[mesh.indices[t + 1]] >= 0 && local[mesh.indices[t + 2]] >= 0) indices.push(local[mesh.indices[t]], local[mesh.indices[t + 1]], local[mesh.indices[t + 2]]);
  const take = (a, size) => { const out = new Float32Array(size * count); source.vertices.forEach((v, k) => out.set(a.subarray(size * v, size * v + size), size * k)); return out; };
  const positions = take(mesh.positions, 3), joints = take(mesh.joints, 4), weights = take(mesh.weights, 4), rigid = wearable.simulation === 'none';
  const bone = wearable.bone ? boneNamed(body.skeleton, wearable.bone) : -1;
  if (wearable.bone && bone < 0) throw new Error(`This model has no bone "${wearable.bone}"`);
  const seams = new Set(wearable.seams.map((v) => local[v]).filter((k) => k >= 0)), bound = (k) => (rigid || seams.has(k)) && bone >= 0;
  for (let k = 0; k < count; k++) if (bound(k)) { joints.set([bone, 0, 0, 0], 4 * k); weights.set([1, 0, 0, 0], 4 * k); }
  const out = { positions, uvs: mesh.uvs ? take(mesh.uvs, 2) : new Float32Array(2 * count), indices: Uint32Array.from(indices), normals: take(mesh.normals, 3), joints, weights,
    pins: rigid ? new Float32Array(count) : Float32Array.from(heldAt(positions, indices, seams, wearable.holds)), relaxed: Float32Array.from(positions), layers: new Float32Array(0) };
  const hidden = new Uint8Array(n); source.vertices.forEach((v) => (hidden[v] = 1));
  const items = wearable.items.map((item) => item.map((v) => local[v]).filter((k) => k >= 0)), skip = new Uint8Array(count);
  for (const item of items) for (const k of item) skip[k] = 1;
  return { mesh: out, hidden: { [mesh.name]: hidden }, under: NONE, colliders: rigid ? bodyColliders([{ ...out, skip }]) : NONE, look: null, rigid, items };
}
// how free each vertex is, held at its seams as the holds of the Seams opening say
function heldAt(positions, indices, seams, holds) {
  const { of, count } = weld(positions), m = { positions, welded: { of, count, near: neighboursOf(of, count, indices) } };
  return pinsOf(m, [{ opening: 'seams', vertices: [...new Set([...seams].map((k) => of[k]))] }], holds.filter((h) => h.opening === 'seams'));
}
