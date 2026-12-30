// The matching of a field to a surface (aya/match.js) on the graphics card. Each round every place's row and their sums are worked out
// there; the host solves the small system at a few step sizes, and the card tries them all at once. Only the sums, how far off each place
// is and what each try costs come back.
import { bearings, distanceIn, listed, WIDE } from '../aya/match.js';
import { solve } from '../aya/solve.js';

const STORE = 0x80 | 0x04 | 0x08, ON = 12, AIR = 4, LEAPS = [0.2, 1, 6, 40, 300, 3000];
/** rounds a look at what each number bears on is good for, and how much of a number is a little, in single precision */
const AGAIN = 8, LITTLE = 3e-5;
const FIELD = (S, K) => /* wgsl */`
const S = ${S}u; const K = ${K}u; const WIDE = ${WIDE}u; const SET = ${S * WIDE + K}u;
struct Told { on: u32, open: u32, top: u32, bearings: u32, near: f32, turn: f32, along: f32, share: f32 }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> args: array<f32>; // (every shape's numbers, then every blend's width; as it stands, then as each try has it)
@group(0) @binding(2) var<storage, read> lists: array<u32>; // (the shapes' kinds; the blends' kinds, and the two of each; where each shape's bearings start, and each blend's; the number each bears on)
@group(0) @binding(3) var<storage, read> samples: array<f32>;
var<private> d: array<f32, ${S + K}>;
fn shapeOf(kind: u32, A: array<f32, WIDE>, p: vec3f) -> f32 {
  if (kind >= 2u) {
    let q = vec3f(A[0] * p.x + A[1] * p.y + A[2] * p.z + A[3], A[4] * p.x + A[5] * p.y + A[6] * p.z + A[7], A[8] * p.x + A[9] * p.y + A[10] * p.z + A[11]); let r = A[13]; let s = A[14]; let c = A[15];
    if (kind == 3u) { let f = length(q.xz); let t = min(r, max(0.0, f * s + q.y * c)); return max(length(vec2f(f, q.y)) - r, length(vec2f(f - s * t, q.y - c * t)) * sign(c * f - s * q.y)); }
    let x = abs(q.x); let R = A[12]; let flat = x * x + q.y * q.y; return sqrt(max(0.0, flat + q.z * q.z + R * R - 2.0 * R * select(sqrt(flat), x * s + q.y * c, c * x > s * q.y))) - r;
  }
  let a = p - vec3f(A[0], A[1], A[2]); let b = vec3f(A[3], A[4], A[5]); let l2 = A[6]; let l = sqrt(l2); let y = dot(a, b) / l; let z = y - l; let r1 = A[7];
  if (kind == 1u) { let u = length(a - b * (y / l)) - r1; let v = abs(y - 0.5 * l) - 0.5 * l; return min(max(u, v), 0.0) + length(max(vec2f(u, v), vec2f(0.0))); }
  let r2 = A[8]; let rr = A[9]; let a2 = A[10]; if (a2 <= 0.0) { return min(length(a) - r1, length(a - b) - r2); }
  let w = length(a - b * (y / l)); let k = sign(rr) * rr * rr * w * w; if (sign(z) * a2 * z * z > k) { return length(vec2f(w, z)) - r2; } if (sign(y) * a2 * y * y < k) { return length(vec2f(w, y)) - r1; } return w * sqrt(a2 / l2) + y * rr / l - r1;
}
fn numbers(o: u32) -> array<f32, WIDE> { var A: array<f32, WIDE>; for (var e = 0u; e < WIDE; e++) { A[e] = args[o + e]; } return A; }
struct Two { p: f32, q: f32, k: f32, h: f32 }
fn twoOf(i: u32, nth: u32) -> Two { let kind = lists[S + i]; let x = d[lists[S + K + i]]; let y = d[lists[S + 2u * K + i]]; let p = select(x, -x, kind == 2u); let q = select(-y, y, kind == 0u); let k = args[SET * nth + S * WIDE + i]; return Two(p, q, k, select(0.0, max(0.0, k - abs(p - q)), k > 0.0)); }
fn fieldAt(p: vec3f, nth: u32) -> f32 {
  for (var i = 0u; i < S; i++) { d[i] = shapeOf(lists[i], numbers(SET * nth + WIDE * i), p); }
  for (var i = 0u; i < K; i++) { let two = twoOf(i, nth); let kind = lists[S + i]; let soft = select(0.0, two.h * two.h / (4.0 * two.k), two.h > 0.0); if (kind == 0u) { d[S + i] = min(two.p, two.q) - soft; } else if (kind == 1u) { d[S + i] = max(two.p, two.q) + soft; } else { d[S + i] = soft - min(two.p, two.q); } }
  return d[told.top];
}
fn at3(i: u32) -> vec3f { return vec3f(samples[i], samples[i + 1u], samples[i + 2u]); }
// a row's places: one, or two either side along the surface; what each counts, how much less than that the row should be, and what it is of (0 a place, 1 a slope, 2 open air)
struct Row { p: vec3f, q: vec3f, by: f32, less: f32, what: u32 }
fn rowOf(r: u32) -> Row {
  if (r < 3u * told.on) { let i = ${ON}u * (r / 3u); let m = r % 3u; let p = at3(i); if (m == 0u) { return Row(p, p, 1.0 / told.near, 0.0, 0u); } let u = told.along * at3(i + 3u + 3u * m); return Row(p + u, p - u, 1.0 / (2.0 * told.along * told.turn), 0.0, 1u); }
  let i = ${ON}u * told.on + ${AIR}u * (r - 3u * told.on); let off = samples[i + 3u]; let p = at3(i); return Row(p, p, sign(off) / told.near, 0.6 * abs(off) / told.near, 2u);
}
fn costOf(what: u32, r: f32) -> f32 { if (what == 2u && r > 0.0) { return 0.0; } if (what == 1u) { return 9.0 * log(1.0 + r * r / 9.0); } if (abs(r) < 3.0) { return r * r; } return 6.0 * abs(r) - 9.0; }
`;
const ROWS = (S, K, P) => `${FIELD(S, K)}
@group(0) @binding(4) var<storage, read> bears: array<f32>; // (what each bearing adds to its shape's numbers, WIDE of them; then how each blend's width goes with its number)
@group(0) @binding(5) var<storage, read_write> rows: array<f32>;
@group(0) @binding(6) var<storage, read_write> off: array<vec2f>; // (how far off each row is, and what it costs)
var<private> row: array<f32, ${P + 1}>; var<private> w: array<f32, ${S + K}>;
const FIRST = S + 3u * K; const SOFT = FIRST + S + 1u; const NUMBER = SOFT + K + 1u;
fn sloped(p: vec3f, by: f32) -> f32 {
  let out = fieldAt(p, 0u); for (var i = 0u; i < S + K; i++) { w[i] = 0.0; } w[told.top] = 1.0;
  for (var n = 0u; n < K; n++) {
    let i = K - 1u - n; let mine = w[S + i]; if (mine == 0.0) { continue; } let kind = lists[S + i]; let two = twoOf(i, 0u); let less = select(0.0, two.h / (2.0 * two.k), two.h > 0.0); let share = select(less, 1.0 - less, (two.p < two.q) == (kind != 1u));
    w[lists[S + K + i]] += mine * share; w[lists[S + 2u * K + i]] += select(1.0, -1.0, kind == 1u) * mine * (1.0 - share);
    if (two.h > 0.0) { for (var b = lists[SOFT + i]; b < lists[SOFT + i + 1u]; b++) { row[lists[NUMBER + told.bearings + b]] += by * select(1.0, -1.0, kind == 0u) * mine * bears[WIDE * told.bearings + b] * (less - less * less); } }
  }
  for (var i = 0u; i < S; i++) { if (abs(w[i]) <= 1e-5) { continue; } let own = numbers(WIDE * i); for (var b = lists[FIRST + i]; b < lists[FIRST + i + 1u]; b++) { var then = own; for (var e = 0u; e < WIDE; e++) { then[e] += bears[WIDE * b + e]; } row[lists[NUMBER + b]] += by * w[i] * (shapeOf(lists[i], then, p) - d[i]) / ${LITTLE}; } }
  return by * out;
}
@compute @workgroup_size(16) fn rowed(@builtin(global_invocation_id) id: vec3u) {
  let r = id.x; if (r >= 3u * told.on + told.open) { return; } let q = rowOf(r); for (var j = 0u; j <= ${P}u; j++) { row[j] = 0.0; }
  var e = sloped(q.p, q.by) - q.less; if (q.what == 1u) { e += sloped(q.q, -q.by); }
  let doubt = select(max(1.0, abs(e) / 3.0), 1.0 + e * e / 9.0, q.what == 1u); let much = select(sqrt(told.share / doubt), 0.0, q.what == 2u && e > 0.0); row[${P}u] = e; for (var j = 0u; j <= ${P}u; j++) { rows[${P + 1}u * r + j] = much * row[j]; } off[r] = vec2f(e, told.share * costOf(q.what, e));
}`;
const SUMS = (P) => `
@group(0) @binding(0) var<storage, read> rows: array<f32>;
@group(0) @binding(1) var<storage, read_write> sums: array<f32>;
@compute @workgroup_size(64) fn summed(@builtin(global_invocation_id) id: vec3u) { let i = id.x / ${P + 1}u; let j = id.x % ${P + 1}u; if (i > ${P}u || j > i) { return; } let n = arrayLength(&rows) / ${P + 1}u; var s = 0.0; for (var r = 0u; r < n; r++) { s += rows[${P + 1}u * r + i] * rows[${P + 1}u * r + j]; } sums[id.x] = s; }`;
const TRIES = (S, K) => `${FIELD(S, K)}
@group(0) @binding(4) var<storage, read_write> costs: array<f32>;
@compute @workgroup_size(16) fn tried(@builtin(global_invocation_id) id: vec3u) { let r = id.x; if (r >= 3u * told.on + told.open) { return; } let q = rowOf(r); for (var s = 0u; s < ${LEAPS.length}u; s++) { var e = q.by * fieldAt(q.p, s) - q.less; if (q.what == 1u) { e -= q.by * fieldAt(q.q, s); } costs[${LEAPS.length}u * r + s] = told.share * costOf(q.what, e); } }`;

const made = new WeakMap();
async function pipesOf(device, S, K, P) {
  const kept = made.get(device) ?? made.set(device, new Map()).get(device), key = [S, K, P].join(), pipe = (code, entryPoint) => device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint } });
  if (!kept.has(key)) kept.set(key, Promise.all([pipe(ROWS(S, K, P), 'rowed'), pipe(SUMS(P), 'summed'), pipe(TRIES(S, K), 'tried')]).catch((e) => { kept.delete(key); throw e; })); return kept.get(key);
}
/** match.js matching(...) of the same `spec`, each step() a promise of the same answer */
export async function matchingOnCard(device, { build, x: from, spread, low = spread.map((s) => -3 * s), high = spread.map((s) => 3 * s), points, count = 1500, near = 3e-4, turn = 0.06, sure = 2500, along = 4e-4 }) {
  const free = spread.flatMap((s, i) => (s > 0 ? [i] : [])), P = free.length, begun = [...from], little = spread.map(() => LITTLE), first = listed(build(from)), [S, K] = [first.of.length, first.kind.length], [rowed, summed, tried] = await pipesOf(device, S, K, P); let x = [...from], damp = 0.01, round = 0, bears = null, lists = null, held = {};
  const put = (name, data) => { const have = held[name]; if (have && have.size >= data.byteLength) { device.queue.writeBuffer(have, 0, data); return have; } have?.destroy(); const b = (held[name] = device.createBuffer({ size: Math.max(16, data.byteLength), usage: name === 'told' ? 0x48 : STORE })); device.queue.writeBuffer(b, 0, data); return b; }, room = (name, bytes, usage = STORE) => { const have = held[name]; if (have?.size === bytes) return have; have?.destroy(); return (held[name] = device.createBuffer({ size: bytes, usage })); };
  const run = (e, pipe, buffers, groups) => { const p = e.beginComputePass(); p.setPipeline(pipe); p.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })) })); p.dispatchWorkgroups(groups); p.end(); };
  const back = async (e, name, parts) => { const size = parts.reduce((s, [, n]) => s + n, 0), to = room(name, size, 0x01 | 0x08); let at = 0; for (const [b, n] of parts) { e.copyBufferToBuffer(b, 0, to, at, n); at += n; } device.queue.submit([e.finish()]); await to.mapAsync(1); const out = new Float32Array(to.getMappedRange().slice(0)); to.unmap(); return out; };
  const numbersOf = (all) => { const out = new Float32Array(all.length * (S * WIDE + K)); all.forEach((f, s) => { out.set(f.args, s * (S * WIDE + K)); out.set(f.k, s * (S * WIDE + K) + S * WIDE); }); return out; }, held0 = (to) => free.reduce((s, i) => s + ((to[i] - begun[i]) / spread[i]) ** 2, 0);
  function look(now) {
    const { on, softens } = bearings(build, x, now, free, little), n = on.reduce((s, l) => s + l.length, 0), starts = (all) => { const out = [0]; for (const l of all) out.push(out.at(-1) + l.length); return out; }, by = new Float32Array(WIDE * n + softens.reduce((s, l) => s + l.length, 0));
    on.flatMap((l, s) => l.map(([, then]) => then.map((v, e) => v - now.args[WIDE * s + e]))).forEach((more, b) => by.set(more, WIDE * b)); softens.flat().forEach(([, v], b) => (by[WIDE * n + b] = v)); bears = { n, by }; lists = Uint32Array.from([...now.of, ...now.kind, ...now.a, ...now.b, ...starts(on), ...starts(softens), ...on.flat().map(([j]) => j), ...softens.flat().map(([j]) => j)]);
  }
  return { get x() { return x; }, free, end: () => Object.values(held).forEach((b) => b.destroy()), async step() {
    const now = listed(build(x)), { on, open } = points(count, distanceIn(now).at), places = on.length / ON, air = open.length / AIR, N = 3 * places + air, share = sure / (3 * places); if (round++ % AGAIN === 0) look(now);
    const told = new ArrayBuffer(32); new Uint32Array(told, 0, 4).set([places, air, now.top, bears.n]); new Float32Array(told, 16, 4).set([near, turn, along, share]); const T = put('told', told), L = put('lists', lists), Q = put('samples', Float32Array.from([...on, ...open])), rows = room('rows', 4 * N * (P + 1)), off = room('off', 8 * N), sums = room('sums', 4 * (P + 1) ** 2);
    const e = device.createCommandEncoder(); run(e, rowed, [T, put('args', numbersOf([now])), L, Q, put('bears', bears.by), rows, off], Math.ceil(N / 16)); run(e, summed, [rows, sums], Math.ceil((P + 1) ** 2 / 64)); const got = await back(e, 'back', [[sums, 4 * (P + 1) ** 2], [off, 8 * N]]), W = P + 1;
    const A = Array.from({ length: P }, (_, i) => Float64Array.from({ length: P }, (_, j) => got[i >= j ? W * i + j : W * j + i])), g = Float64Array.from({ length: P }, (_, i) => -got[W * P + i]), at = W * W; let was = held0(x); for (let r = 0; r < N; r++) was += got[at + 2 * r + 1];
    free.forEach((i, j) => { const s = 1 / spread[i] ** 2; A[j][j] += s; g[j] -= s * (x[i] - begun[i]); });
    const tos = LEAPS.map((leap) => { const by = solve(A.map((r, i) => Array.from(r, (v, j) => (i === j ? v * (1 + damp * leap) : v))), g), to = [...x]; free.forEach((i, j) => (to[i] = Math.min(begun[i] + high[i], Math.max(begun[i] + low[i], x[i] + Math.max(-0.6 * spread[i], Math.min(0.6 * spread[i], by[j])))))); return to; });
    const f = device.createCommandEncoder(), costs = room('costs', 4 * N * LEAPS.length); run(f, tried, [T, put('tries', numbersOf(tos.map((to) => listed(build(to))))), L, Q, costs], Math.ceil(N / 16)); const cost = await back(f, 'back2', [[costs, 4 * N * LEAPS.length]]), all = tos.map(held0); for (let r = 0; r < N; r++) for (let s = 0; s < LEAPS.length; s++) all[s] += cost[LEAPS.length * r + s];
    const best = all.reduce((a, c, s) => (c < all[a] ? s : a), 0), gain = all[best] < was ? (was - all[best]) / was : 0; if (gain) { x = tos[best]; damp = Math.max(1e-6, damp * LEAPS[best]); } else damp *= 1000;
    const middle = (from2, step, n, much, q) => { const v = Float64Array.from({ length: n }, (_, k) => Math.abs(got[at + 2 * (from2(k))]) * much).sort(); return v[Math.floor(q * n)]; }, half = (q) => middle((k) => 3 * k, 3, places, near, q), slope = (q) => middle((k) => 3 * (k >> 1) + 1 + (k & 1), 1, 2 * places, turn, q); return { x, gain, off: [half(0.5), half(0.9)], slope: [slope(0.5), slope(0.9)] };
  } };
}
