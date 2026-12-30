// The water wet strands let go of, as drops from their tips. At rest a strand keeps HOLDS of what it can take up, WITHIN of it inside its fibres, where only drying
// takes it from. Pulled p times as hard as by its weight it keeps one p-th of what is outside them; the rest runs to its tip, p times as fast. There it gathers until surface tension no longer bears it (Tate 1864: a drop's weight is its rim times the tension, and FALLS of that comes
// away). Each drop takes from the hair what is in it.
import { pipe, uniform } from './passes.js';

// (HOLDS and RUNS, 1/s, as the store's own dripping: avbd/kernels.js; the tension of water, N/m; a hair's density, kg/m³, and how much of a wet lock is hair)
const HOLDS = 0.6, WITHIN = 0.3, RUNS = 0.15, TENSION = 0.072, FALLS = 0.6, G = 9.81, HAIR = 1320, CLOSE = 0.6, MOST = 256, EACH = 4;
/** what is told of each drop: where it left, how it went (m/s) and how much it is (kg), in the world */
export const DROP = 8;
const SHED = `struct Shed { at: vec4u, many: vec4u, by: vec4f, origin: vec4f } // (at: where places, speeds, wetness and masses start in the store; many: points a strand, strands, whether they began just now; by: seconds, how much a strand takes up, the height of the water)
@group(0) @binding(0) var<uniform> shed: Shed;
@group(0) @binding(1) var<storage, read_write> store: array<f32>;
@group(0) @binding(2) var<storage, read> seats: array<vec4u>;
@group(0) @binding(3) var<storage, read_write> tips: array<vec4f>; // (how each tip went, and the water at it, kg)
@group(0) @binding(4) var<storage, read_write> last: array<f32>;
@group(0) @binding(5) var<storage, read> rims: array<f32>;
@group(0) @binding(6) var<storage, read_write> count: atomic<u32>;
@group(0) @binding(7) var<storage, read_write> drops: array<vec4f>;
fn three(o: u32) -> vec3f { return vec3f(store[o], store[o + 1u], store[o + 2u]); }
@compute @workgroup_size(1) fn shedding(@builtin(global_invocation_id) id: vec3u) {
  let s = id.x; let n = shed.many.x; let tip = seats[s * n + n - 1u].x; let v = three(shed.at.y + 3u * tip); let dt = shed.by.x; let began = shed.many.z != 0u;
  let pull = max(${G}, length(vec3f(0.0, -${G}, 0.0) - select((v - tips[s].xyz) / dt, vec3f(0.0), began))); var water = select(tips[s].w, 0.0, began);
  for (var j = 0u; j < n; j++) {
    let i = s * n + j; let k = seats[i].x; let at = shed.at.z + k; let takes = store[shed.at.w + k] * shed.by.y; let wet = store[at]; var out = 0.0;
    if (store[shed.at.x + 3u * k + 1u] + shed.origin.y > shed.by.z) {
      let runs = pull / ${G} * max(0.0, wet - ${WITHIN} - ${HOLDS - WITHIN} * ${G} / pull) - max(0.0, wet - ${HOLDS}); out = wet * (1.0 - exp(-dt * ${RUNS} * runs));
      water += takes * (out + select(max(0.0, last[i] - wet), 0.0, began));
    } else { water = 0.0; }
    store[at] = wet - out; last[i] = wet - out;
  }
  let bears = ${2 * Math.PI * TENSION * FALLS} * rims[s] / pull; let left = three(shed.at.x + 3u * tip) + shed.origin.xyz;
  for (var k = 0u; k < ${EACH}u && water > bears; k++) { let d = atomicAdd(&count, 1u); if (d >= ${MOST}u) { break; } drops[2u * d] = vec4f(left, bears); drops[2u * d + 1u] = vec4f(v, 0.0); water -= bears; }
  tips[s] = vec4f(v, water);
}`;

/** what strands let go of: `weights` a metre of each (kg/m), `each` points of them, that take up `absorbs` of their weight */
export function shedding(weights, each, absorbs) {
  const count = weights.length, all = count * each, rims = Float32Array.from(weights, (w) => Math.sqrt(w / (HAIR * CLOSE * Math.PI))), tips = new Float32Array(4 * count), last = new Float32Array(all); let card = null, told = [], began = true, gone = false;
  const tell = (list, n) => { for (let d = 0; d < n; d++) { const o = DROP * d; told.push([...list.subarray(o, o + 3), ...list.subarray(o + 4, o + 7), list[o + 3]]); } if (told.length > 4 * MOST) told = told.slice(-4 * MOST); };
  const made = (device) => { const kept = (size, more = 0, data = null) => { const b = device.createBuffer({ size, usage: 0x80 | 0x08 | 0x04 | more }); if (data) device.queue.writeBuffer(b, 0, data); return b; }; return { device, tips: kept(16 * count), last: kept(4 * all), rims: kept(4 * count, 0, rims), many: kept(4), drops: kept(4 * DROP * MOST), free: [], pipe: null, ready: pipe(device, SHED, 'shedding').then((p) => { card.pipe = p; }, () => {}) }; };
  // (brought here a frame or two later)
  async function read(from, b) { await b.mapAsync(1); const u = b.getMappedRange(), n = Math.min(MOST, new Uint32Array(u, 0, 1)[0]); if (!gone) tell(new Float32Array(u, 16), n); b.unmap(); from.free.push(b); }
  function onCard(device, world, seats, dt, over, origin) {
    card ??= made(device); if (!card.pipe) return; const { offsets: o } = world.layout, bytes = new ArrayBuffer(64), f = new Float32Array(bytes); new Uint32Array(bytes).set([o.x, o.v, o.wet, o.mass, each, count, +began]); f.set([dt, absorbs, over], 8); f.set(origin, 12);
    const { many, drops, free } = card, by = uniform(device, bytes), e = device.createCommandEncoder(); e.clearBuffer(many); const pass = e.beginComputePass(); pass.setPipeline(card.pipe); pass.setBindGroup(0, device.createBindGroup({ layout: card.pipe.getBindGroupLayout(0), entries: [by, world.gpu.buffers[0], seats, card.tips, card.last, card.rims, many, drops].map((buffer, binding) => ({ binding, resource: { buffer } })) })); pass.dispatchWorkgroups(count); pass.end();
    const b = free.pop() ?? device.createBuffer({ size: 16 + 4 * DROP * MOST, usage: 0x01 | 0x08 }); e.copyBufferToBuffer(many, 0, b, 0, 4); e.copyBufferToBuffer(drops, 0, b, 16, 4 * DROP * MOST); device.queue.submit([e.finish()]); by.destroy(); read(card, b).catch(() => {}); began = false;
  }
  function here(world, set, dt, over, origin) {
    const { W } = world;
    for (let s = 0; s < count; s++) {
      const tip = set.inStore[s * each + each - 1], v = W.v.subarray(3 * tip, 3 * tip + 3), a = [0, 1, 2].map((e) => (began ? 0 : (v[e] - tips[4 * s + e]) / dt)), pull = Math.max(G, Math.hypot(a[0], a[1] + G, a[2])); let water = began ? 0 : tips[4 * s + 3];
      for (let j = 0; j < each; j++) {
        const i = s * each + j, k = set.inStore[i], takes = W.mass[k] * absorbs, wet = W.wet[k]; let out = 0;
        if (W.x[3 * k + 1] + origin[1] > over) { out = wet * (1 - Math.exp(-dt * RUNS * ((pull / G) * Math.max(0, wet - WITHIN - ((HOLDS - WITHIN) * G) / pull) - Math.max(0, wet - HOLDS)))); water += takes * (out + (began ? 0 : Math.max(0, last[i] - wet))); } else water = 0;
        W.wet[k] = last[i] = wet - out;
      }
      const bears = (2 * Math.PI * TENSION * FALLS * rims[s]) / pull; for (let k = 0; k < EACH && water > bears; k++) { told.push([0, 1, 2].map((e) => W.x[3 * tip + e] + origin[e]).concat([...v], bears)); water -= bears; } tips.set([...v, water], 4 * s);
    }
    began = false;
  }
  return { onCard, here, /** the drops let go since last asked: [x, y, z, how each goes (m/s) three, kg] */ drops() { const out = told; told = []; return out; }, begin() { began = true; }, drop() { gone = true; if (card) for (const b of [card.tips, card.last, card.rims, card.many, card.drops, ...card.free]) b.destroy(); card = null; } };
}
