// A body's skin taken where GNM's own numbers take it, exactly: GNM's head is laid under the face (gnm-card.js), each place of the skin is tied to the triangle it lies
// on, and an expression sends it by that triangle's corners' moves and how those change about them. So nothing is learned or guessed between: at GNM's vertices
// it is GNM's own answer, and a place a little off its skin keeps its distance as the skin turns.
import { gridOf } from '../aya/likeness.js';
import { whole4 } from '../gnm-card.js';
import { amountsOf, movedBy } from '../gnm-motion.js';
import { meshOf } from '../gnm.js';
import { drawable, onField, once, pipe, run, uniform } from './card.js';
import { ringOf } from './mouth-shade.js';
import { flexedInto, flexing, musclesOf, pulled } from './neck-skin.js';
import { carriedBy, inverse } from './stance.js';
import { SKIN, skinOn } from './skin.js';

const STORE = 0x80 | 0x04 | 0x08, APART = 0.006, REACH = 0.02, NEAR = [0.008, 0.02];
// (five rows a vertex: where it rests, how far it goes, and how that changes along x, y and z about it, a row for each of its own)
// (and no nearer to the jaw behind it than a face is pressed: `against` has how far out that stands there from where the lips meet, how little flesh there may be before it, how much this holds there, and whether it is the lower jaw, which goes by `jaw`; a gum falls back below its teeth, from up.w on by meet.w a metre)
const SENT = `struct Told { count: u32, x: f32, y: f32, z: f32, turn: array<vec4f, 3>, jaw: mat4x4f, back: mat4x4f, forward: vec4f, up: vec4f, meet: vec4f }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> starts: array<u32>;
@group(0) @binding(2) var<storage, read> entries: array<vec2u>;
@group(0) @binding(3) var<storage, read> amounts: array<f32>;
@group(0) @binding(4) var<storage, read_write> state: array<vec4f>;
@group(0) @binding(5) var<storage, read> against: array<vec4f>;
fn half(a: u32) -> f32 { return f32(i32(a) >> 16u); }
@compute @workgroup_size(64) fn sent(@builtin(global_invocation_id) id: vec3u) {
  let v = id.x; if (v >= told.count) { return; } var d = vec3f(0.0); for (var q = starts[v]; q < starts[v + 1u]; q++) { let e = entries[q]; let w = amounts[e.x & 0xffffu]; if (w != 0.0) { d += w * vec3f(half(e.x), half(e.y << 16u), half(e.y)); } }
  let rest = state[5u * v].xyz; var goes = vec3f(dot(told.turn[0].xyz, d), dot(told.turn[1].xyz, d), dot(told.turn[2].xyz, d)); let flesh = against[v];
  if (flesh.z > 0.0) { let there = select(rest + goes, (told.back * vec4f(rest + goes, 1.0)).xyz, flesh.w > 0.5) - told.meet.xyz; let deep = max(0.0, abs(dot(there, told.up.xyz)) - told.up.w); let short = flesh.y - (dot(there, told.forward.xyz) - flesh.x + told.meet.w * deep); let push = 0.5 * flesh.z * (short + sqrt(short * short + 1e-7)); goes += push * select(told.forward.xyz, (told.jaw * vec4f(told.forward.xyz, 0.0)).xyz, flesh.w > 0.5); }
  state[5u * v + 1u] = vec4f(goes, 0.0);
}`;
const SLOPED = `struct Told { count: u32, x: u32, y: u32, z: u32 }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> starts: array<u32>;
@group(0) @binding(2) var<storage, read> ring: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> state: array<vec4f>;
@compute @workgroup_size(64) fn sloped(@builtin(global_invocation_id) id: vec3u) {
  let v = id.x; if (v >= told.count) { return; } let own = state[5u * v + 1u].xyz; var x = vec3f(0.0); var y = vec3f(0.0); var z = vec3f(0.0);
  for (var q = starts[v]; q < starts[v + 1u]; q++) { let r = ring[q]; let d = state[5u * bitcast<u32>(r.w) + 1u].xyz - own; x += d.x * r.xyz; y += d.y * r.xyz; z += d.z * r.xyz; }
  state[5u * v + 2u] = vec4f(x, 0.0); state[5u * v + 3u] = vec4f(y, 0.0); state[5u * v + 4u] = vec4f(z, 0.0);
}`;
// (lips that touch are told apart as if held open: each side's own moved away from the line they meet in, GNM's and the body's alike)
const TIED = `struct Told { gridAt: vec3f, gridCell: f32, gridDims: vec3u, lists: u32, count: u32, reach: f32, x: f32, y: f32, up: vec4f, line: array<vec4f, 5> } // (x and y: bowOf's)
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> corners: array<vec4f>;
@group(0) @binding(2) var<storage, read> ways: array<vec4f>;
@group(0) @binding(3) var<storage, read> index: array<u32>;
@group(0) @binding(4) var<storage, read> places: array<vec4f>;
@group(0) @binding(5) var<storage, read> normals: array<vec4f>;
@group(0) @binding(6) var<storage, read> open: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> ties: array<vec4u>;
${SKIN}
fn aside(p: vec3f) -> vec3f { // (how high over the lips' line, how far from it, and how much its two sides part there)
  let a = told.line[0].xyz; let c = told.line[4].xyz; let t = clamp(dot(p - a, c - a) / dot(c - a, c - a), 0.0, 1.0); let k = min(u32(4.0 * t), 3u); var line = told.line; var on = mix(line[k].xyz, line[k + 1u].xyz, 4.0 * t - f32(k)); on += (told.x * (1.0 - pow(abs(2.0 * t - 1.0), told.y)) - dot(on - mix(a, c, t), told.up.xyz)) * told.up.xyz;
  return vec3f(dot(p - on, told.up.xyz), distance(p, on), smoothstep(0.0, 0.12, min(t, 1.0 - t)));
}
@compute @workgroup_size(64) fn tied(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= told.count) { return; } let was = aside(open[i].xyz); let p = places[i].xyz + sign(was.x) * ${APART} * was.z * (1.0 - smoothstep(${NEAR[0]}, ${NEAR[1]}, was.y)) * told.up.xyz;
  // (the edges they were parted by go by whose they are, whichever way they face: as far as the two were moved apart, which full lips need all of)
  var q = skinAt(p, select(normals[i].xyz, vec3f(0.0), abs(was.x) < ${APART} && was.y < 0.012)); if (!q.ok) { q = skinAt(p, vec3f(0.0)); } if (!q.ok) { ties[i] = vec4u(0xffffffffu, 0u, 0u, 0u); return; }
  let a = corners[3u * q.tri].xyz; let u = corners[3u * q.tri + 1u].xyz - a; let w = corners[3u * q.tri + 2u].xyz - a; let r = q.hit - a; let uu = dot(u, u); let uw = dot(u, w); let ww = dot(w, w); let over = max(uu * ww - uw * uw, 1e-24);
  ties[i] = vec4u(q.tri, bitcast<u32>(clamp((ww * dot(r, u) - uw * dot(r, w)) / over, 0.0, 1.0)), bitcast<u32>(clamp((uu * dot(r, w) - uw * dot(r, u)) / over, 0.0, 1.0)), 0u);
}`;
// (how much of each place a turning head, its neck and its chest bear, and what it holds to itself, as its corners' vertices have it)
const BORNE = `struct Told { count: u32, x: u32, y: u32, z: u32 }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> state: array<vec4f>;
@group(0) @binding(2) var<storage, read> ties: array<vec4u>;
@group(0) @binding(3) var<storage, read> bears: array<u32>;
@group(0) @binding(4) var<storage, read_write> grip: array<vec4u>;
@compute @workgroup_size(64) fn borne(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= told.count) { return; } let tie = ties[i]; if (tie.x == 0xffffffffu) { return; } let who = bitcast<vec3u>(state[told.x + tie.x].xyz); let g = bitcast<f32>(tie.y); let h = bitcast<f32>(tie.z);
  let b = (1.0 - g - h) * unpack4x8unorm(bears[who.x]) + g * unpack4x8unorm(bears[who.y]) + h * unpack4x8unorm(bears[who.z]); grip[3u * i + 2u] = bitcast<vec4u>(b / dot(b, vec4f(1.0)));
}`;
const FACED = `struct Told { count: u32, x: u32, blend: f32, z: u32, balls: array<vec4f, 4> }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> state: array<vec4f>; // (then the triangles' corners, by which vertex each is)
@group(0) @binding(2) var<storage, read> ties: array<vec4u>;
@group(0) @binding(3) var<storage, read> places: array<vec4f>;
@group(0) @binding(4) var<storage, read> ways: array<vec4f>;
@group(0) @binding(5) var<storage, read> turns: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> placesNow: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> waysNow: array<vec4f>;
@group(0) @binding(8) var<storage, read_write> turnsNow: array<vec4f>;
fn eye(k: u32, p: vec3f) -> vec4f { let a = p - told.balls[k].xyz; let b = p - told.balls[k + 1u].xyz; let da = length(a) - told.balls[k].w; let db = length(b) - told.balls[k + 1u].w; let h = max(told.blend - abs(da - db), 0.0); let less = 0.5 * h / told.blend; return vec4f(normalize(mix(a / max(length(a), 1e-6), b / max(length(b), 1e-6), select(1.0 - less, less, da < db))), min(da, db) - 0.25 * h * h / told.blend); } // (the way out, and how far)
fn turned(n: vec3f, x: vec3f, y: vec3f, z: vec3f) -> vec3f { let t = normalize(cross(n, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(n.x) > 0.7))); let b = cross(n, t); return normalize(cross(t + vec3f(dot(x, t), dot(y, t), dot(z, t)), b + vec3f(dot(x, b), dot(y, b), dot(z, b)))); }
@compute @workgroup_size(64) fn faced(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= told.count) { return; } let tie = ties[i]; if (tie.x == 0xffffffffu) { placesNow[i] = places[i]; waysNow[i] = ways[i]; turnsNow[i] = turns[i]; return; }
  let p = places[i].xyz; let by = vec3f(1.0 - bitcast<f32>(tie.y) - bitcast<f32>(tie.z), bitcast<f32>(tie.y), bitcast<f32>(tie.z)); let who = bitcast<vec3u>(state[told.x + tie.x].xyz); var share = by * by; share /= share.x + share.y + share.z;
  var on = vec3f(0.0); for (var k = 0u; k < 3u; k++) { on += by[k] * state[5u * who[k]].xyz; }
  var d = vec3f(0.0); var x = vec3f(0.0); var y = vec3f(0.0); var z = vec3f(0.0); for (var k = 0u; k < 3u; k++) { let v = 5u * who[k]; let r = on - state[v].xyz; let sx = state[v + 2u].xyz; let sy = state[v + 3u].xyz; let sz = state[v + 4u].xyz; d += share[k] * (state[v + 1u].xyz + vec3f(dot(sx, r), dot(sy, r), dot(sz, r))); x += share[k] * sx; y += share[k] * sy; z += share[k] * sz; }
  // (off GNM's skin by a little, it stands off it as that turns)
  let n = normalize(ways[i].xyz); let now = turned(n, x, y, z); let off = p - on; let out = dot(off, n); var there = on + d + (off - out * n) + out * now;
  // (and a lid lies on its own eye, whatever size that is: it comes no nearer to the ball and cornea, as they are blended, than it rested, up to a lid's thickness; what rested within the ball stays as deep, hidden)
  for (var k = 0u; k < 4u; k += 2u) { let rested = eye(k, p).w; if (told.balls[k].w == 0.0 || rested < -${1.5e-3}) { continue; } for (var again = 0; again < 2; again++) { let e = eye(k, there); let short = select(clamp(rested - ${2e-4}, ${1.5e-4}, ${8e-4}), rested, rested < 0.0) - e.w;
    there += 0.5 * (short + sqrt(short * short + ${1e-8})) * e.xyz; } }
  placesNow[i] = vec4f(there, places[i].w); waysNow[i] = vec4f(now, ways[i].w); turnsNow[i] = vec4f(turned(normalize(turns[i].xyz), x, y, z), turns[i].w);
}`;
// (teeth, gums, a tongue and a mouth's lining, by their own vertices' moves, in a head that may have turned; and what is soft of it, told by its normal's w, held that far within this body's own flesh, whose jaw may be slighter than GNM's)
const HELD = (field) => `${field}
struct Told { rows: mat3x4f, count: u32, first: u32, x: u32, y: u32 }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> state: array<vec4f>;
@group(0) @binding(2) var<storage, read> normals: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> placesNow: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> waysNow: array<vec4f>;
@compute @workgroup_size(64) fn held(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; if (i >= told.count) { return; } let v = 5u * (told.first + i); let n = normals[i].xyz; let x = state[v + 2u].xyz; let y = state[v + 3u].xyz; let z = state[v + 4u].xyz; let t = normalize(cross(n, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(n.x) > 0.7))); let b = cross(n, t);
  let now = normalize(cross(t + vec3f(dot(x, t), dot(y, t), dot(z, t)), b + vec3f(dot(x, b), dot(y, b), dot(z, b)))); var p = vec4f(state[v].xyz + state[v + 1u].xyz, 1.0) * told.rows;
  if (normals[i].w > 0.0) { for (var k = 0; k < 3; k++) { let over = sdf(p) + normals[i].w; if (over <= 0.0) { break; } p -= min(over, 0.006) * sdfNormal(p, 5e-4); } }
  placesNow[i] = vec4f(p, 0.0); waysNow[i] = vec4f(normalize(vec4f(now, 0.0) * told.rows), 0.0);
}`;
const PASSES = { sent: SENT, sloped: SLOPED, tied: TIED, borne: BORNE, faced: FACED }, passOf = (device, name) => once(device, `face ${name}`, () => pipe(device, PASSES[name], name));

const sub = (a, b) => a.map((v, e) => v - b[e]), dot = (a, b) => a.reduce((t, v, e) => t + v * b[e], 0);
// (how high the middle of the line lips meet in stands over its corners, and how flat it runs before it falls to them: 2 for an even bow)
function bowOf(line, up) { const middle = line[0].map((v, e) => (v + line[4][e]) / 2), high = (p) => dot(sub(p, middle), up), rest = high(line[2]), half = Math.abs(rest) > 2e-4 ? (high(line[1]) + high(line[3])) / 2 / rest : 0.75; return { rest, flat: -Math.log2(1 - Math.max(0.5, Math.min(0.985, half))) }; }
/** how lips are parted to be meshed (card.js), from the line they meet in (five points), a head's frame and a `gap`, metres each way: how the cut lies, half its length, how high its edges stand, how far back it may be, and how flat it runs before it falls to its corners: 2 for an even bow */
export function lipsApart(line, { up: over, forward }, gap) {
  const long = Math.hypot(...sub(line[4], line[0])), across = sub(line[4], line[0]).map((v) => v / long), ahead = sub(forward, across.map((v) => v * dot(forward, across))), l = Math.hypot(...ahead), z = ahead.map((v) => v / l), level = [z[1] * across[2] - z[2] * across[1], z[2] * across[0] - z[0] * across[2], z[0] * across[1] - z[1] * across[0]], up = level.map((v) => v * Math.sign(dot(level, over))), middle = line[0].map((v, e) => (v + line[4][e]) / 2), { rest, flat } = bowOf(line, up);
  return Float32Array.from([...middle, long / 2, ...across, rest + gap, ...up, rest - gap, ...z, -0.03, flat, 0, 0, 0]);
}
// (both rows stand together, the upper's front at least this far behind the middle of where the lips meet, which bow forward from their corners: metres of a grown head)
const LIP = 0.0073;
const rowOf = (rest) => (v) => [rest[3 * v], rest[3 * v + 1], rest[3 * v + 2]], amid = (l) => l[l.length >> 1], meetOf = (motion, rest) => { const [over, under] = [motion.edges[2].upper, motion.edges[2].lower].map((l) => rowOf(rest)(amid(l))); return over.map((v, e) => (v + under[e]) / 2); };
// (the five points lips meet in, each as far out as the lips are there: they bow forward from their corners)
function bowedOf(motion, rest, line, { up, forward }) {
  const row = rowOf(rest), across = [up[1] * forward[2] - up[2] * forward[1], up[2] * forward[0] - up[0] * forward[2], up[0] * forward[1] - up[1] * forward[0]], rows = ['upper', 'lower'].map((k) => motion.edges[2][k].map(row)), outAt = (l, p) => { const near = l.reduce((b, q) => (Math.abs(dot(sub(q, p), across)) < Math.abs(dot(sub(b, p), across)) ? q : b)); return dot(sub(near, p), forward); };
  return line.map((p) => { const more = (outAt(rows[0], p) + outAt(rows[1], p)) / 2; return p.map((q, e) => q + more * forward[e]); });
}
// (a lower gum's foot follows the fold over the chin: it leans in, a metre a metre, by what a face lacks there of FLESH before it, FOOT under where the lips meet)
const FLESH = 0.008, FOOT = 0.018, STANDS = LIP + 0.0026, RUN = 0.0075;
function leanOf(motion, rest, { up, forward, size }) {
  const row = rowOf(rest), meet = meetOf(motion, rest); let skin = -Infinity; for (let v = 0; v < motion.skinned; v++) { if (!motion.outer[v]) continue; const d = sub(row(v), meet), high = dot(d, up) + FOOT * size, ahead = dot(d, forward); if (Math.abs(high) < 0.003 * size && Math.hypot(...d.map((q, e) => q - dot(d, up) * up[e] - ahead * forward[e])) < 0.004 * size) skin = Math.max(skin, ahead); }
  return skin > -Infinity ? Math.max(0, FLESH - STANDS - skin / size) / RUN : 0;
}
// (how each vertex of a face's outside with flesh behind it stands before the jaws, for SENT: by how far its row of teeth is out at that place aside, which fades past the corners of a mouth and past where gums end)
// (a tooth's front stands this far before the row its arch is, and a gum falls back from DEEP under where the lips meet, as measured on four faces)
const PRESSED = 0.002, PROUD = 0.001, THICK = 0.005, DEEP = 0.013, FALLS = 0.44;
function againstOf(motion, rest, frame, count) {
  const { up, forward, size } = frame, row = rowOf(rest), meet = meetOf(motion, rest), out = new Float32Array(4 * count), across = [up[1] * forward[2] - up[2] * forward[1], up[2] * forward[0] - up[0] * forward[2], up[0] * forward[1] - up[1] * forward[0]];
  const rows = Object.fromEntries(['upper', 'lower'].map((jaw) => [jaw, archOf(motion, rest, jaw, frame).map((p) => sub(p, meet)).map((p) => [dot(p, across), dot(p, forward)]).sort((a, b) => a[0] - b[0])])), outAt = (l, x) => { let k = 1; while (k < l.length - 1 && l[k][0] < x) k++; const [a, b] = [l[k - 1], l[k]], u = Math.max(0, Math.min(1, (x - a[0]) / (b[0] - a[0] || 1))); return a[1] + u * (b[1] - a[1]); };
  for (let v = 0; v < motion.skinned; v++) {
    if (!motion.outer[v]) continue; const d = sub(row(v), meet), high = dot(d, up), aside = dot(d, across), lower = high < 0, stands = outAt(rows[lower ? 'lower' : 'upper'], aside) + PROUD * size, flesh = dot(d, forward) - stands + FALLS * Math.max(0, Math.abs(high) - DEEP * size), holds = (1 - smooth((Math.abs(aside) / size - 0.02) / 0.01)) * (1 - smooth((Math.abs(high) / size - 0.02) / 0.008));
    const full = holds * smooth((flesh / size - PRESSED) / (THICK - PRESSED)); if (flesh < 0.03 * size && full > 0) out.set([stands, PRESSED * size, full, +lower], 4 * v);
  }
  return out;
}
function archOf(motion, rest, jaw, { up, forward, size }) {
  const row = rowOf(rest), among = (l) => row(amid(l)), meet = meetOf(motion, rest), behind = dot(sub(meet, among(motion.arches.upper.out)), forward), back = Math.max(0, LIP * size - behind);
  const { out, edge } = motion.arches[jaw]; let l = out.map((v, k) => { const p = row(v), more = dot(sub(row(edge[k]), p), up); return p.map((q, e) => q + more * up[e] - back * forward[e]); });
  for (let k = 0; k < 3; k++) l = l.map((p, i) => p.map((q, e) => (i && i < l.length - 1 ? (l[i - 1][e] + 2 * q + l[i + 1][e]) / 4 : q))); return l;
}
// (a mouth's cheeks, vertices `from` to `to` of `rest`, brought out past the row of teeth and its gum, less and less toward the lips they grow from; answers which are cheek (1), and which close the mouth behind the row and under the tongue (2). GNM's teeth stand further in than Aya's)
const GUM = 0.0045, WALL = [0.009, 0.015];
function cheeksOut(rest, from, to, arch, up, size, fromLips, aside) {
  const flat = (v) => sub(v, up.map((q) => q * dot(v, up))), ends = [[arch[0], arch[1]], [arch.at(-1), arch.at(-2)]].map(([end, next]) => end.map((v, e) => v + 6 * (v - next[e]))), line = [ends[0], ...arch, ends[1]].map(flat), middle = flat(arch[0].map((v, e) => (v + arch.at(-1)[e]) / 2)), back = sub(flat(arch[0]), flat(arch[1])).map((v, e) => v + flat(arch.at(-1))[e] - flat(arch.at(-2))[e]), kept = new Uint8Array(to - from);
  for (let v = from; v < to; v++) {
    const p = [rest[3 * v], rest[3 * v + 1], rest[3 * v + 2]], here = flat(p); let near = Infinity, way = null;
    for (let k = 0; k + 1 < line.length; k++) { const s = sub(line[k + 1], line[k]), t = Math.max(0, Math.min(1, dot(sub(here, line[k]), s) / dot(s, s))), on = line[k].map((q, e) => q + t * s[e]), d = Math.hypot(...sub(here, on)); if (d >= near) continue; const l = Math.hypot(...s), side = [up[1] * s[2] - up[2] * s[1], up[2] * s[0] - up[0] * s[2], up[0] * s[1] - up[1] * s[0]].map((q) => q / l), out = Math.sign(dot(side, sub(on, middle))) || 1; near = d; way = side.map((q) => q * out); way.on = on; }
    const off = dot(sub(here, way.on), way), wall = 1 - smooth((-off / size - WALL[0]) / (WALL[1] - WALL[0])), lips = fromLips(p), by = Math.max(0, GUM * size - off) * wall * smooth((lips - 0.006) / 0.012); for (let e = 0; e < 3; e++) rest[3 * v + e] += by * way[e]; const beside = aside(p) > 0.62 && (off + by > 0 || (lips < 0.018 && wall > 0)), closes = dot(sub(here, middle), back) > 0 || (off < -WALL[0] * size && dot(sub(p, arch[0]), up) < 0); kept[v - from] = beside ? 1 : closes ? 2 : 0;
  }
  return kept;
}
const smooth = (t) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
/** GNM's head laid on a body: `given` its vertices there (gnm-motion.js's own, flat by 3), `fit` { turn, size } how it was laid, `line` the five points its lips meet in, its `frame`, its `eyes`: { balls each and its cornea, [x, y, z, r], and how wide they `blend` } */
export async function faceSkin(device, motion, given, { turn, size }, line, { up, forward }, { balls, blend }) {
  // (GNM's mouth may be roomier than this body's cheeks: it is drawn in, but for its front teeth and where it joins the lips)
  const { vertices: n, skinned, skin, colours, lips, groups: { lining: [lined], tongue } } = motion, rest = Float32Array.from(given), hollow = line[2].map((v, e) => v - 0.03 * forward[e]); for (let v = skinned; v < n; v++) { const [near, over] = v < lined ? [0.012, 0.02] : [0.004, 0.012]; const p = [rest[3 * v], rest[3 * v + 1], rest[3 * v + 2]], u = Math.max(0, Math.min(1, (asideOf(p, line, up)[1] - near) / over)), by = 0.22 * u * u * (3 - 2 * u); p.forEach((q, e) => (rest[3 * v + e] = q + by * (hollow[e] - q))); }
  // (its teeth and gums are Aya's own, and they fill what is behind its front lips: of GNM's lining only the cheeks are left, outside the row of teeth, and what closes the mouth behind it)
  const kept = cheeksOut(rest, lined, n, archOf(motion, rest, 'upper', { up, forward, size }), up, size, (p) => asideOf(p, line, up)[1], (p) => Math.abs(dot(sub(p, line[0].map((v, e) => (v + line[4][e]) / 2)), sub(line[4], line[0]))) / (dot(sub(line[4], line[0]), sub(line[4], line[0])) / 2)), inside = motion.inside.filter((_, i, all) => { const t = all.subarray(i - (i % 3), i - (i % 3) + 3); return t[0] >= lined ? t.some((v) => kept[v - lined] === 1) || t.every((v) => kept[v - lined]) : t[0] >= tongue[0]; });
  const put = (data) => { const whole = whole4(data), b = device.createBuffer({ size: whole.byteLength, usage: STORE }); device.queue.writeBuffer(b, 0, whole); return b; };
  const ring = Array.from({ length: n }, () => new Set()); for (const I of [skin, inside]) for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) { ring[I[t + k]].add(I[t + ((k + 1) % 3)]); ring[I[t + ((k + 1) % 3)]].add(I[t + k]); }
  const { normals } = meshOf(Float32Array.from(rest), skin), { normals: own } = meshOf(Float32Array.from(rest), inside), ringStarts = new Uint32Array(n + 1), slopes = []; for (let v = 0; v < n; v++) { ringStarts[v] = slopes.length / 4; for (const [j, g] of slopesAt(v, ring[v], rest, normals)) slopes.push(...g, j); } ringStarts[n] = slopes.length / 4; const rings = Float32Array.from(slopes); new Uint32Array(rings.buffer).forEach((_, i, a) => { if (i % 4 === 3) a[i] = slopes[i]; });
  // (its lips parted, as the places that are tied to them will be)
  const apart = Float32Array.from(rest); for (let v = 0; v < n; v++) if (lips[v]) { const [, far, share] = asideOf([rest[3 * v], rest[3 * v + 1], rest[3 * v + 2]], line, up), u = Math.max(0, Math.min(1, (far - NEAR[0]) / (NEAR[1] - NEAR[0]))), by = lips[v] * APART * share * (1 - u * u * (3 - 2 * u)); for (let e = 0; e < 3; e++) apart[3 * v + e] += by * up[e]; }
  const rows = (A) => Array.from({ length: n }, (_, v) => [A[3 * v], A[3 * v + 1], A[3 * v + 2]]), lo = [0, 1, 2].map((e) => { let a = Infinity, b = -Infinity; for (let v = e; v < rest.length; v += 3) { a = Math.min(a, rest[v]); b = Math.max(b, rest[v]); } return [(a + b) / 2, (b - a) / 2]; }), laid = gridOf({ points: rows(apart), normals: rows(normals), indices: Array.from(skin) }, [...lo.map(([m]) => m), Math.max(...lo.map(([, r]) => r))]), under = skinOn(device, laid);
  const T = skin.length / 3, state = new Float32Array(20 * n + 4 * T); for (let v = 0; v < n; v++) state.set(rest.subarray(3 * v, 3 * v + 3), 20 * v); new Uint32Array(state.buffer).set(Array.from({ length: 4 * T }, (_, i) => (i % 4 === 3 ? 0 : skin[3 * (i >> 2) + (i % 4)])), 20 * n);
  const held = { starts: put(motion.starts), entries: put(motion.entries), amounts: device.createBuffer({ size: 4 * motion.directions, usage: STORE }), state: put(state), ringStarts: put(ringStarts), ring: put(rings), bears: put(motion.bears), against: put(againstOf(motion, rest, { up, forward, size }, n)) }, toldSent = new Float32Array(60); toldSent.set([...forward, 0, ...up, DEEP * size, ...meetOf(motion, rest), FALLS], 48); new Uint32Array(toldSent.buffer)[0] = n; turn.forEach((r, k) => toldSent.set(r.map((v) => v * size), 4 + 4 * k)); const told = [uniform(device, toldSent), uniform(device, Uint32Array.from([n, 0, 0, 0]))], [sent, sloped, tied, borne, faced] = await Promise.all(['sent', 'sloped', 'tied', 'borne', 'faced'].map((k) => passOf(device, k)));
  // (and its mouth's insides, as they are drawn)
  const count = n - skinned, wide = (A, from, k = 3) => Float32Array.from({ length: 4 * count }, (_, i) => (i % 4 === 3 ? 1 : A[k * (from + (i >> 2)) + (i % 4)])), drawnIn = { at: [drawable(device, 16 * count), drawable(device, 16 * count)], is: drawable(device, 16 * count), lies: drawable(device, 16 * count), index: drawable(device, 4 * inside.length, true) }, ways = put(wide(own, skinned).map((q, i) => (i % 4 === 3 ? 0.0015 * (skinned + (i >> 2) >= lined) : q)));
  device.queue.writeBuffer(drawnIn.is.raw, 0, wide(colours, 0).map((v, i) => (i % 4 === 3 ? +(skinned + (i >> 2) < lined) : (v / 255) ** 2.2))); device.queue.writeBuffer(drawnIn.lies.raw, 0, wide(rest, skinned).map((v, i) => (i % 4 === 3 ? -1000 : 1000 * v))); device.queue.writeBuffer(drawnIn.index.raw, 0, Uint32Array.from(inside, (v) => v - skinned));
  const muscles = musclesOf(motion, rest, normals), flexed = await flexing(device); let eyes = balls, sentBy = null, pulls = null; const around = ringOf(motion.edges[2]), bowed = bowedOf(motion, rest, line, { up, forward }), born = new Map(); return { motion, rest, line, up, fit: { turn, size },
    /** the eyes the lids lie on, as they now look */
    looks(now) { eyes = now; }, state: held.state, inside: { ...drawnIn, count, indices: inside.length },
    /** made ready: what tells an encoder the mouth's insides as the last expression sent has them, in a head turned by `turn` (4 by 4, or null), within the flesh of `scene` as it stands, and answers what to let go of */
    async filling(scene, region) {
      const { field, entries, free } = await onField(scene, null, region), heldPass = await once(device, `held ${field}`, () => pipe(device, HELD(field), 'held'));
      return (encoder, turn) => { const m = turn ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], a = new Float32Array(16); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) a[4 * r + c] = m[4 * c + r]; new Uint32Array(a.buffer).set([count, skinned], 12); const of = uniform(device, a); run(device, encoder, heldPass, [[0, of], [1, held.state], [2, ways], [3, drawnIn.at[0].raw], [4, drawnIn.at[1].raw]], count, entries); return () => { of.destroy(); free(); }; };
    },
    /** how much of a place inside, `r` under the skin, the head bears and the neck, by the skin about it */
    bornAt(p, r) { const key = `${p} ${r}`; if (!born.has(key)) { if (born.size > 64) born.clear(); born.set(key, this.bearing(p, r)); } return born.get(key); },
    bearing(p, r) { const sum = [0, 0, 0]; for (let v = 0; v < skinned; v++) { if (!motion.outer[v]) continue; const w = Math.exp(-(((Math.hypot(p[0] - rest[3 * v], p[1] - rest[3 * v + 1], p[2] - rest[3 * v + 2]) - r) / 0.012) ** 2)), [h, k, c, o] = motion.bears.subarray(4 * v, 4 * v + 4); sum[0] += w * h; sum[1] += w * k; sum[2] += w * (h + k + c + o); } return sum[2] ? [sum[0] / sum[2], sum[1] / sum[2]] : [0, 0]; },
    /** the arch each jaw's teeth stand in at rest, from its right to its left, and how large a head it is beside a grown one */
    arch: (jaw) => ({ arch: archOf(motion, rest, jaw, { up, forward, size }), size, lean: jaw === 'lower' ? leanOf(motion, rest, { up, forward, size }) : 0 }),
    /** how far the lower teeth stand from the upper in front, as `bite` (jaw) has them, over how far the lips are parted there: how much of what is behind them can be seen, 0 to 1 */
    parted(bite) { const at = (v) => [0, 1, 2].map((e) => rest[3 * v + e]), front = motion.arches.lower.edge, p = at(front[front.length >> 1]), q = [0, 1, 2].map((r) => bite[r] * p[0] + bite[4 + r] * p[1] + bite[8 + r] * p[2] + bite[12 + r]), lips = [3, 9].map((k) => { const v = around[k], d = movedBy(motion, sentBy, v); return dot(at(v).map((s, e) => s + size * dot(turn[e], d)), up); }); return Math.max(0, Math.min(1, -dot(sub(q, p), up) / Math.max(0.004, Math.abs(lips[0] - lips[1])))); },
    /** how the lower jaw's teeth go with the last expression sent: one move, for teeth do not bend */
    jaw() { const all = [...motion.arches.lower.out, ...motion.arches.lower.edge], was = all.map((v) => [rest[3 * v], rest[3 * v + 1], rest[3 * v + 2]]); return carriedBy(was, all.map((v, k) => { const d = movedBy(motion, sentBy, v); return was[k].map((q, e) => q + size * dot(turn[e], d)); })); },
    /** where its lips' opening runs as the last expression sent has it, and which way the face looks (mouth-shade.js), in a head turned by `headTurn` */
    lips(headTurn) { const m = headTurn ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], placed = (p, w) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + w * m[12 + r]); return { lips: around.map((v) => { const d = movedBy(motion, sentBy, v); return placed(turn.map((r, e) => rest[3 * v + e] + size * dot(r, d)), 1); }), ahead: placed(forward, 0) }; },
    /** a part's places tied to it, once; `open` where they were with its lips apart */
    tie(part) { if (part.ties || part.gone) return; const a = new ArrayBuffer(144), F = new Float32Array(a), U = new Uint32Array(a), { grid } = laid; F.set([...grid.lo, grid.size]); U.set([...grid.dims, grid.starts.length, part.count], 4); F[9] = REACH; const { rest: high, flat } = bowOf(line, up); F.set([high, flat], 10); F.set([...up, 0], 12); bowed.forEach((p, k) => F.set([...p, 0], 16 + 4 * k)); const of = uniform(device, a), e = device.createCommandEncoder(), plain = () => device.createBuffer({ size: 16 * part.count, usage: STORE }); part.ties = plain(); part.faced = [plain(), plain(), plain()]; run(device, e, tied, [[0, of], ...under.held.slice(0, 3).map((b, k) => [k + 1, b]), [4, part.home[0]], [5, part.home[1]], [6, part.open ?? part.home[0]], [7, part.ties]], part.count); const by = uniform(device, Uint32Array.from([part.count, 5 * n, 0, 0])); run(device, e, borne, [[0, by], [1, held.state], [2, part.ties], [3, held.bears], [4, part.grip.held]], part.count); device.queue.submit([e.finish()]); [of, by].forEach((b) => b.destroy()); },
    /** GNM's vertices sent by an expression's numbers, told into `encoder` */
    send(encoder, asked) { sentBy = amountsOf(motion, asked); device.queue.writeBuffer(held.amounts, 0, sentBy); { const jaw = this.jaw(); toldSent.set(jaw, 16); toldSent.set(inverse(jaw), 32); device.queue.writeBuffer(told[0], 0, toldSent); } run(device, encoder, sent, [[0, told[0]], [1, held.starts], [2, held.entries], [3, held.amounts], [4, held.state], [5, held.against]], n); run(device, encoder, sloped, [[0, told[1]], [1, held.ringStarts], [2, held.ring], [3, held.state]], n); },
    /** how its neck's muscles pull as its head nods, `goes(p, by the head)` where a place goes */
    nods(goes) { pulls = pulled(muscles, goes); return pulls; },
    /** and a part's places with them, over its neck's muscles */
    face(encoder, part) { const a = new Float32Array(20); a.set(eyes.flat(), 4); new Uint32Array(a.buffer).set([part.count, 5 * n]); a[2] = blend; const of = uniform(device, a); run(device, encoder, faced, [[0, of], [1, held.state], [2, part.ties], [3, part.laid.home[0]], [4, part.laid.home[1]], [5, part.turns], ...part.faced.map((b, k) => [6 + k, b])], part.count); const over = pulls?.some((q) => q.pull > 0.01) ? flexedInto(encoder, part, flexed, muscles, pulls) : null; return { destroy: () => [of, over].forEach((b) => b?.destroy()) }; },
    free() { under.free(); [...Object.values(held), ...told, ways].forEach((b) => b.destroy()); [...drawnIn.at, drawnIn.is, drawnIn.lies, drawnIn.index].forEach((b) => b.free()); } };
}
// how a value changes about a vertex, from its neighbours': a weight for each (least squares in the skin's own plane)
export function slopesAt(v, ring, P, N) {
  const near = [...ring].map((j) => { const d = [0, 1, 2].map((e) => P[3 * j + e] - P[3 * v + e]); return [j, d, 1 / Math.max(1e-9, d[0] * d[0] + d[1] * d[1] + d[2] * d[2])]; }), M = [0, 1, 2].map((a) => [0, 1, 2].map((b) => near.reduce((s, [, d, w]) => s + w * d[a] * d[b], 0) + near.length * N[3 * v + a] * N[3 * v + b]));
  const c = (a, b, i, j) => M[a][i] * M[b][j] - M[a][j] * M[b][i], cof = [[c(1, 2, 1, 2), -c(0, 2, 1, 2), c(0, 1, 1, 2)], [-c(1, 2, 0, 2), c(0, 2, 0, 2), -c(0, 1, 0, 2)], [c(1, 2, 0, 1), -c(0, 2, 0, 1), c(0, 1, 0, 1)]], det = M[0][0] * cof[0][0] + M[0][1] * cof[1][0] + M[0][2] * cof[2][0]; if (Math.abs(det) < 1e-12) return near.map(([j]) => [j, [0, 0, 0]]);
  return near.map(([j, d, w]) => [j, cof.map((r) => (w * (r[0] * d[0] + r[1] * d[1] + r[2] * d[2])) / det)]);
}
// (as the card's aside)
function asideOf(p, line, up) { const { rest, flat } = bowOf(line, up), along = sub(line[4], line[0]), t = Math.max(0, Math.min(1, dot(sub(p, line[0]), along) / dot(along, along))), k = Math.min(3, Math.floor(4 * t)), to = line[k].map((v, e) => v + (4 * t - k) * (line[k + 1][e] - v)), high = rest * (1 - Math.abs(2 * t - 1) ** flat) - dot(sub(to, line[0].map((v, e) => v + t * along[e])), up), on = to.map((v, e) => v + high * up[e]), d = sub(p, on); return [dot(d, up), Math.hypot(...d), ((u) => u * u * (3 - 2 * u))(Math.min(1, Math.min(t, 1 - t) / 0.12))]; }
