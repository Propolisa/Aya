// The Body creator's surface on the graphics card: a body's shapes, and the layer of corrections that makes them a likeness, meshed
// by the SDF library's dual contouring, painted, shaded and trimmed there, and kept on the shapes as they change, each vertex as deep
// in them as it was. On a WebGPU view its buffers are what is drawn; only counts come back.
import { compile } from '@propolisa/sdf';
import { viewport } from '@/viewport/stage.js';
import { image } from '@propolisa/sdf/program.js';
import { tabled } from '../aya/detail.js';
import { reaching } from '../aya/settle.js';
import { pipe, uniform } from './passes.js';
import { bending, bentInto, carriedInto, carrying, letGoOfGrip } from './carry.js';
import { FLESH, toldOf } from './flesh.js';
import { gappedTo, shadedAs } from './skin.js';
import { createDualContouring } from '@propolisa/sdf/mesh/dual-contouring.js';
import { wgsl } from '@propolisa/sdf/dialect/wgsl.js';
import { LIBRARY } from '@propolisa/sdf/gen/library.wgsl.js';
import { interpreter, specialised } from '@propolisa/sdf/shader.js';

// (read as data, so its shaders are built once for every body there is)
const OPS = ['opAffine', 'opIntersect', 'opSmoothSubtract', 'opSmoothUnion', 'sdCappedTorus', 'sdCylinder', 'sdRoundCone', 'sdTaperedBox'];
/** a body's distance and paint as shader code, the same for every body */
const texts = new Map();
export const programCode = ({ ops }) => { const all = new Set([...OPS, ...[...ops].sort()]), key = [...all].join(); if (!texts.has(key)) texts.set(key, interpreter(wgsl, LIBRARY, all, { gradient: false })); return texts.get(key); };
export const ROW = 4096;
export { pipe, uniform };
const WITHIN = 0.93, INTO = 0.004, STORE = 0x80 | 0x04 | 0x08;
const B = () => globalThis.BABYLON, viewEngine = () => { const e = viewport.scene?.getEngine(); return e?.isWebGPU ? e : null; };
let device = null;
// (one of its own where the view is drawn without WebGPU; opened again if it is lost)
const opened = async () => { const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }), d = await a?.requestDevice({ requiredLimits: Object.fromEntries(['maxBufferSize', 'maxStorageBufferBindingSize'].map((k) => [k, a.limits[k]])) }).catch(() => null) ?? null; d?.lost.then(() => { device = null; }); return d; };
/** the graphics card to compute on, the view's own device where it draws by WebGPU, or null where there is none */
export const cardOf = async () => viewEngine()?._device ?? (await (device ??= opened()));
// a layer (detail.js) read as the CPU reads it: the finest cell about a place, and the blend of its corners
export const LAYER = `@group(1) @binding(1) var layerTable: texture_2d<u32>;
@group(1) @binding(2) var layerValues: texture_2d<f32>;
@group(1) @binding(3) var<uniform> layerShape: vec4f;
fn layerAt(p: vec3f) -> f32 {
  let size = u32(layerShape.w);
  if (size == 0u) { return 0.0; }
  for (var l = i32(layerShape.y); l >= 0; l--) {
    let q = p / (layerShape.x / f32(1u << u32(l))) + layerShape.z; let c = floor(q); let u = vec3u(c);
    let a = u.x | (u.y << 16u); let b = u.z | (u32(l) << 16u); var h = (a * 0x9e3779b1u) ^ (b * 0x85ebca77u); var s = (h ^ (h >> 15u)) & (size - 1u);
    for (var tries = 0; tries < 64; tries++) {
      let e = textureLoad(layerTable, vec2u(s % ${ROW}u, s / ${ROW}u), 0);
      if (e.z == 0u) { break; }
      if (e.x == a && e.y == b) {
        let at = 2u * (e.z - 1u); let lo = textureLoad(layerValues, vec2u(at % ${ROW}u, at / ${ROW}u), 0); let hi = textureLoad(layerValues, vec2u((at + 1u) % ${ROW}u, (at + 1u) / ${ROW}u), 0);
        let f = q - c; let z = mix(lo, hi, f.z); let y = mix(z.xy, z.zw, f.y); return mix(y.x, y.y, f.x);
      }
      s = (s + 1u) & (size - 1u);
    }
  }
  return 0.0;
}`;
const fieldOf = (program, text = programCode(program)) => `@group(1) @binding(0) var sdfProgram: texture_2d<f32>;
${text}
${LAYER}
const ABOUT = array<vec3f, 4>(vec3f(1.0, -1.0, -1.0), vec3f(-1.0, -1.0, 1.0), vec3f(-1.0, 1.0, -1.0), vec3f(1.0, 1.0, 1.0));
@group(1) @binding(4) var<uniform> lips: array<vec4f, 5>; // (face-skin.js lipsApart)
fn parted(p: vec3f, d: f32) -> f32 {
  let w = lips[0].w; if (w == 0.0) { return d; } let q = p - lips[0].xyz; let x = dot(q, lips[1].xyz) / w; let y = dot(q, lips[2].xyz); let rise = 0.5 * (lips[1].w + lips[2].w) * (1.0 - pow(abs(x), lips[4].x)); let gap = 0.5 * (lips[1].w - lips[2].w) * (1.0 - x * x);
  return max(d, -max(max(max(y - rise - gap, rise - gap - y), max(-${INTO} - d, lips[3].w - dot(q, lips[3].xyz))), (abs(x) - 1.0) * w));
}
// (a layer tells of the skin: it hollows nothing deep about a mouth, a nose and eyes, which go in; the rest of a head is solid, and its shapes may stand further out over its skin)
fn solid(p: vec3f) -> f32 { let q = p - lips[0].xyz; let y = dot(q, lips[2].xyz); return max(max(0.0, abs(dot(q, lips[1].xyz)) - 0.055), max(max(-0.02 - y, y - 0.09), -0.06 - dot(q, lips[3].xyz))); }
fn sealed(p: vec3f) -> f32 { let d = sdfDistance(p); let l = layerAt(p); if (lips[0].w == 0.0) { return d + l; } return d + min(l, 0.004 + 0.2 * max(-d, 0.0) + solid(p)); }
fn sdf(p: vec3f) -> f32 { return parted(p, sealed(p)); }
fn sdfNormal(p: vec3f, h: f32) -> vec3f { var about = ABOUT; var n = vec3f(0.0, 1e-12, 0.0); for (var k = 0; k < 4; k++) { n += about[k] * sdf(p + about[k] * h); } return normalize(n); }`;
// a mesh's vertices laid on the surface, with its way there, the shapes' own and how deep in them each lies; or, sliding, brought to that depth in the shapes as they are now
// (`carried`: for a skin that is near already, alone: a compiler writes each asking of the shapes out whole, and that one asks in one place)
const KEEP = (field, carried = false) => `${field}
struct Keep { count: u32, slide: u32, step: f32, own: f32 }
@group(0) @binding(0) var<storage, read_write> places: array<vec4f>;
@group(0) @binding(1) var<storage, read_write> ways: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> turns: array<vec4f>;
@group(0) @binding(3) var<uniform> keep: Keep;
${carried ? '' : `fn sealedWay(p: vec3f, h: f32) -> vec3f { var about = ABOUT; var n = vec3f(0.0, 1e-12, 0.0); for (var k = 0; k < 4; k++) { n += about[k] * sealed(p + about[k] * h); } return normalize(n); }
fn shapesWay(p: vec3f) -> vec3f { var about = ABOUT; var n = vec3f(0.0, 1e-12, 0.0); for (var k = 0; k < 4; k++) { n += about[k] * sdfDistance(p + about[k] * 4e-4); } return normalize(n); }
// (the skin straight behind a place so far ahead; and the deepest of it so far over and under one: the fold two lips meet in)
fn seen(p: vec3f, off: f32) -> vec3f { var q = p + off * lips[3].xyz; for (var k = 0; k < 24; k++) { q -= sealed(q) * lips[3].xyz; } return q; }
fn foldAt(p: vec3f, wide: f32) -> vec3f {
  var best = seen(p, 0.01); var step = 0.25 * wide; for (var k = -4; k <= 4; k++) { let q = seen(p + f32(k) * step * lips[2].xyz, 0.01); if (dot(q - best, lips[3].xyz) < 0.0) { best = q; } }
  for (var r = 0; r < 6; r++) { step *= 0.5; let at = best; for (var k = -1; k <= 1; k += 2) { let q = seen(at + f32(k) * step * lips[2].xyz, 0.002); if (dot(q - best, lips[3].xyz) < 0.0) { best = q; } } } return best;
}`}
@compute @workgroup_size(64)
fn kept(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= keep.count) { return; }
  var p = places[i].xyz;
${carried ? '' : `  if (keep.slide == 0u) {
    for (var k = 0; k < 3; k++) { p -= clamp(sdf(p), -4e-4, 4e-4) * sdfNormal(p, 1e-4); }
    places[i] = vec4f(p, sdfDistance(p)); ways[i] = vec4f(sdfNormal(p, keep.step), 0.0); turns[i] = vec4f(shapesWay(p), 0.0); return;
  }
  // (lips cut apart brought together: the cut's edges go into the fold they meet in, the skin about them follows less and less, and the cut's sides lie straight behind the fold)
  if (keep.slide == 3u) {
    let up = lips[2].xyz; let on = lips[3].xyz; let q = p - lips[0].xyz; let x = dot(q, lips[1].xyz) / lips[0].w; let bow = 1.0 - x * x; let gap = 0.5 * (lips[1].w - lips[2].w) * bow; let y = dot(q, up) - 0.5 * (lips[1].w + lips[2].w) * (1.0 - pow(abs(x), lips[4].x)); let u = 0.5 * (abs(y) / max(gap, 1e-6) - 1.0);
    let high = y / lips[0].w; if (abs(x) > 1.3 || high > 0.45 || high < -0.9 || dot(q, on) < lips[3].w) { return; }
    // (a likeness may be hollow behind its lips: what lies there is the mouth's own)
    let under = dot(seen(p, 0.02) - p, on); if (under > ${INTO} && places[i].w < -5e-4) { ways[i].w = -1.0; return; } if (bow <= 0.0 || u >= 1.0) { return; }
    let fold = foldAt(p - y * up, min(1.6e-3, 0.8 * gap)); let side = abs(y) < gap + 4e-5; let deep = select(0.0, max(0.0, under - 4e-4), side);
    if (side) { p = fold - 0.6 * deep * on; } else { p += (1.0 - u) * (1.0 - u) * (1.0 + 2.6 * u) * (dot(fold - p, up) + y - sign(y) * gap) * up; if (dot(ways[i].xyz, on) > 0.0) { p = seen(p, 0.004); } else { for (var k = 0; k < 8; k++) { p -= clamp(sealed(p), -6e-4, 6e-4) * sealedWay(p, 1e-4); } } }
    places[i] = vec4f(p, sdfDistance(p)); ways[i] = vec4f(select(sealedWay(p, keep.step), normalize(mix(on, ways[i].xyz, smoothstep(0.0, 1.5e-3, deep)) + 1e-6 * up), side), select(0.0, 1.0, side)); turns[i] = vec4f(shapesWay(p), 0.0); return;
  }`}
  // (bent as it is: where it stands to its shapes now is how it stands to them)
  let bent = select(0.0, turns[i].w, keep.slide == 5u); if (bent > 0.999) { places[i].w = sdfDistance(p); return; }
  let still = select(bent, turns[i].w, keep.slide == 2u); if (still > 0.999) { return; } let there = places[i]; let faced = ways[i];
  // (a few steps along each way asked for, and it turns as the shapes' own way there does; carried, it is near already, and four askings tell both how far and which way)
  let deep = places[i].w * keep.own; var own = vec3f(0.0, 1.0, 0.0);
  if (keep.slide == 2u || keep.slide == 4u) { var about = ABOUT; for (var k = 0; k < 2; k++) { var n = vec3f(0.0, 1e-12, 0.0); var d = 0.0; for (var j = 0; j < 4; j++) { let s = sdfDistance(p + about[j] * 4e-4); n += about[j] * s; d += 0.25 * s; } own = normalize(n); p -= clamp(d - deep, -0.02, 0.02) * own; if (abs(d - deep) < 5e-5) { break; } } }${carried ? '' : ` else {
    own = shapesWay(p); for (var k = 0; k < 6; k++) { let d = sdfDistance(p) - deep; if (abs(d) < 4e-6) { break; } p -= clamp(d, -0.02, 0.02) * own; if (k == 2) { own = shapesWay(p); } } own = shapesWay(p);
  }`}
  let was = turns[i].xyz; let c = dot(was, own); let x = cross(was, own); let n = ways[i].xyz;
  places[i] = vec4f(p, deep); ways[i] = vec4f(normalize(mix(own, select(n * c + cross(x, n) + x * dot(x, n) / (1.0 + max(c, -0.9)), n, c < -0.9), keep.own)), 0.0);
  if (still > 0.0) { let at = mix(p, there.xyz, still); places[i] = vec4f(at, ${carried ? 'deep' : 'select(deep, sdfDistance(at), bent > 0.0)'}); ways[i] = vec4f(normalize(mix(ways[i].xyz, faced.xyz, still)), faced.w); }
}`;
const PAINT = (code) => `@group(1) @binding(0) var sdfProgram: texture_2d<f32>;
${code}
@group(0) @binding(0) var<storage, read> places: array<vec4f>;
@group(0) @binding(1) var<storage, read_write> paint: array<vec4f>;
@compute @workgroup_size(64)
fn painted(@builtin(global_invocation_id) id: vec3u) { let i = id.x + id.y * 65536u; if (i >= arrayLength(&places)) { return; } let s = sdfSurface(places[i].xyz); paint[i] = vec4f(s.colour.rgb, s.id); }`;
// what needs no shapes: a mesh's triangles less another part's, and its vertices in their colours
const OTHERS = 32, PLAIN = `struct Told { region: vec4f, whole: u32, triangles: u32, count: u32, others: u32, lips: array<vec4f, 5>, without: array<vec4f, ${OTHERS}> }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> places: array<vec4f>;
@group(0) @binding(2) var<storage, read> given: array<u32>;
@group(0) @binding(3) var<storage, read_write> left: array<u32>;
@group(0) @binding(4) var<storage, read_write> kept: array<atomic<u32>, 2>; // (triangles, then vertices)
@group(0) @binding(11) var<storage, read> ways: array<vec4f>;
fn within(v: u32) -> vec2f { let q = places[v].xyz - told.lips[0].xyz; let x = dot(q, told.lips[1].xyz) / told.lips[0].w; let gap = 0.5 * (told.lips[1].w - told.lips[2].w) * (1.0 - x * x); return vec2f(dot(q, told.lips[2].xyz) - 0.5 * (told.lips[1].w + told.lips[2].w) * (1.0 - pow(abs(x), told.lips[4].x)), select(gap, 0.0, gap < 4e-4 || dot(q, told.lips[3].xyz) < told.lips[3].w)); } // (how high over the lips' line, and how wide they are parted there)
fn side(v: u32) -> f32 { let at = within(v); return select(sign(at.x), 0.0, at.y == 0.0 || abs(at.x) > at.y + 3e-4); }
fn behind(v: u32) -> bool { let at = within(v); return ways[v].w < -0.5 || abs(at.x) < at.y - 1.5e-4; }
fn across(v: vec3u) -> bool { let a = side(v.x); let b = side(v.y); let c = side(v.z); return a * b * c != 0.0 && !(a == b && b == c); } // (from one lip's edge to the other's)
fn lies(v: u32, ball: vec4f) -> bool { let d = places[v].xyz - ball.xyz; return dot(d, d) < ball.w * ball.w; }
@compute @workgroup_size(64) fn trimmed(@builtin(global_invocation_id) id: vec3u) {
  let t = id.x + id.y * 65536u; if (t >= told.triangles) { return; } let v = vec3u(given[3u * t], given[3u * t + 1u], given[3u * t + 2u]); if (told.whole == 0u && !lies(v.x, told.region) && !lies(v.y, told.region) && !lies(v.z, told.region)) { return; }
  // (what is behind parted lips is the mouth's own)
  if (told.lips[0].w > 0.0 && (behind(v.x) || behind(v.y) || behind(v.z) || across(v))) { return; }
  for (var k = 0u; k < told.others; k++) { let b = told.without[k]; if (lies(v.x, b) && lies(v.y, b) && lies(v.z, b)) { return; } } let at = 3u * atomicAdd(&kept[0], 1u); for (var e = 0u; e < 3u; e++) { atomicStore(&named[v[e]], 1u); } left[at] = v.x; left[at + 1u] = v.y; left[at + 2u] = v.z;
}
// (the vertices still used, one after another: each its new place, + 1, then all moved there and the triangles told)
@group(0) @binding(8) var<storage, read_write> named: array<atomic<u32>>;
@group(0) @binding(9) var<storage, read> was: array<vec4f>;
@group(0) @binding(10) var<storage, read_write> now: array<vec4f>;
@compute @workgroup_size(64) fn numbered(@builtin(global_invocation_id) id: vec3u) { let i = id.x + id.y * 65536u; if (i < told.count && atomicLoad(&named[i]) != 0u) { atomicStore(&named[i], atomicAdd(&kept[1], 1u) + 1u); } }
@compute @workgroup_size(64) fn gathered(@builtin(global_invocation_id) id: vec3u) { let i = id.x + id.y * 65536u; if (i >= told.count) { return; } let to = atomicLoad(&named[i]); if (to != 0u) { now[to - 1u] = was[i]; } }
@compute @workgroup_size(64) fn retold(@builtin(global_invocation_id) id: vec3u) { let i = id.x + id.y * 65536u; if (i < 3u * atomicLoad(&kept[0])) { left[i] = atomicLoad(&named[left[i]]) - 1u; } }
@group(0) @binding(5) var<storage, read> paint: array<vec4f>; // (how much of a lip and of a suit, and the shape)
@group(0) @binding(6) var<storage, read> palette: array<vec4f>; // (a shape's own colour, a lip's there and a suit's)
@group(0) @binding(7) var<storage, read_write> colours: array<vec4f>;
@compute @workgroup_size(64) fn tinted(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= told.count) { return; } let q = paint[i]; let s = 3u * min(u32(round(q.w)), arrayLength(&palette) / 3u - 1u); let c = mix(mix(palette[s].rgb, palette[s + 2u].rgb, smoothstep(0.42, 0.58, q.y)), palette[s + 1u].rgb, smoothstep(0.35, 0.7, q.x)); colours[i] = vec4f(pow(c, vec3f(2.2)), 1.0);
}`;
/** the first three of each four */
export const xyz = (A) => { const n = A.length / 4, out = new Float32Array(3 * n); for (let i = 0; i < n; i++) { out[3 * i] = A[4 * i]; out[3 * i + 1] = A[4 * i + 1]; out[3 * i + 2] = A[4 * i + 2]; } return out; };
const built = new WeakMap();
/** made once a device, by a key */
export const once = (device, key, make) => { const made = built.get(device) ?? built.set(device, new Map()).get(device); if (!made.has(key)) made.set(key, make().catch((e) => { made.delete(key); throw e; })); return made.get(key); };
// a pass over a body's shapes written out straight, some four times as fast as read from a list: made behind what is drawn, one at a time, once a body of the same shapes has been asked of a few times, for its numbers alone change as it moves; null until it is there
const AGAIN = 3, straight = new WeakMap(); let writing = Promise.resolve();
export function quickly(device, name, program, code) {
  const all = straight.get(device) ?? straight.set(device, new Map()).get(device), key = `${name} ${program.structure}`, t = all.get(key) ?? all.set(key, { asked: 0, pipeline: null }).get(key);
  if (++t.asked === AGAIN) writing = writing.then(() => pipe(device, code(fieldOf(program, specialised(wgsl, LIBRARY, program))), name)).then((p) => { t.pipeline = p; }, (e) => console.warn(`${name} stays with the list of shapes:`, e.message)); return t.pipeline;
}
const shadersOf = (device, program) => { const field = fieldOf(program); return once(device, field, async () => { const [contour, keep, paint, flesh] = await Promise.all([createDualContouring(device, { field }), pipe(device, KEEP(field), 'kept'), pipe(device, PAINT(programCode(program)), 'painted'), pipe(device, FLESH(field), 'fleshed')]); return { contour, keep, paint, flesh }; }); };
// where a place rests, and which way its skin faces there in its fourth number: two shares of 2047 on an eight-sided unfolding, whole numbers a float holds exactly
const RESTED = `@group(0) @binding(0) var<storage, read> places: array<vec4f>;
@group(0) @binding(1) var<storage, read> ways: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> rest: array<vec4f>;
@compute @workgroup_size(64) fn rested(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= arrayLength(&places)) { return; } let n = ways[i].xyz / max(1e-9, dot(abs(ways[i].xyz), vec3f(1.0))); let q = select((1.0 - abs(n.yx)) * select(vec2f(-1.0), vec2f(1.0), n.xy >= vec2f(0.0)), n.xy, n.z >= 0.0); let k = round((q * 0.5 + 0.5) * 2047.0); rest[i] = vec4f(places[i].xyz, k.x + 2048.0 * k.y);
}`;
const restedOf = (device) => once(device, 'rested', () => pipe(device, RESTED, 'rested'));
const plainOf = (device, entryPoint) => once(device, entryPoint, () => pipe(device, PLAIN, entryPoint));
const textureOf = (device, format, data) => { const texels = Math.max(1, data.length / 4), height = Math.ceil(texels / ROW), full = new data.constructor(4 * ROW * height); full.set(data); const t = device.createTexture({ size: [ROW, height], format, usage: 0x04 | 0x02 }); device.queue.writeTexture({ texture: t }, full, { bytesPerRow: 16 * ROW }, [ROW, height]); return t; };
const none = new WeakMap(), bare = (device) => { if (!none.has(device)) { const shape = device.createBuffer({ size: 16, usage: 0x40 | 0x08 }); device.queue.writeBuffer(shape, 0, new Float32Array([1, 0, 0, 0])); none.set(device, [textureOf(device, 'rgba32uint', new Uint32Array(4)), textureOf(device, 'rgba32float', new Float32Array(4)), shape, uniform(device, new Float32Array(20))]); } return none.get(device); };
function bound(device, program, layer, apart = null) {
  const { width, height, data } = image(program), shapes = device.createTexture({ size: [width, height], format: 'rgba32float', usage: 0x04 | 0x02 }); device.queue.writeTexture({ texture: shapes }, data, { bytesPerRow: 16 * width }, [width, height]); let own = [], [table, values, shape, lips] = bare(device); if (apart) lips = uniform(device, apart);
  if (layer?.cells.length) { const t = tabled(layer); shape = device.createBuffer({ size: 16, usage: 0x40 | 0x08 }); device.queue.writeBuffer(shape, 0, new Float32Array([layer.coarse, layer.levels, layer.half, t.table.length / 4])); own = [table, values, shape] = [textureOf(device, 'rgba32uint', t.table), textureOf(device, 'rgba32float', t.values), shape]; }
  return { entries: [shapes.createView(), table.createView(), values.createView(), { buffer: shape }, { buffer: lips }].map((resource, binding) => ({ binding, resource })), free: () => [shapes, ...own, ...(apart ? [lips] : [])].forEach((r) => r.destroy()) };
}
const shapeOf = (count, slide, step, own = 1) => { const s = new ArrayBuffer(16); new Uint32Array(s, 0, 2).set([count, slide]); new Float32Array(s, 8, 2).set([step, own]); return s; };
// (a pass over `count` things, 64 to a group)
export function run(device, encoder, pipeline, buffers, count, entries = null) {
  const pass = encoder.beginComputePass(), groups = Math.max(1, Math.ceil(count / 64)); pass.setPipeline(pipeline); pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: buffers.map(([binding, buffer]) => ({ binding, resource: { buffer } })) })); if (entries) pass.setBindGroup(1, device.createBindGroup({ layout: pipeline.getBindGroupLayout(1), entries })); pass.dispatchWorkgroups(Math.min(1024, groups), Math.ceil(groups / 1024)); pass.end();
}
export async function read(device, buffer, bytes) {
  const to = device.createBuffer({ size: bytes, usage: 0x01 | 0x08 }), e = device.createCommandEncoder(); e.copyBufferToBuffer(buffer, 0, to, 0, bytes); device.queue.submit([e.finish()]); await to.mapAsync(1); const out = to.getMappedRange().slice(0); to.destroy(); return out;
}
// (a part's shapes are asked for a little past it)
const wider = ([x, y, z, r]) => [x, y, z, 1.2 * r + 0.01];
/** a scene's field about a region, under a layer, ready for a pass of one's own: its shader code, what it is bound to, and the pass that keeps places on it */
export async function onField(scene, layer, region, ever = null) { const device = await cardOf(), program = compile(reaching(scene, wider(region), 0, ever)), { keep } = await shadersOf(device, program); return { program, field: fieldOf(program), kept: keep, ...bound(device, program, layer) }; }
// (one part made at a time, for the mesher's buffers are shared; all else goes to the card as it is asked)
let turn = Promise.resolve();
const queued = (work) => (turn = turn.then(work, work));
// (a buffer the view may draw from: Babylon's own on a WebGPU view)
export function drawable(device, bytes, index = false) {
  const engine = viewEngine(); if (engine?._device !== device) { const raw = device.createBuffer({ size: bytes, usage: STORE }); return { raw, free: () => raw.destroy() }; }
  const C = B().Constants, held = new (B().StorageBuffer)(engine, bytes, (index ? C.BUFFER_CREATIONFLAG_INDEX : C.BUFFER_CREATIONFLAG_VERTEX) | C.BUFFER_CREATIONFLAG_READWRITE); return { raw: held.getBuffer().underlyingResource, held, free: () => held.dispose() };
}
/** part of a scene's surface under a layer (detail.js, packed) made on the card, `points` a side about `region`, less what is `without` it, or `whole`; shaded as `skin` is
 * (skin.js) where there is one, and in the colours of `palette`: three a shape by its id, [its own, a lip's, a suit's], each [r, g, b]; null where there is nothing of it */
export const madeByCard = (scene, layer, { points, region, without = [], whole = false, skin = null, palette, zones = [], apart = null }) => queued(async () => {
  const device = await cardOf(), [x, y, z, r] = region, program = compile(reaching(scene, wider(region))), { contour, keep, paint, flesh } = await shadersOf(device, program), { entries, free } = bound(device, program, layer, apart), spacing = (2 * r) / (points - 5), first = device.createCommandEncoder(), { listed } = contour.encode(first, { origin: [x, y, z].map((v) => v - r - 2 * spacing), spacing, points, lipschitz: 2, placement: 'surface', fieldEntries: entries });
  device.queue.submit([first.finish()]); const { vertices: count, triangles } = await contour.counted(listed); if (!count || !triangles) { free(); return null; }
  // (made whole, then only what is drawn of it kept)
  const bytes = 16 * count, plain = (n = bytes) => device.createBuffer({ size: n, usage: STORE }), whole4 = Array.from({ length: apart ? 5 : 4 }, () => plain()), [places, ways, turns4, paint4, made] = whole4, tight4 = whole4.map(() => plain()), index0 = plain(12 * triangles), kept = plain(16), named = plain(4 * count), steps = [0, 3].map((slide) => uniform(device, shapeOf(count, slide, Math.max(3e-4, 0.5 * spacing))));
  const e = device.createCommandEncoder(), { positions, normals, indices } = contour.buffers; e.copyBufferToBuffer(positions, 0, places, 0, bytes); e.copyBufferToBuffer(normals, 0, ways, 0, bytes); const keeping = (k) => run(device, e, keep, [[0, places], [1, ways], [2, turns4], [3, steps[k]]], count, entries); keeping(0); if (made) { e.copyBufferToBuffer(places, 0, made, 0, bytes); keeping(1); } run(device, e, paint, [[0, places], [1, paint4]], count, entries.slice(0, 1)); device.queue.submit([e.finish()]); if (skin) await shadedAs(device, skin, count, places, ways);
  const cut = new ArrayBuffer(112 + 16 * OTHERS), F = new Float32Array(cut); F.set([x, y, z, WITHIN * r]); new Uint32Array(cut, 16, 4).set([+whole, triangles, count, without.length]); if (apart) F.set(apart, 8); without.forEach(([u, v, w, q], i) => F.set([u, v, w, WITHIN * q], 28 + 4 * i)); const cutting = uniform(device, cut), [trimmed, numbered, gathered, retold, tinted] = await Promise.all(['trimmed', 'numbered', 'gathered', 'retold', 'tinted'].map((n) => plainOf(device, n))), g = device.createCommandEncoder();
  run(device, g, trimmed, [[0, cutting], [11, ways], [1, made ?? places], [2, indices], [3, index0], [4, kept], [8, named]], triangles); run(device, g, numbered, [[0, cutting], [4, kept], [8, named]], count); whole4.forEach((b, i) => run(device, g, gathered, [[0, cutting], [8, named], [9, b], [10, tight4[i]]], count)); run(device, g, retold, [[3, index0], [4, kept], [8, named]], 3 * triangles); device.queue.submit([g.finish()]);
  const [T, V] = new Uint32Array(await read(device, kept, 16)), size = 16 * V, spent = [...whole4, ...tight4, index0, kept, named, ...steps, cutting]; if (!T) { spent.forEach((b) => b.destroy()); free(); return null; }
  // (its flesh as thick as it is with its lips together, and where it was made kept, by which its lips are told apart)
  const home = [plain(size), plain(size)], turns = plain(size), painted = plain(size), at = [drawable(device, size), drawable(device, size)], colours = drawable(device, size), index = drawable(device, 12 * T, true), rest = drawable(device, size), lies = drawable(device, 2 * size), of = uniform(device, toldOf(V, zones)), open = made ? plain(size) : null, f = device.createCommandEncoder(); [...(open ? [[4, open]] : []), [0, home[0]], [1, home[1]], [2, turns], [3, painted], [0, at[0].raw], [1, at[1].raw]].forEach(([k, b]) => f.copyBufferToBuffer(tight4[k], 0, b, 0, size)); f.copyBufferToBuffer(index0, 0, index.raw, 0, 12 * T); const used = tint(device, f, tinted, { painted, colours, count: V }, palette); run(device, f, await restedOf(device), [[0, home[0]], [1, home[1]], [2, rest.raw]], V); run(device, f, flesh, [[0, of], [1, home[0]], [2, home[1]], [3, painted], [4, lies.raw]], V, entries.with(4, { binding: 4, resource: { buffer: bare(device)[3] } })); device.queue.submit([f.finish()]); used.forEach((b) => b.destroy()); [...spent, of].forEach((b) => b.destroy()); free();
  return { device, count: V, rest, lies, region, bounds: whole ? without.map((b) => [...b.slice(0, 3), WITHIN * b[3]]) : [[x, y, z, -WITHIN * r], ...without.map((b) => [...b.slice(0, 3), WITHIN * b[3]])], home, turns, painted, at, colours, index, triangles: T, open };
});
function tint(device, encoder, pipeline, { painted, colours, count }, palette) {
  const of = device.createBuffer({ size: palette.byteLength, usage: STORE }), shape = new ArrayBuffer(112 + 16 * OTHERS); device.queue.writeBuffer(of, 0, palette); new Uint32Array(shape, 16, 4).set([0, 0, count, 0]); const told = uniform(device, shape); run(device, encoder, pipeline, [[0, told], [5, painted], [6, of], [7, colours.raw]], count); return [of, told];
}
/** such a part let go of: what is asked of it from now on is not done */
export const letGoOf = (part) => { if (!part || part.gone) return; part.gone = true; letGoOfGrip(part); [...part.home, ...(part.laid?.home ?? []), part.turns, part.painted, part.open, part.ties, ...(part.faced ?? [])].forEach((b) => b?.destroy()); [...part.at, part.colours, part.index, part.rest, part.lies].forEach((b) => b.free()); };
/** what slides a part about a region of a scene compiled, before it is asked for */
export const readyToSlide = async (scene, region) => { await shadersOf(await cardOf(), compile(reachOf(scene, region))); };
/** such parts on the shapes of other scenes, all at once: [{ scene, part, own, moves, program }], `own` how much of its likeness each still has; `moves` (carry.js) carry its skin first, then it settles, as `slid` does where its shapes' own numbers changed; `program` the scene's, where it is made already; `along(encoder)` what must move with them, and answers what to let go of; done once the card is */
// (a part as it rests now, on `rest` { scene, on() }: every pose starts from that, not from the part as it was first made)
async function laidOn(device, part, { scene, on, slid = null }, own) {
  if (part.laid?.scene === scene && part.laid.own === own) return; const slides = slid && part.grip ? await (slid.told ? bending : carrying)(device) : null; const program = compile(reaching(on(), wider(part.region))), { keep } = await shadersOf(device, program); if (part.gone) return;
  const size = 16 * part.count, home = part.laid?.home ?? [0, 1].map(() => device.createBuffer({ size, usage: STORE })), { entries, free } = bound(device, program, null), told = uniform(device, shapeOf(part.count, slides ? (slid.told ? 5 : 4) : 1, 4e-4, own)), e = device.createCommandEncoder(), spent = slides ? (slid.told ? bentInto(e, part, slides, slid, part.home, home) : carriedInto(e, part, slides, slid, null, false, part.home, home)) : home.forEach((b, i) => e.copyBufferToBuffer(part.home[i], 0, b, 0, size));
  run(device, e, keep, [[0, home[0]], [1, home[1]], [2, slides ? part.grip.turns : part.turns], [3, told]], part.count, entries); device.queue.submit([e.finish()]); told.destroy(); spent?.destroy(); free(); part.laid = { scene, own, home };
}
export async function slidByCard(all, along = null) {
  const device = await cardOf(), carried = all.some((a) => a.moves || (a.slid && !a.slid.told)) ? await carrying(device) : null, bent = all.some((a) => a.slid?.told) ? await bending(device) : null, ready = await Promise.all(all.map(async (a) => { const program = a.program ?? compile(reaching(a.scene, wider(a.part.region))); return { ...a, program, keep: (await shadersOf(device, program)).keep, near: a.moves && a.part.grip ? quickly(device, 'kept', program, (field) => KEEP(field, true)) : null }; })), done = [], shared = new Map(), sent = new Set(); await Promise.all(all.map((a) => a.moves && a.part.grip && laidOn(device, a.part, a.rest, a.own))); const e = device.createCommandEncoder();
  for (const { part, own, program, keep, near, moves, slid, face, asked, nod } of ready) { if (part.gone) continue; if (face && !sent.has(face)) { sent.add(face); face.send(e, asked); } if (!shared.has(program)) shared.set(program, bound(device, program, null)); const { entries } = shared.get(program), riding = moves && part.grip, going = !moves && slid && part.grip, told = uniform(device, shapeOf(part.count, riding ? 2 : going ? (slid.told ? 5 : 4) : 1, 4e-4, riding ? 1 : own)); const faced = riding && face ? face.face(e, part) : null, spent = riding ? carriedInto(e, part, carried, moves, nod, !!faced) : going ? (slid.told ? bentInto(e, part, bent, slid) : carriedInto(e, part, carried, slid, null, false, part.home)) : null; if (!riding && !going) part.home.forEach((b, i) => e.copyBufferToBuffer(b, 0, part.at[i].raw, 0, 16 * part.count)); run(device, e, (riding && near) || keep, [[0, part.at[0].raw], [1, part.at[1].raw], [2, riding || going ? part.grip.turns : part.turns], [3, told]], part.count, riding && near ? entries.slice(0, 1) : entries); done.push(() => { told.destroy(); spent?.destroy(); faced?.destroy(); }); }
  // (what goes with them is told and placed in the same step: a frame drawn in between would have one without the other)
  const more = along?.(e);
  // (what is spent can go at once: the card finishes what it was told in order, and nothing waits for it)
  device.queue.submit([e.finish()]); done.forEach((f) => f()); more?.(); shared.forEach((b) => b.free());
}
/** where parts now stand, brought to the host to be kept: [{ places, ways }], four a vertex; null where one has gone since */
export const standing = async (parts) => { const all = await Promise.all(parts.map(async (p) => (p.gone ? null : (await Promise.all(p.at.map((b) => read(p.device, b.raw, 16 * p.count)))).map((b) => new Float32Array(b))))); return all.every(Boolean) ? all.map(([places, ways]) => ({ places, ways })) : null; };
/** parts stood there again */
export function stoodAt(parts, all) { parts.forEach(({ device, at, gone }, i) => { if (!gone) [all[i].places, all[i].ways].forEach((data, k) => device.queue.writeBuffer(at[k].raw, 0, data)); }); }
/** what of a scene a part about a region is made from */
export const reachOf = (scene, region) => reaching(scene, wider(region));
// (each buffer a part is told by, and its bytes a vertex; where it stands is where it was made, and its colours are told again by its paint)
const TOLD = { places: [(p) => p.home[0], 16], ways: [(p) => p.home[1], 16], turns: [(p) => p.turns, 16], painted: [(p) => p.painted, 16], lies: [(p) => p.lies.raw, 32], open: [(p) => p.open, 16] };
/** a part as it was made, brought to the host to be kept; null where it has gone since */
export async function takenFrom(part) {
  if (part.gone) return null; const { device, count, triangles, region, bounds } = part, bytes = await Promise.all([...Object.values(TOLD).map(([of, size]) => (of(part) ? read(device, of(part), size * count) : null)), read(device, part.index.raw, 12 * triangles)]);
  return { count, triangles, region, bounds, index: new Uint32Array(bytes.pop()), ...Object.fromEntries(Object.keys(TOLD).map((k, i) => [k, bytes[i] && new Float32Array(bytes[i])])) };
}
/** a part put on the card again as it was made, in the colours of `palette` */
export async function asMade({ count, triangles, region, bounds, index: indices, places, ways, turns, painted, lies, open }, palette) {
  // (each sent once, in memory the card shares, and copied there to where the view draws from: written straight into those it waited seconds)
  const device = await cardOf(), e = device.createCommandEncoder(), plain = (data) => { const b = device.createBuffer({ size: data.byteLength, usage: STORE, mappedAtCreation: true }); new Uint8Array(b.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)); b.unmap(); return b; }, shown = (from, index) => { const d = drawable(device, from.size, index); e.copyBufferToBuffer(from, 0, d.raw, 0, from.size); return d; }, home = [plain(places), plain(ways)], spent = [plain(lies), plain(indices)];
  const part = { device, count, rest: shown(home[0]), lies: shown(spent[0]), region, bounds, home, turns: plain(turns), painted: plain(painted), at: home.map((b) => shown(b)), colours: drawable(device, 16 * count), index: shown(spent[1], true), triangles, open: open && plain(open) }; run(device, e, await restedOf(device), [[0, home[0]], [1, home[1]], [2, part.rest.raw]], count); device.queue.submit([e.finish()]); spent.forEach((b) => b.destroy()); await tintedByCard(part, palette); return part;
}
/** a part in the colours of another palette */
export async function tintedByCard(part, palette) { const { device } = part, tinted = await plainOf(device, 'tinted'); if (part.gone) return; const e = device.createCommandEncoder(), used = tint(device, e, tinted, part, palette); device.queue.submit([e.finish()]); used.forEach((b) => b.destroy()); }
/** or painted by how far it now lies off a skin */
export const gappedByCard = (part, skin) => gappedTo(part.device, skin, part.count, part.at[0].raw, part.at[1].raw, part.colours.raw, () => part.gone || skin.gone);
/** a part as it now stands, or as it was made, brought to the host: { positions, normals, colours, indices } */
export const hosted = async (part, made = false) => { const { device, count, home, at, colours, index, triangles } = part, of = made ? home : at.map((b) => b.raw), [p, n, c, i] = await Promise.all([read(device, of[0], 16 * count), read(device, of[1], 16 * count), read(device, colours.raw, 16 * count), read(device, index.raw, Math.max(16, 12 * triangles))]); return { positions: xyz(new Float32Array(p)), normals: xyz(new Float32Array(n)), colours: new Float32Array(c), indices: new Uint32Array(i, 0, 3 * triangles) }; };
/** where a part's skin is at rest, four a vertex, and what it is like there, eight (flesh.js), on the host */
export const hostedSkin = async ({ device, count, rest, lies }) => (await Promise.all([read(device, rest.raw, 16 * count), read(device, lies.raw, 32 * count)])).map((b) => new Float32Array(b));
/** a part with some of its vertices again after the rest, `all` which, in order */
export const doubledOnCard = async (part, all) => {
  const { device, count } = part, more = async (from, to, wide = 4) => { const A = new Float32Array(await read(device, from, 4 * wide * count)), out = new Float32Array(wide * all.length); all.forEach((v, i) => { for (let e = 0; e < wide; e++) out[wide * i + e] = A[wide * v + e]; }); device.queue.writeBuffer(to, 0, out); }, bytes = 16 * all.length, plain = () => device.createBuffer({ size: bytes, usage: STORE }), next = { ...part, count: all.length, grip: null, ties: null, faced: null, laid: null, open: part.open && plain(), home: [plain(), plain()], turns: plain(), painted: plain(), at: [drawable(device, bytes), drawable(device, bytes)], colours: drawable(device, bytes), rest: drawable(device, bytes), lies: drawable(device, 2 * bytes), index: drawable(device, 12 * part.triangles, true) };
  await Promise.all([[part.home[0], next.home[0]], [part.home[1], next.home[1]], [part.turns, next.turns], [part.painted, next.painted], [part.at[0].raw, next.at[0].raw], [part.at[1].raw, next.at[1].raw], [part.colours.raw, next.colours.raw], [part.rest.raw, next.rest.raw], [part.lies.raw, next.lies.raw, 8], ...(part.open ? [[part.open, next.open]] : [])].map((of) => more(...of))); const e = device.createCommandEncoder(); e.copyBufferToBuffer(part.index.raw, 0, next.index.raw, 0, 12 * part.triangles); device.queue.submit([e.finish()]); return next;
};
// ---- small pictures: what a preset or a slider does to the very body it is for, marched on the card and shown where it is made
const PICTURE = (code) => `@group(1) @binding(0) var sdfProgram: texture_2d<f32>;
${code}
struct View { at: vec3f, px: f32, side: vec3f, wide: f32, up: vec3f, tall: f32, toward: vec3f, deep: f32 }
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage, read> palette: array<vec4f>;
@group(0) @binding(2) var shown: texture_storage_2d<rgba8unorm, write>;
@compute @workgroup_size(8, 8) fn pictured(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2f(view.wide, view.tall); if (f32(id.x) >= size.x || f32(id.y) >= size.y) { return; } let q = (vec2f(id.xy) + 0.5 - 0.5 * size) * view.px; let start = view.at + q.x * view.side - q.y * view.up; var z = view.deep; var d = 1.0;
  for (var i = 0; i < 72; i++) { d = sdfDistance(start + z * view.toward); if (d < 3e-4 || z < -view.deep) { break; } z -= d; } if (d >= 6e-4) { textureStore(shown, id.xy, vec4f(0.0)); return; }
  let p = start + z * view.toward; let h = max(4e-4, 0.4 * view.px); var way = vec3f(0.0); for (var k = 0; k < 4; k++) { let o = vec3f(select(-1.0, 1.0, k == 0 || k == 3), select(-1.0, 1.0, k >= 2), select(-1.0, 1.0, k == 1 || k == 3)); way += o * sdfDistance(p + o * h); } way = normalize(way);
  let s = sdfSurface(p); let c = 3u * min(u32(round(s.id)), arrayLength(&palette) / 3u - 1u); let base = mix(mix(palette[c].rgb, palette[c + 2u].rgb, smoothstep(0.42, 0.58, s.colour.y)), palette[c + 1u].rgb, smoothstep(0.35, 0.7, s.colour.x));
  let n = vec3f(dot(way, view.side), dot(way, view.up), dot(way, view.toward)); let lit = 0.2 + 0.78 * max(0.0, dot(n, normalize(vec3f(-0.45, 0.55, 0.75)))) + 0.16 * max(0.0, dot(n, normalize(vec3f(0.8, 0.1, 0.5)))) + 0.1 * (1.0 - max(0.0, n.z)); textureStore(shown, id.xy, vec4f(min(base * lit, vec3f(1.0)), 1.0));
}`;
/** a scene in small on a canvas, from { at, tall, frame, turn, width, height }, in its `palette` (tintedByCard's) */
let last = Promise.resolve();
// (one at a time, the parts asked for first: a picture fills in where the card has room)
export const picturedByCard = (...asked) => (last = last.catch(() => {}).then(() => turn).then(() => pictured(...asked)));
async function pictured(canvas, scene, { at, tall, frame, turn: round = 0, width, height }, palette) {
  const device = await cardOf(), program = compile(reaching(scene, [...at, 0.6 * Math.max(tall, (tall * width) / height)])), code = PICTURE(programCode(program)), march = await once(device, code, () => pipe(device, code, 'pictured')); const f = [0, 1, 2], toward = f.map((e) => frame.forward[e] * Math.cos(round) + frame.right[e] * Math.sin(round)), side = f.map((e) => frame.right[e] * Math.cos(round) - frame.forward[e] * Math.sin(round)), px = tall / height;
  Object.assign(canvas, { width, height }); const context = canvas.getContext('webgpu'); context.configure({ device, format: 'rgba8unorm', alphaMode: 'premultiplied', usage: 0x10 | 0x08 }); const { entries, free } = bound(device, program, null), view = uniform(device, Float32Array.from([...at, px, ...side, width, ...frame.up, height, ...toward, 0.75 * Math.max(tall, (tall * width) / height)])), colours = device.createBuffer({ size: palette.byteLength, usage: STORE }); device.queue.writeBuffer(colours, 0, palette);
  const e = device.createCommandEncoder(), pass = e.beginComputePass(); pass.setPipeline(march); pass.setBindGroup(0, device.createBindGroup({ layout: march.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: view } }, { binding: 1, resource: { buffer: colours } }, { binding: 2, resource: context.getCurrentTexture().createView() }] })); pass.setBindGroup(1, device.createBindGroup({ layout: march.getBindGroupLayout(1), entries: entries.slice(0, 1) })); pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8)); pass.end(); device.queue.submit([e.finish()]); await device.queue.onSubmittedWorkDone(); free(); view.destroy(); colours.destroy();
}
