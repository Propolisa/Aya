// A body's muscle relief (aya/muscle-relief.js) on the card: after its skin is carried, each place goes out by what the muscles that reach it now say, and turns as their heights slope there.
import { clamp } from '../aya/vec.js';
import { BASE, drawnAnew, effortIn, laidOut, LISTED, MUSCLES, seenAt } from '../aya/muscle-relief.js';
import { once, pipe, read } from './card.js';
import { bakedByCard } from './relief-bake.js';

const OUT = `struct Told { bends: vec4f, much: vec4f, efforts: array<vec4f, ${Math.ceil((2 * MUSCLES.length) / 4)}> }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> base: array<u32>;
@group(0) @binding(2) var<storage, read> lists: array<u32>;
@group(0) @binding(3) var<storage, read> grip: array<vec4u>;
@group(0) @binding(4) var<storage, read> moves: array<mat3x4f>;
@group(0) @binding(5) var<storage, read_write> places: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> ways: array<vec4f>;
fn four(a: u32, b: u32) -> vec4f { return vec4f(unpack2x16float(a), unpack2x16float(b)); }
@compute @workgroup_size(64) fn raised(@builtin(global_invocation_id) id: vec3u) {
  let k = ${BASE}u * (id.x + id.y * 65536u); if (k + ${BASE}u >= arrayLength(&base)) { return; } let i = base[k]; let first = base[k + 1u] & 0x3fffffffu; let last = base[k + ${BASE + 1}u] & 0x3fffffffu;
  let knee = base[k + 1u] >> 31u; var z = four(base[k + 2u], base[k + 3u]); let some = four(base[k + 4u], base[k + 5u]);
  let bend = told.bends[2u * knee + ((base[k + 1u] >> 30u) & 1u)]; z += bend * some;
  for (var j = first; j < last; j++) { let l = ${LISTED}u * j; let who = lists[l]; let x = told.efforts[who >> 2u][who & 3u]; if (x > 0.0) { z += x * (four(lists[l + 1u], lists[l + 2u]) + x * four(lists[l + 3u], lists[l + 4u]) + bend * four(lists[l + 5u], lists[l + 6u])); } }
  z *= told.much.x;
  // (the slope as its bones turned it since rest, no steeper for a stretch)
  var g = z.yzw; let way = ways[i].xyz; { let who = grip[3u * i]; let share = bitcast<vec4f>(grip[3u * i + 1u]); var m = mat3x4f(); for (var e = 0u; e < 4u; e++) { m += share[e] * moves[who[e]]; } g = vec4f(g, 0.0) * m; } g -= way * dot(g, way); g *= length(z.yzw) / max(length(g), 1e-6);
  places[i] = vec4f(places[i].xyz + 1e-3 * z.x * way, places[i].w); ways[i] = vec4f(normalize(way - g), ways[i].w);
}`;
const HELD = /^(?!face|mouth|leftEar|rightEar)/;
// (where its heads lie, kept while its parts are the same: a control only draws them anew)
let known = null;
/** the parts of a body told their relief: [part, relief or null] each, a relief to be told by raisedInto */
export async function reliefOn(parts, joints, { size, ...drawn }) {
  const of = parts.filter((t) => HELD.test(t.name) && t.part); if (!of.length) return []; const { device } = of[0].part, same = known?.size === size && known.parts.length === of.length && of.every((t, i) => known.parts[i] === t.part);
  if (!same) { const rests = await Promise.all(of.map(({ part: { home, count } }) => Promise.all(home.map((b) => read(device, b, 16 * count))))); known = { size, parts: of.map((t) => t.part), layout: laidOut(rests.map(([places, ways]) => ({ places: new Float32Array(places), ways: new Float32Array(ways) })), (n) => joints[n], { size }) }; }
  const [made, raised] = await Promise.all([bakedByCard(drawnAnew(known.layout, drawn), of.map((t) => t.part)), once(device, 'raised', () => pipe(device, OUT, 'raised'))]);
  return of.map((t, i) => [t, made[i] && { ...made[i], part: t.part, raised, held: [made[i].base, made[i].lists], bound: null, grip: null, free: () => { made[i].base.destroy(); made[i].lists.destroy(); } }]);
}
const SIZE = 32 + 16 * Math.ceil((2 * MUSCLES.length) / 4), shared = new WeakMap();
/** reliefs told into `encoder`, all in one pass, `much` of each: `efforts` { Left, Right } 0 to 1 by a muscle's name, `bends` how far each elbow, then each knee, is bent, 0 to 1 */
export function raisedInto(encoder, reliefs, much, efforts, bends) {
  const all = reliefs.filter((r) => r && !r.part.gone && r.part.grip); if (!all.length) return; const [{ part: { device }, raised }] = all, told = new Float32Array(SIZE / 4); told.set([...bends, much]); ['Left', 'Right'].forEach((side, s) => MUSCLES.forEach((m, k) => { told[8 + s * MUSCLES.length + k] = seenAt(clamp(effortIn(efforts?.[side], m), 0, 1)); }));
  const of = shared.get(device) ?? shared.set(device, device.createBuffer({ size: SIZE, usage: 0x40 | 0x08 })).get(device); device.queue.writeBuffer(of, 0, told); const pass = encoder.beginComputePass(); pass.setPipeline(raised);
  for (const r of all) {
    const { part, held } = r; if (r.grip !== part.grip) Object.assign(r, { grip: part.grip, bound: device.createBindGroup({ layout: raised.getBindGroupLayout(0), entries: [of, ...held, part.grip.held, part.grip.moves, ...part.at.map((a) => a.raw)].map((buffer, binding) => ({ binding, resource: { buffer } })) }) });
    const groups = Math.ceil(r.count / 64); pass.setBindGroup(0, r.bound); pass.dispatchWorkgroups(Math.min(1024, groups), Math.ceil(groups / 1024));
  }
  pass.end();
}
