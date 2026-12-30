// A model filled out as its Body is: each point of its skin and clothes moved as far as Aya's controls move the Body under it,
// the same points, bones and parts, the head as it was. The model it reads is left alone.
//   node scripts/reshape-model.mjs <project>:<body> <model.glb> <out.glb> <control,control ...>   (the controls whose turn it takes on)
import { readFileSync, writeFileSync } from 'node:fs';
import { compile, distanceOf } from '@propolisa/sdf';
import { projectRoot } from '../server/blocks.js';
import { tuned } from '../src/geometry/aya/index.js';

const [job, from, to, taken = 'weight'] = process.argv.slice(2), [project, body] = job.split(':'), H = 1e-3, HEAD = [0.03, 0.09];
const colliderIn = (o) => (o && typeof o === 'object' ? (o.kind === 'collider' && o.settings?.scene ? o.settings : Object.values(o).map(colliderIn).find(Boolean)) : null);
const settings = colliderIn(JSON.parse(readFileSync(`${projectRoot(project)}/bodies/${body}.json`, 'utf8'))), { controls } = settings.aya;
const slim = distanceOf(compile(tuned(settings, Object.fromEntries(Object.entries(controls).filter(([k]) => !taken.split(',').includes(k)))).scene)), full = distanceOf(compile(settings.scene)), neck = settings.aya.frame.joints.Head[1];

// where a point lies as far from the full body as it lay from the slim one, moved straight off its surface; none by the head
function moved(p) {
  const share = Math.max(0, Math.min(1, (neck - HEAD[0] - p[1]) / HEAD[1])), goal = slim(...p), q = [...p];
  if (!share) return p;
  for (let i = 0; i < 6; i++) {
    const g = [0, 1, 2].map((e) => { const a = [...q], b = [...q]; a[e] += H; b[e] -= H; return full(...a) - full(...b); }), l = Math.hypot(...g) || 1, d = full(...q) - goal;
    if (Math.abs(d) < 1e-5) break;
    q.forEach((_, e) => (q[e] -= (d * g[e]) / l));
  }
  return p.map((v, e) => v + share * (q[e] - v));
}

const file = new Uint8Array(readFileSync(from)), view = new DataView(file.buffer, file.byteOffset, file.byteLength), length = view.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + length))), start = 28 + length;
const reader = (i) => { const a = json.accessors[i], v = json.bufferViews[a.bufferView], stride = v.byteStride ?? 12, at = start + (v.byteOffset ?? 0) + (a.byteOffset ?? 0); return { count: a.count, get: (k) => [0, 4, 8].map((o) => view.getFloat32(at + k * stride + o, true)), set: (k, p) => p.forEach((c, e) => view.setFloat32(at + k * stride + 4 * e, c, true)), a }; };
const indices = (i, count) => { if (i === undefined) return Array.from({ length: count }, (_, k) => k); const a = json.accessors[i], v = json.bufferViews[a.bufferView], at = start + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), S = a.componentType === 5125 ? 4 : 2; return Array.from({ length: a.count }, (_, k) => (S === 4 ? view.getUint32(at + 4 * k, true) : view.getUint16(at + 2 * k, true))); };
const facing = (P, I) => { const N = P.map(() => [0, 0, 0]); for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [P[I[t]], P[I[t + 1]], P[I[t + 2]]], u = b.map((v, e) => v - a[e]), w = c.map((v, e) => v - a[e]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (let k = 0; k < 3; k++) n.forEach((v, e) => (N[I[t + k]][e] += v)); } return N.map((n) => { const l = Math.hypot(...n) || 1; return n.map((v) => v / l); }); };
const done = new Set();
for (const node of json.nodes) if (node.mesh !== undefined && node.skin !== undefined && !/hair|lash|brow|eye/i.test(node.name)) for (const { attributes, indices: I } of json.meshes[node.mesh].primitives) {
  if (done.has(attributes.POSITION)) continue; done.add(attributes.POSITION);
  const at = reader(attributes.POSITION), P = Array.from({ length: at.count }, (_, k) => at.get(k)), unit = Math.max(...P.map((p) => Math.abs(p[1]))) > 10 ? 100 : 1, Q = P.map((p) => moved(p.map((v) => v / unit)).map((v) => v * unit)), tris = indices(I, at.count), was = facing(P, tris), now = facing(Q, tris), N = reader(attributes.NORMAL);
  Q.forEach((q, k) => { at.set(k, q); const n = N.get(k).map((v, e) => v + now[k][e] - was[k][e]), l = Math.hypot(...n) || 1; N.set(k, n.map((v) => v / l)); });
  const back = Array.from({ length: at.count }, (_, k) => at.get(k)); at.a.min = [0, 1, 2].map((e) => Math.min(...back.map((p) => p[e]))); at.a.max = [0, 1, 2].map((e) => Math.max(...back.map((p) => p[e])));
  const by = Q.map((q, k) => Math.hypot(...q.map((v, e) => v - P[k][e])) / unit).sort((a, b) => a - b); console.log(`${node.name}: ${at.count} points moved ${(1000 * by[by.length >> 1]).toFixed(1)} mm in the middle, ${(1000 * by.at(-1)).toFixed(1)} at most`);
}
// (the header again, its ranges changed; the rest of the file as it was)
const text = new TextEncoder().encode(JSON.stringify(json)), room = Math.ceil(text.length / 4) * 4, out = new Uint8Array(20 + room + file.length - 20 - length), w = new DataView(out.buffer);
out.set(file.subarray(0, 20)); out.fill(32, 20, 20 + room); out.set(text, 20); out.set(file.subarray(20 + length), 20 + room); w.setUint32(8, out.length, true); w.setUint32(12, room, true); writeFileSync(to, out);
