// A MakeHuman garment as a Wearable's mesh file (public/wearables): its OBJ in metres with its UVs, its quads kept as
// pairs of triangles for subdivision, its own textures at 1024 px, the joints of MakeHuman's default skeleton (on the
// base mesh it was made over) under Aya's names, and each vertex's share of each arm's upper and lower bone from
// MakeHuman's default weights through its .mhclo binding, so a Wearable can be posed onto any Body. A group of the base
// mesh itself (helper-tights, its smooth body suit) is taken from the hip joints up, with a plain undershirt painted on:
// its colour, armholes and neckline. Credit and licence go in the file's asset extras.
// Usage: node scripts/import-wearable.mjs <garment.mhclo | group> <base.obj> <default.mhskel> <default_weights.mhw> <out.glb> <json credit> [texture.png] [normal.png]
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const [clothFile, baseFile, skelFile, weightsFile, out, credit, texture, normal] = process.argv.slice(2);
if (!credit) throw new Error('usage: node scripts/import-wearable.mjs <garment.mhclo | group> <base.obj> <default.mhskel> <default_weights.mhw> <out.glb> <json credit> [texture.png] [normal.png]');
const DM = 0.1, SIZE = 1024;

const lines = (file) => readFileSync(file, 'utf8').split('\n').map((l) => l.trim().split(/\s+/));
const vertices = (file) => lines(file).filter((p) => p[0] === 'v').map((p) => p.slice(1, 4).map(Number));

// the base mesh's joints (each the middle of its vertices), by Aya's names for the bones they start
const BONES = { Hips: 'spine05', Chest: 'spine03', Neck: 'neck01', Head: 'head', LeftCollar: 'clavicle.L', LeftShoulder: 'upperarm01.L', LeftElbow: 'lowerarm01.L', LeftWrist: 'wrist.L',
  RightCollar: 'clavicle.R', RightShoulder: 'upperarm01.R', RightElbow: 'lowerarm01.R', RightWrist: 'wrist.R', LeftHip: 'upperleg01.L', RightHip: 'upperleg01.R' };
const base = vertices(baseFile), skel = JSON.parse(readFileSync(skelFile, 'utf8'));
const jointAt = (name) => { const at = skel.joints[skel.bones[name].head]; return [0, 1, 2].map((e) => (at.reduce((s, i) => s + base[i][e], 0) / at.length) * DM); };
const joints = Object.fromEntries(Object.entries(BONES).map(([aya, mh]) => [aya, jointAt(mh)]));

// each base vertex's share of each arm bone (left upper, left lower, right upper, right lower), the rest the torso's
// (of its weights' sum, which is a half for some of the base mesh's own helpers)
const ARMS = [/^upperarm0\d\.L$/, /^(lowerarm0\d|wrist|metacarpal\d|finger\d-\d)\.L$/, /^upperarm0\d\.R$/, /^(lowerarm0\d|wrist|metacarpal\d|finger\d-\d)\.R$/];
const share = new Float64Array(4 * base.length), total = new Float64Array(base.length);
for (const [bone, pairs] of Object.entries(JSON.parse(readFileSync(weightsFile, 'utf8')).weights)) {
  const arm = ARMS.findIndex((r) => r.test(bone));
  for (const [b, w] of pairs) { total[b] += w; if (arm >= 0) share[4 * b + arm] += w; }
}
for (let i = 0; i < share.length; i++) share[i] /= total[i >> 2] || 1;
// the garment's binding to the base mesh (.mhclo): each vertex on a base triangle by weights, or on one base vertex
const group = clothFile.endsWith('.mhclo') ? null : clothFile, clo = group ? [] : lines(clothFile), objFile = group ? baseFile : clothFile.replace(/[^\\/]*$/, '') + clo.find((p) => p[0] === 'obj_file')[1];
const bound = group ? base.map((_, i) => [i]) : clo.slice(clo.findIndex((p) => p[0] === 'verts') + 1).filter((p) => p.length === 9 || (p.length === 1 && /^\d+$/.test(p[0]))).map((p) => p.map(Number));
const sharesOf = (b) => { const out = [0, 0, 0, 0], at = b.length === 1 ? [[b[0], 1]] : [0, 1, 2].map((k) => [b[k], b[3 + k]]); for (const [i, w] of at) for (let a = 0; a < 4; a++) out[a] += share[4 * i + a] * w; return out; };

// the garment: a vertex each position and UV it pairs, glTF's v down
const v = [], vt = [];
let faces = [], within = null;
for (const p of lines(objFile)) {
  if (p[0] === 'g') within = p[1];
  else if (p[0] === 'v') v.push(p.slice(1, 4).map((x) => Number(x) * DM));
  else if (p[0] === 'vt') vt.push([Number(p[1]), 1 - Number(p[2])]);
  else if (p[0] === 'f' && (!group || within === group)) faces.push(p.slice(1).map((c) => c.split('/').map((i) => Number(i) - 1)));
}
if (group) {
  faces = faces.filter((f) => f.every(([pv]) => v[pv][1] > joints.LeftHip[1]));
  // (its UVs, a corner of the base mesh's own, spread over the whole square)
  const used = [...new Set(faces.flatMap((f) => f.map(([, tv]) => tv)))], [lo, hi] = [Math.min, Math.max].map((pick) => [0, 1].map((e) => pick(...used.map((t) => vt[t][e]))));
  for (const t of used) vt[t] = vt[t].map((x, e) => 0.01 + (0.98 * (x - lo[e])) / (hi[e] - lo[e]));
}
if (bound.length !== v.length) throw new Error(`${clothFile} binds ${bound.length} vertices, its OBJ has ${v.length}`);
// (a hole of four edges or fewer is a modelling slip, not an opening: closed with a face, its corners' UVs as beside it)
const HOLE = 4, uvAt = new Map(), open = new Map();
for (const f of faces) f.forEach(([pv, tv], k) => { uvAt.set(pv, tv); const next = f[(k + 1) % f.length][0], key = `${next}>${pv}`; if (open.has(key)) open.delete(key); else open.set(`${pv}>${next}`, next); });
const after = new Map([...open.keys()].map((key) => key.split('>').map(Number).reverse()));
for (const start of [...after.keys()]) {
  const loop = [start]; while (loop.length <= HOLE && after.get(loop.at(-1)) !== start && after.has(loop.at(-1))) loop.push(after.get(loop.at(-1)));
  if (loop.length <= HOLE && after.get(loop.at(-1)) === start) { faces.push(loop.map((pv) => [pv, uvAt.get(pv)])); loop.forEach((pv) => after.delete(pv)); }
}
// (a tank undershirt over the whole trunk, on the base mesh as it stands, m: outside the armholes and the neckline, which
// is higher at the back; each a circle, seen from the front)
const SHIRT = { colour: '#a9a8a4', armhole: [0.205, 0.475, 0.085], neckline: [0.565, 0.105, 0.095] };
const quads = faces.every((f) => f.length === 4), corner = new Map(), positions = [], uvs = [], arms = [], indices = [];
const vertexOf = ([pv, tv]) => { const key = `${pv}/${tv}`; if (!corner.has(key)) { corner.set(key, positions.length / 3); positions.push(...v[pv]); uvs.push(...vt[tv]); arms.push(...sharesOf(bound[pv])); } return corner.get(key); };
for (const f of faces) { const c = f.map(vertexOf); for (let k = 1; k + 1 < c.length; k++) indices.push(c[0], c[k], c[k + 1]); }

const png = async (file) => (file ? sharp(file).resize(SIZE, SIZE).png().toBuffer() : null);
const images = (await Promise.all([png(texture), png(normal)]));

// ---- the GLB: one mesh, its images and the extras
const chunks = [], views = [];
let length = 0;
const view = (bytes, target) => { views.push({ buffer: 0, byteOffset: length, byteLength: bytes.byteLength, ...(target && { target }) }); chunks.push({ at: length, bytes }); length += Math.ceil(bytes.byteLength / 4) * 4; return views.length - 1; };
const accessors = [];
const accessor = (array, type, componentType, target, minMax) => {
  accessors.push({ bufferView: view(new Uint8Array(array.buffer), target), componentType, count: array.length / { VEC4: 4, VEC3: 3, VEC2: 2, SCALAR: 1 }[type], type, ...minMax });
  return accessors.length - 1;
};
const p = Float32Array.from(positions), lo = [0, 1, 2].map((e) => Math.min(...p.filter((_, i) => i % 3 === e))), hi = [0, 1, 2].map((e) => Math.max(...p.filter((_, i) => i % 3 === e)));
const attributes = { POSITION: accessor(p, 'VEC3', 5126, 34962, { min: lo, max: hi }), TEXCOORD_0: accessor(Float32Array.from(uvs), 'VEC2', 5126, 34962), _ARMS: accessor(Float32Array.from(arms), 'VEC4', 5126, 34962) };
const primitive = { attributes, indices: accessor(Uint32Array.from(indices), 'SCALAR', 5125, 34963) };
const json = { asset: { version: '2.0', generator: 'Aya import-wearable', extras: { ...JSON.parse(credit), joints, quads, ...(group && { shirt: SHIRT }) } }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'garment', mesh: 0 }], meshes: [{ name: 'garment', primitives: [primitive] }], accessors, bufferViews: views };
if (images[0]) {
  json.images = images.filter(Boolean).map((bytes) => ({ bufferView: view(new Uint8Array(bytes)), mimeType: 'image/png' }));
  json.textures = json.images.map((_, i) => ({ source: i }));
  json.materials = [{ name: 'garment', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.9 }, ...(images[1] && { normalTexture: { index: 1 } }), doubleSided: true }];
  primitive.material = 0;
}
json.buffers = [{ byteLength: length }];
const body = new Uint8Array(length); chunks.forEach(({ at, bytes }) => body.set(bytes, at));
const text = Buffer.from(JSON.stringify(json)), padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
const header = Buffer.alloc(12), jsonHead = Buffer.alloc(8), binHead = Buffer.alloc(8);
header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + padded.length + 8 + body.length, 8);
jsonHead.writeUInt32LE(padded.length, 0); jsonHead.writeUInt32LE(0x4e4f534a, 4); binHead.writeUInt32LE(body.length, 0); binHead.writeUInt32LE(0x004e4942, 4);
writeFileSync(out, Buffer.concat([header, jsonHead, padded, binHead, Buffer.from(body)]));
console.log(`${out}: ${positions.length / 3} vertices, ${faces.length} ${quads ? 'quads' : 'faces'}, joints ${Object.keys(joints).length}`);
