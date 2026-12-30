// A body's lashes and brows, grown on the card. Where each lid meets its eye is found on the body's own field; lashes root along that
// edge and brows on the ridge above, each root kept on the skin as the shapes change, and each hair grown from it as a tapering strand.
import { COMPLEXION, sideOf, whole } from '../aya/complexion.js';
import { browsRead } from './model-brows.js';
import { lashesRead } from './model-lashes.js';
import { BROW_RUNS, browBand, browRise, lashLong, LID_RUN } from '../aya/brows.js';
import { combedAt, curled, grownAt, hairLong, MIDDLE } from '../aya/scalp.js';
import { cardOf, drawable, onField, once, pipe, read, run, uniform } from './card.js';

/** how many places along it a lid's line is told by */
export const RUN = LID_RUN;
const ALONG = 40, SIDE = [-1, 1], RINGS = 9, FIRST = -1.2, LAST = 1.35, OPEN = 0.0004, STORE = 0x80 | 0x04 | 0x08, MM = 0.001, UPPER = 128, LOWER = 60, BROW = 560, SCALP = 60000;
const ABOUT_EYE = `struct Eyes { at: array<vec4f, 2>, ahead: array<vec4f, 2>, up: array<vec4f, 2>, out: array<vec4f, 2> }
@group(0) @binding(0) var<uniform> eyes: Eyes;
fn onEye(e: u32, round: f32, high: f32, off: f32) -> vec3f { return eyes.at[e].xyz + (eyes.at[e].w + off) * (cos(high) * (sin(round) * eyes.out[e].xyz + cos(round) * eyes.ahead[e].xyz) + sin(high) * eyes.up[e].xyz); }`;
// how high the lower and the upper lid stand at places round each eye: the widest run of open air over its ball there
const LIDS = (field) => `${field}
${ABOUT_EYE}
@group(0) @binding(1) var<storage, read_write> lids: array<vec4f>;
fn openAt(e: u32, round: f32, high: f32) -> bool { return sdf(onEye(e, round, high, ${OPEN})) > 0.0; }
fn edge(e: u32, round: f32, open: f32, shut: f32) -> f32 { var a = open; var b = shut; for (var k = 0; k < 9; k++) { let m = 0.5 * (a + b); if (openAt(e, round, m)) { a = m; } else { b = m; } } return a; }
@compute @workgroup_size(8) fn lidded(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; if (i >= ${2 * ALONG}u) { return; } let e = i / ${ALONG}u; let round = mix(${FIRST}, ${LAST}, (f32(i % ${ALONG}u) + 0.5) / ${ALONG}.0); let step = 0.024; var best = vec2f(0.0); var start = 9.0;
  for (var k = -36; k <= 37; k++) { let high = f32(k) * step; let open = k < 37 && openAt(e, round, high); if (open && start > 8.0) { start = high; } if (!open && start < 8.0) { if (high - start > best.y - best.x) { best = vec2f(start, high); } start = 9.0; } }
  if (best.y > best.x) { best = vec2f(edge(e, round, best.x, best.x - step), edge(e, round, best.y - step, best.y)); } lids[i] = vec4f(best, round, 0.0);
}`;
// roots brought to the skin: a lash's from its lid's edge, a brow's from before the face, in along `into`
const ROOTS = (field) => `${field}
@group(0) @binding(0) var<storage, read_write> places: array<vec4f>;
@group(0) @binding(1) var<storage, read> into: array<vec4f>;
@compute @workgroup_size(64) fn rooted(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; if (i >= arrayLength(&places)) { return; } var p = places[i].xyz; let way = into[i];
  if (way.w > 0.0) { for (var k = 0; k < 48; k++) { let d = sdf(p); if (d < 2e-5) { break; } p += 0.9 * d * way.xyz; } } for (var k = 0; k < 6; k++) { p -= clamp(sdf(p), -1e-3, 1e-3) * sdfNormal(p, 2e-4); } places[i] = vec4f(p, 0.0);
}`;
const GROW = `struct Hair { way: vec4f, curl: vec4f, kind: vec4f }
@group(0) @binding(0) var<storage, read> roots: array<vec4f>;
@group(0) @binding(1) var<storage, read> skins: array<vec4f>;
@group(0) @binding(2) var<storage, read> hairs: array<Hair>;
@group(0) @binding(3) var<storage, read_write> at: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> along: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> like: array<vec4f>;
struct Gone { taken: mat3x4f, eyes: array<vec4f, 2> } // (the way its head has gone, by rows, and where its eyes rest)
@group(0) @binding(6) var<uniform> gone: Gone;
@group(0) @binding(7) var<storage, read> homes: array<vec4f>;
// (a lash turns with its lid, which goes round the eye: as its root has, from where it rests)
fn rolled(v: vec3f, a: vec3f, b: vec3f) -> vec3f { let axis = cross(a, b); let c = dot(a, b); return v * c + cross(axis, v) + axis * dot(axis, v) / (1.0 + c); }
// (hair of the head stands off it, leaning its way and falling as it is long, round its own line as it curls: curl has how wide, how many turns and from where)
fn stood(h: Hair, root: vec3f, n: vec3f, t: f32) -> vec3f {
  let l = h.way.w; let out = normalize(n + h.kind.z * (h.way.xyz - n * dot(n, h.way.xyz))); let side = normalize(cross(out, vec3f(0.31, 0.2, 0.93))); let up = cross(out, side); let a = h.curl.z + 6.2832 * h.curl.y * t; let wide = h.curl.x * smoothstep(0.0, 0.35, t);
  // (it rises from its root and then lies over, along the head)
  let laid = 0.22 * min(h.kind.z, 2.0) * t * t * n;
  return root - 0.0003 * n * (1.0 - t) + l * (t * out - laid - h.kind.w * t * t * vec3f(0.0, 1.0, 0.0)) + wide * (cos(a) * side + sin(a) * up);
}
fn bent(h: Hair, root: vec3f, n: vec3f, t: f32) -> vec3f {
  if (h.kind.x > 1.5) { return stood(h, root, n, t); }
  let l = h.way.w; if (h.kind.x < 0.5) { return root + l * (t * h.way.xyz + t * t * h.curl.xyz) - 0.0002 * n * (1.0 - t); }
  let flat = normalize(h.way.xyz - n * dot(n, h.way.xyz)); let falls = select(6.0 * l * l * t * t, -l * (t * dot(n, h.way.xyz) + t * t * dot(n, h.curl.xyz)), h.kind.w > 0.5); // (as its head curves, or as the skin was read to along it)
  return root + l * (t * flat + t * t * (h.curl.xyz - n * dot(n, h.curl.xyz)) + n * (select(0.34, h.kind.z, h.kind.z > 0.0) * t * (1.0 - 0.8 * t))) - n * (falls + 0.0002 * (1.0 - t));
}
@compute @workgroup_size(64) fn grown(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u; if (i >= arrayLength(&hairs) * ${2 * RINGS}u) { return; } let k = i / ${2 * RINGS}u; var h = hairs[k]; let taken = gone.taken;
  if (h.kind.x < 0.5) { let eye = gone.eyes[u32(h.kind.w)].xyz; let back = mat3x3f(taken[0].xyz, taken[1].xyz, taken[2].xyz) * (roots[k].xyz - vec3f(taken[0].w, taken[1].w, taken[2].w)); let a = normalize(homes[k].xyz - eye); let b = normalize(back - eye); h.way = vec4f(rolled(h.way.xyz, a, b), h.way.w); h.curl = vec4f(rolled(h.curl.xyz, a, b), h.curl.w); }
  h.way = vec4f(normalize(vec4f(h.way.xyz, 0.0) * taken), h.way.w); if (h.kind.x < 1.5) { h.curl = vec4f(vec4f(h.curl.xyz, 0.0) * taken, h.curl.w); } let t = pow(f32((i / 2u) % ${RINGS}u) / ${RINGS - 1}.0, 1.45); let root = roots[k].xyz; let n = skins[k].xyz; let p = bent(h, root, n, t); var taper = select(pow(max(0.0, 1.0 - t), 0.6) * 0.95 + 0.05, (0.55 + 0.45 * smoothstep(0.0, 0.25, t)) * (1.0 - 0.92 * t * t), h.kind.x > 0.5); if (h.kind.x > 1.5) { taper = 1.0 - 0.6 * t * t * t; }
  at[i] = vec4f(p, 1.0); along[i] = vec4f(normalize(bent(h, root, n, t + 0.02) - bent(h, root, n, t - 0.02) + vec3f(1e-9, 0.0, 0.0)), 0.0); let skin = exp(-t * h.way.w / 0.00028); like[i] = vec4f(select(-1.0, 1.0, (i & 1u) == 1u) * (1.0 + skin), h.curl.w * taper * (1.0 + 1.3 * skin), t, h.kind.x + 0.9 * h.kind.y);
}`;
const add = (...v) => v.reduce((s, a) => s.map((x, k) => x + a[k])), by = (a, f) => a.map((v) => v * f), unit = (a) => by(a, 1 / (Math.hypot(...a) || 1)), dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0), mix = (a, b, t) => a + (b - a) * t, soft = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** each eye with the way from the nose out, and up, square to where it looks */
export const framed = (eyes) => eyes.map((e, i) => { const other = eyes[1 - i].at, side = add(e.at.slice(0, 3), by(other.slice(0, 3), -1)), out = unit(add(side, by(e.way, -dot(side, e.way)))), up = unit(add(e.up, by(e.way, -dot(e.up, e.way)), by(out, -dot(e.up, out)))); return { ...e, out, up, k: Math.hypot(...side) / 0.0607 }; });
// (a lid's run as it is used: from corner to corner, each side told evenly between them)
function edged(found, e) {
  const all = Array.from({ length: ALONG }, (_, i) => found.slice(4 * (e * ALONG + i), 4 * (e * ALONG + i) + 3)), wide = (q) => q[1] - q[0], mid = all.reduce((b, q, i) => (Math.abs(q[2]) < Math.abs(all[b][2]) ? i : b), 0); if (!(wide(all[mid]) > 0.05)) return null; let a = mid, b = mid; while (a > 0 && wide(all[a - 1]) > 0.02) a--; while (b < ALONG - 1 && wide(all[b + 1]) > 0.02) b++;
  const end = (i, j) => { const w = wide(all[i]), d = Math.min(1, w / Math.max(0.02, wide(all[j]) - w)), h = (all[i][0] + all[i][1]) / 2, g = (all[j][0] + all[j][1]) / 2, high = h + d * (h - g); return [high, high, all[i][2] + d * (all[i][2] - all[j][2])]; }, run = [end(a, a + 1), ...all.slice(a, b + 1), end(b, b - 1)], from = run[0][2], to = run.at(-1)[2];
  const at = (s) => { const round = mix(from, to, s); let i = 0; while (i < run.length - 2 && run[i + 1][2] < round) i++; const [p, q] = [run[i], run[i + 1]], t = Math.max(0, Math.min(1, (round - p[2]) / (q[2] - p[2] || 1))); return [mix(p[0], q[0], t), mix(p[1], q[1], t), round]; }; return { from, to, at };
}
// (the same chance for a hair each time)
const chance = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
const onBall = (e, round, high, off) => add(e.at.slice(0, 3), by(add(by(e.out, Math.cos(high) * Math.sin(round)), by(e.way, Math.cos(high) * Math.cos(round)), by(e.up, Math.sin(high))), e.at[3] + off));
/** every hair of a face: where it begins, the way in to the skin, and how it grows: { seed, into, grows(told) } */
function planned(eyes, lids, set, read = null, lashes = null) {
  const { own, uneven } = whole(set);
  const hairs = [], sides = [0, 1].map((i) => [3, 5, 8].map((q) => uneven * (chance(own + 17 * i, q) - 0.5)));
  eyes.forEach((e, i) => {
    const lid = lids[i], { browLift, browArch, browWide } = sideOf(set, SIDES[i]); if (!lid) return; const { k } = e;
    if (lashes) for (const h of lashes) if (h.side === i) hairs.push({ ...h, seed: h.root, into: [0, 0, 0, 0], kind: 0, long: h.long / lashLong(COMPLEXION.lashes.at), wide: h.wide / 2 });
    if (!lashes) for (const [n, top] of [[UPPER, true], [LOWER, false]]) for (let h = 0; h < n; h++) {
      const c = (q) => chance(h + 1000 * i + (top ? 0 : 500) + 7000 * own, q), stray = c(10) < 0.22 * uneven ? 1 : 0, s = mix(top ? 0.1 : 0.24, 0.985, (h + 0.5 * c(1)) / n), of = 3 + Math.floor(4 * chance(Math.floor(h / 5) + 50 * i, 9)), group = mix(top ? 0.1 : 0.24, 0.985, (Math.floor(h / of) * of + of / 2) / n), root = (at) => { const q = lid.at(at), p = onBall(e, q[2], q[top ? 1 : 0], OPEN); return { p, ahead: unit(add(p, by(e.at.slice(0, 3), -1))) }; }, { p, ahead } = root(s), near = root(group).p, fan = mix(s, group, 0.7) - 0.42;
      const long = k * MM * (top ? mix(6.4, 10.4, soft(0.05, 0.75, s)) * mix(1, 0.8, soft(0.9, 1, s)) : mix(3.6, 5.8, soft(0.2, 0.75, s))) * mix(0.5, 1.12, c(2) ** 0.7), way = unit(top ? add(by(ahead, 0.95), by(e.up, -0.1 + 0.16 * c(3)), by(e.out, 1.05 * fan + (0.24 + 0.7 * stray) * (c(4) - 0.5))) : add(by(ahead, 0.62), by(e.up, -0.62), by(e.out, 0.95 * fan + 0.16 * (c(4) - 0.5)))), curl = add(by(e.up, top ? 0.4 + 0.24 * c(5) : 0.12), by(ahead, top ? -0.12 : 0.05), by(add(near, by(p, -1)), 0.95 / long));
      hairs.push({ seed: add(p, by(ahead, k * MM * (top ? 1.35 + 1.2 * c(6) : 1.2 + 0.9 * c(6))), by(e.up, k * MM * (top ? 0.35 + 0.8 * c(6) * c(9) : -0.3 - 0.6 * c(6) * c(9)))), into: [0, 0, 0, 0], kind: 0, side: i, way, curl, long, wide: k * MM * (top ? 0.085 : 0.055) * mix(0.6, 1.35, c(8)), rank: c(7) });
    }
    if (read) { for (const h of read) if (h.side === i) hairs.push({ ...h, seed: h.root, into: [0, 0, 0, 0], kind: 1 }); return; }
    const place = evenOver((t) => browBand(t, browWide));
    for (let h = 0; h < BROW; h++) {
      const c = (q) => chance(h + 3000 + 1000 * i + 7000 * own, q), stray = c(10) < 0.16 * uneven ? 1 : 0, t = place((h + c(1)) / BROW), v = (2 * c(2) - 1) * (1 + 1.1 * stray), rise = (q) => 2.6 * sides[i][0] + 5 * sides[i][1] * (q - 0.4) + browRise(q, browLift, browArch) + 2 * sides[i][2] * soft(-0.1, 0.62, q), across = mix(...BROW_RUNS, t), slope = Math.atan2(rise(t + 0.02) - rise(t - 0.02), 0.04 * 43), band = 0.5 * browBand(t, browWide);
      const lean = slope + mix(0.95, v > 0 ? -0.28 : 0.42, soft(-0.08, 0.34, t + 0.1 * (c(3) - 0.5))) + (0.28 + 0.9 * stray) * (c(4) - 0.5), way = add(by(e.out, Math.cos(lean)), by(e.up, Math.sin(lean))), turn = add(by(e.out, 0.3), by(e.up, -0.22 * soft(0, 0.5, t))), from = add(e.at.slice(0, 3), by(e.out, k * MM * across), by(e.up, k * MM * (rise(t) + band * v)), by(e.way, k * 0.05), by(e.out, k * 0.022 * soft(0.55, 1, t)));
      hairs.push({ seed: from, into: [...unit(add(by(e.way, -0.05), by(e.out, -0.022 * soft(0.55, 1, t)))), 1], kind: 1, side: i, way, curl: turn, long: k * MM * mix(mix(6, 9, soft(0, 0.3, t)), 5.5, soft(0.55, 1, t)) * mix(0.7, 1.1, c(5)), wide: k * MM * mix(0.043, 0.032, soft(0.6, 1, t)), rank: 0.75 * c(6) + 0.25 * Math.abs(v) });
    }
  });
  return hairs;
}
// (how far along a brow the hair that is a share `u` of all of them stands, so that each breadth of it has as many as another)
function evenOver(broad, n = 64) { const sums = [0]; for (let i = 0; i < n; i++) sums.push(sums[i] + broad((i + 0.5) / n)); return (u) => { const want = Math.min(1, u) * sums[n]; let i = 0; while (i < n - 1 && sums[i + 1] < want) i++; return (i + (want - sums[i]) / (sums[i + 1] - sums[i])) / n; }; }
/** the hair of a head, as planned has a face's: evenly over it, from the crown out */
function scalped(eyes, _lids, set) {
  const c = whole(set), [r, l] = eyes, mid = by(add(r.at.slice(0, 3), l.at.slice(0, 3)), 0.5), ahead = unit(add(r.way, l.way)), up = unit(add(r.up, by(ahead, -dot(r.up, ahead)))), across = unit(add(r.at.slice(0, 3), by(l.at.slice(0, 3), -1))), k = r.k, from = add(mid, by(up, k * MM * MIDDLE[0]), by(ahead, -k * MM * MIDDLE[1])), long = hairLong(c.hairLong), hairs = [];
  for (let h = 0; h < SCALP; h++) {
    const q = (n) => chance(h + 7000 * c.own, n), y = 1 - (1.75 * (h + 0.5)) / SCALP, a = h * 2.399963 + 0.02 * q(1), flat = Math.sqrt(Math.max(0, 1 - y * y)), d = add(by(up, y), by(ahead, flat * Math.cos(a)), by(across, flat * Math.sin(a))), round = (Math.atan2(Math.sin(a), Math.cos(a)) * 180) / Math.PI, high = (Math.asin(y) * 180) / Math.PI; if (grownAt(round, high + 3 * (q(2) - 0.5), c) < q(3) * 0.98 + 0.01) continue;
    const [wide, turns] = curled(c.hairCurl, long * mix(0.75, 1.1, q(4))), comb = combedAt([flat * Math.sin(a), y, flat * Math.cos(a)], c), loose = mix(0.9, 0.3, c.hairLie), lock = Math.floor(h / 9), lean = add(by(across, comb[0] + loose * (chance(lock, 5) + 0.5 * q(5) - 0.75)), by(up, comb[1]), by(ahead, comb[2] + loose * (chance(lock, 6) + 0.5 * q(6) - 0.75)));
    hairs.push({ seed: add(from, by(d, k * 0.16)), into: [...by(d, -1), 1], kind: 2, side: 0, way: unit(lean), curl: [wide * mix(0.7, 1.2, q(7)), turns, 6.283 * q(8)], long: mix(0.7, 1.12, q(4)), wide: k * MM * 0.1 * mix(0.8, 1.25, q(9)), rank: q(10), lean: (0.15 + 3.2 * c.hairLie ** 1.5) * mix(0.8, 1.2, q(11)), falls: 0.7 * c.hairLong * (1 - 0.8 * c.hairCurl) * (flat * Math.cos(a) > 0.2 ? Math.min(1, 2 * c.hairSwept) : 1) }); // (combed back off the brow it holds up)
  }
  return hairs;
}
// (a model's own colour has its brows painted in: as far as that is taken, none are grown over them)
const browsOf = (c) => c.brows * (c.browsFrom === 'model' ? 1 : 1 - c.modelColour);
// (what a hair is as `lashes`, `brows` and `scalp` are set, 0 to 1: how long and thick, and how many; of brows read off a model all are there from the middle on)
const SIDES = ['right', 'left'], told = (hairs, set, each = SIDES.map((side) => sideOf(set, side))) => Float32Array.from(hairs.flatMap((h) => { const { lashes, scalp, hairLong: length } = each[h.side], brows = browsOf(each[h.side]); if (h.kind === 2) { const there = h.rank < scalp; return [...h.way, there ? h.long * hairLong(length) : 0, ...h.curl, there ? h.wide : 0, 2, h.rank, h.lean, h.falls]; } const much = h.kind ? brows : lashes, there = h.rank < (h.tone !== undefined ? 2 * brows : h.kind ? 0.12 + 1.1 * brows : 0.6 + 0.8 * lashes) && much > 0.01; return [...h.way, there ? h.long * (h.kind ? mix(0.8, 1.12, much) : lashLong(much)) : 0, ...h.curl, there ? h.wide * mix(0.7, 1.35, much) : 0, h.kind, h.tone ?? h.rank, h.lifts ?? 0, h.kind ? +(h.tone !== undefined) : h.side]; }));
const strips = (n) => Uint32Array.from({ length: n * (RINGS - 1) * 6 }, (_, i) => { const hair = Math.floor(i / ((RINGS - 1) * 6)), ring = Math.floor((i % ((RINGS - 1) * 6)) / 6); return 2 * (hair * RINGS + ring) + [0, 1, 2, 2, 1, 3][i % 6]; });
/** places kept on a skin as it moves, on the card: `hairs` each { seed, into (the way in to the skin, and whether it is told) }, on the skin of `scene` under `layer` about `region`: { device, roots, free } */
export async function rootsOn(scene, layer, region, hairs) {
  const device = await cardOf(); if (!device) return null; const { entries, free, kept, field } = await onField(scene, layer, region), rooted = await once(device, `roots ${field}`, () => pipe(device, ROOTS(field), 'rooted')), n = hairs.length, size = 16 * n, plain = () => device.createBuffer({ size, usage: STORE }), home = [plain(), plain()], turns = plain(), into = plain(), keeping = uniform(device, (() => { const s = new ArrayBuffer(16); new Uint32Array(s, 0, 1).set([n]); new Float32Array(s, 8, 2).set([1.5e-3, 1]); return s; })()), at = [{ raw: plain() }, { raw: plain() }];
  device.queue.writeBuffer(home[0], 0, Float32Array.from(hairs.flatMap((h) => [...h.seed, 0]))); device.queue.writeBuffer(into, 0, Float32Array.from(hairs.flatMap((h) => h.into)));
  const e = device.createCommandEncoder(); run(device, e, rooted, [[0, home[0]], [1, into]], n, entries); run(device, e, kept, [[0, home[0]], [1, home[1]], [2, turns], [3, keeping]], n, entries); home.forEach((b, i) => e.copyBufferToBuffer(b, 0, at[i].raw, 0, size)); device.queue.submit([e.finish()]); free();
  const roots = { device, count: n, region, home, turns, at }; return { device, roots, free() { roots.gone = true; [...home, turns, into, ...at.map((b) => b.raw)].forEach((b) => b.destroy()); } };
}
/** the hair of a face, or of a `head`, on the card: `scene` its skin's shapes, `layer` its likeness over them, `region` the part's, `eyes` its own (eye-shade.js), `set` its complexion; null where it has no open eyes, or no hair */
export async function haired(scene, layer, region, eyes, set, head = false) {
  const device = await cardOf(); if (!device || !eyes) return null; const seen = framed(eyes), { field, entries, free } = await onField(scene, layer, region), [lidded, grown] = await Promise.all([once(device, `lids ${field}`, () => pipe(device, LIDS(field), 'lidded')), once(device, 'grown', () => pipe(device, GROW, 'grown'))]);
  const plain = (n) => device.createBuffer({ size: n, usage: STORE }), of = uniform(device, Float32Array.from([...seen.flatMap((e) => e.at), ...['way', 'up', 'out'].flatMap((n) => seen.flatMap((e) => [...e[n], 0]))])), found = plain(32 * ALONG), first = device.createCommandEncoder(); run(device, first, lidded, [[0, of], [1, found]], 16 * ALONG, entries); device.queue.submit([first.finish()]);
  const table = new Float32Array(await read(device, found, 32 * ALONG)), lids = [0, 1].map((e) => edged(table, e)), hairs = head ? scalped(seen, lids, set) : planned(seen, lids, set, set.browsFrom === 'model' ? browsRead() : null, set.lashesFrom === 'model' ? lashesRead() : null), n = hairs.length; of.destroy(); found.destroy(); if (!n) { free(); return null; }
  free(); const V = 2 * RINGS * n, how = plain(48 * n), { roots } = await rootsOn(scene, layer, region, hairs);
  const strand = [0, 1, 2].map(() => drawable(device, 16 * V)), index = drawable(device, 4 * strips(1).length * n, true); device.queue.writeBuffer(index.raw, 0, strips(n));
  const hair = { device, eyes: seen.map((e) => [...e.at.slice(0, 3), 0]), roots, hairs, how, strand, index, strips: index.held ? null : strips(n), count: V, triangles: 2 * (RINGS - 1) * n, grown, lids: lids.map((l) => l && { from: l.from, to: l.to, run: Array.from({ length: RUN }, (_, i) => l.at(i / (RUN - 1)).slice(0, 2)) }), gone: false }; styled(hair, set); return hair;
}
/** the hair grown again where its roots now are, its head gone by `taken` (4 by 4, from rest) */
export function regrown(hair, taken = null) { if (hair.gone) return; const e = hair.device.createCommandEncoder(), spent = grownInto(e, hair, taken); hair.device.queue.submit([e.finish()]); spent(); }
/** the same told into a step with what else moves; answers what to let go of */
export function grownInto(e, hair, taken = null) { const m = taken ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], way = uniform(hair.device, Float32Array.from([...Array.from({ length: 12 }, (_, i) => m[4 * (i % 4) + (i >> 2)]), ...hair.eyes.flat()])); const { device, roots, how, strand, count, grown } = hair; run(device, e, grown, [[0, roots.at[0].raw], [1, roots.at[1].raw], [2, how], ...strand.map((b, i) => [3 + i, b.raw]), [6, way], [7, roots.home[0]]], count); return () => way.destroy(); }
/** its lashes and brows as they are now set; whether that changed them */
export function styled(hair, set) { const key = JSON.stringify(SIDES.map((side) => { const c = sideOf(set, side); return [c.lashes, browsOf(c), c.scalp]; })); if (hair.gone || hair.set === key) return false; hair.set = key; hair.device.queue.writeBuffer(hair.how, 0, told(hair.hairs, set)); regrown(hair); return true; }
/** its strands' vertices on the host: places, ways and what each is, four a vertex */
export const strandsOf = async ({ device, strand, count }) => (await Promise.all(strand.map((b) => read(device, b.raw, 16 * count)))).map((b) => new Float32Array(b));
export function shorn(hair) { if (!hair || hair.gone) return; hair.gone = hair.roots.gone = true; [...hair.roots.home, hair.roots.turns, hair.how, ...hair.roots.at.map((b) => b.raw)].forEach((b) => b.destroy()); [...hair.strand, hair.index].forEach((b) => b.free()); }
