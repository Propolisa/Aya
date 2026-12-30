// A body's creases (aya/creases.js) on the card: after its skin is carried, the places about a joint that has closed go towards an even span of themselves. All of them in one go of four steps; where all their sides are apart it takes nothing.
import { GATHERS, READS, RECORD } from '../aya/creases.js';
import { once, pipe, read } from './card.js';
import { creased } from './jobs.js';

const PICK = `@group(0) @binding(0) var<storage, read> picks: array<vec2u>;
@group(0) @binding(1) var<storage, read> places: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> picked: array<vec4f>;
@compute @workgroup_size(64) fn picking(@builtin(global_invocation_id) id: vec3u) { let i = id.x; if (i >= arrayLength(&picks)) { return; } picked[picks[i].x] = places[picks[i].y]; }`;
const GATHER = `struct Closed { much: array<vec4f, 2> }
@group(0) @binding(0) var<uniform> closed: Closed;
@group(0) @binding(1) var<storage, read> whose: array<vec4u>;
@group(0) @binding(2) var<storage, read> lists: array<u32>;
@group(0) @binding(3) var<storage, read> picked: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> nodes: array<vec4f>;
@compute @workgroup_size(64) fn gathering(@builtin(global_invocation_id) id: vec3u) { let i = id.x; if (i >= arrayLength(&nodes)) { return; } let c = whose[i].w; if (closed.much[c >> 2u][c & 3u] <= 0.0) { return; } var p = vec3f(0.0); for (var k = 0u; k < ${GATHERS}u; k++) { let at = 2u * (${GATHERS}u * i + k); p += bitcast<f32>(lists[at + 1u]) * picked[lists[at]].xyz; } nodes[i] = vec4f(p, 0.0); }`;
// (of each node: the first of its crease's, how many, where what they say to it begins, and which crease)
const SPAN = `struct Closed { much: array<vec4f, 2> }
@group(0) @binding(0) var<uniform> closed: Closed;
@group(0) @binding(1) var<storage, read> whose: array<vec4u>;
@group(0) @binding(2) var<storage, read> says: array<f32>;
@group(0) @binding(3) var<storage, read> nodes: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> spanned: array<vec4f>;
@compute @workgroup_size(64) fn spanning(@builtin(global_invocation_id) id: vec3u) { let i = id.x; if (i >= arrayLength(&nodes)) { return; } let o = whose[i]; if (closed.much[o.w >> 2u][o.w & 3u] <= 0.0) { return; } var p = vec3f(0.0); for (var k = 0u; k < o.y; k++) { p += says[o.z + k] * nodes[o.x + k].xyz; } spanned[i] = vec4f(p, 0.0); }`;
const SPREAD = `struct Closed { much: array<vec4f, 2> }
@group(0) @binding(0) var<uniform> closed: Closed;
@group(0) @binding(1) var<storage, read> reads: array<u32>;
@group(0) @binding(2) var<storage, read> spanned: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> places: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> ways: array<vec4f>;
@compute @workgroup_size(64) fn spreading(@builtin(global_invocation_id) id: vec3u) {
  let at = ${RECORD}u * (id.x + id.y * 65536u); if (at + ${RECORD}u > arrayLength(&reads)) { return; } let c = reads[at] >> 28u; let i = reads[at] & 0xfffffffu; let much = closed.much[c >> 2u][c & 3u] * bitcast<f32>(reads[at + 1u]); if (much <= 0.0) { return; }
  // (beside how much of each node, how that slopes over the skin at rest: its two slopes make the way it faces now)
  var p = vec3f(0.0); var u = vec3f(0.0); var v = vec3f(0.0); for (var k = 0u; k < ${READS}u; k++) { let j = at + 2u + 3u * k; let q = spanned[reads[j]].xyz; let s = unpack2x16float(reads[j + 1u]); p += bitcast<f32>(reads[j + 2u]) * q; u += s.x * q; v += s.y * q; }
  places[i] = vec4f(mix(places[i].xyz, p, much), places[i].w); let n = cross(u, v); if (dot(n, n) > 1e-12) { ways[i] = vec4f(normalize(mix(ways[i].xyz, normalize(n), much)), ways[i].w); }
}`;
const PIPES = Object.entries({ picking: PICK, gathering: GATHER, spanning: SPAN, spreading: SPREAD }), joined = (lists, Kind) => { const out = new Kind(lists.reduce((n, l) => n + l.length, 0)); lists.reduce((at, l) => (out.set(l, at), at + l.length), 0); return out; }, shifted = (list, every, by) => list.map((v, i) => (i % every ? v : v + by));
/** the creases of a body's `parts` as each was made, worked out in a worker, ready for the card: each { name, side, much, parts }, told together */
export async function creasesOn(parts, joints, size) {
  if (!parts.length) return NONE; const { device } = parts[0], rests = await Promise.all(parts.map(({ home, count }) => Promise.all(home.map((b) => read(device, b, 16 * count).then((a) => new Float32Array(a)))).then(([places, ways]) => ({ places, ways }))));
  const [{ all }, ...pipes] = await Promise.all([creased({ rests, joints, size }), ...PIPES.map(([name, code]) => once(device, `creases ${name}`, () => pipe(device, code, name)))]); if (!all.length) return NONE;
  // (their lists end to end)
  const picks = parts.map(() => []), reads = parts.map(() => []), of = [], lists = []; let node = 0, slot = 0, say = 0;
  all.forEach((c, k) => { c.parts.forEach((p, t) => { if (!p) return; picks[t].push(shifted(p.picks, 2, slot)); const R = p.reads; for (let r = 0; r < R.length; r += RECORD) { R[r] += k * 2 ** 28; for (let e = 2; e < RECORD; e += 3) R[r + e] += node; } reads[t].push(R); }); lists.push(shifted(c.lists, 2, slot)); for (let i = 0; i < c.nodes; i++) of.push(node, c.nodes, say + c.nodes * i, k); node += c.nodes; slot += c.picked; say += c.says.length; });
  const made = [], kept = (data, usage = 0x80 | 0x08) => { const b = device.createBuffer({ size: data.byteLength, usage }); device.queue.writeBuffer(b, 0, data); made.push(b); return b; }, plain = (n) => { const b = device.createBuffer({ size: 16 * n, usage: 0x80 }); made.push(b); return b; };
  const closed = kept(new Float32Array(8), 0x40 | 0x08), [picked, nodes, spanned] = [plain(slot), plain(node), plain(node)], ofs = kept(Uint32Array.from(of)), go = (k, buffers, count) => ({ pipe: pipes[k], bound: device.createBindGroup({ layout: pipes[k].getBindGroupLayout(0), entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })) }), groups: Math.ceil(count / 64) }), some = (of) => parts.flatMap((part, t) => { const list = joined(of[t], Uint32Array); return list.length ? [{ part, list, at: part.at.map((a) => a.raw) }] : []; });
  return { device, closed, creases: all.map((c) => ({ name: c.name, side: c.side, much: null, parts: parts.filter((_, t) => c.parts[t]) })), free: () => made.forEach((b) => b.destroy()),
    gives: some(picks).map(({ part, list, at }) => ({ part, ...go(0, [kept(list), at[0], picked], list.length / 2) })), spans: [go(1, [closed, ofs, kept(joined(lists, Uint32Array)), picked, nodes], node), go(2, [closed, ofs, kept(joined(all.map((c) => c.says), Float32Array)), nodes, spanned], node)], takes: some(reads).map(({ part, list, at }) => ({ part, ...go(3, [closed, kept(list), spanned, ...at], list.length / RECORD) })) };
}
export const NONE = { creases: [], free: () => {} };
/** the creases to be told again when `going` parts are carried, and all the parts that then must be: a crease reads each of its parts as it was carried, so all go or none; `closed` (closedBy) */
export function creasesWith(creases, going, closed) {
  const parts = new Set(going), due = new Set(); let was = -1;
  while (due.size > was) { was = due.size; for (const c of creases) { const much = closed[c.name][c.side]; if (!due.has(c) && (c.much || much) && (c.much !== much || c.parts.some((p) => parts.has(p)))) { due.add(c); c.parts.forEach((p) => parts.add(p)); } } }
  return { due: [...due], parts };
}
/** such creases told into `encoder`, after their parts are carried: those not due say nothing, for their skin still lies as they left it */
export function creasedInto(encoder, { device, closed: told, creases, gives, spans, takes }, due, closed) {
  for (const c of due) c.much = closed[c.name][c.side]; if (!due.some((c) => c.much)) return; const on = new Set(due.filter((c) => c.much).flatMap((c) => c.parts)), here = ({ part }) => on.has(part); device.queue.writeBuffer(told, 0, Float32Array.from({ length: 8 }, (_, k) => (due.includes(creases[k]) ? creases[k].much : 0)));
  const pass = encoder.beginComputePass(); for (const { pipe, bound, groups } of [...gives.filter(here), ...spans, ...takes.filter(here)]) { pass.setPipeline(pipe); pass.setBindGroup(0, bound); pass.dispatchWorkgroups(Math.min(1024, groups), Math.ceil(groups / 1024)); } pass.end();
}
