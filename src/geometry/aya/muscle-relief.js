// SPDX-License-Identifier: CC0-1.0
// The muscles seen through a body's skin (muscle-heads.js) as a height of each of its points, baked once into a few numbers a point: how high it lies at ease, and what each muscle that reaches it adds by its effort, its
// effort squared and its joint's bend. A pose only multiplies them (creator/muscle-relief.js). Skin and fat are an average over the skin about a point: wide where it lies slack, narrower over a tall head.
// The card bakes a body (creator/relief-bake.js); the same is said here in plain steps, to hold it to.
import { add, dot, len, scale, sub } from './vec.js';
import { addressed, REGIONS } from './muscle-heads.js';

export const SLACK = 6.5e-3, TAUT = 4.2e-3, SPREAD = 2.6, LEAST = 1e-4, APART = 0.02;
const CELL = 4e-3, NET = 9, STEPS = 40, WIDER = 1.45, STIFF = 1e-3, RIM = 0.09;
const lerp = (a, b, t) => a + (b - a) * t, soft = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, held = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// (the taller of two, run into each other over `k`, its bend without a jump)
const taller = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + (h * h * h * k) / 6; };

// ---- lines
function solve(rows, b) {
  const n = rows.length, m = b[0].length, w = n + m, A = new Float64Array(n * w); rows.forEach((r, i) => { A.set(r, i * w); A.set(b[i], i * w + n); });
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r * w + c]) > Math.abs(A[p * w + c])) p = r; if (p !== c) for (let k = c; k < w; k++) { const v = A[c * w + k]; A[c * w + k] = A[p * w + k]; A[p * w + k] = v; } for (let r = 0; r < n; r++) { const f = r === c ? 0 : A[r * w + c] / A[c * w + c]; if (f) for (let k = c; k < w; k++) A[r * w + k] -= f * A[c * w + k]; } }
  return b.map((_, i) => Array.from({ length: m }, (_, e) => A[i * w + n + e] / A[i * w + i]));
}
/** a natural cubic line through places, `n` places on it and the share of its length at each */
export function lineThrough(P, n = STEPS) {
  const at = [0]; for (let i = 1; i < P.length; i++) at.push(at[i - 1] + Math.sqrt(len(sub(P[i], P[i - 1])))); const m = P.length, end = at[m - 1]; let bends = P.map(() => [0, 0, 0]);
  if (m > 2) { const A = P.map(() => new Array(m).fill(0)), b = P.map(() => [0, 0, 0]); A[0][0] = A[m - 1][m - 1] = 1; for (let i = 1; i < m - 1; i++) { const h = at[i] - at[i - 1], g = at[i + 1] - at[i]; A[i][i - 1] = h; A[i][i] = 2 * (h + g); A[i][i + 1] = g; b[i] = [0, 1, 2].map((e) => 6 * ((P[i + 1][e] - P[i][e]) / g - (P[i][e] - P[i - 1][e]) / h)); } bends = solve(A, b); }
  const places = Array.from({ length: n }, (_, k) => { const x = (end * k) / (n - 1); let i = 0; while (i < m - 2 && x > at[i + 1]) i++; const h = at[i + 1] - at[i], a = (at[i + 1] - x) / h, b = 1 - a; return [0, 1, 2].map((e) => a * P[i][e] + b * P[i + 1][e] + (((a * a * a - a) * bends[i][e] + (b * b * b - b) * bends[i + 1][e]) * h * h) / 6); });
  const gone = [0]; for (let i = 1; i < n; i++) gone.push(gone[i - 1] + len(sub(places[i], places[i - 1]))); return { places, share: gone.map((v) => v / gone[n - 1]) };
}
// (evenly spaced values joined without overshooting)
function through(P, n) {
  const m = P.length, h = 1 / (m - 1), d = P.slice(1).map((p, i) => scale(sub(p, P[i]), 1 / h)), at = P.map((_, i) => [0, 1, 2].map((e) => {
    if (m === 2) return d[0][e]; if (i > 0 && i < m - 1) { const [a, b] = [d[i - 1][e], d[i][e]]; return a * b <= 0 ? 0 : (2 * a * b) / (a + b); }
    const [a, b] = i ? [d[m - 2][e], d[m - 3][e]] : [d[0][e], d[1][e]], s = (3 * a - b) / 2; return s * a <= 0 ? 0 : a * b <= 0 && Math.abs(s) > 3 * Math.abs(a) ? 3 * a : s; }));
  return Array.from({ length: n }, (_, k) => { const x = k / (n - 1), i = Math.min(m - 2, Math.floor(x / h + 1e-12)), t = (x - i * h) / h, u = 1 - t; return [0, 1, 2].map((e) => (1 + 2 * t) * u * u * P[i][e] + t * u * u * h * at[i][e] + t * t * (3 - 2 * t) * P[i + 1][e] - t * t * u * h * at[i + 1][e]); });
}

// ---- where a place lies on a head: how far off it, and its share along (a sheet: along and across)
const bump = (r2) => (r2 > 0 ? 0.5 * r2 * Math.log(r2) : 0);
/** a sheet's net on the skin { on, weights, middle }, from which any place near it is told its share along and across */
export function netOf({ begins, ends, mid, face }, { places: P, ways: N }) {
  const [A, Z, M] = [begins, ends, mid].map((q) => (q.length ? through(q, NET) : null)), net = [], of = []; for (let j = 0; j < NET; j++) lineThrough(M ? [A[j], M[j], Z[j]] : [A[j], Z[j]], NET).places.forEach((p, i) => { net.push(p); of.push([i / (NET - 1), j / (NET - 1)]); });
  const drawn = net.map(([x, y, z]) => { let best = 0, least = Infinity; for (let i = 0; i < P.length / 3; i++) { const r = (P[3 * i] - x) ** 2 + (P[3 * i + 1] - y) ** 2 + (P[3 * i + 2] - z) ** 2; if (r > least * least) continue; const l = Math.sqrt(r) + 0.03 * (1 - Math.min(1, Math.max(-1, N[3 * i] * face[0] + N[3 * i + 1] * face[1] + N[3 * i + 2] * face[2]))); if (l < least) { least = l; best = i; } } return [P[3 * best] - x, P[3 * best + 1] - y, P[3 * best + 2] - z]; });
  // (what takes the net onto the skin evened over it, or it would follow every point it met)
  const S = 1.3, K = Array.from({ length: 11 }, (_, k) => Math.exp((-0.5 * (k - 5) ** 2) / S ** 2)), sum = K.reduce((a, b) => a + b), hold = (i) => Math.min(NET - 1, Math.max(0, i)), over = (get) => net.map((_, q) => { const i = q % NET, j = (q - i) / NET; return [0, 1, 2].map((e) => K.reduce((s, w, k) => s + w * get(i, j, k - 5)[e], 0) / sum); }), one = over((i, j, k) => drawn[NET * hold(j + k) + i]), two = over((i, j, k) => one[NET * j + hold(i + k)]), on = net.map((p, q) => add(p, two[q]));
  const n = on.length, middle = [0, 1, 2].map((e) => on.reduce((s, p) => s + p[e], 0) / n), rows = Array.from({ length: n + 4 }, (_, r) => Array.from({ length: n + 4 }, (_, c) => (r < n && c < n ? bump(dot(sub(on[r], on[c]), sub(on[r], on[c]))) + (r === c ? STIFF : 0) : r >= n && c >= n ? 0 : [1, ...sub(on[Math.min(r, c)], middle)][Math.max(r, c) - n]))), w = solve(rows, [...of.map((v) => [...v]), ...Array.from({ length: 4 }, () => [0, 0])]);
  return { on, weights: w, middle };
}
const rise = (x, over, sharp) => Math.sin((held(x / over, 0, 1) * Math.PI) / 2) ** Math.max(1, sharp);
/** each kind of head: `lies` where a place lies on it, the first how far off, and `high` how high its skin is there at an effort and a bend */
const KINDS = {
  head: {
    lies: ({ line: { places: C, share } }, x, y, z) => { let far = 9, along = 0; for (let i = 0; i < C.length - 1; i++) { const [a, b] = [C[i], C[i + 1]], ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2], t = held((px * ux + py * uy + pz * uz) / (ux * ux + uy * uy + uz * uz), 0, 1), d = Math.hypot(px - t * ux, py - t * uy, pz - t * uz); if (d < far) { far = d; along = lerp(share[i], share[i + 1], t); } } return [far, along, 0]; },
    high: (h, [d, s], e, bend) => { const top = held(h.top + h.slide[0] * bend + h.slide[1] * e, 0.15, 0.85), q = held(s < top ? s / top : (1 - s) / (1 - top), 0, 1), swell = Math.sin((q * Math.PI) / 2) ** 2, tall = lerp(...h.proud, e) + h.flex[0] * bend + h.flex[1] * bend * e, wide = lerp(h.wide[s < top ? 0 : 2], h.wide[1], swell) * (1 - 0.08 * e); return -h.deep + (tall + h.deep) * swell ** lerp(...h.sharp, e) - h.round * (d / wide) ** 2; },
  },
  sheet: {
    lies: ({ net: { on, weights: w, middle }, reach }, x, y, z) => { let far = Infinity; for (const p of on) far = Math.min(far, (p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2); far = Math.sqrt(far); if (far >= reach) return [far, 0, 0]; const n = on.length, q = [1, x - middle[0], y - middle[1], z - middle[2]]; let a = 0, b = 0; for (let i = 0; i < n; i++) { const p = on[i], k = bump((p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2); a += k * w[i][0]; b += k * w[i][1]; } for (let i = 0; i < 4; i++) { a += q[i] * w[n + i][0]; b += q[i] * w[n + i][1]; } return [far, a, b]; },
    high: (h, [d, a, c], e) => (d >= h.reach ? -APART : lerp(-h.deep + (lerp(...h.proud, e) + h.deep) * rise(1 - c, ...h.low) * rise(c, ...h.high) * rise(a + h.from, ...h.start) * rise(1.04 - a, ...h.end), -APART, soft(0.45, 1, d / h.wide[1]))),
  },
  cushion: {
    lies: (h, x, y, z) => { const q = sub([x, y, z], h.middle), a = dot(q, h.across), c = dot(q, h.up), away = len(sub(sub(q, scale(h.across, a)), scale(h.up, c))); return [len(q) + 4 * Math.max(0, away - 0.03), ((a / h.size[0]) ** 4 + (c / h.size[1]) ** 4 + 1e-12) ** 0.25, 0]; },
    high: (h, [, s], e) => -h.deep + (lerp(...h.proud, e) + h.deep) * (1 - soft(0.35, 1.12, s)) - 0.02 * Math.max(0, s - 1.12),
  },
};
const offOf = (h, lie) => (h.kind === 'sheet' ? 0.9 * Math.max(0, lie[0] - 0.012) : lie[0]);

// ---- an artist's hand on it: Definition how deep the lines are and how firm the skin, Muscle by Area how tall that area's heads stand, Fat by Area how much lies over them. At 0 a fit person, halfway between lean and soft
const EASE = [0.25, 0.2], WORK = [0.45, 0.3];
/** how a region is drawn by a body's controls: { lean at ease and at work, tall a share of its heights } */
export function drawnBy(controls, { area, fat = area }) {
  const at = (k) => controls?.[k] ?? 0, lies = at('weight') + at(`fat${fat}`), firm = at('definition') - lies, muscle = at('muscle') + at(`muscle${area}`);
  return { lean: [EASE, WORK].map(([a, b]) => held(a + b * firm, 0.02, 0.9)), tall: held(1 + 0.5 * muscle - 0.35 * lies, 0, 2.5) };
}
/** how much of the lower half of a chest's muscle is seen: `breast` 0 to 1 hides it, and so does Bust */
export const lowerSeen = (breast, controls) => 1 - held(breast + 2 * Math.max(0, controls?.bust ?? 0), 0, 1);

/** all of a body's controls that its relief hangs on, as one word */
export const drawnAs = (controls, breast) => JSON.stringify([Object.values(REGIONS).map((r) => drawnBy(controls, r)), lowerSeen(breast, controls)]);

/** the muscles' names in the order a bake numbers them, the left side's, then the right's */
export const MUSCLES = ['Biceps', 'Brachialis', 'Triceps', 'Deltoid Front', 'Deltoid Middle', 'Deltoid Back', 'Brachioradialis', 'Forearm Extensors', 'Forearm Flexors', 'Pectoral', 'Latissimus', 'Trapezius', 'Blade', 'Blade Edge', 'Lower Back', 'Abdomen', 'Glute', 'Quadriceps', 'Hamstrings', 'Calf', 'Calf Lower'];
// (heads that work as one are baked as one, for where they run into each other they are less than their sum)
const ALSO = { Biceps: ['Biceps Long', 'Biceps Short'], Triceps: ['Triceps Long', 'Triceps Side', 'Triceps Inner'], Blade: ['Infraspinatus'], 'Blade Edge': ['Teres'] };
/** a muscle's effort by its name, or by the names an arm's own efforts give it and its heads */
export const effortIn = (efforts, muscle) => Math.max(0, ...[muscle, ...(ALSO[muscle] ?? [])].map((n) => efforts?.[n] ?? 0));

// (most measures of a muscle's shape change markedly up to 30% of its full effort and little above: Hodges et al. 2003, Muscle Nerve 27:682, six muscles of the arm, shin and belly, only the abstract read. That nine tenths
// show by there, and in this curve, is chosen)
const EARLY = 0.13;
/** how much of what a muscle's full effort shows is seen at an effort */
export const seenAt = (effort) => (1 - Math.exp(-effort / EARLY)) / (1 - Math.exp(-1 / EARLY));

// ---- what is baked from
/** a skin's places by cells `size` wide: { order, start, low, dims, size }, `start` where a cell's begin in `order` */
export function gridOf(places, size) {
  const n = places.length / 3, low = [0, 1, 2].map((e) => { let m = Infinity; for (let i = e; i < places.length; i += 3) m = Math.min(m, places[i]); return m - 1e-4; }), dims = [0, 1, 2].map((e) => { let m = -Infinity; for (let i = e; i < places.length; i += 3) m = Math.max(m, places[i]); return Math.floor((m - low[e]) / size) + 1; });
  const [a, b, c] = low, cell = (i) => (Math.floor((places[3 * i] - a) / size) * dims[1] + Math.floor((places[3 * i + 1] - b) / size)) * dims[2] + Math.floor((places[3 * i + 2] - c) / size), start = new Uint32Array(dims[0] * dims[1] * dims[2] + 1), order = new Uint32Array(n); for (let i = 0; i < n; i++) start[cell(i) + 1]++; for (let k = 1; k < start.length; k++) start[k] += start[k - 1]; const next = start.slice(); for (let i = 0; i < n; i++) order[next[cell(i)]++] = i; return { order, start, low, dims, size };
}
/** one place a cell of a skin { places, ways } given as its parts, four numbers a point, between its wrists, neck and ankles */
export function thinned(parts, joints) {
  const seen = new Set(), P = [], N = [], [wrist, neck, ankle] = [Math.abs(joints('LeftHand')[0]) + 0.03, joints('Neck')[1] + 0.09, (joints('LeftFoot')?.[1] ?? -9) - 0.05];
  for (const { places: p, ways: w } of parts) for (let i = 0; i < p.length; i += 4) { const [x, y, z] = [p[i], p[i + 1], p[i + 2]]; if (Math.abs(x) > wrist || y > neck || y < ankle) continue; const k = (((Math.floor(x / CELL) + 2048) * 4096 + Math.floor(y / CELL) + 2048) * 4096 + Math.floor(z / CELL) + 2048) * 8 + (w[i] > 0) + 2 * (w[i + 1] > 0) + 4 * (w[i + 2] > 0); if (!seen.has(k)) { seen.add(k); P.push(x, y, z); N.push(w[i], w[i + 1], w[i + 2]); } }
  return { places: Float32Array.from(P), ways: Float32Array.from(N) };
}
/** what a body's relief is baked from: its skin thinned and in its grid's order, and each region of each side with its heads' own numbers. `joints` a place by its short name; `of` the regions wanted */
export function laidOut(parts, joints, { size = 1, of = Object.keys(REGIONS), ...drawn } = {}) {
  const thin = thinned(parts, joints), grid = gridOf(thin.places, SPREAD * SLACK), inOrder = (a) => { const out = new Float32Array(a.length); grid.order.forEach((v, i) => { for (let e = 0; e < 3; e++) out[3 * i + e] = a[3 * v + e]; }); return out; }, skin = { places: inOrder(thin.places), ways: inOrder(thin.ways) };
  const own = (h) => (h.kind === 'head' ? { ...h, wide: h.wide.map((v) => v * size * WIDER), line: lineThrough(h.at) } : h.kind === 'sheet' ? { ...h, reach: h.wide[1] + 0.01, net: netOf(h, skin) } : h);
  const regions = [1, -1].flatMap((side) => { const address = addressed(skin, joints, side); return of.map((name) => { const groups = REGIONS[name].heads(address).map((g) => ({ blend: g.blend, heads: g.heads.map(own) })), all = groups.flatMap((g) => g.heads.flatMap((h) => h.at)), edge = (f, by) => [0, 1, 2].map((e) => f(...all.map((p) => p[e])) + by); return { name, side, groups, low: edge(Math.min, -RIM), high: edge(Math.max, RIM) }; }); });
  return drawnAnew({ skin, grid, regions, hip: joints('Hips')[1] }, drawn);
}
/** the same body's as an artist's controls draw it: where its heads lie stays as it was found */
export function drawnAnew({ skin, grid, regions, hip }, { controls = null, breast = 0 } = {}) {
  const lower = lowerSeen(breast, controls); return { skin, grid, hip, regions: regions.map((r) => ({ ...r, ...drawnBy(controls, REGIONS[r.name]), groups: r.groups.map((g) => ({ ...g, heads: g.heads.flatMap((h) => (!h.under ? [h] : lower > 0.01 ? [{ ...h, proud: h.proud.map((v) => v * lower) }] : [])) })) })) };
}
/** the heights asked of each place: at ease, all bent, and each muscle at half its effort, at full, and at full and bent */
export const ASKED = 2 + 3 * MUSCLES.length;
const asks = Array.from({ length: ASKED }, (_, k) => (k < 2 ? { muscle: null, effort: 0, bend: k } : { muscle: MUSCLES[Math.floor((k - 2) / 3)], effort: (k - 2) % 3 ? 1 : 0.5, bend: +((k - 2) % 3 === 2) }));
// (a place's height as `ask` { effort(muscle), bend } has it, before skin and fat)
const inside = (r, x, y, z) => x * r.side > -0.03 && [x, y, z].every((v, e) => v > r.low[e] && v < r.high[e]);
function rawAt(regions, x, y, z, questions) {
  const out = new Float32Array(questions.length); for (const r of regions) {
    if (!inside(r, x, y, z)) continue; const heads = r.groups.flatMap((g) => g.heads), lie = heads.map((h) => KINDS[h.kind].lies(h, x, y, z)), off = heads.map((h, j) => offOf(h, lie[j]) / h.wide[1]), near = 1 - off.reduce((n, d) => n * soft(0.9, 2.2, d), 1); if (near <= 0) continue; const share = off.map((d) => Math.exp(-((d / 1.3) ** 2))), whole = share.reduce((a, b) => a + b, 1e-9);
    // (where two regions meet their heights add, but only the deeper of two hollows counts)
    questions.forEach(({ effort, bend }, k) => {
      const e = heads.map((h) => effort(h.effort)), own = lerp(...r.lean, Math.min(1, share.reduce((s, w, j) => s + w * e[j], 0) / whole)), blend = lerp(0.013, 0.007, own); let h = -lerp(0.0008, 0.007, own), j = 0;
      for (const g of r.groups) { let m = null; for (const one of g.heads) { const v = KINDS[one.kind].high(one, lie[j], e[j], bend); m = m === null ? v : taller(m, v, g.blend); j++; } h = taller(h, m, blend); } const a = out[k], b = r.tall * near * h; out[k] = a < 0 && b < 0 ? Math.min(a, b) : a + b; });
  } return out;
}
const rawOf = ({ skin: { places: P }, regions }, questions) => Array.from({ length: P.length / 3 }, (_, i) => rawAt(regions, P[3 * i], P[3 * i + 1], P[3 * i + 2], questions));
/** heights evened under skin and fat at a place: for each question its height and slope */
function evenedAt({ skin: { places: P, ways: N }, grid: { start, low, dims, size } }, raw, [x, y, z], [a, b, c], count) {
  const who = [], cell = [x, y, z].map((v, e) => Math.floor((v - low[e]) / size)); for (let i = cell[0] - 1; i <= cell[0] + 1; i++) for (let j = cell[1] - 1; j <= cell[1] + 1; j++) for (let k = cell[2] - 1; k <= cell[2] + 1; k++) { if ([i, j, k].some((v, e) => v < 0 || v >= dims[e])) continue; const at = (i * dims[1] + j) * dims[2] + k; for (let v = start[at]; v < start[at + 1]; v++) { const d = [P[3 * v] - x, P[3 * v + 1] - y, P[3 * v + 2] - z], r2 = dot(d, d), same = N[3 * v] * a + N[3 * v + 1] * b + N[3 * v + 2] * c; if (same > 0 && r2 < (SPREAD * SLACK) ** 2) who.push({ v, d, w: [SLACK, TAUT].map((s) => (r2 < (SPREAD * s) ** 2 ? same * Math.exp((-0.5 * r2) / s ** 2) : 0)) }); } }
  const sums = [0, 1].map((s) => who.reduce((t, q) => t + q.w[s], 0)); if (!sums[1]) return null;
  return Array.from({ length: count }, (_, k) => { const [slack, taut] = [SLACK, TAUT].map((wide, s) => { let h = 0; for (const q of who) h += (q.w[s] * raw[q.v][k]) / sums[s]; const g = [0, 0, 0]; for (const q of who) { const m = (q.w[s] * (raw[q.v][k] - h)) / (sums[s] * wide ** 2); for (let e = 0; e < 3; e++) g[e] += m * q.d[e]; } const o = g[0] * a + g[1] * b + g[2] * c; return [h, g[0] - o * a, g[1] - o * b, g[2] - o * c]; }), t = soft(0.004, 0.012, slack[0]); return slack.map((v, e) => lerp(v, taut[e], t)); });
}
/** the whole formula at places in a pose, for checks: `effort(muscle)`, `bend` 0 to 1 */
export function wholeAt(layout, { places, ways }, effort, bend) { const raw = rawOf(layout, [{ effort, bend }]); return Array.from({ length: places.length / 4 }, (_, i) => evenedAt(layout, raw, places.subarray(4 * i, 4 * i + 3), ways.subarray(4 * i, 4 * i + 3), 1)?.[0] ?? [0, 0, 0, 0]); }

// ---- packed for the card
const view = new DataView(new ArrayBuffer(4)), half = (v) => { view.setFloat32(0, v); const b = view.getUint32(0), e = ((b >> 23) & 255) - 112, s = (b >>> 16) & 0x8000; return e <= 0 ? s : e >= 31 ? s | 0x7bff : s | (e << 10) | ((b >> 13) & 0x3ff); }, two = (a, b) => (half(a) | (half(b) << 16)) >>> 0, packed = (q) => [two(1e3 * q[0], q[1]), two(q[2], q[3])];
/** numbers a place in `base` and in each of its `lists` of muscles, 4 bytes each */
export const BASE = 6, LISTED = 7;
/** a part's own places { places, ways } (four a point) told what a pose multiplies: `base` for each a muscle reaches: which it is, where its list begins (with whether a knee bends it, and whether it is on the right), then its ease and bend; `lists` a muscle's number in MUSCLES (the right side's after the left's) and what it adds. Heights in millimetres, two to a number; null where nothing reaches it */
export function bakedFor(layout, { places, ways }) {
  const raw = (layout.raw ??= rawOf(layout, asks.map((q) => ({ effort: (m) => (m === q.muscle ? q.effort : 0), bend: q.bend })))), n = places.length / 4, base = [], lists = [], less = (a, b) => a.map((v, i) => v - b[i]);
  for (let i = 0; i < n; i++) {
    const p = places.subarray(4 * i, 4 * i + 3), at = evenedAt(layout, raw, p, ways.subarray(4 * i, 4 * i + 3), ASKED); if (!at) continue; const ease = at[0], bend = less(at[1], ease), some = [];
    MUSCLES.forEach((_, m) => { const mid = less(at[2 + 3 * m], ease), full = less(at[3 + 3 * m], ease), bent = less(less(less(at[4 + 3 * m], ease), full), bend); if (Math.max(Math.abs(mid[0]), Math.abs(full[0]), Math.abs(bent[0])) > LEAST) some.push([m + (p[0] < 0 ? MUSCLES.length : 0), ...packed(mid.map((v, e) => 4 * v - full[e])), ...packed(full.map((v, e) => 2 * v - 4 * mid[e])), ...packed(bent)]); });
    if (!some.length && Math.abs(ease[0]) < 2e-5 && Math.abs(bend[0]) < 2e-5) continue; base.push(i, lists.length / LISTED + (p[1] < layout.hip ? 0x80000000 : 0) + (p[0] < 0 ? 0x40000000 : 0), ...packed(ease), ...packed(bend)); some.forEach((q) => lists.push(...q));
  }
  if (!base.length) return null; base.push(n, lists.length / LISTED, 0, 0, 0, 0); return { base: Uint32Array.from(base), lists: Uint32Array.from(lists.length ? lists : new Array(LISTED).fill(0)) };
}
