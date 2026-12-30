// A GNM head fitted to a person's own skin on the graphics card: closest skin taken again as it nears, and each round solved for
// GNM's coefficients and the head's place, turn and size at once. Every round runs on the card; only what the fit comes to is
// brought back, as that is what is kept.
const STORE = 0x80 | 0x04 | 0x08, POSE = 7;
const SHADER = (n, count, tris) => `
struct Round { step: u32, reach: f32, hold: f32, pivot: u32 }
@group(0) @binding(0) var<storage, read> mean: array<f32>;
@group(0) @binding(1) var<storage, read> directions: array<u32>;
@group(0) @binding(2) var<storage, read> scales: array<f32>;
@group(0) @binding(3) var<storage, read_write> fit: array<f32>; // the coefficients, then the head's turn (rows), size and place
@group(0) @binding(4) var<storage, read_write> points: array<vec4f>;
@group(0) @binding(5) var<storage, read> skin: array<vec4f>; // three corners a triangle, the first's w how many of its sides are the skin's end
@group(0) @binding(6) var<storage, read_write> rows: array<f32>;
@group(0) @binding(7) var<storage, read_write> system: array<f32>;
@group(1) @binding(0) var<uniform> round: Round;
const N = ${n}u; const K = ${count}u; const U = ${count + POSE}u; const W = U + 1u; const T = ${tris}u;
fn direction(k: u32, i: u32) -> f32 { let at = k * 3u * N + i; let two = directions[at >> 1u]; return f32(select(i32(two << 16u) >> 16u, i32(two) >> 16u, (at & 1u) == 1u)) * scales[k]; }
fn turned(p: vec3f) -> vec3f { return vec3f(dot(vec3f(fit[K], fit[K + 1u], fit[K + 2u]), p), dot(vec3f(fit[K + 3u], fit[K + 4u], fit[K + 5u]), p), dot(vec3f(fit[K + 6u], fit[K + 7u], fit[K + 8u]), p)); }
fn nearest(p: vec3f, a: vec3f, b: vec3f, c: vec3f) -> vec4f { // (and in w whether it lies in the triangle's own middle)
  let ab = b - a; let ac = c - a; let ap = p - a; let d1 = dot(ab, ap); let d2 = dot(ac, ap); if (d1 <= 0.0 && d2 <= 0.0) { return vec4f(a, 0.0); }
  let bp = p - b; let d3 = dot(ab, bp); let d4 = dot(ac, bp); if (d3 >= 0.0 && d4 <= d3) { return vec4f(b, 0.0); }
  let vc = d1 * d4 - d3 * d2; if (vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0) { return vec4f(a + ab * (d1 / (d1 - d3)), 0.0); }
  let cp = p - c; let d5 = dot(ab, cp); let d6 = dot(ac, cp); if (d6 >= 0.0 && d5 <= d6) { return vec4f(c, 0.0); }
  let vb = d5 * d2 - d1 * d6; if (vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0) { return vec4f(a + ac * (d2 / (d2 - d6)), 0.0); }
  let va = d3 * d6 - d5 * d4; if (va <= 0.0 && d4 - d3 >= 0.0 && d5 - d6 >= 0.0) { return vec4f(b + (c - b) * ((d4 - d3) / ((d4 - d3) + (d5 - d6))), 0.0); }
  let q = 1.0 / (va + vb + vc); return vec4f(a + ab * (vb * q) + ac * (vc * q), 1.0);
}
@compute @workgroup_size(64) fn shaped(@builtin(global_invocation_id) id: vec3u) {
  let v = id.x; if (v >= N) { return; } var p = vec3f(mean[3u * v], mean[3u * v + 1u], mean[3u * v + 2u]);
  for (var k = 0u; k < K; k++) { let c = fit[k]; p += c * vec3f(direction(k, 3u * v), direction(k, 3u * v + 1u), direction(k, 3u * v + 2u)); } points[v] = vec4f(p, points[v].w);
}
// each point's share of the system: how it moves along the skin's own way there with every unknown, and how far off it is
@compute @workgroup_size(64) fn rowed(@builtin(global_invocation_id) id: vec3u) {
  let m = id.x; let v = m * round.step; let at = m * W; if (v >= N) { return; } for (var i = 0u; i < W; i++) { rows[at + i] = 0.0; } if (points[v].w == 0.0) { return; }
  let q = points[v].xyz; let size = fit[K + 9u]; let r = turned(q); let p = size * r + vec3f(fit[K + 10u], fit[K + 11u], fit[K + 12u]);
  var best = round.reach * round.reach; var hit = vec3f(0.0); var way = vec3f(0.0); var inside = false;
  for (var t = 0u; t < T; t++) { let a = skin[3u * t]; let ball = skin[3u * t + 1u].w; let d0 = p - a.xyz; let far = sqrt(best) + ball; if (dot(d0, d0) > far * far) { continue; } let b = skin[3u * t + 1u].xyz; let c = skin[3u * t + 2u].xyz; let near = nearest(p, a.xyz, b, c); let d = p - near.xyz; let l = dot(d, d); if (l < best) { best = l; hit = near.xyz; way = cross(b - a.xyz, c - a.xyz); inside = near.w > 0.5 || a.w == 0.0; } }
  if (!inside || dot(way, way) == 0.0) { return; } let w = normalize(way); let off = dot(w, hit - p); let trust = sqrt(1.0 / (1.0 + (off * off) / (0.0015 * 0.0015))) * points[v].w;
  for (var k = 0u; k < K; k++) { rows[at + k] = trust * size * dot(w, turned(vec3f(direction(k, 3u * v), direction(k, 3u * v + 1u), direction(k, 3u * v + 2u)))); }
  let arm = cross(size * r, w); rows[at + K] = trust * arm.x; rows[at + K + 1u] = trust * arm.y; rows[at + K + 2u] = trust * arm.z; rows[at + K + 3u] = trust * dot(w, r); rows[at + K + 4u] = trust * w.x; rows[at + K + 5u] = trust * w.y; rows[at + K + 6u] = trust * w.z; rows[at + U] = trust * off;
}
@compute @workgroup_size(64) fn summed(@builtin(global_invocation_id) id: vec3u) {
  let i = id.y; let j = id.x; if (i >= U || j > U || (j < i)) { return; } var s = 0.0; let count = (N + round.step - 1u) / round.step; for (var m = 0u; m < count; m++) { s += rows[m * W + i] * rows[m * W + j]; } system[i * W + j] = s;
}
// (a coefficient held to what a person's is, the head's own place and turn hardly)
@compute @workgroup_size(64) fn held(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; if (i >= U) { return; } for (var j = 0u; j < i; j++) { system[i * W + j] = system[j * W + i]; } if (i < K) { system[i * W + i] += round.hold; system[i * W + U] -= round.hold * fit[i]; } else { system[i * W + i] *= 1.0001; }
}
@group(1) @binding(1) var<storage, read_write> pivots: array<f32>;
@compute @workgroup_size(64) fn lifted(@builtin(global_invocation_id) id: vec3u) { let j = id.x; if (j <= U) { pivots[j] = system[round.pivot * W + j] / system[round.pivot * W + round.pivot]; } }
@compute @workgroup_size(8, 8) fn cleared(@builtin(global_invocation_id) id: vec3u) { let i = id.y; let j = id.x + round.pivot + 1u; if (i >= U || j > U) { return; } if (i == round.pivot) { system[i * W + j] = pivots[j]; } else { system[i * W + j] -= system[i * W + round.pivot] * pivots[j]; } }
@compute @workgroup_size(1) fn moved() {
  for (var k = 0u; k < K; k++) { fit[k] = clamp(fit[k] + system[k * W + U], -5.0, 5.0); }
  let t = vec3f(system[K * W + U], system[(K + 1u) * W + U], system[(K + 2u) * W + U]); let l = length(t); var R = array<vec3f, 3>(vec3f(fit[K], fit[K + 1u], fit[K + 2u]), vec3f(fit[K + 3u], fit[K + 4u], fit[K + 5u]), vec3f(fit[K + 6u], fit[K + 7u], fit[K + 8u]));
  if (l > 1e-9) { let a = t / l; let c = cos(l); let s = sin(l); for (var e = 0u; e < 3u; e++) { let col = vec3f(R[0][e], R[1][e], R[2][e]); let to = col * c + cross(a, col) * s + a * dot(a, col) * (1.0 - c); R[0][e] = to.x; R[1][e] = to.y; R[2][e] = to.z; } for (var i = 0u; i < 3u; i++) { for (var e = 0u; e < 3u; e++) { fit[K + 3u * i + e] = R[i][e]; } } }
  fit[K + 9u] += system[(K + 3u) * W + U]; for (var e = 0u; e < 3u; e++) { fit[K + 10u + e] += system[(K + 4u + e) * W + U]; }
}`;
const PASSES = { shaped: [0, 1, 2, 3, 4], rowed: [1, 2, 3, 4, 5, 6], summed: [6, 7], held: [3, 7], lifted: [7], cleared: [7], moved: [3, 7] }, PIVOTED = new Set(['lifted', 'cleared']), PLAIN = new Set(['shaped', 'moved']);
/** `a`'s bytes filled up to fours, as a card takes them */
export const whole4 = (a) => { if (a.byteLength % 4 === 0) return a; const b = new Uint8Array(Math.ceil(a.byteLength / 4) * 4); b.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)); return b; };
/** a GNM head (gnm.js) brought onto a skin, `skin` { positions, indices } wound outward, from `pose` { turn (three rows), size, at } and coefficients `by` (in GNM's own order);
 * `weigh(x, y, z)` how much a point of GNM's mean counts: { by, turn, size, at } */
export async function fitGnm(device, gnm, skin, { pose, by = [], weigh = () => 1, rounds = 30, hold = 3e-10 }) {
  const n = gnm.vertices, K = gnm.count, U = K + POSE, W = U + 1, tris = skin.indices.length / 3, buffer = (bytes, data, usage = STORE) => { const b = device.createBuffer({ size: Math.ceil(bytes / 4) * 4, usage }); if (data) device.queue.writeBuffer(b, 0, data); return b; };
  const used = new Set(gnm.skin), start = new Float32Array(4 * n), corners = new Float32Array(12 * tris), sides = new Map(), side = (a, b) => (a < b ? a * 1e7 + b : b * 1e7 + a), place = new Map(), joined = Array.from(skin.indices, (v) => { const k = [0, 1, 2].map((e) => Math.round(1e6 * skin.positions[3 * v + e])).join(); if (!place.has(k)) place.set(k, v); return place.get(k); });
  for (let v = 0; v < n; v++) start[4 * v + 3] = used.has(v) ? weigh(gnm.mean[3 * v], gnm.mean[3 * v + 1], gnm.mean[3 * v + 2]) : 0;
  for (let t = 0; t < tris; t++) for (let k = 0; k < 3; k++) { const s = side(joined[3 * t + k], joined[3 * t + ((k + 1) % 3)]); sides.set(s, (sides.get(s) ?? 0) + 1); }
  for (let t = 0; t < tris; t++) { let ends = 0, ball = 0; for (let k = 0; k < 3; k++) { for (let e = 0; e < 3; e++) corners[12 * t + 4 * k + e] = skin.positions[3 * skin.indices[3 * t + k] + e]; if (sides.get(side(joined[3 * t + k], joined[3 * t + ((k + 1) % 3)])) === 1) ends++; } for (let k = 1; k < 3; k++) ball = Math.max(ball, Math.hypot(...[0, 1, 2].map((e) => corners[12 * t + 4 * k + e] - corners[12 * t + e]))); corners[12 * t + 3] = ends; corners[12 * t + 7] = ball; }
  const fit = new Float32Array(K + 13); for (let k = 0; k < K; k++) fit[k] = by[gnm.order[k]] ?? 0; fit.set([...pose.turn.flat(), pose.size, ...pose.at], K);
  const buffers = [buffer(gnm.mean.byteLength, gnm.mean), buffer(gnm.directions.byteLength, whole4(gnm.directions)), buffer(4 * K, Float32Array.from(gnm.most.slice(0, K), (v) => v / 32767)), buffer(fit.byteLength, fit), buffer(start.byteLength, start), buffer(corners.byteLength, corners), buffer(4 * W * n), buffer(4 * W * U)], pivots = buffer(4 * W);
  const module = device.createShaderModule({ code: SHADER(n, K, tris) }), pipes = Object.fromEntries(await Promise.all(Object.keys(PASSES).map(async (entryPoint) => [entryPoint, await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } })]))), first = Object.fromEntries(Object.entries(PASSES).map(([name, uses]) => [name, device.createBindGroup({ layout: pipes[name].getBindGroupLayout(0), entries: uses.map((binding) => ({ binding, resource: { buffer: buffers[binding] } })) })])), uniforms = [];
  for (let r = 0; r < rounds; r++) {
    const step = r < rounds - 5 ? 4 : 1, told = (pivot = 0) => { const a = new ArrayBuffer(16); new Uint32Array(a, 0, 1)[0] = step; new Float32Array(a, 4, 2).set([Math.max(0.006, 0.03 * 0.8 ** r), (n / step) * Math.max(hold, 4e-6 * 0.4 ** r)]); new Uint32Array(a, 12, 1)[0] = pivot; const b = buffer(16, a, 0x40 | 0x08); uniforms.push(b); return b; }, base = told(), e = device.createCommandEncoder(), pass = e.beginComputePass();
    const run = (name, [x, y = 1], round = base) => { pass.setPipeline(pipes[name]); pass.setBindGroup(0, first[name]); if (!PLAIN.has(name)) pass.setBindGroup(1, device.createBindGroup({ layout: pipes[name].getBindGroupLayout(1), entries: [{ binding: 0, resource: { buffer: round } }, ...(PIVOTED.has(name) ? [{ binding: 1, resource: { buffer: pivots } }] : [])] })); pass.dispatchWorkgroups(x, y); };
    run('shaped', [Math.ceil(n / 64)]); run('rowed', [Math.ceil(n / step / 64)]); run('summed', [Math.ceil(W / 64), U]); run('held', [Math.ceil(U / 64)]); for (let p = 0; p < U; p++) { const at = told(p); run('lifted', [Math.ceil(W / 64)], at); run('cleared', [Math.ceil((W - p) / 8), Math.ceil(U / 8)], at); } run('moved', [1]); pass.end(); device.queue.submit([e.finish()]);
  }
  const back = buffer(fit.byteLength, null, 0x01 | 0x08), e = device.createCommandEncoder(); e.copyBufferToBuffer(buffers[3], 0, back, 0, fit.byteLength); device.queue.submit([e.finish()]); await back.mapAsync(1); const got = Array.from(new Float32Array(back.getMappedRange())); [...buffers, pivots, back, ...uniforms].forEach((b) => b.destroy());
  const all = Array(gnm.order.length).fill(0); for (let k = 0; k < K; k++) all[gnm.order[k]] = got[k]; return { by: all, turn: [0, 3, 6].map((i) => got.slice(K + i, K + i + 3)), size: got[K + 9], at: got.slice(K + 10, K + 13) };
}
/** GNM's points as such a fit lays them: positions, flat by 3 */
export const laidOut = (P, { turn, size, at }) => { const Q = new Float32Array(P.length); for (let v = 0; v < P.length; v += 3) for (let e = 0; e < 3; e++) Q[v + e] = size * (turn[e][0] * P[v] + turn[e][1] * P[v + 1] + turn[e][2] * P[v + 2]) + at[e]; return Q; };
