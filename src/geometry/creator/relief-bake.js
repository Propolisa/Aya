// A body's muscle relief (aya/muscle-relief.js) baked on the card: how high the skin stands over every head at each of its thinned places, for each question a bake asks; then what each point of a part, evened over the
// skin about it, is told of it. First which muscles reach each point, so its list has its own length; then the lists themselves.
import { APART, ASKED, BASE, LEAST, LISTED, MUSCLES, SLACK, SPREAD, TAUT } from '../aya/muscle-relief.js';
import { once, pipe, read, run, uniform } from './card.js';

const STORE = 0x80 | 0x04 | 0x08, M = MUSCLES.length, WIDE = 9, KIND = { head: 0, sheet: 1, cushion: 2 }, NEAR = 192, f = (v) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
const most = (layout) => Math.max(...layout.regions.map((r) => r.groups.reduce((n, g) => n + g.heads.length, 0)));
const HEIGHTS = (heads) => `@group(0) @binding(0) var<storage, read> skin: array<vec4f>;
@group(0) @binding(1) var<storage, read> regions: array<vec4f>;
@group(0) @binding(2) var<storage, read> heads: array<vec4f>;
@group(0) @binding(3) var<storage, read> points: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> heights: array<f32>;
var<private> lie: array<vec4f, ${heads}>; // (how far off a head, its share along and across, and how much of this place it has)
fn soft(a: f32, b: f32, x: f32) -> f32 { let t = saturate((x - a) / (b - a)); return t * t * (3.0 - 2.0 * t); }
fn taller(a: f32, b: f32, k: f32) -> f32 { let h = max(k - abs(a - b), 0.0) / k; return max(a, b) + h * h * h * k / 6.0; }
fn rise(x: f32, by: vec2f) -> f32 { return pow(sin(saturate(x / by.x) * 1.5707964), max(by.y, 1.0)); }
fn lies(k: u32, p: vec3f) -> vec3f {
  let first = u32(heads[k + 1u].x); let count = u32(heads[k].w); let kind = u32(heads[k].x);
  if (kind == 0u) {
    var far = 9.0; var along = 0.0; for (var i = 0u; i + 1u < count; i++) { let a = points[first + i]; let b = points[first + i + 1u]; let u = b.xyz - a.xyz; let t = saturate(dot(p - a.xyz, u) / dot(u, u)); let d = distance(p, a.xyz + t * u); if (d < far) { far = d; along = mix(a.w, b.w, t); } } return vec3f(far, along, 0.0);
  }
  if (kind == 1u) {
    var far = 9.0; for (var i = 0u; i < count; i++) { far = min(far, distance(p, points[first + i].xyz)); } if (far >= heads[k + 5u].w) { return vec3f(far, 0.0, 0.0); } var at = vec2f(0.0);
    for (var i = 0u; i < count; i++) { let d = p - points[first + i].xyz; let r = dot(d, d); if (r > 0.0) { at += 0.5 * r * log(r) * points[first + count + i].xy; } } let q = p - heads[k + 8u].xyz; let w = first + 2u * count; at += points[w].xy + q.x * points[w + 1u].xy + q.y * points[w + 2u].xy + q.z * points[w + 3u].xy; return vec3f(far, at);
  }
  let q = p - heads[k + 6u].xyz; let across = heads[k + 7u]; let up = heads[k + 8u].xyz; let a = dot(q, across.xyz); let c = dot(q, up); let away = length(q - a * across.xyz - c * up); let u = a / heads[k + 6u].w; let v = c / across.w; return vec3f(length(q) + 4.0 * max(0.0, away - 0.03), pow(u * u * u * u + v * v * v * v + 1e-12, 0.25), 0.0);
}
fn high(k: u32, l: vec3f, e: f32, bend: f32) -> f32 {
  let kind = u32(heads[k].x); let own = heads[k + 3u]; let tall = mix(own.x, own.y, e); let deep = own.w;
  if (kind == 0u) {
    let wide = heads[k + 2u]; let four = heads[k + 4u]; let more = heads[k + 5u]; let top = clamp(own.z + more.x * bend + more.y * e, 0.15, 0.85); let near = l.y < top; let q = saturate(select((1.0 - l.y) / (1.0 - top), l.y / top, near)); let s = sin(q * 1.5707964); let swell = s * s;
    let across = l.x / (mix(select(wide.z, wide.x, near), wide.y, swell) * (1.0 - 0.08 * e)); return -deep + (tall + four.z * bend + four.w * bend * e + deep) * pow(swell, mix(four.x, four.y, e)) - wide.w * across * across;
  }
  if (kind == 1u) { if (l.x >= heads[k + 5u].w) { return -${f(APART)}; } let edge = heads[k + 6u]; let ends = heads[k + 7u]; return mix(-deep + (tall + deep) * rise(1.0 - l.z, edge.xy) * rise(l.z, edge.zw) * rise(l.y + heads[k + 5u].z, ends.xy) * rise(1.04 - l.y, ends.zw), -${f(APART)}, soft(0.45, 1.0, l.x / heads[k + 2u].y)); }
  return -deep + (tall + deep) * (1.0 - soft(0.35, 1.12, l.y)) - 0.02 * max(0.0, l.y - 1.12);
}
@compute @workgroup_size(64) fn heighten(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= arrayLength(&skin)) { return; } let p = skin[i].xyz; var out: array<f32, ${ASKED}>;
  for (var r = 0u; r < arrayLength(&regions); r += 3u) {
    let is = regions[r]; let low = regions[r + 1u]; let high3 = regions[r + 2u]; if (p.x * is.z <= -0.03 || any(p <= low.xyz) || any(p >= high3.xyz)) { continue; } let count = u32(is.y); let first = u32(is.x); var clear = 1.0; var whole = 1e-9;
    for (var j = 0u; j < count; j++) { let k = ${WIDE}u * (first + j); let l = lies(k, p); let off = select(l.x, 0.9 * max(0.0, l.x - 0.012), heads[k].x == 1.0) / heads[k + 2u].y; clear *= soft(0.9, 2.2, off); let share = exp(-off * off / 1.69); whole += share; lie[j] = vec4f(l, share); }
    let near = 1.0 - clear; if (near <= 0.0) { continue; }
    for (var q = 0u; q < ${ASKED}u; q++) {
      let muscle = select(-1.0, f32((q - 2u) / 3u), q > 1u); let effort = select(1.0, 0.5, (q - 2u) % 3u == 0u); let bend = select(0.0, 1.0, q == 1u || (q > 1u && (q - 2u) % 3u == 2u)); var work = 0.0; for (var j = 0u; j < count; j++) { if (heads[${WIDE}u * (first + j)].z == muscle) { work += lie[j].w * effort; } }
      let lean = mix(low.w, high3.w, min(1.0, work / whole)); let blend = mix(0.013, 0.007, lean); var h = -mix(0.0008, 0.007, lean); var m = 0.0; var begun = false;
      for (var j = 0u; j < count; j++) { let k = ${WIDE}u * (first + j); let v = high(k, lie[j].xyz, select(0.0, effort, heads[k].z == muscle), bend); if (begun) { m = taller(m, v, heads[k].y); } else { m = v; begun = true; } if (heads[k + 1u].y > 0.0) { h = taller(h, m, blend); begun = false; } }
      let a = out[q]; let b = is.w * near * h; out[q] = select(a + b, min(a, b), a < 0.0 && b < 0.0);
    }
  }
  for (var q = 0u; q < ${ASKED}u; q++) { heights[${ASKED}u * i + q] = out[q]; }
}`;
const TOLD = (last) => `struct Told { low: vec3f, hip: f32, dims: vec3u, x: u32 }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> start: array<u32>;
@group(0) @binding(2) var<storage, read> skin: array<vec4f>;
@group(0) @binding(3) var<storage, read> heights: array<f32>;
@group(0) @binding(4) var<storage, read> places: array<vec4f>;
@group(0) @binding(5) var<storage, read> ways: array<vec4f>;
${last ? `@group(0) @binding(6) var<storage, read> begins: array<vec4u>; // (a point's number among those reached, where its list begins, and which muscles are on it)
@group(0) @binding(7) var<storage, read_write> base: array<u32>;
@group(0) @binding(8) var<storage, read_write> lists: array<u32>;` : '@group(0) @binding(6) var<storage, read_write> reached: array<u32>;'}
var<private> who: array<u32, ${NEAR}>; var<private> off: array<vec3f, ${NEAR}>; var<private> much: array<vec2f, ${NEAR}>; var<private> count: u32; var<private> sum: vec2f; var<private> way: vec3f;
fn soft(a: f32, b: f32, x: f32) -> f32 { let t = saturate((x - a) / (b - a)); return t * t * (3.0 - 2.0 * t); }
fn gathered(p: vec3f) {
  let cell = vec3i(floor((p - told.low) / ${f(SPREAD * SLACK)})); let dims = vec3i(told.dims);
  for (var i = cell.x - 1; i <= cell.x + 1; i++) { for (var j = cell.y - 1; j <= cell.y + 1; j++) { if (i < 0 || j < 0 || i >= dims.x || j >= dims.y) { continue; } let row = (i * dims.y + j) * dims.z; let first = start[row + clamp(cell.z - 1, 0, dims.z)]; let end = start[row + clamp(cell.z + 2, 0, dims.z)];
    for (var v = first; v < end; v++) { let d = skin[v].xyz - p; let r = dot(d, d); if (r >= ${f((SPREAD * SLACK) ** 2)} || count >= ${NEAR}u) { continue; } let same = dot(unpack4x8snorm(bitcast<u32>(skin[v].w)).xyz, way); if (same <= 0.0) { continue; }
      let w = same * vec2f(exp(-0.5 * r / ${f(SLACK ** 2)}), select(0.0, exp(-0.5 * r / ${f(TAUT ** 2)}), r < ${f((SPREAD * TAUT) ** 2)})); who[count] = v; off[count] = d; much[count] = w; sum += w; count++; } } }
}
// (a question's height and slope under skin and fat)
fn evened(q: u32) -> vec4f {
  var h = vec2f(0.0); var a = vec3f(0.0); var b = vec3f(0.0); var c = vec3f(0.0); var d = vec3f(0.0); for (var k = 0u; k < count; k++) { let z = heights[${ASKED}u * who[k] + q]; let w = much[k] / sum; h += w * z; a += w.x * z * off[k]; b += w.y * z * off[k]; c += w.x * off[k]; d += w.y * off[k]; }
  let slack = (a - h.x * c) / ${f(SLACK ** 2)}; let taut = (b - h.y * d) / ${f(TAUT ** 2)}; let t = soft(0.004, 0.012, h.x); let g = mix(slack, taut, t); return vec4f(mix(h.x, h.y, t), g - way * dot(g, way));
}
struct Adds { mid: vec4f, full: vec4f, bent: vec4f }
fn adds(m: u32, ease: vec4f, bend: vec4f) -> Adds { let full = evened(3u + 3u * m) - ease; return Adds(evened(2u + 3u * m) - ease, full, evened(4u + 3u * m) - ease - full - bend); }
${last ? `fn tell(at: u32, q: vec4f, list: bool) { let two = vec2u(pack2x16float(vec2f(1e3 * q.x, q.y)), pack2x16float(q.zw)); if (list) { lists[at] = two.x; lists[at + 1u] = two.y; } else { base[at] = two.x; base[at + 1u] = two.y; } }` : ''}
@compute @workgroup_size(64) fn ${last ? 'listed' : 'reach'}(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= ${last ? 'arrayLength(&begins)' : 'arrayLength(&reached)'}) { return; } ${last ? 'let at = begins[i]; if (at.x == 0xffffffffu) { return; }' : ''} let p = places[i].xyz; way = ways[i].xyz; gathered(p); if (sum.y <= 0.0) { return; } let ease = evened(0u); let bend = evened(1u) - ease;
${last ? `  let k = ${BASE}u * at.x; let right = p.x < 0.0; base[k] = i; base[k + 1u] = at.y | select(0u, 0x80000000u, p.y < told.hip) | select(0u, 0x40000000u, right); tell(k + 2u, ease, false); tell(k + 4u, bend, false); var l = ${LISTED}u * at.y;
  for (var m = 0u; m < ${M}u; m++) { if (((at.z >> m) & 1u) == 0u) { continue; } let q = adds(m, ease, bend); lists[l] = m + select(0u, ${M}u, right); tell(l + 1u, 4.0 * q.mid - q.full, true); tell(l + 3u, 2.0 * q.full - 4.0 * q.mid, true); tell(l + 5u, q.bent, true); l += ${LISTED}u; }`
    : `  var mask = 0u; for (var m = 0u; m < ${M}u; m++) { let q = adds(m, ease, bend); if (max(abs(q.mid.x), max(abs(q.full.x), abs(q.bent.x))) > ${f(LEAST)}) { mask |= 1u << m; } } if (mask != 0u || abs(ease.x) >= 2e-5 || abs(bend.x) >= 2e-5) { mask |= 0x80000000u; } reached[i] = mask;`}
}`;
// (a layout's regions, heads and the places those are made of, as the card reads them)
function numbersOf({ regions }) {
  const R = [], H = [], P = []; for (const r of regions) {
    R.push(H.length / (4 * WIDE), r.groups.reduce((n, g) => n + g.heads.length, 0), r.side, r.tall, ...r.low, r.lean[0], ...r.high, r.lean[1]);
    for (const g of r.groups) g.heads.forEach((h, i) => {
      const first = P.length / 4, last = +(i === g.heads.length - 1), zero = [0, 0, 0, 0]; let count = 0; if (h.kind === 'head') { h.line.places.forEach((p, k) => P.push(...p, h.line.share[k])); count = h.line.places.length; } if (h.kind === 'sheet') { h.net.on.forEach((p) => P.push(...p, 0)); h.net.weights.forEach((w) => P.push(...w, 0, 0)); count = h.net.on.length; }
      const own = h.kind === 'cushion' ? [...zero, ...zero, ...h.middle, h.size[0], ...h.across, h.size[1], ...h.up, 0] : h.kind === 'sheet' ? [...zero, 0, 0, h.from, h.reach, ...h.low, ...h.high, ...h.start, ...h.end, ...h.net.middle, 0] : [...h.sharp, ...h.flex, ...h.slide, 0, 0, ...zero, ...zero, ...zero];
      H.push(KIND[h.kind], g.blend, MUSCLES.indexOf(h.effort), count, first, last, 0, 0, ...h.wide, h.round ?? 0, ...h.proud, h.top ?? 0, h.deep, ...own);
    });
  } return [R, H, P].map((a) => Float32Array.from(a));
}
/** a relief laid out (aya/muscle-relief.js laidOut) baked for parts on the card: what each part's points are told, { base, lists, listed, count, bytes }, or null where no muscle reaches it */
export async function bakedByCard(layout, parts) {
  const [{ device }] = parts, spent = [], kept = (size, data) => { const b = device.createBuffer({ size: Math.max(16, size), usage: STORE }); if (data) device.queue.writeBuffer(b, 0, data); return b; }, passing = (...a) => { const b = kept(...a); spent.push(b); return b; };
  const { skin: { places: P, ways: N }, grid, hip } = layout, n = P.length / 3, heads = most(layout), skin = Float32Array.from({ length: 4 * n }, (_, i) => (i % 4 < 3 ? P[3 * (i >> 2) + (i % 4)] : 0)), as = new Uint8Array(skin.buffer); for (let i = 0; i < n; i++) for (let e = 0; e < 3; e++) as[16 * i + 12 + e] = Math.round(127 * N[3 * i + e]);
  const told = new ArrayBuffer(32); new Float32Array(told, 0, 4).set([...grid.low, hip]); new Uint32Array(told, 16, 3).set(grid.dims); const of = uniform(device, told); spent.push(of);
  const [heighten, reach, listed] = await Promise.all([once(device, `relief heights ${heads}`, () => pipe(device, HEIGHTS(heads), 'heighten')), once(device, 'relief reach', () => pipe(device, TOLD(false), 'reach')), once(device, 'relief lists', () => pipe(device, TOLD(true), 'listed'))]);
  const places = passing(skin.byteLength, skin), start = passing(grid.start.byteLength, grid.start), heights = passing(4 * ASKED * n), numbers = numbersOf(layout).map((a) => passing(a.byteLength, a)), about = [[0, of], [1, start], [2, places], [3, heights]], reached = parts.map((p) => passing(4 * p.count));
  const e = device.createCommandEncoder(); run(device, e, heighten, [[0, places], ...numbers.map((b, i) => [i + 1, b]), [4, heights]], n); parts.forEach((p, i) => run(device, e, reach, [...about, [4, p.home[0]], [5, p.home[1]], [6, reached[i]]], p.count)); device.queue.submit([e.finish()]);
  const masks = await Promise.all(parts.map((p, i) => read(device, reached[i], 4 * p.count))), last = device.createCommandEncoder(), made = parts.map((p, i) => {
    const mask = new Uint32Array(masks[i]), begins = new Uint32Array(4 * p.count); let count = 0, lists = 0; mask.forEach((m, v) => { begins.set(m ? [count++, lists, m & 0x7fffffff] : [0xffffffff], 4 * v); for (let b = m & 0x7fffffff; b; b &= b - 1) lists++; }); if (!count) return null;
    const sizes = [4 * BASE * (count + 1), 4 * LISTED * lists], [base, list] = sizes.map((s) => kept(s)); run(device, last, listed, [...about, [4, p.home[0]], [5, p.home[1]], [6, passing(begins.byteLength, begins)], [7, base], [8, list]], p.count); device.queue.writeBuffer(base, sizes[0] - 4 * BASE, Uint32Array.from([p.count, lists, 0, 0, 0, 0])); return { base, lists: list, count, listed: lists, bytes: sizes[0] + sizes[1] };
  }); device.queue.submit([last.finish()]); spent.forEach((b) => b.destroy()); return made;
}
