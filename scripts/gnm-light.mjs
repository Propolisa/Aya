// Writes public/models/gnm-head.json: GNM's head (Google LLC, Apache 2.0) made light for the face cage and procedural
// parts, and public/models/gnm-expressions.bin: its expressions as their 96 main components (99.5% of them), from the
// full model in data/cache/mocap. Usage: node --import ./scripts/node-vite.mjs scripts/gnm-light.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { gnmFile } from '../src/mocap/engines.js';
import { gnmCage } from '../src/clips/gnm-cage.js';
import { qrot } from '../src/clips/face-cage.js';

const CACHE = new URL('../data/cache/mocap/', import.meta.url);
const read = async (name) => { const b = readFileSync(new URL(name, CACHE)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const head = await gnmCage(read), mesh = JSON.parse(readFileSync(new URL(gnmFile('gnm/mesh.json'), CACHE), 'utf8'));
// (GNM's lips where they touch, upper then lower: its last contact region)
const lips = JSON.parse(readFileSync(new URL(gnmFile('gnm/gnm.json'), CACHE), 'utf8')).contact.at(-1);
const r4 = (v) => Math.round(v * 1e4) / 1e4, T = head.template, at = (v) => head.place.at([T[3 * v], T[3 * v + 1], T[3 * v + 2]]);

// a part: its render vertices laid on the canonical face, with their uvs and colours, and its triangles
function part(name) {
  const tris = mesh.parts[name], used = [...new Set(tris)], index = new Map(used.map((v, i) => [v, i]));
  return { gnm: used.map((v) => mesh.remap[v]), points: used.flatMap((v) => at(mesh.remap[v]).map(r4)), uvs: used.flatMap((v) => mesh.uvs.slice(2 * v, 2 * v + 2).map(r4)),
    colours: used.flatMap((v) => mesh.colors.slice(3 * v, 3 * v + 3).map((c) => Math.round(c * 255))), triangles: tris.map((v) => index.get(v)) };
}
const parts = Object.fromEntries(['upper_teeth_and_gums', 'lower_teeth_and_gums', 'tongue', 'eye_interiors', 'eye_exteriors'].map((n) => [n, part(n)]));

// the expressions' main components: B = U S V', from the eigenvectors of B B' (Jacobi), each component V laid on the
// canonical face; an expression e moves the face by (e' U S) V. Kept as the mix U S (383 x K, f32), each component's scale
// (f32) and the components themselves (K x vertices x 3, int8 of that scale)
const K = 96, E = 383, N = head.count * 3, B = head.basis, G = Array.from({ length: E }, () => new Float64Array(E));
for (let a = 0; a < E; a++) for (let b = a; b < E; b++) { let t = 0; const ra = a * N, rb = b * N; for (let n = 0; n < N; n++) t += B[ra + n] * B[rb + n]; G[a][b] = G[b][a] = t; }
const V = Array.from({ length: E }, (_, i) => { const r = new Float64Array(E); r[i] = 1; return r; });
for (let sweep = 0; sweep < 12; sweep++) {
  let off = 0; for (let p = 0; p < E; p++) for (let q = p + 1; q < E; q++) off += G[p][q] ** 2; if (off < 1e-18) break;
  for (let p = 0; p < E; p++) for (let q = p + 1; q < E; q++) {
    if (Math.abs(G[p][q]) < 1e-14) continue;
    const th = (G[q][q] - G[p][p]) / (2 * G[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), sn = t * c;
    for (let k = 0; k < E; k++) { const gp = G[k][p], gq = G[k][q]; G[k][p] = c * gp - sn * gq; G[k][q] = sn * gp + c * gq; }
    for (let k = 0; k < E; k++) { const gp = G[p][k], gq = G[q][k]; G[p][k] = c * gp - sn * gq; G[q][k] = sn * gp + c * gq; }
    for (let k = 0; k < E; k++) { const vp = V[k][p], vq = V[k][q]; V[k][p] = c * vp - sn * vq; V[k][q] = sn * vp + c * vq; }
  }
}
const order = Array.from({ length: E }, (_, i) => i).sort((a, b) => G[b][b] - G[a][a]).slice(0, K), total = Array.from({ length: E }, (_, i) => Math.max(0, G[i][i])).reduce((a, b) => a + b);
console.log('kept', (order.reduce((t, i) => t + G[i][i], 0) / total).toFixed(5), 'of the expressions');
const mix = new Float32Array(E * K), scales = new Float32Array(K), comps = new Int8Array(K * N), row = new Float64Array(N);
order.forEach((i, j) => {
  const sigma = Math.sqrt(G[i][i]); row.fill(0);
  for (let k = 0; k < E; k++) { mix[k * K + j] = V[k][i] * sigma; const u = V[k][i] / sigma, r = k * N; if (u) for (let n = 0; n < N; n++) row[n] += u * B[r + n]; }
  for (let v = 0; v < N; v += 3) { const m = qrot(head.place.q, [row[v], row[v + 1], row[v + 2]]); for (let c = 0; c < 3; c++) row[v + c] = m[c] * head.place.s; }
  let top = 0; for (let n = 0; n < N; n++) top = Math.max(top, Math.abs(row[n])); scales[j] = top / 127;
  for (let n = 0; n < N; n++) comps[j * N + n] = Math.round(row[n] / scales[j]);
});
writeFileSync(new URL('../public/models/gnm-expressions.bin', import.meta.url), Buffer.concat([Buffer.from(mix.buffer), Buffer.from(scales.buffer), Buffer.from(comps.buffer)]));
console.log('expressions written', ((mix.byteLength + scales.byteLength + comps.byteLength) / 1048576).toFixed(1), 'MB');


const out = { license: 'GNM Head, Google LLC, Apache 2.0 (github.com/google/GNM)', cage: { points: head.canonical.flatMap((p) => p.map(r4)), triangles: head.triangles.flat(), gnm: [...head.vertices] }, place: { q: head.place.q, s: head.place.s }, lips: [lips.upper, lips.lower], parts, vertices: head.count, components: K };
writeFileSync(new URL('../public/models/gnm-head.json', import.meta.url), JSON.stringify(out));
console.log('written', (JSON.stringify(out).length / 1024).toFixed(0), 'KB');
