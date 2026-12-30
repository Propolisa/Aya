// A model's skin as a graphics card asks it (aya/likeness.js skinGrid): how far a place lies from it, past where it ends or not, and
// what a mesh laid on it takes from it, the way it is shaded and how far off it lies.
/** WGSL: skinAt(p, facing) over `corners`, `ways` and `index` as `told` has their grid */
export const SKIN = /* wgsl */`struct Near { d: f32, past: f32, hit: vec3f, ok: bool, tri: u32 }
fn closest(p: vec3f, a: vec3f, b: vec3f, c: vec3f) -> vec4f { // (and which corner, side or its middle that is on)
  let ab = b - a; let ac = c - a; let ap = p - a; let d1 = dot(ab, ap); let d2 = dot(ac, ap); if (d1 <= 0.0 && d2 <= 0.0) { return vec4f(a, 0.0); }
  let bp = p - b; let d3 = dot(ab, bp); let d4 = dot(ac, bp); if (d3 >= 0.0 && d4 <= d3) { return vec4f(b, 1.0); }
  let vc = d1 * d4 - d3 * d2; if (vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0) { return vec4f(a + ab * (d1 / (d1 - d3)), 3.0); }
  let cp = p - c; let d5 = dot(ab, cp); let d6 = dot(ac, cp); if (d6 >= 0.0 && d5 <= d6) { return vec4f(c, 2.0); }
  let vb = d5 * d2 - d1 * d6; if (vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0) { return vec4f(a + ac * (d2 / (d2 - d6)), 5.0); }
  let va = d3 * d6 - d5 * d4; if (va <= 0.0 && d4 - d3 >= 0.0 && d5 - d6 >= 0.0) { return vec4f(b + (c - b) * ((d4 - d3) / ((d4 - d3) + (d5 - d6))), 4.0); }
  let q = 1.0 / (va + vb + vc); return vec4f(a + ab * (vb * q) + ac * (vc * q), 6.0);
}
fn skinAt(p: vec3f, facing: vec3f) -> Near { // (only of those that face as told, where that is given)
  let g = told.gridCell; let c = vec3i(floor((p - told.gridAt) / g)); let D = vec3i(told.gridDims); var far = told.reach; var best = far * far; var hit = vec3f(0.0); var way = vec4f(0.0); var part = -1.0; var tri = 0u; let any_way = dot(facing, facing) == 0.0; let rings = i32(ceil(far / g));
  for (var r = 0; r <= rings; r++) {
    if (f32(r - 1) * g >= far) { break; }
    for (var i = max(0, c.x - r); i <= min(D.x - 1, c.x + r); i++) { for (var j = max(0, c.y - r); j <= min(D.y - 1, c.y + r); j++) {
      let shell = abs(i - c.x) == r || abs(j - c.y) == r; var k = c.z - r; loop {
        if (k > c.z + r) { break; }
        if (k >= 0 && k < D.z) { let cell = u32((i * D.y + j) * D.z + k); for (var l = index[cell]; l < index[cell + 1u]; l++) { let t = index[told.lists + l]; if (!any_way && dot(ways[7u * t + 6u].xyz, facing) < 0.2) { continue; } let q = closest(p, corners[3u * t].xyz, corners[3u * t + 1u].xyz, corners[3u * t + 2u].xyz); let v = p - q.xyz; let d = dot(v, v); if (d < best) { best = d; far = sqrt(d); hit = q.xyz; part = q.w; tri = t; way = ways[7u * t + u32(q.w)]; } } }
        k += select(max(1, 2 * r), 1, shell);
      }
    } }
  }
  if (part < 0.0) { return Near(0.0, 0.0, hit, false, 0u); }
  let side = dot(p - hit, way.xyz); if (part == 6.0 || way.w == 0.0) { return Near(select(far, -far, side < 0.0), 0.0, hit, true, tri); } return Near(side, sqrt(max(0.0, best - side * side)), hit, true, tri);
}`;
/** WGSL: how near where its skin ends a place is, over its last triangles: 0 a triangle in, 1 at the end and past it */
export const ENDING = /* wgsl */`fn weighed(q: Near) -> vec2f { let a = corners[3u * q.tri].xyz; let u = corners[3u * q.tri + 1u].xyz - a; let w = corners[3u * q.tri + 2u].xyz - a; let r = q.hit - a; let uu = dot(u, u); let uw = dot(u, w); let ww = dot(w, w); let over = max(uu * ww - uw * uw, 1e-24); let g = clamp((ww * dot(r, u) - uw * dot(r, w)) / over, 0.0, 1.0); return vec2f(g, clamp((uu * dot(r, w) - uw * dot(r, u)) / over, 0.0, 1.0 - g)); }
fn ending(q: Near) -> f32 { if (q.past > 0.0) { return 1.0; } let at = weighed(q); return ways[7u * q.tri].w * (1.0 - at.x - at.y) + ways[7u * q.tri + 1u].w * at.x + ways[7u * q.tri + 2u].w * at.y; }`;
const STORE = 0x80 | 0x04 | 0x08;
const CODE = /* wgsl */`
struct Told { gridAt: vec3f, gridCell: f32, gridDims: vec3u, lists: u32, count: u32, reach: f32, over: f32, ebb: vec4f }
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> corners: array<vec4f>;
@group(0) @binding(2) var<storage, read> ways: array<vec4f>;
@group(0) @binding(3) var<storage, read> index: array<u32>;
@group(0) @binding(4) var<storage, read> shades: array<vec4f>;
@group(0) @binding(5) var<storage, read> places: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> normals: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> colours: array<vec4f>;
${SKIN}
${ENDING}
// (the skin a place of the mesh lies on: the nearest, and of two as near the one that faces as it does)
fn lainOn(i: u32) -> Near { let any = skinAt(places[i].xyz, vec3f(0.0)); let q = skinAt(places[i].xyz, normals[i].xyz); if (q.ok && abs(q.d) + q.past < abs(any.d) + any.past + 1e-4) { return q; } return any; }
// (a skin's own shading, by its corners' normals, as far as the mesh lies on it, faces as it does and has not let go of it: a loose edge under clothes faces anywhere, so its last triangles hand over to the mesh's)
@compute @workgroup_size(64) fn shaded(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= told.count) { return; } let q = lainOn(i); if (!q.ok) { return; }
  let at = weighed(q); let g = at.x; let h = at.y;
  let n = shades[3u * q.tri].xyz * (1.0 - g - h) + shades[3u * q.tri + 1u].xyz * g + shades[3u * q.tri + 2u].xyz * h;
  let on = (1.0 - ending(q)) * (1.0 - smoothstep(1e-4, 1e-3, max(abs(q.d), q.past))) * (1.0 - smoothstep(0.0, 1.0, (told.ebb.w - dot(told.ebb.xyz, places[i].xyz)) / told.over)) * smoothstep(0.45, 0.8, dot(normalize(n + vec3f(1e-9)), normals[i].xyz)); normals[i] = vec4f(normalize(mix(normals[i].xyz, normalize(n), on) + 1e-6 * n), normals[i].w);
}
// (green up to a tenth of a millimetre, then red, orange and yellow at a millimetre; grey where the skin ends)
const AT = array<f32, 6>(0.0, 1e-4, 1.01e-4, 3e-4, 6e-4, 1e-3); const HUE = array<vec3f, 6>(vec3f(0.07, 0.47, 0.24), vec3f(0.24, 0.67, 0.31), vec3f(0.55, 0.08, 0.08), vec3f(0.88, 0.24, 0.08), vec3f(0.98, 0.59, 0.08), vec3f(1.0, 0.94, 0.24));
@compute @workgroup_size(64) fn gapped(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= told.count) { return; } let q = lainOn(i); var c = vec3f(0.4, 0.4, 0.42); if (q.ok && q.past < 1e-3) { var at = AT; var hue = HUE; let d = abs(q.d); c = hue[5]; for (var k = 1u; k < 6u; k++) { if (d <= at[k]) { c = mix(hue[k - 1u], hue[k], (d - at[k - 1u]) / (at[k] - at[k - 1u])); break; } } }
  colours[i] = vec4f(pow(c, vec3f(2.2)), 1.0);
}`;
const built = new WeakMap(), pipesOf = (device) => { if (!built.has(device)) { const module = device.createShaderModule({ code: CODE }); built.set(device, Promise.all(['shaded', 'gapped'].map((entryPoint) => device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } })))); } return built.get(device); };
/** a skin's grid put on the card, for as long as it is asked, and where a likeness of it lets go (aya/likeness.js) */
export function skinOn(device, { corners, ways, shades, grid }, ebb = null) {
  const put = (a) => { const b = device.createBuffer({ size: Math.max(16, a.byteLength), usage: STORE }); device.queue.writeBuffer(b, 0, a); return b; }, index = new Uint32Array(grid.starts.length + grid.lists.length); index.set(grid.starts); index.set(grid.lists, grid.starts.length); const held = [corners, ways, index, shades].map(put);
  const skin = { grid, ebb: ebb ?? [0, 0, 0, 0, 1], held, lists: grid.starts.length, gone: false, free: () => { skin.gone = true; held.forEach((b) => b.destroy()); } }; return skin;
}
async function over(device, which, uses, { grid, ebb, held, lists }, count, reach, buffers, gone = () => false) {
  const pipe = (await pipesOf(device))[which]; if (gone()) return; const told = new ArrayBuffer(64), F = new Float32Array(told), U = new Uint32Array(told); F.set([...grid.lo, grid.size]); U.set([...grid.dims, lists, count], 4); F[9] = reach; F[10] = ebb[4]; F.set(ebb.slice(0, 4), 12); const uniform = device.createBuffer({ size: 64, usage: 0x40 | 0x08 }); device.queue.writeBuffer(uniform, 0, told); const all = [uniform, ...held, ...buffers], e = device.createCommandEncoder(), p = e.beginComputePass(), groups = Math.ceil(count / 64); p.setPipeline(pipe); p.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: uses.map((binding) => ({ binding, resource: { buffer: all[binding] } })) })); p.dispatchWorkgroups(Math.min(1024, groups), Math.ceil(groups / 1024)); p.end(); device.queue.submit([e.finish()]); uniform.destroy();
}
/** a mesh's normals turned to a skin's own shading, and its colours to how far it lies off it */
export const shadedAs = (device, skin, count, places, normals) => over(device, 0, [0, 1, 2, 3, 4, 5, 6], skin, count, 0.003, [places, normals]);
export const gappedTo = (device, skin, count, places, normals, colours, gone) => over(device, 1, [0, 1, 2, 3, 5, 6, 7], skin, count, 0.02, [places, normals, colours], gone);
