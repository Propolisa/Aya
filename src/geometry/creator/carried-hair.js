// Hair that goes with the skin it grows on, on the card: each root is a place kept on that skin (lashes.js rootsOn), and what is rooted there goes with it and turns as the skin there does.
import { drawable, once, pipe, run, uniform } from './card.js';
import { bending, bentInto } from './carry.js';
import { rootsOn } from './lashes.js';

const CARRY = `struct Gone { taken: mat3x4f } // (the way its head has gone, by rows)
@group(0) @binding(0) var<uniform> gone: Gone;
@group(0) @binding(1) var<storage, read> now: array<vec4f>;
@group(0) @binding(2) var<storage, read> ways: array<vec4f>;
@group(0) @binding(3) var<storage, read> homeWays: array<vec4f>;
@group(0) @binding(4) var<storage, read> rest: array<vec4f>; // (from its root, and which that is; then the way it runs)
@group(0) @binding(5) var<storage, read_write> at: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> along: array<vec4f>;
fn turned(v: vec3f, a: vec3f, b: vec3f) -> vec3f { let axis = cross(a, b); let c = dot(a, b); return v * c + cross(axis, v) + axis * dot(axis, v) / max(0.05, 1.0 + c); }
@compute @workgroup_size(64) fn carried(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= arrayLength(&at)) { return; } let p = rest[2u * i]; let k = u32(p.w); let was = normalize(vec4f(homeWays[k].xyz, 0.0) * gone.taken); let is = normalize(ways[k].xyz);
  at[i] = vec4f(now[k].xyz + turned(vec4f(p.xyz, 0.0) * gone.taken, was, is), 1.0); along[i] = vec4f(turned(vec4f(rest[2u * i + 1u].xyz, 0.0) * gone.taken, was, is), 0.0);
}`;
const STILL = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** the hairs of a mesh, `place` and `way` (three a vertex), as they go with a head that is bent: { strand, to(bend) } bends them from where they were made (stance.js bendOf; null: back there); null where the view draws by no card */
export async function bentBy(device, { place, way }) {
  const count = place.length / 3, strand = device ? [0, 1].map(() => drawable(device, 16 * count)) : []; if (!strand[0]?.held) { strand.forEach((s) => s.free()); return null; }
  const four = (v) => { const out = new Float32Array(4 * count); for (let i = 0; i < count; i++) { out[4 * i] = v[3 * i]; out[4 * i + 1] = v[3 * i + 1]; out[4 * i + 2] = v[3 * i + 2]; } return out; }, held = (data) => { const b = device.createBuffer({ size: 16 * count, usage: 0x80 | 0x08 | 0x04 }); if (data) device.queue.writeBuffer(b, 0, data); return b; };
  const home = [held(four(place)), held(four(way))], turns = held(), bent = await bending(device), part = { device, count, home, turns: home[1], grip: { turns }, at: strand };
  return { strand, to(bend) { const e = device.createCommandEncoder(), spent = bend ? bentInto(e, part, bent, bend) : home.forEach((b, i) => e.copyBufferToBuffer(b, 0, strand[i].raw, 0, 16 * count)); device.queue.submit([e.finish()]); spent?.destroy(); }, free() { [...home, turns].forEach((b) => b.destroy()); strand.forEach((s) => s.free()); } };
}
/** hair made for a skin (`place` and `way`, three a vertex, `of` which hair each is of, `roots` where each hair begins), carried by it: `on` the skin's [scene, layer, region]; null where the view draws by no card */
export async function carriedOn(on, { place, way, of, roots }) {
  const count = of.length, at = await rootsOn(...on, Array.from({ length: roots.length / 3 }, (_, k) => ({ seed: Array.from(roots.subarray(3 * k, 3 * k + 3)), into: [0, 0, 0, 0] }))); if (!at) return null; const { device } = at, strand = [0, 1].map(() => drawable(device, 16 * count)); if (!strand[0].held) { strand.forEach((s) => s.free()); at.free(); return null; }
  const rest = new Float32Array(8 * count); for (let i = 0; i < count; i++) { const k = of[i]; rest.set([0, 1, 2].map((e) => place[3 * i + e] - roots[3 * k + e]), 8 * i); rest[8 * i + 3] = k; rest.set(way.subarray(3 * i, 3 * i + 3), 8 * i + 4); }
  const held = device.createBuffer({ size: rest.byteLength, usage: 0x80 | 0x08 }), carrying = await once(device, 'hair carried', () => pipe(device, CARRY, 'carried')); device.queue.writeBuffer(held, 0, rest);
  const hair = { roots: at.roots, strand, gone: false, into(e, taken = null) { const m = taken ?? STILL, told = uniform(device, Float32Array.from({ length: 12 }, (_, i) => m[4 * (i % 4) + (i >> 2)])); run(device, e, carrying, [[0, told], [1, at.roots.at[0].raw], [2, at.roots.at[1].raw], [3, at.roots.home[1]], [4, held], [5, strand[0].raw], [6, strand[1].raw]], count); return () => told.destroy(); }, free() { if (hair.gone) return; hair.gone = true; at.free(); held.destroy(); strand.forEach((s) => s.free()); } };
  const e = device.createCommandEncoder(), spent = hair.into(e); device.queue.submit([e.finish()]); spent(); return hair;
}
