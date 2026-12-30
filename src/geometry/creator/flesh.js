// What a body's own field says of its skin at each vertex, asked on the graphics card: how open it is to the air close by and wide about
// it, how thick the flesh is under it and how it curves; and how much blood, cloth and shine is there, by the shapes it lies near.
import { lineOf, shapesOf } from '../aya/settle.js';

const ZONES = 64;
/** WGSL: fleshed over places and ways in metres, `paint` its cloth (y); two rows a vertex into `flesh` */
export const FLESH = (field) => `${field}
struct Told { count: u32, zones: u32, a: u32, b: u32, near: array<vec4f, ${ZONES}>, much: array<vec4f, ${ZONES}> }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> places: array<vec4f>;
@group(0) @binding(2) var<storage, read> ways: array<vec4f>;
@group(0) @binding(3) var<storage, read> paint: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> flesh: array<vec4f>;
@compute @workgroup_size(64) fn fleshed(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= told.count) { return; } let p = places[i].xyz; let n = ways[i].xyz;
  var near = 0.0; var share = 0.5; for (var d = 0.0008; d < 0.008; d *= 2.0) { near += share * clamp(sdf(p + d * n) / d, 0.0, 1.0); share *= 0.7; } var wide = 0.0; for (var d = 0.012; d < 0.07; d *= 2.0) { wide += clamp(sdf(p + d * n) / d, 0.0, 1.0) / 3.0; }
  var thick = 0.0012; for (var k = 0; k < 20; k++) { let d = sdf(p - thick * n); if (d > -1e-4) { break; } thick += max(0.0006, -d); if (thick > 0.05) { break; } }
  // (light comes through only from air behind: not from a mouth, whose far side is flesh again)
  var beyond = 1.0; for (var d = 0.004; d < 0.02; d *= 2.0) { beyond = min(beyond, clamp(2.0 * sdf(p - (thick + d) * n) / d, 0.0, 1.0)); } thick = mix(0.05, thick, beyond);
  // (a lip's inner face, folded away at rest, is seen only past an open mouth: as open as it stands near the lip's edge)
  if (ways[i].w > 0.5) { let deep = smoothstep(0.0, 0.007, -sdf(p)); near = 1.266 * mix(0.85, 0.4, deep); wide = mix(0.5, 0.3, deep); thick = 0.006; }
  // (how a skin turns is how far off it lies a little way round, over as much of it as light spreads in)
  let across = normalize(cross(n, select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(n.y) > 0.8))); let along = cross(n, across); var turn = 0.0; for (var k = 0; k < 8; k++) { let a = 0.7854 * f32(k); let t = cos(a) * across + sin(a) * along; turn += (sdf(p + 0.004 * t) / 1.6e-5 + sdf(p + 0.0065 * t) / 4.225e-5) / 8.0; }
  var blood = 0.0; var shine = 0.0; for (var k = 0u; k < told.zones; k++) { let z = told.near[k]; let v = p - z.xyz; let w = exp(-2.6 * dot(v, v) / (z.w * z.w)); blood = max(blood, w * told.much[k].x); shine = max(shine, w * told.much[k].y); }
  flesh[2u * i] = vec4f(near / 1.266, wide, 1000.0 * thick, 0.001 * turn); flesh[2u * i + 1u] = vec4f(blood, ways[i].w, paint[i].y, shine);
}`;
// (where blood shows and where skin shines: about shapes of these names, so far from their middles, in their own sizes)
const SHOWS = [[/^Nose Tip$/, 0.45, 0.55, 0.95], [/Nose Wing/, 0.7, 0.65, 0.6], [/^Nose Bridge$/, 0.9, 0.2, 0.75], [/Cheek$/, 0.62, 0.7, 0.2], [/Cheekbone$/, 0.32, 0.45, 0.45], [/Ear (Rim|Lobe|Plate)/, 1, 0.8, 0.2], [/^Chin$/, 0.8, 0.35, 0.5], [/Brow$/, 0.6, 0.05, 0.75], [/Eyelid$/, 0.8, 0.45, 0.25],
  [/(Index|Middle|Ring|Pinky|Thumb) Tip$/, 0.7, 0.6, 0.3], [/Palm (Index|Middle|Ring|Pinky)$/, 0.5, 0.35, 0.2], [/Kneecap|Heel/, 0.9, 0.4, 0.15]];
/** the zones of a scene as fleshed reads them: a place, how far, how much blood and shine */
export function zonesOf(scene) {
  const out = [];
  for (const n of shapesOf(scene)) { const { name = '' } = n, { a, b, r1, r2, r } = lineOf(n), at = a && b && SHOWS.find(([about]) => about.test(name)); if (!at || out.length >= ZONES) continue; const [, far, blood, shine] = at, wide = Math.max(r1 ?? r ?? 0, r2 ?? r ?? 0) + Math.hypot(...a.map((v, e) => v - b[e])) / 2; out.push([[...a.map((v, e) => (v + b[e]) / 2), Math.max(0.006, far * wide)], [blood, shine, 0, 0]]); }
  return out;
}
export function toldOf(count, zones) { const told = new ArrayBuffer(16 + 32 * ZONES), F = new Float32Array(told); new Uint32Array(told, 0, 2).set([count, zones.length]); zones.forEach(([near, much], k) => { F.set(near, 4 + 4 * k); F.set(much, 4 + 4 * (ZONES + k)); }); return told; }
