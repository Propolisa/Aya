// GNM's head as the app fits one to a person (src/geometry/gnm.js): its mean, its skin's and eyes' triangles, its feature points and
// how people differ from it, a direction at a time, the strongest first, in 16 bits: so the first of them, read alone, are a
// lighter set. node scripts/gnm-identity.mjs, writes public/models/gnm-identity.bin. GNM Head, Google LLC, Apache 2.0.
import { readFileSync, writeFileSync } from 'node:fs';
import { gnmModel } from './gnm-head.mjs';

const { template, identity, parts, remap } = await gnmModel(), marks = JSON.parse(readFileSync('data/cache/mocap/gnm-gnm-gnm.json')).landmark_indices, n = template.length, all = identity.length / n;
const strength = Float64Array.from({ length: all }, (_, k) => identity.subarray(k * n, (k + 1) * n).reduce((s, v) => s + v * v, 0)), order = Array.from(strength.keys()).sort((a, b) => strength[b] - strength[a]);
const most = order.map((k) => identity.subarray(k * n, (k + 1) * n).reduce((m, v) => Math.max(m, Math.abs(v)), 0)), directions = new Int16Array(all * n); order.forEach((k, at) => { for (let i = 0; i < n; i++) directions[at * n + i] = Math.round((32767 * identity[k * n + i]) / most[at]); });
const of = (name) => Uint16Array.from(parts[name], (v) => remap[v]), arrays = { mean: Float32Array.from(template), skin: of('skin'), eyes: of('eye_exteriors'), marks: Uint16Array.from(marks), directions };
let at = 0; const shape = Object.fromEntries(Object.entries(arrays).map(([k, a]) => { const from = at; at = (at + a.byteLength + 3) & ~3; return [k, { at: from, length: a.length }]; }));
const head = Buffer.from(JSON.stringify({ notice: 'GNM Head, Copyright Google LLC, Apache License 2.0; its mean and identity directions, reordered by strength and stored in 16 bits', vertices: n / 3, order, most, shape })), start = (4 + head.length + 3) & ~3, out = Buffer.alloc(start + at); out.writeUInt32LE(head.length, 0); head.copy(out, 4); for (const [k, a] of Object.entries(arrays)) Buffer.from(a.buffer, a.byteOffset, a.byteLength).copy(out, start + shape[k].at);
writeFileSync('public/models/gnm-identity.bin', out); console.log(`${(out.length / 1e6).toFixed(1)} MB, ${all} directions; the first 64 end at ${((start + shape.directions.at + 128 * n) / 1e6).toFixed(1)} MB; of all variation ${((100 * order.slice(0, 64).reduce((s, k) => s + strength[k], 0)) / strength.reduce((a, b) => a + b)).toFixed(1)}%`);
