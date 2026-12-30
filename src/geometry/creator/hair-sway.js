// A head's hair swinging as its body moves: its strands (aya/sway.js) as rods on Aya's solver, off the body's own shapes as they
// are posed, and where each of their points has gone told in a texture the hairs are drawn by (hair-shade.js), by the card where it solves.
import { rodAsset } from '../cloth/asset.js';
import { createBody, createCloth, dropBody, dropCloth, prepareCloth, rodPoolOf, solveBody } from '../cloth/solver.js';
import { times } from '../cloth/rods.js';
import { authoredPart, bodyCollider } from '../collider.js';
import { wetCode, wetTold } from '../aya/wetness.js';
import { tieAtWork } from '../aya/hair-devices.js';
import { shedding } from './hair-shed.js';
import { airCode, DRY, showing, soaksOf, steepedIn } from './hair-soaks.js';
import { pipe, uniform } from './passes.js';

const B = () => globalThis.BABYLON;
// (how wide a head is that wind goes round, m; and how much of a wind's speed its gusts are at a head's height, over open ground)
const ROUND = 0.1, GUSTS = 0.25;
// (hair no longer dripping is 60% water, half of it inside the fibres: 1.5 of its own weight, and the store holds .6 of what it can take up)
const SETTINGS = { distance: 5, backstop: null, shape: 0, stretchModulus: 1, bendRigidity: 1, density: 0.25, damping: 0, drag: 0, gravity: 1, absorbs: 2.5, dries: 300, friction: 0.3, thickness: 0, collision: true, inertia: 1, reach: 0.004, quality: 4, round: ROUND, gusts: GUSTS }, STILL = [0, 0, 0];

const TOLD = `struct Told { back: mat4x4f, turn: vec4f, origin: vec4f, first: vec4u, flip: vec4f, salt: vec4f } // (salt: how much the water has, and how much of the way to it a point under it goes; flip: whether left is right, where how wet each point is starts, and the height of the water; first: where places and orientations start in the store, points a strand, all)
@group(0) @binding(0) var<uniform> told: Told;
@group(0) @binding(1) var<storage, read> store: array<f32>;
@group(0) @binding(2) var<storage, read> seats: array<vec4u>; // (a point of a strand in the store, and the segments before and after it)
@group(0) @binding(3) var<storage, read> poses: array<vec4f>; // (a segment's orientation as groomed, undone)
@group(0) @binding(5) var<storage, read_write> been: array<f32>; // (the wettest each point has been, then how wet each is, then its salt)
@group(0) @binding(4) var gone: texture_storage_2d<rgba32float, write>;
fn times(a: vec4f, b: vec4f) -> vec4f { return vec4f(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz)); }
fn turned(rod: u32, k: u32) -> vec4f { let o = told.first.y + 4u * rod; return times(times(told.turn, vec4f(store[o], store[o + 1u], store[o + 2u], store[o + 3u])), poses[k]); }
fn wetness(i: u32, soak: f32, air: f32) -> f32 { been[i] = max(been[i], soak); been[told.first.w + i] = soak; let s = 2u * told.first.w + i; been[s] = mix(been[s], told.salt.x, told.salt.y * (1.0 - air)); return ${wetCode('soak * air', 'been[i] * (1.0 - soak)', 'been[s]')}; }
@compute @workgroup_size(64) fn telling(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; if (i >= told.first.w) { return; } let n = told.first.z; let j = i % n; let s = i / n; let o = told.first.x + 3u * seats[i].x; let at = vec3f(store[o], store[o + 1u], store[o + 2u]) + told.origin.xyz; let p = (told.back * vec4f(at, 1.0)).xyz;
  let k = s * (n - 1u); let a = turned(seats[i].y, k + max(j, 1u) - 1u); let b = turned(seats[i].z, k + min(j, n - 2u)); let q = normalize(a + select(-b, b, dot(a, b) >= 0.0));
  textureStore(gone, vec2u(j, 2u * s), vec4f(p.x * told.flip.x, p.yz, wetness(i, store[u32(told.flip.y) + seats[i].x], ${airCode('at.y', 'told.flip.z')}))); textureStore(gone, vec2u(j, 2u * s + 1u), vec4f(q.x, q.yz * told.flip.x, q.w));
}`;

/** whether a placing (a matrix as columns) turns left into right */
export const mirrored = (m) => m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]) < 0;
const undone = ([x, y, z, w]) => [-x, -y, -z, w];

/** the strands `sways` of a head, off their shapes whose `bones` are named by id: { textures, step(dt, rest, headMoved, moveOf), restart(), drop() }. In a `pool` shared with cloth (solver.js poolOf) its step is
 * two: prepare() before the pool's bodies are solved, tell() after. `into` the textures { rests, gone } its hairs are drawn by, where something has them already. `onto()` a cloth of the same pool it lies on (a body's cloth(name)), or null; `soaks` { middle, half } the cube of the head's own space whose hair, that no strand carries, gets as wet as they do (`wets`, hair-soaks.js); `slips`, the tie of a bun gives way to what pulls on it (`tie`, hair-devices.js tieAtWork) */
export function swaying(sways, { bones }, view, { pool = rodPoolOf(view, true), into = null, onto = null, slips = false, soaks = null } = {}) {
  const { count, points: each } = sways, engine = view.getEngine(), C = B().Constants, all = count * each; const settings = { ...SETTINGS, thickness: sways.off, fibre: sways.fibre, damping: sways.rubs }; let flip = 1, state = null, soaked = false, dropped = false, sheds = null, past = 0, went = null, over = DRY, beenCard = null, flowing = false, device = null, telling = null, steady = null, salted = 0, grip = Array(count).fill(1), gripped = grip.join(), tie = null;
  const texture = (data, height, more = 0) => new (B().RawTexture)(data, each, height, C.TEXTUREFORMAT_RGBA, view, false, false, C.TEXTURE_NEAREST_SAMPLINGMODE, C.TEXTURETYPE_FLOAT, more);
  const slackened = (share, along) => { const t = Math.min(1, Math.max(0, (1.25 * share - along) / 0.25)); return t * t * (3 - 2 * t); };
  // (each segment as it is where so much of it is wound: shut to what goes by as the whole bun shuts it, and at rest bent as wound; out of it, open, and at rest as straight as the water that took its set leaves it)
  const unwound = ({ rests, open, bend }, wound) => {
    const out = { rests: rests.slice(), open: bend.slice() };
    bend.forEach((_, k) => {
      const w = wound(k + Math.floor(k / (each - 1))), kept = w + (1 - w) * (tie?.set ?? 1), turn = rests.slice(4 * k, 4 * k + 4), side = turn[3] < 0 ? -1 : 1;
      const eased = turn.map((v, e) => kept * side * v + (e === 3 ? 1 - kept : 0)), l = Math.hypot(...eased);
      eased.forEach((v, e) => { out.rests[4 * k + e] = v / l; });
      out.open[k] = (open?.[k] ?? 1) * (1 + (sways.shut - 1) * w);
    });
    return out;
  };
  // (how far the hairs of a rope are turned back about it by each of its points, told beside its place at rest: all they were twisted by from where it is out of the bun on)
  function untwisted(wound) {
    const told = new Float32Array(4 * all), gap = sways.rest / (each - 1);
    for (let i = 0, back = 0; i < all; i++) {
      if (i % each === 0) back = 0; else back += sways.twists * gap * (1 - (wound(i - 1) + wound(i)) / 2);
      told.set([...sways.line.subarray(3 * i, 3 * i + 3), 1 + back], 4 * i);
    }
    rests.update(told);
  }
  // (a bun held as far as it is still wound, once that has changed)
  function letOut({ id, asset, cloth }) {
    const now = `${grip.map((v) => v.toFixed(3))} ${tie?.set.toFixed(2)} ${id}`;
    if (id < 0 || gripped === now) return;
    gripped = now; cloth.quiet = 0;
    const wound = (i) => slackened(grip[Math.floor(i / each)], (i % each) / (each - 1));
    pool.points.setTargetStiffness(id, Float32Array.from(asset.inverseMass, (w, i) => (w > 0 ? (sways.rests[i] * wound(i)) / w : 0)));
    if (sways.shut) pool.points.setRods(id, unwound(asset.rods, wound));
    if (sways.twists) untwisted(wound);
  }
  const wets = soaks && soaksOf(view, soaks, SETTINGS);
  const shows = showing(all), beenHere = shows.been, wetness = (i, soak, y) => { const { film, dried, salt } = shows.shown(i, soak, y); return wetTold(film, dried, salt); };
  const still = () => { const out = new Float32Array(8 * all); for (let i = 0; i < all; i++) { const row = 8 * each * Math.floor(i / each) + 4 * (i % each); out.set(sways.line.subarray(3 * i, 3 * i + 3), row); out[row + 3] = wetness(i, beenHere[all + i], Infinity); out[row + 4 * each + 3] = 1; } return out; };
  // (what the card knows of its water, brought here)
  async function recalled() { if (!beenCard) return; const size = 12 * all, b = device.createBuffer({ size, usage: 0x01 | 0x08 }), e = device.createCommandEncoder(); e.copyBufferToBuffer(beenCard, 0, b, 0, size); device.queue.submit([e.finish()]); await b.mapAsync(1); beenHere.set(new Float32Array(b.getMappedRange())); b.destroy(); }
  const rests = into?.rests ?? texture(Float32Array.from({ length: 4 * all }, (_, k) => (k % 4 < 3 ? sways.line[3 * (k >> 2) + (k % 4)] : 1)), count), gone = into?.gone ?? texture(still(), 2 * count, engine.isWebGPU ? C.TEXTURE_CREATIONFLAG_STORAGE : 0);
  const { shapes } = sways, names = [...new Set(Object.values(bones))], part = shapes && authoredPart({ scene: shapes, bones }, (name) => (name == null ? null : 1 + names.indexOf(name)));
  function begin(rest) {
    flip = mirrored(rest) ? -1 : 1; if (slips && sways.at) tie ??= tieAtWork({ ...sways, at: [flip * sways.at[0], ...sways.at.slice(1)], n: [flip * sways.n[0], ...sways.n.slice(1)] }, sways.tension ?? 4, sways.wound); const line = Float64Array.from(sways.line, (v, i) => (i % 3 ? v : flip * v)), asset = rodAsset(line, 0, each, sways.hung, sways.rests);
    const body = createBody(part && bodyCollider([part]), pool); state = { asset, body, cloth: createCloth(asset, null, body), skin: new Float64Array(16 * (1 + names.length)) }; soaked = beenHere.subarray(all, 2 * all).some((w) => w > 0);
  }
  // (each joint's move, then the model's own placing)
  const placed = (rest, M, at, own = 1) => { const { skin } = state; for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let v = 0; for (let k = 0; k < 4; k++) v += rest[4 * k + r] * (M ? M[4 * c + k] : +(c === k)); skin[at + 4 * c + r] = c === 0 ? own * v : v; } };
  function toldHere(world, set, from, turn, origin) {
    const { W } = world, out = still(), { poses } = state.asset.rods;
    shows.about({ over, salt: salted, past });
    for (let i = 0; i < all; i++) {
      const j = i % each, s = Math.floor(i / each), p = [0, 1, 2].map((e) => state.cloth.x[3 * i + e]), row = 8 * each * s + 4 * j, local = [0, 1, 2].map((r) => from[r] * p[0] + from[4 + r] * p[1] + from[8 + r] * p[2] + from[12 + r]);
      const at = (k) => { const q = 4 * set.inRods[s * (each - 1) + k], o = 4 * (s * (each - 1) + k); return times(times(turn, W.rodQ.subarray(q, q + 4)), undone(poses.slice(o, o + 4))); }, a = at(Math.max(j, 1) - 1), b = at(Math.min(j, each - 2)), side = a.reduce((d, v, e) => d + v * b[e], 0) < 0 ? -1 : 1, q = a.map((v, e) => v + side * b[e]), l = Math.hypot(...q);
      out.set([flip * local[0], local[1], local[2], wetness(i, W.wet[set.inStore[i]], p[1])], row); out.set([q[0] / l, (flip * q[1]) / l, (flip * q[2]) / l, q[3] / l], row + 4 * each);
    }
    gone.update(out);
  }
  function toldByCard(world, set, from, turn, origin) {
    const { gpu, layout } = world; device ??= engine._device; if (!telling) { telling = pipe(device, TOLD, 'telling'); telling.then((t) => { telling = t; }); } if (telling.then) return;
    if (steady?.layout !== layout) { const of = new Uint32Array(4 * all), { poses } = state.asset.rods; for (let i = 0; i < all; i++) { const j = i % each, k = Math.floor(i / each) * (each - 1); of.set([set.inStore[i], set.inRods[k + Math.max(j, 1) - 1], set.inRods[k + Math.min(j, each - 2)], 0], 4 * i); } const kept = (data) => { const b = device.createBuffer({ size: data.byteLength, usage: 0x80 | 0x08 }); device.queue.writeBuffer(b, 0, data); return b; }; steady?.held.forEach((b) => b.destroy()); steady = { layout, held: [kept(of), kept(Float32Array.from(poses, (v, i) => (i % 4 === 3 ? v : -v)))] }; }
    const bytes = new ArrayBuffer(144), f = new Float32Array(bytes); f.set(from); f.set(turn, 16); f.set(origin, 20); new Uint32Array(bytes, 96, 4).set([layout.offsets.x, layout.offsets.rodQ, each, all]); f[28] = flip; f[29] = layout.offsets.wet; f[30] = over; f[32] = salted; f[33] = steepedIn(past); const told = uniform(device, bytes), wettest = (beenCard ??= device.createBuffer({ size: 12 * all, usage: 0x80 | 0x08 | 0x04 })), e = device.createCommandEncoder(), pass = e.beginComputePass();
    pass.setPipeline(telling); pass.setBindGroup(0, device.createBindGroup({ layout: telling.getBindGroupLayout(0), entries: [told, gpu.buffers[0], ...steady.held].map((buffer, binding) => ({ binding, resource: { buffer } })).concat({ binding: 5, resource: { buffer: wettest } }, { binding: 4, resource: gone.getInternalTexture()._hardwareTexture.underlyingResource.createView() }) })); pass.dispatchWorkgroups(Math.ceil(all / 64)); pass.end(); device.queue.submit([e.finish()]); told.destroy();
  }
  return {
    rests, gone, wets, count, points: each, line: sways.line,
    /** a bun's tie at work, once it moves, or null */
    get tie() { return tie; },
    /** on by dt seconds: the model placed at `rest`, its head moved by `head` and each bone by moveOf(name) (matrices as columns, null: it stays) */
    step(dt, rest, head, moveOf, about) { this.prepare(dt, rest, head, moveOf, about); this.tell(); },
    /** `about` what it goes through, in the world: its `wind` (m/s), the height of the `water` over it and its `salt` (0 fresh, 1 the sea's), and flow(places) how that goes at each of its points beyond the wind (m/s, x y z a point) */
    prepare(dt, rest, head, moveOf, { wind = STILL, water = null, salt = 0, flow = null } = {}) {
      if (!state) begin(rest);
      const { cloth, asset, body, skin } = state;
      placed(rest, head, 0, flip);
      if (tie) {
        const held = tie.step(dt, skin, { wind, water });
        grip = grip.map((_, s) => held * (1 - tie.loose[s] / sways.rest));
      }
      names.forEach((name, n) => placed(rest, moveOf(name) ?? null, 16 * (n + 1)));
      const now = `${wind} ${water}`; if (flow || flowing || now !== went) cloth.quiet = 0; went = now; over = water ?? DRY; salted = salt; past += dt; wets?.step(dt, skin, { water, salt });
      cloth.over = onto?.() ?? null; prepareCloth(cloth, asset, { dt, skin, water }, { ...settings, wind });
      letOut({ id: cloth.id, asset, cloth });
      if (soaked) { pool.points.setWet(cloth.id, beenHere.slice(all, 2 * all)); soaked = false; }
      if (flow || flowing) pool.points.setFlow(cloth.id, flow && flow(pool.points.readBack ? cloth.x : cloth.anchors)); flowing = !!flow; solveBody(body);
    },
    tell() {
      if (!state || pool.switching || state.cloth.following) return; const { cloth, body, skin } = state;
      const world = body.pool.points, set = world.setOf(cloth.id), from = B().Matrix.Invert(B().Matrix.FromArray(skin, 0)).asArray(); (world.gpu ? toldByCard : toldHere)(world, set, from, undone(cloth.turn), world.originOf(body.owner));
      // (once wet, on after its water has been shown: what it lets go of is gone from the next)
      if (sheds ??= over > DRY || soaked ? shedding(sways.weight, each, settings.absorbs) : null) { if (past > 0) { if (!world.gpu) sheds.here(world, set, past, over, world.originOf(body.owner)); else if (steady) sheds.onCard(device, world, steady.held[0], past, over, world.originOf(body.owner)); } } past = 0;
    },
    /** how many of its pool's steps each of its own covers from now on (1): at 2 it takes half the time, and swings nearly as well */
    stride(steps) { settings.stride = steps; },
    /** how far a tie still holds a bun wound (sway.js bunOf), 1 as it was tied to 0: it comes undone from the ends of its ropes in */
    hold(share) { grip.fill(share); },
    /** the drops its wet tips have let go of since last asked, in the world: [x, y, z, how each goes (m/s) three, how much it is (kg)] */
    drops: () => sheds?.drops() ?? [],
    /** combed through: what drying left in it is gone */
    comb() { wets?.comb(); beenHere.fill(0, 0, all); if (beenCard) device.queue.writeBuffer(beenCard, 0, beenHere, 0, all); },
    restart() { if (state) state.cloth.started = false; },
    /** out of its pool, which steps without it, laid as it hangs and as wet as it was; the next prepare() joins again */
    leave() { recalled().then(() => state || dropped || gone.update(still()), () => {}); if (state) { dropCloth(state.cloth); dropBody(state.body); } steady?.held.forEach((b) => b.destroy()); state = steady = null; sheds?.begin(); },
    drop() { dropped = true; this.leave(); wets?.drop(); sheds?.drop(); beenCard?.destroy(); beenCard = null; if (!into) { rests.dispose(); gone.dispose(); } },
  };
}
