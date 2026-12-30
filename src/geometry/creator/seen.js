// What of a model's skin about a place can be seen from outside, worked out on the graphics card for a likeness to be made of (bake.js):
// the model drawn from LOOKS ways round it, each place of its skin asked in each whether anything stands before it, and a little way into
// every fold from what is seen, a lip's or a nostril's. All of it stays on the card.
const LOOKS = 32, PIXEL = 0.0012, BEHIND = 0.001, EDGE = 0.12, INTO = 2, OVER = 0.88, OTHERS = 32, STORE = 0x80 | 0x04 | 0x08, ROOM = 256;
const LOOK = /* wgsl */`struct Look { ahead: vec4f, x: vec4f, y: vec4f, middle: vec4f } // (w: the way its triangles wind out; the pixels a side; its half width)
`;
const DRAWN = /* wgsl */`${LOOK}
@group(0) @binding(0) var<uniform> look: Look;
@group(0) @binding(1) var<storage, read> around: array<vec4f>; // (three a triangle; w: 0 what only stands in the way)
struct Out { @builtin(position) at: vec4f, @location(0) z: f32, @location(1) @interpolate(flat, either) out: f32 }
@vertex fn placed(@builtin(vertex_index) i: u32) -> Out {
  let t = 3u * (i / 3u); let n = cross(around[t + 1u].xyz - around[t].xyz, around[t + 2u].xyz - around[t].xyz); let d = around[i].xyz - look.middle.xyz; let R = look.middle.w; let z = dot(d, look.ahead.xyz);
  return Out(vec4f(dot(d, look.x.xyz) / R, dot(d, look.y.xyz) / R, 0.5 + 0.49 * z / R, 1.0), z, select(-1.0, 1.0, around[t].w == 0.0 || look.ahead.w * dot(n, look.ahead.xyz) > 0.0));
}
@fragment fn shown(o: Out) -> @location(0) f32 { return o.out * (o.z + 8.0); } // (how far on it stands, below 0 where its inside shows)
`;
const ASKED = /* wgsl */`${LOOK}
struct Told { region: vec4f, lo: vec4f, low: vec4i, dims: vec4u, others: array<vec4f, ${OTHERS}> } // (lo.w: a cell's size; low.w: how far a coarse cell reaches; dims: cells a side, coarse cells a side, triangles, others)
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> corners: array<vec4f>;
@group(0) @binding(2) var<storage, read> shades: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> marks: array<atomic<u32>>;
@group(0) @binding(4) var<uniform> look: Look;
@group(0) @binding(5) var drawn: texture_2d<f32>;
fn cellOf(p: vec3f) -> u32 { let q = vec3u(floor((p - told.lo.xyz) / told.lo.w)); return (q.x * told.dims.x + q.y) * told.dims.x + q.z; }
fn inside(p: vec3f) -> bool { if (distance(p, told.region.xyz) >= told.region.w) { return false; } for (var k = 0u; k < told.dims.w; k++) { let o = told.others[k]; if (distance(p, o.xyz) < ${OVER} * o.w) { return false; } } return true; }
fn finely(a: vec3f, b: vec3f, c: vec3f) -> u32 { return clamp(u32(ceil(max(distance(a, b), max(distance(b, c), distance(c, a))) / (0.5 * told.lo.w))), 1u, 160u); }
@compute @workgroup_size(16) fn looked(@builtin(global_invocation_id) id: vec3u) {
  let t = id.x + id.y * 65535u * 16u; if (t >= told.dims.z) { return; } let a = corners[3u * t].xyz; let b = corners[3u * t + 1u].xyz; let c = corners[3u * t + 2u].xyz; let m = finely(a, b, c); let u = (b - a) / f32(m); let v = (c - a) / f32(m);
  for (var i = 0u; i <= m; i++) { for (var k = 0u; k <= m - i; k++) {
    let p = a + f32(i) * u + f32(k) * v; if (!inside(p)) { continue; } let f = vec2f(f32(i), f32(k)) / f32(m); let n = normalize(shades[3u * t].xyz * (1.0 - f.x - f.y) + shades[3u * t + 1u].xyz * f.x + shades[3u * t + 2u].xyz * f.y); if (dot(n, look.ahead.xyz) <= ${EDGE}) { continue; }
    let d = p - look.middle.xyz; let R = look.middle.w; let at = vec2i(floor(vec2f(0.5 + 0.5 * dot(d, look.x.xyz) / R, 0.5 - 0.5 * dot(d, look.y.xyz) / R) * look.x.w)); let first = textureLoad(drawn, at, 0).x; if (first <= 0.0 || dot(d, look.ahead.xyz) - (first - 8.0) <= -${BEHIND}) { continue; }
    let cell = cellOf(p); atomicOr(&marks[cell >> 5u], 1u << (cell & 31u));
  } }
}
@group(0) @binding(6) var<storage, read> seen: array<u32>;
@group(0) @binding(7) var<storage, read_write> coarse: array<atomic<u32>>;
@compute @workgroup_size(16) fn counted(@builtin(global_invocation_id) id: vec3u) { // (which places of the skin count, and the coarse cells they lie in)
  let t = id.x + id.y * 65535u * 16u; if (t >= told.dims.z) { return; } let a = corners[3u * t].xyz; let b = corners[3u * t + 1u].xyz; let c = corners[3u * t + 2u].xyz; let m = finely(a, b, c); let u = (b - a) / f32(m); let v = (c - a) / f32(m);
  for (var i = 0u; i <= m; i++) { for (var k = 0u; k <= m - i; k++) {
    let p = a + f32(i) * u + f32(k) * v; if (!inside(p)) { continue; } let cell = cellOf(p); if ((seen[cell >> 5u] & (1u << (cell & 31u))) == 0u) { continue; } atomicOr(&marks[cell >> 5u], 1u << (cell & 31u));
    let q = vec3u(vec3i(floor(p / (2.0 * told.lo.w))) - told.low.xyz); let on = (q.x * told.dims.y + q.y) * told.dims.y + q.z; atomicOr(&coarse[on >> 5u], 1u << (on & 31u));
  } }
}
`;
const WIDER = /* wgsl */`
struct Told { stride: u32, reach: i32, side: u32, words: u32, low: vec4i }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> from: array<u32>;
@group(0) @binding(2) var<storage, read_write> wide: array<u32>;
fn bitsAt(at: i32) -> u32 { if (at < 0) { return 0u; } let w = u32(at) >> 5u; let b = u32(at) & 31u; if (w >= told.words) { return 0u; } let low = from[w] >> b; if (b == 0u || w + 1u >= told.words) { return low; } return low | (from[w + 1u] << (32u - b)); }
@compute @workgroup_size(64) fn wider(@builtin(global_invocation_id) id: vec3u) { let w = id.x + id.y * 65535u * 64u; if (w >= told.words) { return; } var all = 0u; for (var d = -told.reach; d <= told.reach; d++) { all |= bitsAt(i32(32u * w) + d * i32(told.stride)); } wide[w] = all; }
@group(0) @binding(3) var<storage, read_write> cells: array<vec4i>;
@group(0) @binding(4) var<storage, read_write> counts: array<atomic<u32>>;
@compute @workgroup_size(64) fn listed(@builtin(global_invocation_id) id: vec3u) { let w = id.x + id.y * 65535u * 64u; if (w >= told.words) { return; } var bits = from[w]; loop { if (bits == 0u) { break; } let b = firstTrailingBit(bits); bits &= bits - 1u; let at = 32u * w + b; let to = atomicAdd(&counts[0], 1u); if (to < arrayLength(&cells)) { cells[to] = vec4i(told.low.xyz + vec3i(i32(at / (told.side * told.side)), i32((at / told.side) % told.side), i32(at % told.side)), 0); } } }
@group(0) @binding(5) var<storage, read_write> args: array<u32>;
@compute @workgroup_size(1) fn told16() { let n = min(atomicLoad(&counts[0]), arrayLength(&cells)); atomicStore(&counts[0], n); let groups = (n + 15u) / 16u; args[0] = min(groups, 65535u); args[1] = (groups + 65534u) / 65535u; args[2] = 1u; }
`.replaceAll('from[', 'given[').replace('read> from:', 'read> given:');
const made = new WeakMap();
function pipesOf(device) {
  if (!made.has(device)) made.set(device, (async () => {
    const drawn = device.createShaderModule({ code: DRAWN }), asked = device.createShaderModule({ code: ASKED }), wide = device.createShaderModule({ code: WIDER }), pipe = (module) => (entryPoint) => device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } });
    const [draw, looked, counted, wider, listed, told16] = await Promise.all([device.createRenderPipelineAsync({ layout: 'auto', vertex: { module: drawn, entryPoint: 'placed' }, fragment: { module: drawn, entryPoint: 'shown', targets: [{ format: 'r32float' }] }, primitive: { topology: 'triangle-list' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' } }), ...['looked', 'counted'].map(pipe(asked)), ...['wider', 'listed', 'told16'].map(pipe(wide))]);
    return { draw, looked, counted, wider, listed, told16 };
  })().catch((e) => { made.delete(device); throw e; }));
  return made.get(device);
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (v) => { const l = Math.hypot(...v); return v.map((c) => c / l); };
/** which places of a skin count, by cells of `cell` m, and the coarse cells, twice that, that they and all within `far` m of them lie in, put into `cells` with
 * their number in `counts` and the groups to go through them in `args`: `around` the model about it (aya/likeness.js toBake), `corners` and `shades` its skin there on the card; answers { bits, side } */
export async function seenOnCard(device, { around, way, triangles, region, without, lo, cell, far }, { corners, shades, cells, counts, args }) {
  const pipes = await pipesOf(device), spent = [], put = (data, usage = STORE) => { const b = device.createBuffer({ size: Math.max(16, data.byteLength), usage }); device.queue.writeBuffer(b, 0, data); spent.push(b); return b; }, room = (bytes) => { const b = device.createBuffer({ size: Math.max(16, bytes), usage: STORE }); spent.push(b); return b; };
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < around.length; i += 4) for (let e = 0; e < 3; e++) { low[e] = Math.min(low[e], around[i + e]); high[e] = Math.max(high[e], around[i + e]); }
  const middle = low.map((v, e) => (v + high[e]) / 2), R = Math.hypot(...high.map((v, e) => v - low[e])) / 2 + PIXEL, W = Math.min(device.limits.maxTextureDimension2D, Math.ceil((2 * R) / PIXEL)), coarse = 2 * cell, r = region[3];
  const side = Math.ceil((2 * r + 0.06) / cell), wide = Math.ceil((2 * r + 0.12) / coarse), words = Math.ceil(side ** 3 / 32), few = Math.ceil(wide ** 3 / 32), from = [0, 1, 2].map((e) => Math.floor((region[e] - r - 0.06) / coarse));
  const looks = new Float32Array((ROOM / 4) * LOOKS); for (let i = 0; i < LOOKS; i++) { const up = 1 - (2 * (i + 0.5)) / LOOKS, turn = Math.PI * (1 + Math.sqrt(5)) * (i + 0.5), h = Math.sqrt(1 - up * up), ahead = [h * Math.cos(turn), up, h * Math.sin(turn)], x = unit(cross(Math.abs(up) < 0.95 ? [0, 1, 0] : [1, 0, 0], ahead)); looks.set([...ahead, way, ...x, W, ...cross(ahead, x), 0, ...middle, R], (ROOM / 4) * i); }
  const told = new ArrayBuffer(64 + 16 * OTHERS), F = new Float32Array(told), I = new Int32Array(told); F.set([...region, ...lo, cell]); I.set([...from, 0, side, wide, triangles, without.length], 8); without.forEach((o, k) => F.set(o, 16 + 4 * k));
  const UNIFORM = 0x40 | 0x08, lookAt = put(looks, UNIFORM), skin = put(told, UNIFORM), model = put(around), marks = room(4 * words), other = room(4 * words), bits = device.createBuffer({ size: Math.max(16, 4 * words), usage: STORE }), on = room(4 * few), next = room(4 * few), image = device.createTexture({ size: [W, W], format: 'r32float', usage: 0x10 | 0x04 }), depth = device.createTexture({ size: [W, W], format: 'depth32float', usage: 0x10 });
  const group = (pipe, uses) => device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: uses.map(([binding, resource]) => ({ binding, resource: resource.size !== undefined && !resource.buffer ? { buffer: resource } : resource })) }), run = (e, pipe, uses, count, per) => { const p = e.beginComputePass(), n = Math.ceil(count / per); p.setPipeline(pipe); p.setBindGroup(0, group(pipe, uses)); p.dispatchWorkgroups(Math.min(65535, Math.max(1, n)), Math.max(1, Math.ceil(n / 65535))); p.end(); };
  const view = image.createView(), deep = depth.createView(), lookOf = (i) => ({ buffer: lookAt, offset: ROOM * i, size: 64 });
  for (let i = 0; i < LOOKS; i++) {
    const e = device.createCommandEncoder(), p = e.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }], depthStencilAttachment: { view: deep, depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 0 } }); p.setPipeline(pipes.draw); p.setBindGroup(0, group(pipes.draw, [[0, lookOf(i)], [1, model]])); p.draw(around.length / 4); p.end();
    run(e, pipes.looked, [[0, skin], [1, corners], [2, shades], [3, marks], [4, lookOf(i)], [5, view]], triangles, 16); device.queue.submit([e.finish()]);
  }
  const e = device.createCommandEncoder(), spread = (a, b, dims, all, reach) => [1, dims, dims * dims].forEach((stride, k) => run(e, pipes.wider, [[0, put(Int32Array.from([stride, reach, dims, all, ...from, 0]), UNIFORM)], [1, k % 2 ? b : a], [2, k % 2 ? a : b]], all, 64));
  spread(marks, other, side, words, INTO); run(e, pipes.counted, [[0, skin], [1, corners], [3, bits], [6, other], [7, on]], triangles, 16); spread(on, next, wide, few, Math.ceil(far / coarse));
  run(e, pipes.listed, [[0, put(Int32Array.from([1, 0, wide, few, ...from, 0]), UNIFORM)], [1, next], [3, cells], [4, counts]], few, 64); run(e, pipes.told16, [[3, cells], [4, counts], [5, args]], 1, 1); device.queue.submit([e.finish()]);
  spent.forEach((b) => b.destroy()); image.destroy(); depth.destroy(); return { bits, side };
}
