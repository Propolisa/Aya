// Light handed on over a surface, from each point to those beside it through what lies under it and from wall to wall, worked out on the card each frame from the
// tables of handed-lists.js: what falls on each point of each lamp, the same for whole cells of points, what each point is handed, and that for each vertex drawn.
// Lamps are asked as an input, each its way and how broad it is, and what of it reaches each point besides (a shadow map, clouds, waves), so any scene can use it.
// WebGPU only, by Babylon's compute; nothing of Aya's in it.
import { WAYS } from './handed-lists.js';

const B = () => globalThis.BABYLON, GOLDEN = '1.6180339887', BOUNCES = 1.3, GROUP = 64;
/** the most lamps one surface is told of */
export const LAMPS = 2;
const TOLD = `struct Told { lamps: array<vec4f, ${LAMPS}>, turn0: vec4f, turn1: vec4f, turn2: vec4f, counts: vec4u, more: vec4u };\n@group(0) @binding(0) var<uniform> told: Told;\n`;
const main = (body) => `@compute @workgroup_size(${GROUP}) fn main(@builtin(global_invocation_id) id: vec3u) { ${body} }`;
const buffers = (l) => l.map((b, i) => { const [name, type, write] = b.split(' '); return `@group(0) @binding(${i + 1}) var<storage, ${write ? 'read_write' : 'read'}> ${name}: array<${type}>;`; }).join('\n');
// (counts: points, cells, lamps, vertices; more: the stride and offset of a drawn normal, whether each point is told its share of the lamps)
const cellsOf = (by) => `let n = told.counts.x; let m = told.counts.y; if (id.x >= told.counts.z * m) { return; } let c = id.x % m; let first = (id.x / m) * (n + m); var s = vec3f(0.0); let a = members[c]; let b = members[c + 1u]; for (var k = a; k < b; k++) { let v = members[m + 1u + k]; s += lights[first + v].rgb * ${by}; } lights[first + n + c] = vec4f(s / f32(max(1u, b - a)), 0.0);`;
const PASSES = {
  // a point's way as it is now, brought back to where the surface rests
  take: [['on u32', 'normals f32', 'ways vec4f write'], main('if (id.x >= told.counts.x) { return; } let v = on[id.x]; if (v == 0xffffffffu) { return; } let k = v * told.more.x + told.more.y; let n = vec3f(normals[k], normals[k + 1u], normals[k + 2u]); ways[id.x] = vec4f(normalize(vec3f(dot(told.turn0.xyz, n), dot(told.turn1.xyz, n), dot(told.turn2.xyz, n))), 0.0);')],
  // and its place, where that is told: as far from where it rests as the vertex it goes by
  stand: [['on u32', 'places vec4f', 'stood vec4f', 'home vec4f', 'rest vec4f write'], main('if (id.x >= told.counts.x) { return; } let v = on[id.x]; if (v == 0xffffffffu) { return; } rest[id.x] = vec4f(home[id.x].xyz + places[v].xyz - stood[v].xyz, 0.0);')],
  // what falls on it: open to a lamp by the four ways nearest to that, found without a search (Keinert et al. 2015)
  light: [['ways vec4f', 'open u32', 'share f32', 'falls f32 write', 'rest vec4f'], `
fn panel(n: f32, s: f32) -> f32 { return select(max(0.0, n), (n + s) * (n + s) / (4.0 * max(s, 0.001)), abs(n) < s) * (0.5 + 0.5 * sqrt(1.0 - s * s)); }
fn wayOf(i: f32) -> vec3f { let turn = 6.283185307 * fract(i * (${GOLDEN} - 1.0)); let z = 1.0 - (2.0 * i + 1.0) / ${WAYS}.0; let r = sqrt(max(0.0, 1.0 - z * z)); return vec3f(cos(turn) * r, sin(turn) * r, z); }
fn openTo(p: u32, l: vec3f) -> f32 {
  let k = max(2.0, floor(log(${WAYS}.0 * 3.14159265 * 2.2360679775 * max(1e-6, 1.0 - l.z * l.z)) / log(${GOLDEN} * ${GOLDEN}))); let f = pow(${GOLDEN}, k) / 2.2360679775; let a = round(f); let b = round(f * ${GOLDEN});
  let by = 6.283185307 * (fract((vec2f(a, b) + 1.0) * (${GOLDEN} - 1.0)) - (${GOLDEN} - 1.0)); let down = -2.0 * vec2f(a, b) / ${WAYS}.0; let det = by.x * down.y - by.y * down.x; let q = vec2f(atan2(l.y, l.x), l.z - (1.0 - 1.0 / ${WAYS}.0)); let c = floor(vec2f(q.x * down.y - q.y * by.y, by.x * q.y - down.x * q.x) / det);
  var sum = 0.0; var all = 0.0; for (var s = 0u; s < 4u; s++) { let i = clamp(a * (c.x + f32(s & 1u)) + b * (c.y + f32(s >> 1u)), 0.0, ${WAYS - 1}.0); let w = exp(120.0 * (dot(wayOf(i), l) - 1.0)); let u = u32(i); sum += w * f32((open[${WAYS / 32}u * p + (u >> 5u)] >> (u & 31u)) & 1u); all += w; } return sum / max(all, 1e-9);
}
` + main('let n = told.counts.x; if (id.x >= told.counts.z * n) { return; } let i = id.x % n; let lamp = id.x / n; let l = told.lamps[lamp]; var e = panel(dot(ways[i].xyz, l.xyz), l.w); if (e > 0.0) { if (!ALONE) { e *= openTo(i, l.xyz); } let back = mat3x3f(told.turn0.xyz, told.turn1.xyz, told.turn2.xyz); e *= shade(rest[i].xyz, back * ways[i].xyz, back * l.xyz, 0.6 * l.w); if (told.more.z == 1u) { e *= share[id.x]; } } falls[lamp * (n + told.counts.y) + i] = e;')],
  gather: [['members u32', 'falls f32 write'], main('let n = told.counts.x; let m = told.counts.y; if (id.x >= told.counts.z * m) { return; } let c = id.x % m; let first = (id.x / m) * (n + m); var s = 0.0; let a = members[c]; let b = members[c + 1u]; for (var k = a; k < b; k++) { s += falls[first + members[m + 1u + k]]; } falls[first + n + c] = s / f32(max(1u, b - a));')],
  hand: [['start vec2u', 'entries u32', 'bounces u32', 'palette vec4f', 'stuff vec4f', 'falls f32', 'handed vec4f write'], main(`let n = told.counts.x; if (id.x >= told.counts.z * n) { return; } let i = id.x % n; let first = (id.x / n) * (n + told.counts.y); let lit = stuff[4u * i]; var s = vec3f(0.0); var q = 0.0;
  for (var k = start[i].x; k < start[i + 1u].x; k++) { let e = entries[k]; let much = f32((e >> 14u) & 1023u) / 1023.0; s += much * much * falls[first + (e & 16383u)] * palette[e >> 24u].rgb; }
  for (var k = start[i].y; k < start[i + 1u].y; k++) { let e = bounces[k]; q += f32(e >> 14u) / 262143.0 * falls[first + (e & 16383u)]; } handed[id.x] = vec4f((s * lit.w + ${BOUNCES} * q * stuff[4u * i + 1u].rgb) * lit.rgb, falls[first + i]);`)],
  // where light bounces more than once: what falls on each point in its three colours, what a cell gives back of it, and that fallen on others, over again; then handed on as above
  seed: [['falls f32', 'lights vec4f write'], main('let n = told.counts.x; if (id.x >= told.counts.z * n) { return; } let at = (id.x / n) * (n + told.counts.y) + id.x % n; lights[at] = vec4f(falls[at]);')],
  back: [['members u32', 'stuff vec4f', 'lights vec4f write'], main(cellsOf('stuff[4u * v + 1u].rgb'))], whole: [['members u32', 'lights vec4f write'], main(cellsOf('vec3f(1.0)'))],
  again: [['start vec2u', 'bounces u32', 'falls f32', 'lights vec4f write'], main('let n = told.counts.x; if (id.x >= told.counts.z * n) { return; } let i = id.x % n; let first = (id.x / n) * (n + told.counts.y); var q = vec3f(0.0); for (var k = start[i].y; k < start[i + 1u].y; k++) { let e = bounces[k]; q += f32(e >> 14u) / 262143.0 * lights[first + (e & 16383u)].rgb; } lights[first + i] = vec4f(q + falls[first + i], falls[first + i]);')],
  hands: [['start vec2u', 'entries u32', 'palette vec4f', 'stuff vec4f', 'lights vec4f', 'handed vec4f write'], main(`let n = told.counts.x; if (id.x >= told.counts.z * n) { return; } let i = id.x % n; let first = (id.x / n) * (n + told.counts.y); let lit = stuff[4u * i]; var s = vec3f(0.0); let own = lights[first + i];
  for (var k = start[i].x; k < start[i + 1u].x; k++) { let e = entries[k]; let much = f32((e >> 14u) & 1023u) / 1023.0; s += much * much * lights[first + (e & 16383u)].rgb * palette[e >> 24u].rgb; } handed[id.x] = vec4f((s * lit.w + stuff[4u * i + 2u].rgb * (own.rgb - own.w)) * lit.rgb, own.w);`)],
  // for each vertex drawn, among the three points about it: what it is handed of each lamp, after what is left of light to its own pixels and how much of all this it takes
  show: [['about vec4u', 'much vec4f', 'stuff vec4f', 'handed vec4f', 'shown vec4f write'], main(`if (id.x >= told.counts.w) { return; } let a = about[id.x]; let w = much[id.x]; let n = told.counts.x; let first = ${LAMPS + 2}u * id.x; var near = vec3f(0.0); for (var k = 0u; k < 3u; k++) { near += w[k] * stuff[4u * a[k]].rgb * stuff[4u * a[k] + 2u].rgb; } shown[first] = vec4f(near, w.w); for (var lamp = 0u; lamp < told.counts.z; lamp++) { var s = vec4f(0.0); for (var k = 0u; k < 3u; k++) { s += w[k] * handed[lamp * n + a[k]]; } shown[first + 1u + lamp] = s; } var room = vec3f(0.0); for (var k = 0u; k < 3u; k++) { room += w[k] * stuff[4u * a[k] + 3u].rgb; } shown[first + ${LAMPS + 1}u] = vec4f(room, 0.0);`)],
};
/** a surface's tables (handed-lists.js) on the card. on(vertices): what is drawn of it, { about, much } its points about each vertex (tiedTo) and, where they move, { from, normals, stride, offset } the vertex each
 * point goes by and the buffer its normal lies in, answers { shown, free }, `shown` for the shader (SHOWN). step(lamps, turn, share, gate): this frame's light, `lamps` [{ way, broad }] with ways in the surface's
 * own space at rest, `turn` three rows that bring a drawn normal there, `share` true once the buffer `share` (a number a point, lamp by lamp) is written. `rest` where each point rests. `shade` where the
 * surface's pixels have a shade of their own to ask, so points and pixels never differ: { text, floats, textures, alone }, WGSL with fn shade(place, normal, way, broad), told anew by step's `gate`, a uniform at
 * binding 9 of so many floats, `textures` { name: texture } from binding 10 on, each after its sampler, `alone` in place of what the tables know. `bounces` how often light goes on from
 * wall to wall: 1 is one, a little stronger for all that would follow, more are that many in their own colours */
export function handedLight(engine, tables, { shade = null, bounces = 1 } = {}) {
  const C = B().Constants, { points: n, cells: m } = tables, store = (data, bytes = data.byteLength) => { const b = new (B().StorageBuffer)(engine, Math.max(16, bytes), C.BUFFER_CREATIONFLAG_READWRITE); if (data?.byteLength) b.update(data); return b; }, all = [], keep = (b) => { all.push(b); return b; };
  const resting = () => Float32Array.from({ length: 4 * n }, (_, i) => (i % 4 < 3 ? tables.rest[3 * (i >> 2) + (i % 4)] : 0));
  const stuff = new Float32Array(16 * n); for (let i = 0; i < n; i++) { stuff.set(tables.lit.subarray(4 * i, 4 * i + 3), 16 * i); stuff[16 * i + 3] = tables.most[i]; stuff.set(tables.albedo.subarray(4 * i, 4 * i + 4), 16 * i + 4); stuff.set(tables.close.subarray(4 * i, 4 * i + 4), 16 * i + 8); stuff.set(tables.room.subarray(4 * i, 4 * i + 4), 16 * i + 12); } const ways = new Float32Array(4 * n); for (let i = 0; i < n; i++) ways.set(tables.normals.subarray(3 * i, 3 * i + 3), 4 * i);
  const held = Object.fromEntries(Object.entries({ open: tables.open, start: tables.start, entries: tables.entries, bounces: tables.bounces, palette: tables.palette, members: tables.members, stuff, ways, rest: resting(), home: resting(), share: new Float32Array(LAMPS * n).fill(1) }).map(([k, v]) => [k, keep(store(v))])); held.falls = keep(store(null, 4 * LAMPS * (n + m))); held.handed = keep(store(null, 16 * LAMPS * n)); if (bounces > 1) held.lights = keep(store(null, 16 * LAMPS * (n + m)));
  const told = () => { const u = keep(new (B().UniformBuffer)(engine)); for (let k = 0; k < LAMPS; k++) u.addUniform(`lamp${k}`, 4); for (const k of ['turn0', 'turn1', 'turn2', 'counts', 'more']) u.addUniform(k, 4); return u; }, pass = (name, u, own = {}) => { const [names, text] = PASSES[name], s = new (B().ComputeShader)(`handed ${name}`, engine, { computeSource: `${TOLD}${buffers(names)}\n${name === 'light' ? `const ALONE = ${!!shade?.alone};\n${shade?.text ?? 'fn shade(p: vec3f, n: vec3f, l: vec3f, broad: f32) -> f32 { return 1.0; }'}\n` : ''}${text}` }, { bindingsMapping: Object.fromEntries([['told', { group: 0, binding: 0 }], ...(name === 'light' && shade ? [['gate', { group: 0, binding: 9 }], ...Object.keys(shade.textures ?? {}).map((k, i) => [k, { group: 0, binding: 11 + 2 * i }])] : []), ...names.map((b, i) => [b.split(' ')[0], { group: 0, binding: i + 1 }])]) }); s.setUniformBuffer('told', u); for (const b of names) { const k = b.split(' ')[0]; s.setStorageBuffer(k, own[k] ?? held[k]); } return s; };
  const own = told(), way = shade && keep(new (B().UniformBuffer)(engine)); if (way) { way.addUniform('gate', 4, shade.floats / 4); }
  const steps = (bounces > 1 ? ['light', 'seed', 'back', 'again', 'whole', 'hands'] : ['light', 'gather', 'hand']).map((k) => pass(k, own)), drawn = new Set(); if (way) { steps[0].setUniformBuffer('gate', way); for (const [k, t] of Object.entries(shade.textures ?? {})) steps[0].setTexture(k, t); } const groups = (k) => Math.ceil(k / GROUP);
  const tell = (u, lamps, turn, share, vertices = 0, [stride, offset] = [0, 0]) => { for (let k = 0; k < LAMPS; k++) u.updateFloat4(`lamp${k}`, ...(lamps[k]?.way ?? [0, 0, 1]), Math.min(0.95, (lamps[k]?.broad ?? 0) / 0.6)); turn.forEach((r, k) => u.updateFloat4(`turn${k}`, ...r, 0)); u.updateUInt4('counts', n, m, Math.min(LAMPS, lamps.length), vertices); u.updateUInt4('more', stride, offset, +share, 0); u.update(); };
  return {
    points: n, share: held.share,
    /** where its points are now, of a surface that moves: `positions` of what is drawn and the vertex each goes by */
    moved(positions, from) { const at = new Float32Array(4 * n); for (let i = 0; i < n; i++) at.set(from[i] === 0xffffffff ? tables.rest.subarray(3 * i, 3 * i + 3) : positions.subarray(3 * from[i], 3 * from[i] + 3), 4 * i); held.rest.update(at); }, rest: tables.rest,
    on({ about, much }, moving = null) {
      const count = about.length / 4, u = told(), shown = store(null, 16 * (LAMPS + 2) * count), mine = { about: store(about), much: store(much), shown }, show = pass('show', u, mine), from = moving && store(moving.from), take = moving && pass('take', u, { on: from, normals: moving.normals }), stand = moving?.places && pass('stand', u, { on: from, places: moving.places, stood: moving.stood }), one = { count, u, show, take, stand, layout: moving ? [moving.stride, moving.offset] : undefined }; drawn.add(one);
      return { shown, free() { drawn.delete(one); [...Object.values(mine), from].forEach((b) => b?.dispose()); } };
    },
    /** false until all of it is compiled */
    step(lamps, turn = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], share = false, gate = null) {
      if (way && gate) { way.updateFloatArray('gate', gate); way.update(); } const each = [...drawn]; if (![...steps, ...each.flatMap((d) => [d.show, d.take, d.stand])].every((s) => !s || s.isReady())) return false; tell(own, lamps, turn, share); for (const d of each) tell(d.u, lamps, turn, share, d.count, d.layout); const many = Math.min(LAMPS, lamps.length);
      for (const d of each) { d.take?.dispatch(groups(n)); d.stand?.dispatch(groups(n)); } const [light, two, three, again, whole, hands] = steps, points = groups(many * n), cells = groups(many * m); light.dispatch(points); if (bounces > 1) { two.dispatch(points); for (let k = 0; k < bounces; k++) { three.dispatch(cells); again.dispatch(points); } whole.dispatch(cells); hands.dispatch(points); } else { two.dispatch(cells); three.dispatch(points); } for (const d of each) d.show.dispatch(groups(d.count)); return true;
    },
    free() { all.forEach((b) => b.dispose()); drawn.clear(); },
  };
}
/** how a shader that draws such a surface asks: `declared` for its vertex text, `given` to its fragment, `asked(vertex)` fills them; near(): what its own pixels still do of a lamp, handedOf(l): what it was handed of the lamp that way, and how much of it falls there, taken(): how much of it goes by this */
export const SHOWN = {
  buffer: 'hdShown', lamps: Array.from({ length: LAMPS }, (_, k) => `hdLamp${k}`),
  varyings: ['varying vHdNear: vec4f;', ...Array.from({ length: LAMPS }, (_, k) => `varying vHdLamp${k}: vec4f;`)].join('\n'),
  vertex: `var<storage, read> hdShown: array<vec4f>;`,
  main: `{ let i = ${LAMPS + 2}u * vertexInputs.vertexIndex; vertexOutputs.vHdNear = hdShown[i]; ${Array.from({ length: LAMPS }, (_, k) => `vertexOutputs.vHdLamp${k} = hdShown[i + ${k + 1}u];`).join(' ')} }`,
  // (and, for what is lit by a room alone where no lamp comes, how much of that is handed to it)
  room: { varying: 'varying vHdRoom: vec3f;', main: `vertexOutputs.vHdRoom = hdShown[${LAMPS + 2}u * vertexInputs.vertexIndex + ${LAMPS + 1}u].rgb;` },
  // (a lamp is known by its way, as the renderer goes through them one by one and says no more)
  fragment: `${Array.from({ length: LAMPS }, (_, k) => `uniform hdLamp${k}: vec4f;`).join('\n')}\nfn handedOf(l: vec3f) -> vec4f { var best = -2.0; var got = vec4f(0.0); ${Array.from({ length: LAMPS }, (_, k) => `if (uniforms.hdLamp${k}.w > 0.5 && dot(l, uniforms.hdLamp${k}.xyz) > best) { best = dot(l, uniforms.hdLamp${k}.xyz); got = fragmentInputs.vHdLamp${k}; }`).join(' ')} return got; }`,
};
const bare = new WeakMap(), none = (engine) => { if (!bare.has(engine)) { const b = new (B().StorageBuffer)(engine, 16 * (LAMPS + 2), B().Constants.BUFFER_CREATIONFLAG_READWRITE); b.update(new Float32Array(4 * (LAMPS + 2))); bare.set(engine, b); } return bare.get(engine); };
/** what a drawn mesh with { shown, lamps } as its `handed` tells its shader, lamps' ways in the world as the renderer's own go; a mesh without is drawn as if there were no such light */
export function bindShown(effect, engine, handed) { engine.setStorageBuffer(SHOWN.buffer, handed?.shown ?? none(engine)); SHOWN.lamps.forEach((n, k) => effect.setFloat4(n, ...(handed?.lamps[k] ?? [0, 0, 1]), handed?.lamps[k] ? 1 : 0)); }
