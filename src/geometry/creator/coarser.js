// A part drawn in fewer triangles for seeing from further off, where its own would be smaller than a pixel and each shaded in full: its places gathered in cells of a size, and each triangle
// drawn between the first place of each of its corners' cells. The places themselves stay as they are, so whatever moves the part moves these. Where a part ends, at another's, each
// place is its own, so the two still meet.
import { drawable, once, pipe, read, run, uniform } from './card.js';

const STORE = 0x80 | 0x04 | 0x08, AROUND = 0.05, CELLS = 1022;
// (a cell's places that face up and those that face down are told apart, so lips that touch stay two)
const CODE = `struct Told { at: vec3f, size: f32, count: u32, triangles: u32, mask: u32, ends: u32, balls: array<vec4f, 33> }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> places: array<vec4f>;
@group(0) @binding(2) var<storage, read> ways: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> cells: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> first: array<u32>;
@group(0) @binding(5) var<storage, read> given: array<u32>;
@group(0) @binding(6) var<storage, read_write> left: array<u32>;
@group(0) @binding(7) var<storage, read_write> kept: atomic<u32>;
fn keyOf(i: u32) -> u32 { let c = vec3u(clamp(floor((places[i].xyz - told.at) / told.size), vec3f(0.0), vec3f(${CELLS}.0))); return 1u + ((c.x | (c.y << 10u) | (c.z << 20u)) ^ (select(0u, 0x80000000u, ways[i].y < 0.0))); }
// (past its own ball, told by a size below nothing, or in another's)
fn ending(i: u32) -> bool { for (var k = 0u; k < told.ends; k++) { let b = told.balls[k]; let d = distance(places[i].xyz, b.xyz); if ((b.w < 0.0 && d > -b.w - told.size) || (b.w > 0.0 && d < b.w + told.size)) { return true; } } return false; }
fn slotOf(key: u32) -> u32 { var h = key * 0x9e3779b1u; h ^= h >> 15u; h *= 0x85ebca77u; return (h ^ (h >> 13u)) & told.mask; }
@compute @workgroup_size(64) fn gathering(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= told.count || ending(i)) { return; } let key = keyOf(i); var s = slotOf(key);
  for (var k = 0u; k < 256u; k++) { let was = atomicCompareExchangeWeak(&cells[2u * s], 0u, key); if (was.exchanged || was.old_value == key) { atomicMin(&cells[2u * s + 1u], i); return; } if (was.old_value != 0u) { s = (s + 1u) & told.mask; } }
}
@compute @workgroup_size(64) fn naming(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= told.count) { return; } let key = keyOf(i); var s = slotOf(key); first[i] = i; if (ending(i)) { return; } for (var k = 0u; k < 256u; k++) { let here = atomicLoad(&cells[2u * s]); if (here == key) { first[i] = atomicLoad(&cells[2u * s + 1u]); return; } if (here == 0u) { return; } s = (s + 1u) & told.mask; }
}
@compute @workgroup_size(64) fn joining(@builtin(global_invocation_id) id: vec3u) {
  let t = id.x + id.y * 65536u; if (t >= told.triangles) { return; } let a = first[given[3u * t]]; let b = first[given[3u * t + 1u]]; let c = first[given[3u * t + 2u]]; if (a == b || b == c || c == a) { return; } let at = 3u * atomicAdd(&kept, 1u); left[at] = a; left[at + 1u] = b; left[at + 2u] = c;
}`;
const USES = { gathering: [0, 1, 2, 3], naming: [0, 1, 2, 3, 4], joining: [0, 4, 5, 6, 7] };
/** a part's triangles between cells `asked` metres wide: { index, triangles }, or null where that leaves nearly as many */
export async function coarser(part, asked) {
  // (no finer than its places can be told apart across the whole of it)
  const { device, count, triangles, region: [x, y, z, r] } = part, size = Math.max(asked, (2 * (r + AROUND)) / CELLS), pipes = await Promise.all(Object.keys(USES).map((n) => once(device, `coarser ${n}`, () => pipe(device, CODE, n)))); if (part.gone) return null;
  const wide = 2 ** Math.ceil(Math.log2(2 * count)), told = new ArrayBuffer(32 + 16 * 33); new Float32Array(told, 0, 4).set([x - r - AROUND, y - r - AROUND, z - r - AROUND, size]); new Uint32Array(told, 16, 4).set([count, triangles, wide - 1, part.bounds.length]); new Float32Array(told, 32).set(part.bounds.flat()); const plain = (bytes) => device.createBuffer({ size: bytes, usage: STORE }), cells = plain(8 * wide), first = plain(4 * count), left = plain(12 * triangles), kept = plain(4), of = uniform(device, told), blank = new Uint32Array(2 * wide); for (let i = 1; i < blank.length; i += 2) blank[i] = 0xffffffff; device.queue.writeBuffer(cells, 0, blank);
  const buffers = [of, part.open ?? part.home[0], part.home[1], cells, first, part.index.raw, left, kept], e = device.createCommandEncoder(); Object.values(USES).forEach((uses, k) => run(device, e, pipes[k], uses.map((b) => [b, buffers[b]]), k === 2 ? triangles : count)); device.queue.submit([e.finish()]);
  const [some] = new Uint32Array(await read(device, kept, 4)), spent = () => [of, cells, first, left, kept].forEach((b) => b.destroy()); if (part.gone || !some || some > 0.7 * triangles) { spent(); return null; }
  const index = drawable(device, 12 * some, true), f = device.createCommandEncoder(); f.copyBufferToBuffer(left, 0, index.raw, 0, 12 * some); device.queue.submit([f.finish()]); spent(); return { index, triangles: some };
}
