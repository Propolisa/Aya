// A likeness's layer (aya/detail.js) made on the graphics card: each cell about the skin asked at its corners and between them how
// far the skin lies from the shapes, and parted in eight where its corners do not tell what lies between, a level at a time. Only the
// layer comes back, to be kept.
import { compile } from '@propolisa/sdf';
import { image } from '@propolisa/sdf/program.js';
import { programCode } from './card.js';
import { seenOnCard } from './seen.js';
import { ENDING, SKIN } from './skin.js';

const STORE = 0x80 | 0x04 | 0x08, ARGS = 0x80 | 0x100 | 0x08, HALF = 2048, MOST = 1 << 21;
const CODE = (program) => `@group(1) @binding(0) var sdfProgram: texture_2d<f32>;
${programCode(program)}
struct Told { gridAt: vec3f, gridCell: f32, gridDims: vec3u, lists: u32, unused: u32, countCell: f32, countDims: u32, coarse: f32, deep: f32, far: f32, fade: f32, reach: f32, within: f32, levels: u32, most: u32, over: f32, ebb: vec4f }
struct Cell { at: vec4i } // (and its level)
struct Leaf { at: vec4i, low: vec4f, high: vec4f }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> corners: array<vec4f>;
@group(0) @binding(2) var<storage, read> ways: array<vec4f>;
@group(0) @binding(3) var<storage, read> index: array<u32>; // a grid's starts and its lists
@group(0) @binding(9) var<storage, read> marked: array<u32>; // (which cells of the skin count)
@group(0) @binding(4) var<storage, read> now: array<Cell>;
@group(0) @binding(5) var<storage, read_write> next: array<Cell>;
@group(0) @binding(6) var<storage, read_write> leaves: array<Leaf>;
@group(0) @binding(7) var<storage, read_write> counts: array<atomic<u32>>; // now, next, leaves
${SKIN}
${ENDING}
fn eased(x: f32) -> f32 { let u = clamp(x, 0.0, 1.0); return 1.0 - u * u * (3.0 - 2.0 * u); }
// (how far a skin stands off the shapes about a place whose own distance to them is f, let go of past where it ends. From its last
// triangles on it is as where the skin is nearest, for they run on flat, and a neck does not)
fn stoodOff(q: Near, f: f32) -> f32 { var d = q.d - f; var gone = 0.0; let end = ending(q); if (end > 0.0) { d = mix(d, -sdfDistance(q.hit), end); } if (q.past > 0.0) { gone = length(vec2f(q.d, q.past)); } return eased(gone / told.fade) * eased((abs(d) - told.deep) / (told.far - told.deep)) * d; }
fn counted(p: vec3f) -> bool { let q = vec3i(floor((p - told.gridAt) / told.countCell)); let W = i32(told.countDims); if (any(q < vec3i(0)) || any(q >= vec3i(W))) { return false; } let at = u32((q.x * W + q.y) * W + q.z); return (marked[at >> 5u] & (1u << (at & 31u))) != 0u; }
@compute @workgroup_size(16)
fn parted(@builtin(global_invocation_id) id: vec3u) {
  let n = id.x + id.y * 65535u * 16u; if (n >= atomicLoad(&counts[0])) { return; } let cell = now[n].at; let level = u32(cell.w); let h = told.coarse / f32(1u << level); let at = vec3f(cell.xyz) * h;
  // (where a skin lets go far out, a cell whose middle is well off what it comes to says nothing)
  if (told.fade > 0.02 && level != told.levels) { let mid = at + vec3f(0.5 * h); let q = skinAt(mid, vec3f(0.0)); if (!q.ok) { return; } let f = sdfDistance(mid); if (abs(f + stoodOff(q, f)) > 0.018 + 1.74 * h) { return; } }
  var off = array<f32, 27>(); var stands = array<f32, 27>(); var meets = false; var read = false; let last = level == told.levels;
  for (var k = 0u; k < 27u; k++) {
    let o = vec3u(k % 3u, (k / 3u) % 3u, k / 9u); if (last && any(o == vec3u(1u))) { continue; } let p = at + vec3f(o) * 0.5 * h; let q = skinAt(p, vec3f(0.0)); stands[k] = 1.0; if (!q.ok) { continue; }
    let f = sdfDistance(p); let stand = stoodOff(q, f); let d = q.d - f; if (abs(q.d) < 1.2 * h || abs(f) < 1.2 * h || (q.d < 0.0) != (f < 0.0)) { read = true; } var ebbing = 1.0; if (told.over > 0.0) { ebbing = eased((told.ebb.w - dot(told.ebb.xyz, p)) / told.over); } off[k] = ebbing * stand; stands[k] = select(abs(q.d), 1.0, q.past > 0.0); if (stands[k] < 0.9 * h && abs(d) < told.far && counted(q.hit)) { meets = true; }
  }
  var worst = 0.0;
  if (meets && !last) { for (var k = 0u; k < 27u; k++) { let o = vec3u(k % 3u, (k / 3u) % 3u, k / 9u); if (!any(o == vec3u(1u)) || stands[k] > 0.75 * h) { continue; } var guess = 0.0; for (var e = 0u; e < 8u; e++) { let c = 2u * vec3u(e & 1u, (e >> 1u) & 1u, e >> 2u); let w = select(select(vec3f(0.0), vec3f(1.0), c == o), vec3f(0.5), o == vec3u(1u)); guess += w.x * w.y * w.z * off[c.x + 3u * c.y + 9u * c.z]; } worst = max(worst, abs(off[k] - guess)); } }
  // (one by neither surface nor between them is told well enough by its corners: no field may end where a mesher still asks it how far off the skin is)
  if (read && worst > told.within) { let first = atomicAdd(&counts[1], 8u); if (first + 8u <= told.most) { for (var e = 0u; e < 8u; e++) { next[first + e].at = vec4i(2 * cell.xyz + vec3i(i32(e & 1u), i32((e >> 1u) & 1u), i32(e >> 2u)), cell.w + 1); } return; } }
  let low = vec4f(off[0], off[2], off[6], off[8]); let high = vec4f(off[18], off[20], off[24], off[26]); if (all(low == vec4f(0.0)) && all(high == vec4f(0.0))) { return; } let to = atomicAdd(&counts[2], 1u); if (to < told.most) { leaves[to] = Leaf(cell, low, high); }
}
@group(0) @binding(8) var<storage, read_write> args: array<u32>;
// (the next level's cells to go through)
@compute @workgroup_size(1)
fn turned() { let n = min(atomicLoad(&counts[1]), told.most); atomicStore(&counts[0], n); atomicStore(&counts[1], 0u); let groups = (n + 15u) / 16u; args[0] = min(groups, 65535u); args[1] = (groups + 65534u) / 65535u; args[2] = 1u; }
`;
const made = new WeakMap();
async function pipesOf(device, program) {
  const code = CODE(program), kept = made.get(device) ?? made.set(device, new Map()).get(device); if (!kept.has(code)) { const module = device.createShaderModule({ code }); kept.set(code, Promise.all(['parted', 'turned'].map((entryPoint) => device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } }))).catch((e) => { kept.delete(code); throw e; })); } return kept.get(code);
}
/** the layer that brings a scene of shapes onto a skin, `skin` as aya/likeness.js has it ready (toBake): packed as detail.js keeps one */
export async function bakedByCard(device, scene, { corners, ways, shades, grid, around, way, region, without, cell, far, ebb }, { within = 4e-5, levels = 5 } = {}) {
  const program = compile(scene), [parted, turned] = await pipesOf(device, program), { width, height, data } = image(program), shapes = device.createTexture({ size: [width, height], format: 'rgba32float', usage: 0x04 | 0x02 }), buffer = (bytes, from, usage = STORE) => { const b = device.createBuffer({ size: Math.max(16, bytes), usage }); if (from) device.queue.writeBuffer(b, 0, from); return b; }; device.queue.writeTexture({ texture: shapes }, data, { bytesPerRow: 16 * width }, [width, height]);
  const index = new Uint32Array(grid.starts.length + grid.lists.length), coarse = 2 * cell; index.set(grid.starts); index.set(grid.lists, grid.starts.length); const lists = [buffer(16 * MOST), buffer(16 * MOST)], leaves = buffer(48 * MOST), counts = buffer(16, new Uint32Array(4)), args = buffer(16, null, ARGS), [C, Y, X, S] = [corners, ways, index, shades].map((a) => buffer(a.byteLength, a));
  const { bits, side } = await seenOnCard(device, { around, way, triangles: corners.length / 12, region, without, lo: grid.lo, cell, far: Math.max(far.FAR, far.FADE) }, { corners: C, shades: S, cells: lists[0], counts, args });
  const told = new ArrayBuffer(96), F = new Float32Array(told), U = new Uint32Array(told); F.set([...grid.lo, grid.size], 0); U.set([...grid.dims, grid.starts.length], 4); F[9] = cell; U[10] = side; F.set([coarse, far.DEEP, far.FAR, far.FADE, far.REACH, within], 11); U.set([levels, MOST], 17); F[19] = ebb?.[4] ?? 0; F.set(ebb?.slice(0, 4) ?? [0, 0, 0, 0], 20); const fixed = [buffer(96, told, 0x40 | 0x08), C, Y, X];
  const group = (pipe, uses) => device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: uses.map(([binding, b]) => ({ binding, resource: { buffer: b } })) }), at = device.createBindGroup({ layout: parted.getBindGroupLayout(1), entries: [{ binding: 0, resource: shapes.createView() }] });
  for (let l = 0; l <= levels; l++) { const e = device.createCommandEncoder(), p = e.beginComputePass(); p.setPipeline(parted); p.setBindGroup(0, group(parted, [...fixed.map((b, i) => [i, b]), [4, lists[l % 2]], [5, lists[(l + 1) % 2]], [6, leaves], [7, counts], [9, bits]])); p.setBindGroup(1, at); p.dispatchWorkgroupsIndirect(args, 0); p.end(); const q = e.beginComputePass(); q.setPipeline(turned); q.setBindGroup(0, group(turned, [[0, fixed[0]], [7, counts], [8, args]])); q.dispatchWorkgroups(1); q.end(); device.queue.submit([e.finish()]); }
  const back = async (from, bytes) => { const to = buffer(bytes, null, 0x01 | 0x08), e = device.createCommandEncoder(); e.copyBufferToBuffer(from, 0, to, 0, bytes); device.queue.submit([e.finish()]); await to.mapAsync(1); const out = to.getMappedRange().slice(0); to.destroy(); return out; };
  const many = new Uint32Array(await back(counts, 16))[2]; if (many > MOST) throw new Error('a likeness of more cells than there is room for'); const got = many ? await back(leaves, 48 * many) : new ArrayBuffer(0), I = new Int32Array(got), V = new Float32Array(got), out = { cells: new Uint16Array(4 * many), values: new Int16Array(8 * many), most: 1e-9, coarse, levels, half: HALF };
  for (let k = 0; k < many; k++) for (let e = 0; e < 8; e++) out.most = Math.max(out.most, Math.abs(V[12 * k + 4 + e])); for (let k = 0; k < many; k++) { for (let e = 0; e < 3; e++) out.cells[4 * k + e] = I[12 * k + e] + HALF; out.cells[4 * k + 3] = I[12 * k + 3]; for (let e = 0; e < 8; e++) out.values[8 * k + e] = Math.round((32767 * V[12 * k + 4 + e]) / out.most); } [...lists, leaves, counts, args, bits, S, ...fixed].forEach((b) => b.destroy()); shapes.destroy(); return out;
}
