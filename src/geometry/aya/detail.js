// SPDX-License-Identifier: CC0-1.0
// The last of a likeness: what a body's shapes cannot bend to, kept as a thin layer of corrections over them. A correction is how
// far the true surface lies from the shapes' at a place, held in cells about the skin, each as fine as it must be to come within
// `within` there: a cheek wants few and a lid's edge many. The shapes stay what is turned, hinged and drawn from afar.
import { cross, dot, sub } from './vec.js';

const SPAN = 4096, HALF = SPAN / 2, key = (i, j, k) => (i * SPAN + j) * SPAN + k;
const CELLS = 6e6, OF = [[0, 1], [1, 2], [2, 0]];
/** how far a point is from a mesh's skin, less than nought inside: `skins` [{ points, indices }] closed where they are near, wound outward or, `way` -1, inward */
export function distanceTo(skins, way = 1, cell = 0.002, reach = 0.012) {
  const T = [], edge = new Map(), corner = new Map(), named = (s, v) => s * 1e7 + v, edgeOf = (s, a, b) => named(s, Math.min(a, b)) * 1e8 + Math.max(a, b);
  skins.forEach(({ points: P, indices: I }, s) => { for (let t = 0; t < I.length; t += 3) { const v = [I[t], I[t + 1], I[t + 2]], p = v.map((i) => P[i]), n = cross(sub(p[1], p[0]), sub(p[2], p[0])), l = Math.sqrt(dot(n, n)); if (l < 1e-14) continue; const N = n.map((x) => (way * x) / l); T.push({ p, n: N, s, v });
    for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3], e = edgeOf(s, a, b), sum = edge.get(e) ?? edge.set(e, [0, 0, 0, 0]).get(e), u = sub(p[(k + 1) % 3], p[k]), w = sub(p[(k + 2) % 3], p[k]), turn = Math.acos(Math.max(-1, Math.min(1, dot(u, w) / (Math.sqrt(dot(u, u) * dot(w, w)) || 1)))), c = named(s, a), of = corner.get(c) ?? corner.set(c, [0, 0, 0, 0]).get(c); for (let i = 0; i < 3; i++) { sum[i] += N[i]; of[i] += turn * N[i]; } sum[3]++; } } });
  // (an edge of one triangle only is where the skin ends)
  for (const { s, v } of T) for (const [a, b] of OF) if (edge.get(edgeOf(s, v[a], v[b]))[3] === 1) corner.get(named(s, v[a]))[3] = corner.get(named(s, v[b]))[3] = 1;
  const partOf = (t, part) => { const { v, s } = T[t]; return part < 3 ? corner.get(named(s, v[part])) : edge.get(edgeOf(s, v[OF[part - 3][0]], v[OF[part - 3][1]])); };
  // (its triangles flat, each with a ball about it, by the cells of a grid they reach into)
  const n = T.length, flat = new Float64Array(9 * n), ball = new Float64Array(4 * n), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  T.forEach(({ p }, t) => { for (let k = 0; k < 3; k++) for (let e = 0; e < 3; e++) { const x = p[k][e]; flat[9 * t + 3 * k + e] = x; ball[4 * t + e] += x / 3; if (x < lo[e]) lo[e] = x; if (x > hi[e]) hi[e] = x; } for (let k = 0; k < 3; k++) ball[4 * t + 3] = Math.max(ball[4 * t + 3], Math.sqrt((p[k][0] - ball[4 * t]) ** 2 + (p[k][1] - ball[4 * t + 1]) ** 2 + (p[k][2] - ball[4 * t + 2]) ** 2)); });
  const size = Math.max(cell, Math.cbrt((Math.max(0, hi[0] - lo[0] + cell) * (hi[1] - lo[1] + cell) * (hi[2] - lo[2] + cell)) / CELLS)), D = lo.map((v, e) => (n ? Math.floor((hi[e] - v) / size) + 1 : 1)), starts = new Int32Array(D[0] * D[1] * D[2] + 1), each = (t, put) => { const a = [0, 0, 0], b = [0, 0, 0]; for (let e = 0; e < 3; e++) { const x = flat[9 * t + e], y = flat[9 * t + 3 + e], z = flat[9 * t + 6 + e]; a[e] = Math.floor((Math.min(x, y, z) - lo[e]) / size); b[e] = Math.floor((Math.max(x, y, z) - lo[e]) / size); } for (let i = a[0]; i <= b[0]; i++) for (let j = a[1]; j <= b[1]; j++) for (let k = a[2]; k <= b[2]; k++) put((i * D[1] + j) * D[2] + k); };
  for (let t = 0; t < n; t++) each(t, (c) => starts[c + 1]++); for (let c = 1; c < starts.length; c++) starts[c] += starts[c - 1]; const lists = new Int32Array(starts.at(-1)), fill = starts.slice(); for (let t = 0; t < n; t++) each(t, (c) => (lists[fill[c]++] = t));
  const seen = new Int32Array(n), rings = Math.ceil(reach / size); let turn = 0, nx = 0, ny = 0, nz = 0;
  // (the nearest point of a triangle, and which of its corners, sides or its middle that is on)
  const on = (t, x, y, z) => {
    const o = 9 * t, ax = flat[o], ay = flat[o + 1], az = flat[o + 2], bx = flat[o + 3] - ax, by = flat[o + 4] - ay, bz = flat[o + 5] - az, cx = flat[o + 6] - ax, cy = flat[o + 7] - ay, cz = flat[o + 8] - az, px = x - ax, py = y - ay, pz = z - az, d1 = bx * px + by * py + bz * pz, d2 = cx * px + cy * py + cz * pz; let s = 0, w = 0, part = 0;
    if (d1 > 0 || d2 > 0) {
      const bb = bx * bx + by * by + bz * bz, bc = bx * cx + by * cy + bz * cz, cc = cx * cx + cy * cy + cz * cz, d3 = d1 - bb, d4 = d2 - bc, d5 = d1 - bc, d6 = d2 - cc, vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
      if (d3 >= 0 && d4 <= d3) { s = 1; part = 1; } else if (vc <= 0 && d1 >= 0 && d3 <= 0) { s = d1 / (d1 - d3); part = 3; } else if (d6 >= 0 && d5 <= d6) { w = 1; part = 2; } else if (vb <= 0 && d2 >= 0 && d6 <= 0) { w = d2 / (d2 - d6); part = 5; } else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / (d4 - d3 + d5 - d6); s = 1 - w; part = 4; } else { const q = 1 / (va + vb + vc); s = vb * q; w = vc * q; part = 6; }
    }
    nx = ax + s * bx + w * cx; ny = ay + s * by + w * cy; nz = az + s * bz + w * cz; return part;
  };
  /** { d, t, hit, past }: how far, which triangle, where on it, and how far past where the skin ends, of those turned the way `facing` is where that is given; or null past `reach` */
  return Object.assign((x, y, z, facing = null) => {
    turn++; const ci = Math.floor((x - lo[0]) / size), cj = Math.floor((y - lo[1]) / size), ck = Math.floor((z - lo[2]) / size); let best = reach * reach, far = reach, which = -1, part = 6, hx = 0, hy = 0, hz = 0;
    for (let r = 0; r <= rings && (r - 1) * size < far; r++) for (let i = Math.max(0, ci - r); i <= Math.min(D[0] - 1, ci + r); i++) for (let j = Math.max(0, cj - r); j <= Math.min(D[1] - 1, cj + r); j++) {
      const shell = Math.max(Math.abs(i - ci), Math.abs(j - cj)) === r, from = shell ? Math.max(0, ck - r) : ck - r, to = shell ? Math.min(D[2] - 1, ck + r) : ck + r, step = shell ? 1 : 2 * r; if (!shell && r === 0) continue;
      for (let k = from; k <= to; k += step) { if (k < 0 || k >= D[2]) continue; const c = (i * D[1] + j) * D[2] + k; for (let l = starts[c]; l < starts[c + 1]; l++) { const t = lists[l]; if (seen[t] === turn) continue; seen[t] = turn; const u = ball[4 * t] - x, v = ball[4 * t + 1] - y, w = ball[4 * t + 2] - z, m = far + ball[4 * t + 3]; if (u * u + v * v + w * w > m * m || (facing && dot(T[t].n, facing) < 0.25)) continue; const at = on(t, x, y, z), d = (nx - x) * (nx - x) + (ny - y) * (ny - y) + (nz - z) * (nz - z); if (d < best) { best = d; far = Math.sqrt(d); which = t; part = at; hx = nx; hy = ny; hz = nz; } } }
    }
    if (which < 0) return null; const of = part === 6 ? T[which].n : partOf(which, part), side = (x - hx) * of[0] + (y - hy) * of[1] + (z - hz) * of[2]; if (part === 6 || !of[3] || (part > 2 && of[3] !== 1)) return { d: side < 0 ? -far : far, t: which, hit: [hx, hy, hz], past: 0 };
    const l = Math.sqrt(of[0] * of[0] + of[1] * of[1] + of[2] * of[2]) || 1; return { d: side / l, t: which, hit: [hx, hy, hz], past: Math.sqrt(Math.max(0, best - (side / l) ** 2)) };
  }, { triangles: T });
}
const hash = (a, b) => { const h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77); return (h ^ (h >>> 15)) >>> 0; };
/** a packed layer as a graphics card reads it: `table`, its cells by place, each { x | y << 16, z | level << 16, which + 1 }, and `values`, each cell's eight corrections */
export function tabled({ cells, values, most }) {
  const count = cells.length / 4, size = 2 ** Math.ceil(Math.log2(2 * count + 1)), table = new Uint32Array(4 * size);
  for (let n = 0; n < count; n++) { const a = (cells[4 * n] | (cells[4 * n + 1] << 16)) >>> 0, b = (cells[4 * n + 2] | (cells[4 * n + 3] << 16)) >>> 0; let s = hash(a, b) & (size - 1); while (table[4 * s + 2]) s = (s + 1) & (size - 1); table[4 * s] = a; table[4 * s + 1] = b; table[4 * s + 2] = n + 1; }
  return { table, values: Float32Array.from(values, (v) => (v * most) / 32767) };
}
/** the corrections that bring field(x, y, z) onto truth(x, y, z), each how far a place is: about `samples` (points of the true surface, flat by 3),
 * as fine as brings them `within`, no finer than `least`; { at(x, y, z), cells, nodes } */
export function detailed(field, truth, samples, { coarse = 0.004, least = 0.00025, within = 5e-5, band = 0.006 } = {}) {
  const levels = Math.round(Math.log2(coarse / least)), nodes = Array.from({ length: levels + 1 }, () => new Map()), leaves = Array.from({ length: levels + 1 }, () => new Map()), size = (l) => coarse / 2 ** l, at = (v, h) => Math.floor(v / h) + HALF;
  const node = (l, i, j, k) => { const id = key(i, j, k), had = nodes[l].get(id); if (had !== undefined) return had; const h = size(l), x = (i - HALF) * h, y = (j - HALF) * h, z = (k - HALF) * h, t = truth(x, y, z), v = t === null ? 0 : t - field(x, y, z); nodes[l].set(id, v); return v; };
  const inCell = (l, x, y, z) => { const h = size(l), u = x / h + HALF, v = y / h + HALF, w = z / h + HALF, i = Math.floor(u), j = Math.floor(v), k = Math.floor(w), a = u - i, b = v - j, c = w - k; let s = 0; for (let e = 0; e < 8; e++) s += (e & 1 ? a : 1 - a) * (e & 2 ? b : 1 - b) * (e & 4 ? c : 1 - c) * node(l, i + (e & 1), j + ((e >> 1) & 1), k + (e >> 2)); return s; };
  // (every place near either surface, from the samples out and wherever the shapes' own skin strays from them)
  const n = samples.length / 3, F = new Float64Array(n), reach = Math.ceil(band / coarse), first = new Map(); for (let q = 0; q < n; q++) { F[q] = field(samples[3 * q], samples[3 * q + 1], samples[3 * q + 2]); const id = key(at(samples[3 * q], coarse), at(samples[3 * q + 1], coarse), at(samples[3 * q + 2], coarse)); (first.get(id) ?? first.set(id, []).get(id)).push(q); }
  const all = new Map(first); for (const id of first.keys()) { const k = id % SPAN, j = Math.floor(id / SPAN) % SPAN, i = Math.floor(id / SPAN / SPAN); for (let a = -reach; a <= reach; a++) for (let b = -reach; b <= reach; b++) for (let c = -reach; c <= reach; c++) { const o = key(i + a, j + b, k + c); if (!all.has(o)) all.set(o, []); } }
  const V = new Float64Array(8), settle = (l, i, j, k, own) => {
    const s = size(l); let most = 0; if (own.length) { for (let e = 0; e < 8; e++) V[e] = node(l, i + (e & 1), j + ((e >> 1) & 1), k + (e >> 2)); for (const q of own) { const a = samples[3 * q] / s + HALF - i, b = samples[3 * q + 1] / s + HALF - j, c = samples[3 * q + 2] / s + HALF - k, lo = (V[0] * (1 - a) + V[1] * a) * (1 - b) + (V[2] * (1 - a) + V[3] * a) * b, hi = (V[4] * (1 - a) + V[5] * a) * (1 - b) + (V[6] * (1 - a) + V[7] * a) * b, e = Math.abs(F[q] + lo * (1 - c) + hi * c); if (e > most) { most = e; if (most > within) break; } } }
    if (most <= within || l === levels) { leaves[l].set(key(i, j, k), [i, j, k]); return; }
    const h = size(l + 1), parts = Array.from({ length: 8 }, () => []), [I, J, K] = [i, j, k].map((v) => 2 * (v - HALF) + HALF); for (const q of own) parts[(at(samples[3 * q], h) - I) + 2 * (at(samples[3 * q + 1], h) - J) + 4 * (at(samples[3 * q + 2], h) - K)]?.push(q); parts.forEach((p, e) => settle(l + 1, I + (e & 1), J + ((e >> 1) & 1), K + (e >> 2), p));
  };
  for (const [id, own] of all) settle(0, Math.floor(id / SPAN / SPAN), Math.floor(id / SPAN) % SPAN, id % SPAN, own);
  // (as it is kept: each cell's place and level, and its eight corners' corrections in 32767ths of the largest)
  const packed = () => {
    const count = leaves.reduce((s, m) => s + m.size, 0), cells = new Uint16Array(4 * count), all = new Float32Array(8 * count); let n = 0;
    leaves.forEach((m, l) => { for (const [i, j, k] of m.values()) { cells.set([i, j, k, l], 4 * n); for (let e = 0; e < 8; e++) all[8 * n + e] = node(l, i + (e & 1), j + ((e >> 1) & 1), k + (e >> 2)); n++; } });
    const most = all.reduce((s, v) => Math.max(s, Math.abs(v)), 1e-9); return { cells, values: Int16Array.from(all, (v) => Math.round((32767 * v) / most)), most, coarse, levels, half: HALF };
  };
  const cells = leaves.map((s) => s.size); return { leaf: (l, i, j, k) => leaves[l].has(key(i + HALF, j + HALF, k + HALF)), packed, cells, nodes: nodes.reduce((s, m) => s + m.size, 0), at: (x, y, z) => { for (let l = levels; l >= 0; l--) { const h = size(l); if (leaves[l].size && leaves[l].has(key(at(x, h), at(y, h), at(z, h)))) return inCell(l, x, y, z); } return 0; } };
}
