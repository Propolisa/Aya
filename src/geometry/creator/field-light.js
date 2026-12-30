// Light marched through a body's own field: the card writes its distance into three volumes, each finer about the face than the last,
// for what shades it to ask (field-march.js).
import { compile } from '@propolisa/sdf';
import { image } from '@propolisa/sdf/program.js';
import { tabled } from '../aya/detail.js';
import { reaching } from '../aya/settle.js';
import { cardOf, LAYER, onField, once, pipe, programCode, quickly, ROW, run, uniform } from './card.js';
import { askExactly, EXACT, FIELDS, PLACES, SIZE } from './field-march.js';
import { viewport } from '@/viewport/stage.js';

const B = () => globalThis.BABYLON, AREA = '1e12';
// (the shapes asked on a coarse lattice first: in open air and deep in flesh, distance goes so evenly that the volume is filled from that, and only what lies near a skin asks them itself)
const EDGE = 33, COARSE = (field) => `${field}
struct Told { at: vec4f, first: vec4u }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read_write> coarse: array<f32>;
@compute @workgroup_size(4, 4, 4) fn sounding(@builtin(global_invocation_id) id: vec3u) { if (any(id >= vec3u(${EDGE}u))) { return; } coarse[id.x + ${EDGE}u * (id.y + ${EDGE}u * id.z)] = sdf(told.at.xyz + told.at.w * (2.0 * vec3f(id) / ${EDGE - 1}.0 - 1.0)); }`;
const FILL = (field) => `${field}
struct Told { at: vec4f, first: vec4u }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var filled: texture_storage_3d<rgba16float, write>;
@group(0) @binding(2) var<storage, read> strewn: array<u32>;
@group(0) @binding(3) var<storage, read> seats: array<vec2f>;
@group(0) @binding(4) var<storage, read> coarse: array<f32>;
fn sounded(q: vec3f) -> f32 { let c = q * ${EDGE - 1}.0 / ${SIZE}.0; let i = vec3u(min(floor(c), vec3f(${EDGE - 2}.0))); let f = c - vec3f(i); let at = i.x + ${EDGE}u * (i.y + ${EDGE}u * i.z); let x = mix(vec4f(coarse[at], coarse[at + ${EDGE}u], coarse[at + ${EDGE * EDGE}u], coarse[at + ${EDGE * EDGE + EDGE}u]), vec4f(coarse[at + 1u], coarse[at + ${EDGE + 1}u], coarse[at + ${EDGE * EDGE + 1}u], coarse[at + ${EDGE * EDGE + EDGE + 1}u]), f.x); let y = mix(x.xz, x.yw, f.y); return mix(y.x, y.y, f.z); }
@compute @workgroup_size(4, 4, 4) fn filling(@builtin(global_invocation_id) id: vec3u) {
  let q = id + vec3u(0u, 0u, told.first.x); let p = told.at.xyz + told.at.w * (2.0 * (vec3f(q) + 0.5) / ${SIZE}.0 - 1.0);
  var thick = 0.0; if (told.first.y == 1u) { let side = 2.0 * told.at.w / ${SIZE}.0; thick = 1e-3 * f32(strewn[q.x + ${SIZE}u * (q.y + ${SIZE}u * q.z)]) / (${AREA} * side * side * side); } 
  // (the shapes' distance, less how far the skin drawn there stands off them)
  var off = 0.0; if (told.first.z == 1u) { let s = seats[q.x + ${SIZE}u * (q.y + ${SIZE}u * q.z)]; off = s.x / max(s.y, 1e-6) * min(1.0, 4.0 * s.y); } var d = sounded(vec3f(q) + 0.5); if (abs(d) < ${3.2 / (EDGE - 1)} * told.at.w) { d = sdf(p); } textureStore(filled, q, vec4f(1000.0 * (d - off), thick, 0.0, 1.0));
}`;
// how far a skin as it is drawn stands off its shapes, told by each of its places to the cells about it, then passed on from cell to cell
const SEAT = (field) => `${field}
struct Told { at: vec4f, count: u32, a: u32, b: u32, c: u32 }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> places: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> sums: array<atomic<i32>>;
@group(0) @binding(3) var<storage, read> ways: array<vec4f>;
@compute @workgroup_size(64) fn seating(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= told.count || ways[i].w > 0.5) { return; } let p = places[i].xyz; let q = ${SIZE / 2}.0 * ((p - told.at.xyz) / told.at.w + 1.0) - 0.5; let c = floor(q); if (any(c < vec3f(0.0)) || any(c > vec3f(${SIZE - 2}.0))) { return; }
  let d = sdf(p); if (abs(d) > 0.03) { return; } let f = q - c; for (var j = 0u; j < 8u; j++) { let o = vec3f(vec3u(j & 1u, (j >> 1u) & 1u, j >> 2u)); let w = mix(1.0 - f, f, o); let v = vec3u(c + o); let at = 2u * (v.x + ${SIZE}u * (v.y + ${SIZE}u * v.z)); let much = w.x * w.y * w.z; atomicAdd(&sums[at], i32(1e6 * d * much)); atomicAdd(&sums[at + 1u], i32(1024.0 * much)); }
}`;
const SPREAD = `struct Told { reach: i32, first: u32, b: u32, c: u32 }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> sums: array<i32>;
@group(0) @binding(2) var<storage, read> was: array<vec2f>;
@group(0) @binding(3) var<storage, read_write> now: array<vec2f>;
fn seat(v: vec3i) -> vec2f { if (any(v < vec3i(0)) || any(v >= vec3i(${SIZE}))) { return vec2f(0.0); } let i = u32(v.x + ${SIZE} * (v.y + ${SIZE} * v.z)); if (told.first == 1u) { let w = f32(sums[2u * i + 1u]) / 1024.0; return select(vec2f(0.0), vec2f(1e-6 * f32(sums[2u * i]), w) / max(w, 1e-6) * min(w, 1.0), w > 0.0); } return was[i]; }
@compute @workgroup_size(4, 4, 4) fn spreading(@builtin(global_invocation_id) id: vec3u) {
  let v = vec3i(id); let r = told.reach; var s = seat(v); for (var e = 0; e < 3; e++) { var o = vec3i(0); o[e] = r; s += 0.35 * (seat(v + o) + seat(v - o)); } now[id.x + ${SIZE}u * (id.y + ${SIZE}u * id.z)] = s / 3.1;
}`;
// how much hair stands in each cell of a volume: the breadth of every strand there, shared among the eight cells about it
const STREW = `struct Told { at: vec4f, count: u32, a: u32, b: u32, c: u32 }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> at: array<vec4f>;
@group(0) @binding(2) var<storage, read> like: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> strewn: array<atomic<u32>>;
@compute @workgroup_size(64) fn strewing(@builtin(global_invocation_id) id: vec3u) {
  let i = 2u * (id.x + id.y * 65536u); if (i + 3u >= told.count || like[i + 2u].z < like[i].z) { return; } let a = at[i].xyz; let b = at[i + 2u].xyz; let breadth = 2.0 * like[i].y * distance(a, b) / 4.0; if (breadth <= 0.0) { return; }
  for (var k = 0; k < 4; k++) { let q = ${SIZE / 2}.0 * ((mix(a, b, (f32(k) + 0.5) / 4.0) - told.at.xyz) / told.at.w + 1.0) - 0.5; let c = floor(q); let f = q - c; for (var j = 0u; j < 8u; j++) { let o = vec3f(vec3u(j & 1u, (j >> 1u) & 1u, j >> 2u)); let u = c + o; if (any(u < vec3f(0.0)) || any(u > vec3f(${SIZE - 1}.0))) { continue; } let w = mix(1.0 - f, f, o); let v = vec3u(u); atomicAdd(&strewn[v.x + ${SIZE}u * (v.y + ${SIZE}u * v.z)], u32(${AREA} * breadth * w.x * w.y * w.z)); } }
}`;
// (each sample the true distance to a part's shapes with its likeness over them; in open air, where the volumes say nothing is near, theirs will do)
const EXACTLY = `#ifdef AYAEXACT
var exactShapes: texture_2d<f32>;
var exactTable: texture_2d<u32>;
var exactValues: texture_2d<f32>;
uniform exactAt: vec4f;
uniform exactLayer: vec4f;
${programCode({ ops: new Set(['opSubtract', 'opUnion']) }).replaceAll('sdfProgram', 'exactShapes')}
${LAYER.replace(/@group\(1\)[^;]+;\n/g, '').replaceAll('layerTable', 'exactTable').replaceAll('layerValues', 'exactValues').replaceAll('layerShape', 'uniforms.exactLayer')}
fn exactly(p: vec3f) -> f32 { return sdfDistance(p) + layerAt(p); }
fn exactWay(p: vec3f, h: f32) -> vec3f { let a = vec3f(1.0, -1.0, -1.0); let b = vec3f(-1.0, -1.0, 1.0); let c = vec3f(-1.0, 1.0, -1.0); let d = vec3f(1.0); return normalize(a * exactly(p + h * a) + b * exactly(p + h * b) + c * exactly(p + h * c) + d * exactly(p + h * d) + vec3f(1e-12)); }
fn fieldWith(p: vec3f) -> vec3f { let told = fieldTold(p); if (told.x < 0.005 + 1.5 * told.y && uniforms.exactAt.w > 0.0 && distance(p, uniforms.exactAt.xyz) < uniforms.exactAt.w) { return vec3f(exactly(p), 0.0004, told.z); } return told; }
#else
fn fieldWith(p: vec3f) -> vec3f { return fieldTold(p); }
#endif`;
askExactly(EXACTLY);
const dataOf = (data, integer) => { const C = B().Constants, height = Math.max(1, Math.ceil(data.length / 4 / ROW)), full = new data.constructor(4 * ROW * height); full.set(data); return new (B().RawTexture)(full, ROW, height, integer ? C.TEXTUREFORMAT_RGBA_INTEGER : C.TEXTUREFORMAT_RGBA, viewport.scene, false, false, C.TEXTURE_NEAREST_SAMPLINGMODE, integer ? C.TEXTURETYPE_UNSIGNED_INTEGER : C.TEXTURETYPE_FLOAT); };
/** a part's own shapes and likeness for a shader to ask, `region` where they hold: { bind(effect), free() } */
export function exactOf(scene, layer, [x, y, z, r]) {
  const { width, height, data } = image(compile(reaching(scene, [x, y, z, 1.2 * r + 0.01]))), C = B().Constants, t = layer?.cells.length ? tabled(layer) : null, shapes = new (B().RawTexture)(data, width, height, C.TEXTUREFORMAT_RGBA, viewport.scene, false, false, C.TEXTURE_NEAREST_SAMPLINGMODE, C.TEXTURETYPE_FLOAT), own = [shapes, dataOf(t?.table ?? new Uint32Array(4), true), dataOf(t?.values ?? new Float32Array(4), false)], shape = t ? [layer.coarse, layer.levels, layer.half, t.table.length / 4] : [1, 0, 0, 0];
  return { bind(effect) { own.forEach((v, i) => effect.setTexture(EXACT[i], v)); effect.setFloat4('exactAt', x, y, z, 1.15 * r); effect.setFloat4('exactLayer', ...shape); }, free: () => own.forEach((v) => v.dispose()) };
}
/** the volumes of one body, on a WebGPU view: `fill([{ scene, region, hair }])` writes each anew, finest first, with the hair that stands in it (lashes.js); null elsewhere, where a skin keeps to what its vertices know */
export async function fieldLight() {
  const engine = viewport.scene?.getEngine(), device = engine?.isWebGPU ? await cardOf() : null; if (!device) return null; const C = B().Constants, places = FIELDS.map(() => [0, 0, 0, 0]);
  const textures = FIELDS.map((n) => Object.assign(new (B().RawTexture3D)(null, SIZE, SIZE, SIZE, C.TEXTUREFORMAT_RGBA, viewport.scene, false, false, C.TEXTURE_BILINEAR_SAMPLINGMODE, C.TEXTURETYPE_HALF_FLOAT, C.TEXTURE_CREATIONFLAG_STORAGE), { name: n, wrapU: 0, wrapV: 0, wrapR: 0 }));
  const raw = (t) => t.getInternalTexture()._hardwareTexture.underlyingResource; let gone = false, turn = 0, strewn = null; const ever = []; const bare = device.createBuffer({ size: 16, usage: 0x80 });
  const told = (region, ...more) => { const a = new ArrayBuffer(32); new Float32Array(a, 0, 4).set(region); new Uint32Array(a, 16, 4).set(more); return uniform(device, a); }, buffer = (bytes) => device.createBuffer({ size: bytes, usage: 0x80 | 0x08 }); let sums = null, seats = null, coarse = null;
  // (a pass over a volume, `n` groups of four a side, its own buffers and views then a field's)
  const across = (e, pipeline, own, n, entries = null) => { const pass = e.beginComputePass(); pass.setPipeline(pipeline); pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: own.map((b, binding) => ({ binding, resource: b instanceof GPUBuffer ? { buffer: b } : b })) })); if (entries) pass.setBindGroup(1, device.createBindGroup({ layout: pipeline.getBindGroupLayout(1), entries })); pass.dispatchWorkgroups(...n); pass.end(); };
  // all one volume needs, waited for before any is written
  async function ready({ scene, region: [x, y, z, r], hair, skins }, i) {
    const { program, field, entries, free } = await onField(scene, null, [x, y, z, 1.45 * r], (ever[i] ??= new Set())), made = (name, code) => quickly(device, name, program, code) ?? once(device, `${name} ${field}`, () => pipe(device, code(field), name)), [filling, sounding, seating, spreading, strewing] = await Promise.all([made('filling', FILL), made('sounding', COARSE), skins?.length && made('seating', SEAT), once(device, 'spreading', () => pipe(device, SPREAD, 'spreading')), hair && once(device, 'strewing', () => pipe(device, STREW, 'strewing'))]);
    return { free, write(e, spent) {
      const region = [x, y, z, r], keep = (b) => { spent.push(b); return b; }, haired = !!hair && !hair.gone, own = (skins ?? []).filter((p) => !p.gone), all = SIZE / 4;
      if (haired) { strewn ??= buffer(4 * SIZE ** 3); e.clearBuffer(strewn); run(device, e, strewing, [[0, keep(told(region, hair.count))], [1, hair.strand[0].raw], [2, hair.strand[2].raw], [3, strewn]], hair.count / 2); }
      // (where a skin stands against its shapes: told by its places, then spread some fifteen cells on)
      if (own.length) { sums ??= buffer(8 * SIZE ** 3); seats ??= [buffer(8 * SIZE ** 3), buffer(8 * SIZE ** 3)]; e.clearBuffer(sums); for (const part of own) run(device, e, seating, [[0, keep(told(region, part.count))], [1, part.at[0].raw], [2, sums], [3, part.at[1].raw]], part.count, entries); [1, 2, 4, 8, 2, 1].forEach((reach, k) => across(e, spreading, [keep(uniform(device, Uint32Array.from([reach, +!k, 0, 0]))), sums, seats[k % 2], seats[1 - (k % 2)]], [all, all, all])); }
      coarse ??= buffer(4 * EDGE ** 3); const lattice = Math.ceil(EDGE / 4); across(e, sounding, [keep(told(region)), coarse], [lattice, lattice, lattice], entries); across(e, filling, [keep(told(region, 0, +haired, +!!own.length)), raw(textures[i]).createView({ dimension: '3d' }), haired ? strewn : bare, own.length ? seats[0] : bare, coarse], [all, all, all], entries);
    } };
  }
  return {
    textures, places,
    /** the volumes written anew, all in one step, so no frame has one of a new pose beside one of an old */
    async fill(all) { const mine = ++turn, light = await this.readied(all); if (gone || mine !== turn) { light.free(); return; } const e = device.createCommandEncoder(), spent = light.write(e); device.queue.submit([e.finish()]); spent(); },
    /** the volumes made ready: write(encoder) has them go with what else it is told, and answers what to let go of */
    async readied(all) {
      const given = [...all.entries()].filter(([, a]) => a), made = await Promise.all(given.map(([i, a]) => ready(a, i))); const free = () => made.forEach((m) => m.free());
      return { free, write(e) { turn++; const spent = []; if (!gone) { made.forEach((m) => m.write(e, spent)); given.forEach(([i, a]) => (places[i] = a.region)); } return () => { spent.forEach((b) => b.destroy()); free(); }; } };
    },
    bind(effect) { textures.forEach((t, i) => { effect.setTexture(FIELDS[i], t); effect.setFloat4(PLACES[i], ...places[i]); }); },
    free() { gone = true; [strewn, sums, coarse, ...(seats ?? [])].forEach((b) => b?.destroy()); bare.destroy(); textures.forEach((t) => t.dispose()); },
  };
}
