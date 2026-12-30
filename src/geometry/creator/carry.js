// A body's skin carried by its shapes as their numbers change, whatever changes them: a slider, a bone or a clip. Each place holds to the few
// shapes nearest it at rest, by how much nearer, and goes where they take it; then it settles on the surface they now make together
// (card.js). So skin travels with what is under it, and how far it is pulled is known by where it was and where it is.
import { once, pipe, run, uniform } from './card.js';

const STORE = 0x80 | 0x04 | 0x08, SHARE = 0.35;
const GRIP = `struct Hold { a: vec4f, b: vec4f }
struct Told { count: u32, holds: u32, x: u32, y: u32 }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> places: array<vec4f>;
@group(0) @binding(2) var<storage, read> holds: array<Hold>;
@group(0) @binding(3) var<storage, read_write> grip: array<vec4u>; // (which four, how much of each, and how much a head, a neck and a chest bear it and these four do: face-skin.js)
@compute @workgroup_size(64) fn gripped(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= told.count) { return; } let p = places[i].xyz; var near = vec4f(1e9); var who = vec4u(0u); var wide = vec4f(1.0);
  for (var k = 0u; k < told.holds; k++) {
    let h = holds[k]; let ab = h.b.xyz - h.a.xyz; let t = clamp(dot(p - h.a.xyz, ab) / max(dot(ab, ab), 1e-12), 0.0, 1.0); let r = mix(h.a.w, h.b.w, t); let d = distance(p, h.a.xyz + t * ab) - r; if (d >= near.w) { continue; }
    var at = 3u; loop { if (at == 0u || near[at - 1u] <= d) { break; } near[at] = near[at - 1u]; who[at] = who[at - 1u]; wide[at] = wide[at - 1u]; at--; } near[at] = d; who[at] = k; wide[at] = r;
  }
  let share = exp(-(near - vec4f(near.x)) / (${SHARE} * max(wide, vec4f(0.002)))); grip[3u * i] = who; grip[3u * i + 1u] = bitcast<vec4u>(share / dot(share, vec4f(1.0))); grip[3u * i + 2u] = bitcast<vec4u>(vec4f(0.0, 0.0, 0.0, 1.0));
}`;
const CARRY = `struct Told { count: u32, faced: u32, shapes: u32, y: u32, chest: mat3x4f, neckAt: vec4f, neck: vec4f, headAt: vec4f, head: vec4f }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> places: array<vec4f>;
@group(0) @binding(2) var<storage, read> ways: array<vec4f>;
@group(0) @binding(3) var<storage, read> turns: array<vec4f>;
@group(0) @binding(4) var<storage, read> grip: array<vec4u>;
@group(0) @binding(5) var<storage, read> moves: array<mat3x4f>; // (a shape's rows)
@group(0) @binding(6) var<storage, read_write> placesNow: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> waysNow: array<vec4f>;
@group(0) @binding(8) var<storage, read_write> turnsNow: array<vec4f>;
// (some of a turn about a joint: a rotation still, however little, so nothing is pinched between two that turn)
fn turned(v: vec3f, r: vec3f) -> vec3f { let a = length(r); if (a < 1e-7) { return v; } let k = r / a; return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a)); }
@compute @workgroup_size(64) fn carried(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= told.count) { return; } let bears = select(bitcast<vec4f>(grip[3u * i + 2u]), vec4f(0.0, 0.0, 0.0, 1.0), told.shapes == 1u); let who = grip[3u * i]; let share = bears.w * bitcast<vec4f>(grip[3u * i + 1u]); var m = mat3x4f(); for (var k = 0u; k < 4u; k++) { m += share[k] * moves[who[k]]; }
  // (where all it holds to goes as one, or a face has said where it is, it is where it should be already)
  let first = moves[who.x]; var apart = 0.0; for (var k = 1u; k < 4u; k++) { if (share[k] > 1e-4) { let other = moves[who[k]]; for (var r = 0; r < 3; r++) { let d = abs(other[r] - first[r]); apart = max(apart, max(max(d.x, d.y), max(d.z, d.w))); } } }
  var p = vec4f(places[i].xyz, 1.0) * m; var n = vec4f(ways[i].xyz, 0.0) * m; var t = vec4f(turns[i].xyz, 0.0) * m;
  if (bears.w < 1.0) { let h = bears.x / (1.0 - bears.w) * told.head.xyz; let k = (bears.x + bears.y) / (1.0 - bears.w) * told.neck.xyz; let much = 1.0 - bears.w;
    p += much * (vec4f(turned(turned(places[i].xyz - told.headAt.xyz, h) + told.headAt.xyz - told.neckAt.xyz, k) + told.neckAt.xyz, 1.0) * told.chest); n += much * (vec4f(turned(turned(ways[i].xyz, h), k), 0.0) * told.chest); t += much * (vec4f(turned(turned(turns[i].xyz, h), k), 0.0) * told.chest); }
  placesNow[i] = vec4f(p, places[i].w); waysNow[i] = vec4f(normalize(n), ways[i].w); turnsNow[i] = vec4f(normalize(t), max(select(0.0, 1.0, apart < 1e-5 && bears.w >= 1.0), f32(told.faced) * (1.0 - bears.w)));
}`;
/** what a part's places hold to, worked out once: `holds` as its home was made on */
export async function gripOf(part, holds) {
  if (part.grip) return part.grip; const { device, count } = part, gripped = await once(device, 'gripped', () => pipe(device, GRIP, 'gripped')); if (part.gone || part.grip) return part.grip;
  const plain = (n) => device.createBuffer({ size: 16 * n * count, usage: STORE }), of = uniform(device, Uint32Array.from([count, holds.length, 0, 0])), shapes = device.createBuffer({ size: 32 * holds.length, usage: STORE }); device.queue.writeBuffer(shapes, 0, Float32Array.from(holds.flatMap((h) => [...h.a, h.r1, ...h.b, h.r2])));
  const grip = (part.grip = { holds, held: plain(3), turns: plain(1), moves: device.createBuffer({ size: 48 * holds.length, usage: STORE }) }), e = device.createCommandEncoder(); run(device, e, gripped, [[0, of], [1, part.home[0]], [2, shapes], [3, grip.held]], count); device.queue.submit([e.finish()]); shapes.destroy(); of.destroy(); return grip;
}
/** a part carried from where it rests (card.js laidOn), or from where its face takes it (`faced`, face-skin.js), by `moves` (movesOf), told into `encoder`; `nod` how what a head and a neck bear goes (stance.js nodOf), for
 * a part once tied to a face stays borne by them; what is to be let go of after */
export function carriedInto(encoder, part, carried, moves, nod = null, faced = false, from = part.laid?.home, to = part.at.map((b) => b.raw)) {
  const { device, count, grip } = part, [places, ways, turns] = faced ? part.faced : [...from, part.turns], told = new Float32Array(32), of = uniform(device, told.fill(0)); new Uint32Array(told.buffer).set([count, +faced, +(from === part.home)]); if (nod) told.set(nod, 4); device.queue.writeBuffer(of, 0, told); device.queue.writeBuffer(grip.moves, 0, moves); run(device, encoder, carried, [[0, of], [1, places], [2, ways], [3, turns], [4, grip.held], [5, grip.moves], [6, to[0]], [7, to[1]], [8, grip.turns]], count); return of;
}
// a finished part bent as one with the space it lies in (stance.js bendOf), its ways and turns by how that turns there
const BEND = `struct Told { count: u32, places: u32, x: u32, y: u32 }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> places: array<vec4f>;
@group(0) @binding(2) var<storage, read> ways: array<vec4f>;
@group(0) @binding(3) var<storage, read> turns: array<vec4f>;
@group(0) @binding(4) var<storage, read> bend: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> placesNow: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> waysNow: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> turnsNow: array<vec4f>;
@compute @workgroup_size(64) fn bent(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= told.count) { return; } let p = places[i].xyz; let last = 1u + 2u * told.places; let q = p - bend[0].xyz; var go = bend[last].xyz + q.x * bend[last + 1u].xyz + q.y * bend[last + 2u].xyz + q.z * bend[last + 3u].xyz; var x = bend[last + 1u].xyz + vec3f(1.0, 0.0, 0.0); var y = bend[last + 2u].xyz + vec3f(0.0, 1.0, 0.0); var z = bend[last + 3u].xyz + vec3f(0.0, 0.0, 1.0);
  for (var k = 0u; k < told.places; k++) { let d = p - bend[1u + 2u * k].xyz; let pull = bend[2u + 2u * k].xyz; let l = length(d); go += l * pull; let u = d / max(l, 1e-6); x += u.x * pull; y += u.y * pull; z += u.z * pull; }
  // (less and less from a head down its neck, where a part meets those that keep to their shapes: and from under the chin on it settles as they do, card.js)
  let below = -dot(q, bend[last + 4u].xyz) / bend[0].w; let much = 1.0 - smoothstep(0.9, 1.2, below); x = mix(vec3f(1.0, 0.0, 0.0), x, much); y = mix(vec3f(0.0, 1.0, 0.0), y, much); z = mix(vec3f(0.0, 0.0, 1.0), z, much);
  let a = cross(y, z); let b = cross(z, x); let c = cross(x, y); let n = ways[i].xyz; let t = turns[i].xyz; placesNow[i] = vec4f(p + much * go, places[i].w); waysNow[i] = vec4f(normalize(n.x * a + n.y * b + n.z * c), ways[i].w); turnsNow[i] = vec4f(normalize(t.x * a + t.y * b + t.z * c), 1.0 - smoothstep(0.9, 1.2, below));
}`;
export const bending = (device) => once(device, 'bent', () => pipe(device, BEND, 'bent'));
/** a part bent from `from` to `to` by `bend`, told into `encoder`; what to let go of after */
export function bentInto(encoder, part, bent, { count: many, told }, from = part.home, to = part.at.map((b) => b.raw)) {
  const { device, count, grip } = part, of = uniform(device, Uint32Array.from([count, many, 0, 0])), bend = device.createBuffer({ size: told.byteLength, usage: STORE }); device.queue.writeBuffer(bend, 0, told);
  run(device, encoder, bent, [[0, of], [1, from[0]], [2, from[1]], [3, part.turns], [4, bend], [5, to[0]], [6, to[1]], [7, grip.turns]], count); return { destroy: () => { of.destroy(); bend.destroy(); } };
}
export const carrying = (device) => once(device, 'carried', () => pipe(device, CARRY, 'carried'));
export const letGoOfGrip = (part) => { if (part.grip) [part.grip.held, part.grip.turns, part.grip.moves].forEach((b) => b.destroy()); part.grip = null; };
