// The muscle that turns a head, under the skin of its neck: a sternomastoid a side, from behind the ear to the breastbone and the collarbone. How long it is now beside its
// rest tells all: what shortens is thicker, for its volume stays, and stands off the neck like a string; what is drawn long comes up a little. The skin lies over it.
import { pipe, once, run, uniform } from './card.js';

const STEPS = 7, HEADS = 4, FULL = 0.11, DRAWN = 0.12, OVER = 0.003, SOFT = 0.008, HOLLOW = 0.22;
// (from the ear down, in metres: how thick, how much wider than thick, and how far it comes up at full pull)
const SHAPE = { sternum: { thick: [0.005, 0.0075, 0.0085, 0.008, 0.0065, 0.0045, 0.0035], wide: [1.4, 1.7, 1.8, 1.7, 1.4, 1.1, 1], up: [0, 0.0045, 0.0075, 0.009, 0.0095, 0.007, 0] }, clavicle: { thick: [0.004, 0.006, 0.0065, 0.006, 0.005, 0.004, 0.003], wide: [1.4, 1.8, 2.2, 2.4, 2.4, 2.4, 2.2], up: [0, 0.002, 0.0035, 0.0045, 0.0045, 0.003, 0] } };
const FLEXED = `struct Told { count: u32, x: u32, y: u32, z: u32, way: array<vec4f, ${HEADS * STEPS}>, out: array<vec4f, ${HEADS * STEPS}>, now: array<vec4f, ${HEADS * STEPS}> } // (a point on the skin and how thick there at rest; the way out and how much wider; how thick now, and how far come up)
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read_write> places: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> ways: array<vec4f>;
fn both(a: f32, b: f32) -> f32 { let h = max(0.004 - abs(a - b), 0.0) / 0.004; return min(a, b) - 0.001 * h * h; }
fn over(d: f32) -> f32 { let k = max(0.0, 1.0 - abs(d) / ${SOFT}); return max(0.0, -d) + ${SOFT / 4} * k * k; } // (how far skin is lifted by what comes within d of it)
fn lifted(p: vec3f) -> f32 {
  // (a side's two heads are one muscle, so skin passes from one to the other without an edge)
  var by = 0.0; for (var side = 0u; side < ${HEADS / 2}u; side++) { var rest = 1.0; var now = 1.0; var aside = 1.0; var pull = 0.0; var all = 0.0; for (var k = 0u; k < ${2 * STEPS}u; k++) { let s = k % ${STEPS}u; if (s == ${STEPS - 1}u) { continue; }
    let i = ${2 * STEPS}u * side + k; let a = told.way[i]; let b = told.way[i + 1u]; let ab = b.xyz - a.xyz; let t = clamp(dot(p - a.xyz, ab) / dot(ab, ab), 0.0, 1.0); let v = p - mix(a.xyz, b.xyz, t);
    let o = mix(told.out[i], told.out[i + 1u], t); let n = normalize(o.xyz); let high = dot(v, n); let off = length(v - high * n); let w = mix(told.now[i], told.now[i + 1u], t); let r = mix(a.w, b.w, t);
    rest = both(rest, length(vec2f(off / o.w, high + ${OVER} + r)) - r); now = both(now, length(vec2f(off / o.w, high + ${OVER} + w.x - w.y)) - w.x); aside = both(aside, length(v) - r * o.w); let e = exp(-dot(v, v) / 0.0004) + 1e-9; pull += e * w.y; all += e; }
    // (what a pulling muscle stands out of sinks a little beside it)
    let u = (aside - 0.007) / 0.007; by += over(now) - over(rest) - ${HOLLOW} * pull / all * exp(-u * u); } return by;
}
@compute @workgroup_size(64) fn flexed(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= told.count) { return; } let p = places[i].xyz; let n = ways[i].xyz; let by = lifted(p); let x = normalize(cross(n, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(n.x) > 0.7))); let y = cross(n, x);
  let dx = (lifted(p + 0.0008 * x) - lifted(p - 0.0008 * x)) / 0.0016; let dy = (lifted(p + 0.0008 * y) - lifted(p - 0.0008 * y)) / 0.0016; places[i] = vec4f(p + by * n, places[i].w); ways[i] = vec4f(normalize(n - dx * x - dy * y), ways[i].w);
}`;
export const flexing = (device) => once(device, 'neck flexed', () => pipe(device, FLEXED, 'flexed'));
const mixed = (by, all) => [0, 1, 2].map((e) => by.reduce((s, w, k) => s + w * all[k][e], 0)), unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((q) => q / l); };
/** the muscles of a head at rest, `rest` its vertices and `normals` theirs, flat by 3: each head's way along the skin, and how it is made */
export function musclesOf({ muscles }, rest, normals) {
  const row = (A, v) => [A[3 * v], A[3 * v + 1], A[3 * v + 2]]; return muscles.map(({ side, to, way }) => { const on = way.map(({ of, by }) => mixed(by, of.map((v) => row(rest, v)))); return { side, to, on, out: way.map(({ of, by }) => unit(mixed(by, of.map((v) => row(normals, v))))), size: Math.hypot(...on[0].map((v, e) => v - on[STEPS - 1][e])) / 0.165, ...SHAPE[to] }; });
}
/** how they pull as a head nods, `goes(p, head)` where a place borne by the head goes and one by the chest: { each head's length beside its rest, and its pull, 0 to 1 } */
export function pulled(muscles, goes) {
  const far = (a, b) => Math.hypot(...a.map((v, e) => v - b[e])), ease = (u) => { const q = Math.max(0, Math.min(1, u)); return q * q * (3 - 2 * q); }, long = muscles.map(({ on }) => far(goes(on[0], true), goes(on[STEPS - 1], false)) / far(on[0], on[STEPS - 1]));
  // (a side's two heads are one muscle on one nerve: they pull together)
  return long.map((l, h) => { const both = (l + long[h ^ 1]) / 2; return { long: l, pull: Math.min(1, ease((1 - both) / FULL) + 0.25 * ease((both - 1) / DRAWN)) }; });
}
/** skin of a part, as its face has it, laid over them; told into `encoder`, and what is to be let go of after */
export function flexedInto(encoder, part, pipeline, muscles, pulls) {
  const a = new Float32Array(4 + 12 * HEADS * STEPS); new Uint32Array(a.buffer)[0] = part.count; muscles.forEach(({ on, out, thick, wide, up, size }, h) => on.forEach((p, s) => { const i = STEPS * h + s, r = size * thick[s], block = 4 * HEADS * STEPS; a.set([...p, r], 4 + 4 * i); a.set([...out[s], wide[s]], 4 + block + 4 * i); a.set([r / Math.sqrt(pulls[h].long), size * up[s] * pulls[h].pull], 4 + 2 * block + 4 * i); }));
  const of = uniform(part.device, a); run(part.device, encoder, pipeline, [[0, of], [1, part.faced[0]], [2, part.faced[1]]], part.count); return of;
}
