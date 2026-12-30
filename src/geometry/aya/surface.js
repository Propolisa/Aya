// SPDX-License-Identifier: CC0-1.0
// What of a mesh can be seen, for a field to be matched to: points of its skin with the way each faces, and points in the open
// air by it with how far off it they are. A mesh may be open at the back, or have a mouth and sockets inside; what no one could
// see from outside says nothing.
import { cross, dot, norm } from './vec.js';

const LOOKS = 32, PIXEL = 0.0012, BEHIND = 0.001, EDGE = 0.12, SKIN = 24000, OPEN = [0.0015, 0.008], AIR = 0.09, CELL = 0.004, AWAY = 0.012, HELD = 0.25, GLANCES = 960, STRAY = 0.0006;
const chance = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** a mesh as seen from all round: { points(count) } as match.js asks; `skin` { points, indices }, `others` what else stands in the
 * way (eyes), `weigh(p)` how much a place counts, `ahead` a way it is seen from outside: its triangles may be
 * wound either way; `hollow(p)` where it need not be solid; `was` the field as it began, which stays as it was where the mesh shows nothing */
export function seenSurface(skin, others = [], { weigh = () => 1, hollow = () => false, was = null, ahead = [0, 0, 1], seed = 1 } = {}) {
  const all = [skin, ...others], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const m of all) for (const i of m.indices) m.points[i].forEach((v, e) => { lo[e] = Math.min(lo[e], v); hi[e] = Math.max(hi[e], v); });
  const middle = lo.map((v, e) => (v + hi[e]) / 2), R = Math.hypot(...hi.map((v, e) => v - lo[e])) / 2 + PIXEL, W = Math.ceil((2 * R) / PIXEL), random = chance(seed);
  const looks = Array.from({ length: LOOKS }, (_, i) => { const up = 1 - (2 * (i + 0.5)) / LOOKS, turn = Math.PI * (1 + Math.sqrt(5)) * (i + 0.5), r = Math.sqrt(1 - up * up), ahead = [r * Math.cos(turn), up, r * Math.sin(turn)], x = norm(cross(Math.abs(ahead[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0], ahead)); return { ahead, x, y: cross(ahead, x), depth: new Float32Array(W * W).fill(-Infinity), faces: new Uint8Array(W * W) }; });
  const flat = ({ ahead, x, y }, p) => { const d = [p[0] - middle[0], p[1] - middle[1], p[2] - middle[2]]; return [(dot(d, x) + R) / PIXEL, (R - dot(d, y)) / PIXEL, dot(d, ahead)]; };
  for (const look of looks) for (const m of all) for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => flat(look, m.points[m.indices[t + k]])), area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (Math.abs(area) < 1e-9) continue;
    for (let v = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); v <= Math.min(W - 1, Math.max(a[1], b[1], c[1])); v++) for (let u = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); u <= Math.min(W - 1, Math.max(a[0], b[0], c[0])); u++) {
      const p = ((u - a[0]) * (c[1] - a[1]) - (v - a[1]) * (c[0] - a[0])) / area, q = ((b[0] - a[0]) * (v - a[1]) - (b[1] - a[1]) * (u - a[0])) / area; if (p < 0 || q < 0 || p + q > 1) continue; const z = a[2] + p * (b[2] - a[2]) + q * (c[2] - a[2]), i = v * W + u; if (z > look.depth[i]) { look.depth[i] = z; look.faces[i] = area < 0 ? 1 : 2; }
    }
  }
  const votes = [0, 0, 0]; for (const look of looks) if (dot(look.ahead, ahead) > 0.75) for (const f of look.faces) votes[f]++; const out = votes[1] >= votes[2] ? 1 : 2, way = out === 1 ? 1 : -1;
  // (how far before the first thing seen there a point stands, where that faces out; null where it does not say)
  const before = (look, p) => { const [u, v, z] = flat(look, p), i = Math.round(v) * W + Math.round(u); return u >= 0 && v >= 0 && u < W && v < W && look.faces[i] === out ? z - look.depth[i] : null; };
  const turned = skin.points.map(() => [0, 0, 0]), tris = [], shares = []; let sum = 0;
  for (let t = 0; t < skin.indices.length; t += 3) { const at = [0, 1, 2].map((k) => skin.indices[t + k]), [a, b, c] = at.map((i) => skin.points[i]), n = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]); for (const i of at) for (let e = 0; e < 3; e++) turned[i][e] += n[e]; sum += (Math.hypot(...n) / 2) * weigh(a.map((v, e) => (v + b[e] + c[e]) / 3)); tris.push(at); shares.push(sum); }
  const seen = [], cells = new Map(), cell = (p, d = [0, 0, 0]) => `${Math.floor(p[0] / CELL) + d[0]},${Math.floor(p[1] / CELL) + d[1]},${Math.floor(p[2] / CELL) + d[2]}`;
  for (let i = 0; i < SKIN; i++) {
    const at = random() * sum; let l = 0, h = shares.length - 1; while (l < h) { const m = (l + h) >> 1; if (shares[m] < at) l = m + 1; else h = m; }
    let [u, v] = [random(), random()]; if (u + v > 1) [u, v] = [1 - u, 1 - v]; const by = [1 - u - v, u, v], mix = (from) => [0, 1, 2].map((e) => tris[l].reduce((s, i2, k) => s + by[k] * from[i2][e], 0)), p = mix(skin.points), n = norm(mix(turned)).map((v) => way * v);
    const from = looks.filter((k) => dot(n, k.ahead) > EDGE && (before(k, p) ?? -1) > -BEHIND); if (!from.length) continue;
    const x = norm(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)); seen.push([...p, ...n, ...x, ...cross(n, x)]); const key = cell(p); (cells.get(key) ?? cells.set(key, []).get(key)).push(p);
  }
  const reach = Math.ceil(OPEN[1] / CELL), around = []; for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) for (let k = -reach; k <= reach; k++) around.push([i, j, k]);
  const off = (p) => { let best = OPEN[1] ** 2; for (const d of around) for (const q of cells.get(cell(p, d)) ?? []) { const l = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (l < best) best = l; } return Math.sqrt(best); };
  const open = seen.filter((_, i) => i % 3 === 0).flatMap((s) => { const h = OPEN[0] + (OPEN[1] - OPEN[0]) * random(), p = [0, 1, 2].map((e) => s[e] + h * s[3 + e]); return looks.some((k) => (before(k, p) ?? -1) > 0.5 * OPEN[0]) ? [[...p, off(p)]] : []; });
  // (a field's own skin, as `n` glances from all round meet it)
  const met = (field, n) => { const out = []; for (let i = 0; i < n; i++) { const { ahead: from, x, y } = looks[i % LOOKS], u = (2 * random() - 1) * R, v = (2 * random() - 1) * R; let z = 1.3 * R, p = null, d = 1; for (let s = 0; s < 60 && z > -R && d > 2e-4; s++) { p = [0, 1, 2].map((e) => middle[e] + u * x[e] + v * y[e] + z * from[e]); d = field(...p); z -= d; } if (d <= 2e-4) out.push(p); } return out; };
  // (where nothing is seen of the mesh, that field's as it was: under hair or a hood a head goes on)
  const held = []; if (was) { const h = 5e-4, coarse = new Set(seen.map((s) => [0, 1, 2].map((e) => Math.floor(s[e] / AWAY)).join())), known = (p) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (coarse.has([Math.floor(p[0] / AWAY) + i, Math.floor(p[1] / AWAY) + j, Math.floor(p[2] / AWAY) + k].join())) return true; return false; };
    for (const p of met(was, 60 * LOOKS)) { if (known(p) || !weigh(p)) continue; const n = norm([0, 1, 2].map((e) => { const a = [...p], b = [...p]; a[e] += h; b[e] -= h; return was(...a) - was(...b); })), t = norm(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)); held.push([...p, ...n, ...t, ...cross(n, t)]); } }
  // (what of a field stands before the mesh as someone sees it, and so in open air)
  const strays = (field) => met(field, GLANCES).filter((p) => weigh(p) && looks.some((k) => (before(k, p) ?? -1) > STRAY)).map((p) => [...p, off(p)]).filter((p) => p[3] > STRAY);
  // (and all the air between it and who looks at it, near it more than far: whatever stands there is no part of it)
  const air = []; for (let tries = 0; air.length < open.length && tries < 40 * open.length; tries++) { const { ahead: from, x, y, depth, faces } = looks[Math.floor(random() * LOOKS)], u = Math.floor(random() * W), v = Math.floor(random() * W), i = v * W + u; if (faces[i] !== out) continue; const z = depth[i] + OPEN[1] * (AIR / OPEN[1]) ** random(), p = [0, 1, 2].map((e) => middle[e] + (u * PIXEL - R) * x[e] + (R - v * PIXEL) * y[e] + z * from[e]); air.push([...p, off(p)]); }
  // (and what is well under its skin, which is solid)
  const solid = seen.flatMap((s, i) => { if (i % 4) return []; const h = OPEN[0] + 0.02 * random(), p = [0, 1, 2].map((e) => s[e] - h * s[3 + e]), d = off(p); return d < OPEN[0] || hollow(p) || looks.some((k) => (before(k, p) ?? -1) > 0) ? [] : [[...p, -d]]; });
  const airy = [...open, ...air, ...solid], some = (from, n, wide, more = []) => { const out = new Float64Array(wide * (n + more.length)); for (let i = 0; i < n + more.length; i++) (i < n ? from[Math.floor(random() * from.length)] : more[i - n]).forEach((v, e) => (out[wide * i + e] = v)); return out; };
  return { seen, open, points: (count, field) => ({ on: some(seen, count, 12, held.length ? Array.from({ length: Math.round(HELD * count) }, () => held[Math.floor(random() * held.length)]) : []), open: some(airy, count, 4, field ? strays(field) : []) }) };
}
