// A jaw's teeth and gums made on the card from what aya/teeth.js says of each: a crown by its kind (a shovel, a point, two cusps or four), and gums that stand in a
// scallop round every neck, rise to a point between two and run on as a palate or the floor of the mouth. One field for every set there is, its numbers in a buffer.
import { createDualContouring } from '@propolisa/sdf/mesh/dual-contouring.js';
import { drawable, once, pipe, read, run, uniform } from './card.js';

const POINTS = 320, HALF = 0.043, STEEP = 2;
export const FIELD = `struct Tooth { at: vec4f, across: vec4f, tall: vec4f, out: vec4f, more: vec4f, line: vec4f } // (millimetres; in each w: its kind, half its breadth, its height, its depth; then its shade, its tip and which side it is on; and the way out of the arch there, however it is turned itself)
@group(1) @binding(0) var<uniform> teeth: array<Tooth, 14>;
@group(1) @binding(1) var<uniform> mouth: vec4f; // (how square, how much further the gums come, 1 for a palate, how many teeth)
@group(1) @binding(2) var<uniform> tall: vec4f; // (the way teeth stand, and how much more its gums lean in than most)
fn sharper(a: f32, b: f32, k: f32) -> f32 { let h = max(k - abs(a - b), 0.0) / k; return max(a, b) + 0.25 * h * h * k; }
fn softer(a: f32, b: f32, k: f32) -> f32 { let h = max(k - abs(a - b), 0.0) / k; return min(a, b) - 0.25 * h * h * k; }
// (a rounded box of two half sides: how far outside it a place is, and which way)
fn section(p: vec2f, half: vec2f, r: f32) -> vec3f { let q = abs(p) - half + r; let o = max(q, vec2f(0.0)); let l = length(o); let n = select(select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), q.x > q.y), o / max(l, 1e-6), l > 1e-6); return vec3f(l + min(max(q.x, q.y), 0.0) - r, n * sign(p + vec2f(1e-9))); }
// (a height above a slope: true to first order whatever the slope)
fn above(y: f32, slope: vec2f) -> f32 { return y / sqrt(1.0 + dot(slope, slope)); }
// (a crown at a height, 0 at the gum and 1 at its edge: half its breadth, how far out and how far in it reaches)
fn profile(kind: f32, W: f32, D: f32, h: f32) -> vec3f {
  let s = clamp(h, 0.0, 1.0); let belly = sin(3.1416 * clamp(0.75 * h + 0.18, 0.0, 1.0)); let root = 1.0 + 0.2 * clamp(h, -1.0, 0.0);
  if (kind > 1.5) { return vec3f(W * root * (0.8 + 0.2 * smoothstep(-0.1, 0.55, h) - 0.07 * smoothstep(0.7, 1.0, h)), D * (0.45 + 0.06 * belly - 0.13 * s * s), -D * (0.44 + 0.07 * belly - 0.15 * s * s)); }
  let w = select(0.73 + 0.27 * smoothstep(-0.15, 0.78, h), 0.74 + 0.26 * smoothstep(-0.15, 0.55, h) - 0.12 * smoothstep(0.55, 1.0, h), kind > 0.5); let edge = select(1.1, 2.2, kind > 0.5);
  return vec3f(W * root * w, D * (0.43 + 0.07 * belly - 0.3 * s * s), mix(-0.45 * D - 0.25 * sin(3.1416 * clamp(2.2 * s, 0.0, 1.0)), D * 0.13 - edge, smoothstep(0.02, 0.9, s)));
}
fn placed(t: Tooth, p: vec3f) -> vec3f { let d = p - t.at.xyz; return vec3f(dot(d, t.across.xyz), dot(d, t.tall.xyz), dot(d, t.out.xyz)); }
// (a profile's section there, so much thicker, its face bent about the arch, true whatever way its sides lean as it rises)
fn sided(kind: f32, W: f32, D: f32, H: f32, q: vec3f, a: vec3f, more: f32, lean: f32) -> f32 {
  let b = profile(kind, W, D, clamp(q.y / H, -1.0, 1.0) + 0.02); let half = max(0.35, 0.5 * (a.y - a.z)) + more; let mid = 0.5 * (a.y + a.z); let bend = 0.22 * min(1.0, half / a.x) / a.x; let x = clamp(q.x, -a.x, a.x); let z = q.z + bend * x * x - mid; let round = select(select(0.86, 0.94, kind > 0.5), select(0.86, 0.62, kind > 2.5), kind > 1.5);
  let r = section(vec2f(q.x, z), vec2f(a.x + more, half), round * min(a.x + more, half)); let up = select((b - a) / (0.02 * H), vec3f(0.0), abs(q.y / H) > 1.0); let slope = abs(r.y) * up.x + r.z * (0.5 * (up.y + up.z) - lean) + abs(r.z) * 0.5 * (up.y - up.z); return r.x / sqrt(1.0 + slope * slope + pow(2.0 * bend * x * r.z, 2.0));
}
fn crown(t: Tooth, q: vec3f) -> f32 {
  let kind = t.at.w; let W = t.across.w; let H = t.tall.w; let f = profile(kind, W, t.out.w, clamp(q.y / H, -1.0, 1.0)); let half = max(0.35, 0.5 * (f.y - f.z));
  // (what trims it is a surface over the crown alone: past its sides it goes on level)
  let u = clamp(q.x / f.x, -1.0, 1.0); let v = clamp((q.z - 0.5 * (f.y + f.z)) / half, -1.0, 1.0); let a = abs(u); let far = select(1.0, -1.0, u < 0.0); let outer = u * t.more.z > 0.0; var top = H; var by = vec2f(0.0); var soft = 0.5;
  if (kind < 0.5) { let c = W * (0.05 + 0.34 * (1.0 - mouth.x)) * select(0.6, 1.35, outer); let m = 0.13 * (1.0 - mouth.x); top -= c * a * a * a * a + m * cos(9.4 * u); by.x = -4.0 * c * a * a * a * far + 9.4 * m * sin(9.4 * u); }
  else if (kind < 1.5) { soft = 0.7; let c = H * (0.11 + 0.32 * t.more.y * t.more.y) * select(0.85, 1.15, outer); top -= c * (sqrt(a * a + 0.04) - 0.2) * 1.2; by.x = -1.2 * c * u / sqrt(a * a + 0.04); }
  else if (kind < 2.5) { soft = 0.9; let e = 1.7 * exp(-v * v / 0.18); top -= e * (1.0 - 0.5 * u * u) + 1.1 * u * u + 0.9 * v * v * v * v + 0.7 * smoothstep(0.5, -0.7, v); by = vec2f(e * u - 2.2 * u, e * (1.0 - 0.5 * u * u) * 2.0 * v / 0.18 - 3.6 * v * v * v); }
  else { soft = 0.9; let e = 1.3 * exp(-v * v / 0.11); let g = 1.05 * exp(-u * u / 0.1); top -= e + g + 0.9 * (u * u * u * u + v * v * v * v); by = vec2f(g * 2.0 * u / 0.1 - 3.6 * u * u * u, e * 2.0 * v / 0.11 - 3.6 * v * v * v); }
  return max(sharper(sided(kind, W, t.out.w, H, q, f, 0.0, 0.0), above(q.y - top, by / vec2f(f.x, half)), soft), -4.5 - q.y);
}
// (where a place is beside a tooth as the jaw has it, however that is turned itself)
fn beside(t: Tooth, p: vec3f) -> vec3f { let d = p - t.at.xyz; let up = select(tall.xyz, -tall.xyz, mouth.z > 0.5); return vec3f(dot(d, cross(up, t.line.xyz)), dot(d, tall.xyz), dot(d, t.line.xyz)); }
// (a gum's edge on a tooth, from its neck toward its edge, and how steep it is there: a scallop, higher between two)
fn margin(t: Tooth, x: f32) -> vec2f { let c = select(0.4, 0.24, t.at.w > 2.5) * t.tall.w; let a = min(abs(x) / t.across.w, 1.0); return vec2f(mouth.y + c * a * a * (0.7 + 0.3 * a), select(c * a * (1.4 + 0.9 * a) / t.across.w, 0.0, a >= 1.0)); }
fn gum(t: Tooth, q: vec3f) -> f32 {
  let m = margin(t, q.x); let under = m.x - q.y; let lean = select(0.0, 0.42 + tall.w, under > 2.5); let back = lean * max(0.0, under - 2.5);
  let W = t.across.w / 0.86; let y = min(q.y, 0.25 * t.tall.w); let ridge = sided(t.at.w, W, t.out.w, t.tall.w, vec3f(q.x, y, q.z + back), profile(t.at.w, W, t.out.w, clamp(y / t.tall.w, -1.0, 1.0)), 0.22 + 1.1 * smoothstep(0.0, 6.0, under), lean); return max(sharper(ridge, above(q.y - m.x, vec2f(m.y, 0.0)), 0.7), -select(9.0, 11.0, mouth.z > 0.5) - q.y);
}
// (the tooth and the gum nearest a place, and which tooth)
fn standing(p: vec3f) -> vec3f { var tooth = 1e3; var flesh = 1e3; var who = 0.0; var out = -1e3; var near = 1e-9; var high = 0.0; var most = vec2f(1e3);
  // (no further than to a place inside each, so only what may be nearer than that is asked)
  for (var i = 0u; i < u32(mouth.w); i++) { let t = teeth[i]; let d = p - t.at.xyz; most = min(most, vec2f(length(d - 0.5 * t.tall.w * t.tall.xyz), length(d + 3.0 * tall.xyz))); let s = dot(d, t.line.xyz); out = max(out, s); let w = exp(0.3 * min(s, 0.0)); near += w; high += w * dot(d, tall.xyz); }
  for (var i = 0u; i < u32(mouth.w); i++) { let t = teeth[i]; let d = p - t.at.xyz; let wide = vec2f(t.across.w + 1.6, 0.55 * t.out.w + 1.6);
    if (length(d - 0.5 * t.tall.w * t.tall.xyz) - length(vec3f(0.5 * t.tall.w + 4.6, wide - 1.3)) < most.x) { let c = crown(t, placed(t, p)); if (c < tooth) { tooth = c; who = f32(i); } }
    if (length(d + 3.0 * tall.xyz) - length(vec3f(9.0, wide + vec2f(0.0, 2.8))) < most.y + 1.4) { flesh = softer(flesh, gum(t, beside(t, p)), 1.4); } }
  // (and what runs on inside the arch: a palate that rises away from the teeth, or the floor of the mouth, as far back as the arch is long)
  let y = high / near; let s = max(0.0, -3.33 * log(near) - 2.0); let deep = select(8.0, 14.0, mouth.z > 0.5) * exp(-s / 9.0); let plate = max(max(above(y - mouth.y + 1.2 + select(8.0, 14.0, mouth.z > 0.5) - deep, vec2f(select(0.0, deep / 9.0, s > 0.0), 0.0)), out), max(-select(10.0, 17.0, mouth.z > 0.5) - y, -44.0 - dot(p - teeth[0].at.xyz, teeth[0].line.xyz))); return vec3f(tooth, softer(flesh, plate, 2.5), who); }
fn sdf(p: vec3f) -> f32 { let s = standing(1000.0 * p); return 0.001 * min(s.x, s.y); }
fn sdfNormal(p: vec3f, h: f32) -> vec3f { let e = vec2f(h, -h); return normalize(e.xyy * sdf(p + e.xyy) + e.yyx * sdf(p + e.yyx) + e.yxy * sdf(p + e.yxy) + e.xxx * sdf(p + e.xxx) + vec3f(0.0, 1e-12, 0.0)); }`;
const TOLD = `${FIELD}
struct Told { count: u32, x: u32, y: u32, z: u32 }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read_write> places: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> ways: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> is: array<vec4f>; // (how high on its tooth, how far across, how much more tooth than gum, how open)
@group(0) @binding(4) var<storage, read_write> lies: array<vec4f>; // (its shade, its kind, how far in or out, how far under the gum's edge)
@compute @workgroup_size(64) fn told1(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= told.count) { return; } var p = places[i].xyz; for (var k = 0; k < 3; k++) { p -= clamp(sdf(p), -4e-4, 4e-4) * sdfNormal(p, 3e-5); } let n = sdfNormal(p, 6e-5);
  var open = 0.0; var share = 0.4; for (var d = 0.0004; d < 0.007; d *= 2.0) { open += share * clamp(sdf(p + d * n) / d, 0.0, 1.0); share *= 0.75; } let s = standing(1000.0 * p); let t = teeth[u32(s.z)]; let q = placed(t, 1000.0 * p); let o = profile(t.at.w, t.across.w, t.out.w, q.y / t.tall.w);
  places[i] = vec4f(p, 1.0); ways[i] = vec4f(n, 0.0); is[i] = vec4f(q.y / t.tall.w, q.x / t.across.w, s.y - s.x, open / 1.22); lies[i] = vec4f(t.more.x, t.at.w, (q.z - 0.5 * (o.y + o.z)) / max(0.35, 0.5 * (o.y - o.z)), margin(t, beside(t, 1000.0 * p).x).x - beside(t, 1000.0 * p).y);
}`;
const making = (device) => once(device, 'teeth', async () => { const [contour, told1] = await Promise.all([createDualContouring(device, { field: FIELD }), pipe(device, TOLD, 'told1')]); return { contour, told1 }; });
let turn = Promise.resolve();
/** a jaw's teeth and gums: `all` of teethOf(), their settings whole, the head's way `up`, `upper` or lower; what is drawn: { at: [places, ways], is, lies, index, count, indices, free() } */
export function teethByCard(device, all, { square, gum, lean = 0 }, up, upper, { points = POINTS, steep = STEEP } = {}) {
  const made = turn.then(async () => {
    const { contour, told1 } = await making(device), rows = Float32Array.from(all.flatMap(({ at, across, tall, out, size: [w, h, d], kind, shade, tip, side, line }) => [...at.map((v) => 1000 * v), kind, ...across, 500 * w, ...tall, 1000 * h, ...out, 1000 * d, shade, tip, side, 0, ...line, 0])), held = uniform(device, rows), mouth = uniform(device, Float32Array.from([square, 5 * (gum - 0.5), +upper, all.length])), stands = uniform(device, Float32Array.from([...up.map((v) => (upper ? -v : v)), lean]));
    const entries = [held, mouth, stands].map((buffer, binding) => ({ binding, resource: { buffer } })), middle = [0, 1, 2].map((e) => { const l = all.map((t) => t.at[e]); return (Math.min(...l) + Math.max(...l)) / 2; }), spacing = (2 * HALF) / (points - 5), first = device.createCommandEncoder(), { listed } = contour.encode(first, { origin: middle.map((v) => v - HALF - 2 * spacing), spacing, points, lipschitz: steep, placement: 'surface', fieldEntries: entries });
    device.queue.submit([first.finish()]); const { vertices: count, triangles } = await contour.counted(listed), own = [held, mouth, stands]; if (!count || !triangles) { own.forEach((b) => b.destroy()); return null; }
    const bytes = 16 * count, [places, ways, is, lies] = Array.from({ length: 4 }, () => drawable(device, bytes)), index = drawable(device, 12 * triangles, true), told = uniform(device, Uint32Array.from([count, 0, 0, 0])), e = device.createCommandEncoder(), { positions, indices } = contour.buffers; e.copyBufferToBuffer(positions, 0, places.raw, 0, bytes); e.copyBufferToBuffer(indices, 0, index.raw, 0, 12 * triangles);
    run(device, e, told1, [[0, told], [1, places.raw], [2, ways.raw], [3, is.raw], [4, lies.raw]], count, entries); device.queue.submit([e.finish()]); [...own, told].forEach((b) => b.destroy()); return { at: [places, ways], is, lies, index, count, indices: 3 * triangles, free: () => [places, ways, is, lies, index].forEach((b) => b.free()) };
  }); turn = made.catch(() => {}); return made;
}
/** such teeth brought to the host to be kept, and put on the card again */
export async function teethTaken(device, { at, is, lies, index, count, indices }) { const [places, ways, are, lie, corners] = await Promise.all([...[...at, is, lies].map((b) => read(device, b.raw, 16 * count)), read(device, index.raw, 4 * indices)]); return { places: new Float32Array(places), ways: new Float32Array(ways), is: new Float32Array(are), lies: new Float32Array(lie), index: new Uint32Array(corners), count, indices }; }
export async function teethOnCard(device, { places, ways, is, lies, index, count, indices }) { const on = (data, corners) => { const d = drawable(device, data.byteLength, corners); device.queue.writeBuffer(d.raw, 0, data); return d; }, all = [on(places), on(ways), on(is), on(lies), on(index, true)]; return { at: [all[0], all[1]], is: all[2], lies: all[3], index: all[4], count, indices, free: () => all.forEach((b) => b.free()) }; }
