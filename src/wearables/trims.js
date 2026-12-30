// A Wearable's trims: the ribbed bands knitted onto its openings, of its fabric doubled. A garment's mesh models its own
// as strips of thin rows folded over themselves, each a UV island at an opening, which neither drape nor fit. Those are
// taken off (unbanded) for their widths, and a band of even rows as wide is knitted onto each opening (banded), fitted with
// the rest, then trued up, one that hangs drawn in to the body and levelled (trued), at rest smaller than the body it grips
// (undersized), and its ribs painted into the look (ribbed). Plain arrays; a mesh as fit.js has it, with each vertex's
// `layers` of fabric and its `bands`.
import { weld } from '../geometry/cloth/asset.js';
import { eachTexel } from './bake.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const long = (a) => Math.hypot(...a), unit = (a) => scale(a, 1 / (long(a) || 1)), at = (p, i) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
const middleOf = (points) => scale(points.reduce(add, [0, 0, 0]), 1 / points.length), median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const mean = (list) => list.reduce((s, x) => s + x, 0) / list.length;
// (0 to 1 from a to b, smoothly)
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// a loop's values each the mean of itself and its two neighbours, `passes` times
const eased = (values, passes) => { let v = values; for (let k = 0; k < passes; k++) v = v.map((x, i) => { const a = v[(i + v.length - 1) % v.length], b = v[(i + 1) % v.length]; return Array.isArray(x) ? scale(add(add(a, x), b), 1 / 3) : (a + x + b) / 3; }); return v; };

// a mesh's openings: each the ring of its rim's vertices, in the order its triangles wind, with the triangle at each step
function rimsOf({ positions, indices }) {
  const { of } = weld(positions), edges = new Map();
  for (let t = 0; t < indices.length; t++) { const u = indices[t], v = indices[t % 3 === 2 ? t - 2 : t + 1], key = [of[u], of[v]].sort((a, b) => a - b).join(); edges.set(key, edges.has(key) ? null : { u, v, triangle: Math.floor(t / 3) }); }
  const from = new Map([...edges.values()].filter(Boolean).map((e) => [of[e.u], e])), rings = [];
  while (from.size) { const ring = []; for (let e = from.values().next().value; e && from.delete(of[e.u]); e = from.get(of[e.v])) ring.push(e); rings.push(ring); }
  return { of, rings };
}

// A garment without its bands: { mesh, bands: [{ middle, width }] }. A band is a UV island at an opening no wider than
// WIDEST, its width its cloth's (its area over its length along the rim: what it folds under itself let out)
const WIDEST = 0.1;
export function unbanded(m) {
  const n = m.positions.length / 3, root = Int32Array.from({ length: n }, (_, i) => i), find = (x) => { while (root[x] !== x) x = root[x] = root[root[x]]; return x; };
  for (let t = 0; t < m.indices.length; t += 3) for (let k = 1; k < 3; k++) root[find(m.indices[t + k])] = find(m.indices[t]);
  const area = new Map(), { rings } = rimsOf(m), taken = new Set();
  for (let t = 0; t < m.indices.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => at(m.positions, m.indices[t + k])), i = find(m.indices[t]); area.set(i, (area.get(i) ?? 0) + long(cross(sub(b, a), sub(c, a))) / 2); }
  const bands = rings.map((ring) => {
    const islands = [...new Set(ring.map((e) => find(e.u)))], length = ring.reduce((s, { u, v }) => s + long(sub(at(m.positions, v), at(m.positions, u))), 0), width = islands.reduce((s, i) => s + area.get(i), 0) / length;
    if (width > WIDEST) return null;
    islands.forEach((i) => taken.add(i));
    return { middle: middleOf(ring.map((e) => at(m.positions, e.u))), width };
  }).filter(Boolean);
  const indices = m.indices.filter((v) => !taken.has(find(v))), kept = [...new Set(indices)], place = new Map(kept.map((v, i) => [v, i])), of = (src, w) => Float64Array.from(kept.flatMap((v) => Array.from(src.subarray(w * v, w * v + w))));
  return { mesh: { ...m, positions: of(m.positions, 3), uvs: of(m.uvs, 2), arms: of(m.arms, 4), indices: indices.map((v) => place.get(v)) }, bands };
}

// The garment with a band knitted onto each opening that had one (the nearest), in rows of its mesh's cell, on down the
// way the cloth ends there. A band: { first, rows, columns }, bandVertex its vertex in column c and row r (0 the seam), on
// the column's side s (0 or 1): each column's vertices are its own, so its ribs run on across them
export const bandVertex = ({ first, rows }, c, r, s = 0) => first + 2 * ((rows + 1) * c + r) + s;
export function banded(m, widths, layers) {
  const n = m.positions.length / 3, { rings } = rimsOf(m), positions = Array.from(m.positions), arms = Array.from(m.arms), indices = Array.from(m.indices), bands = [];
  const lengths = []; for (let t = 0; t < m.indices.length; t++) lengths.push(long(sub(at(m.positions, m.indices[t]), at(m.positions, m.indices[t % 3 === 2 ? t - 2 : t + 1]))));
  const cell = median(lengths);
  for (const ring of widths.length ? rings : []) {
    const middle = middleOf(ring.map((e) => at(m.positions, e.u))), { width } = widths.reduce((a, b) => (long(sub(a.middle, middle)) < long(sub(b.middle, middle)) ? a : b));
    const past = ring.map(({ u, v, triangle: t }) => { const [a, b, c] = [0, 1, 2].map((k) => at(m.positions, m.indices[3 * t + k])); return unit(cross(sub(at(m.positions, v), at(m.positions, u)), cross(sub(b, a), sub(c, a)))); });
    const way = eased(past.map((p, i) => add(p, past[(i + past.length - 1) % past.length])), 4).map(unit), rows = Math.max(1, Math.round(width / cell)), band = { rows, columns: ring.length, first: positions.length / 3 };
    ring.forEach(({ u, v }, c) => {
      for (let r = 0; r <= rows; r++) for (const [w, k] of [[u, c], [v, (c + 1) % ring.length]]) { positions.push(...add(at(m.positions, w), scale(way[k], (width * r) / rows))); arms.push(...m.arms.subarray(4 * w, 4 * w + 4)); }
      for (let r = 0; r < rows; r++) { const [a, b, d, e] = [bandVertex(band, c, r, 1), bandVertex(band, c, r, 0), bandVertex(band, c, r + 1, 0), bandVertex(band, c, r + 1, 1)]; indices.push(...((c + r) % 2 ? [a, b, d, a, d, e] : [a, b, e, b, d, e])); }
    });
    bands.push(band);
  }
  const all = positions.length / 3, uvs = new Float64Array(2 * all); uvs.set(m.uvs);
  return { ...m, positions: Float64Array.from(positions), arms: Float64Array.from(arms), uvs, indices: Uint32Array.from(indices), layers: Float32Array.from({ length: all }, (_, v) => (v < n ? 1 : layers)), bands };
}

// Its bands trued up once fitted: seam and rim even lines, as wide all round, their rows even between. One that
// hangs (HANGS: on down within 30 degrees, as a hem does in the bind pose) lies on the body under it (`body`, a surface as
// { positions, indices }), CLEAR off a string pulled taut round it there, and level along `up`; the cloth above follows,
// easing over EASE. `rides`: how much each place goes with that body, 1 on a hanging band
const CLEAR = 0.01, EASE = 0.12, EVEN = 6, HANGS = Math.cos(Math.PI / 6);
export function trued(m, up, body) {
  const { of, count, near } = m.welded, P = new Float64Array(3 * count), rides = new Float64Array(count);
  of.forEach((i, v) => P.set(at(m.positions, v), 3 * i));
  for (const band of m.bands) {
    const row = (r) => Array.from({ length: band.columns }, (_, c) => of[bandVertex(band, c, r)]), seamAt = row(0), rimAt = row(band.rows);
    let seam = eased(seamAt.map((i) => at(P, i)), EVEN), rim = rimAt.map((i) => at(P, i));
    const width = rim.reduce((s, p, c) => s + long(sub(p, seam[c])), 0) / rim.length, hangs = dot(unit(sub(middleOf(rim), middleOf(seam))), up) < -HANGS, way = hangs ? rim.map(() => scale(up, -1)) : eased(rim.map((p, c) => unit(sub(p, seam[c]))), EVEN).map(unit);
    if (hangs) {
      const height = dot(middleOf(rim), up) + width, string = tautRound(body, seam, up, [height, height - width]);
      const to = eased(seam.map((p) => add(string(p, CLEAR), scale(up, height - dot(string(p, CLEAR), up)))), EVEN), move = to.map((p, c) => sub(p, seam[c]));
      const d = new Float64Array(count).fill(Infinity), by = new Int32Array(count), queue = [...seamAt], own = new Set(Array.from({ length: band.rows }, (_, r) => row(r + 1)).flat());
      seamAt.forEach((i, c) => { d[i] = 0; by[i] = c; });
      while (queue.length) { const i = queue.shift(); for (const j of near[i]) { const dj = d[i] + long(sub(at(P, j), at(P, i))); if (dj < d[j] - 1e-9 && dj < EASE && !own.has(j)) { d[j] = dj; by[j] = by[i]; queue.push(j); } } }
      for (let i = 0; i < count; i++) if (d[i] < EASE) { rides[i] = step(0, 1, 1 - d[i] / EASE); P.set(add(at(P, i), scale(move[by[i]], rides[i])), 3 * i); }
      for (const i of own) rides[i] = 1;
      seam = to;
    }
    rim = seam.map((p, c) => add(p, scale(way[c], width)));
    for (let r = 0; r <= band.rows; r++) row(r).forEach((i, c) => P.set(add(seam[c], scale(sub(rim[c], seam[c]), r / band.rows)), 3 * i));
  }
  const positions = new Float64Array(m.positions.length); of.forEach((i, v) => positions.set(at(P, i), 3 * v));
  return { ...m, positions, rides };
}
// Its skin where it rides on the body under it: of the garment's own (`skin`) and that body's (`under`), { joints, weights }
// each, as much of each as it rides, the four strongest kept
export function riding(m, skin, under) {
  const { of } = m.welded, joints = Float32Array.from(skin.joints), weights = Float32Array.from(skin.weights);
  of.forEach((i, v) => {
    if (!m.rides[i]) return;
    const both = new Map();
    for (const [from, share] of [[skin, 1 - m.rides[i]], [under, m.rides[i]]]) for (let k = 4 * v; k < 4 * v + 4; k++) both.set(from.joints[k], (both.get(from.joints[k]) ?? 0) + share * from.weights[k]);
    const best = [...both].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = best.reduce((s, [, w]) => s + w, 0);
    for (let k = 0; k < 4; k++) { joints[4 * v + k] = best[k]?.[0] ?? 0; weights[4 * v + k] = (best[k]?.[1] ?? 0) / sum; }
  });
  return { joints, weights };
}
// A garment cut over a body as over a dress form: each of its tubes (its body, its sleeves) laid `room` m off the form's
// (its sleeves `sleeves`), and `straight` of the way from there to the taut line a knit hangs in, from where it rests above to the seam of the band
// that ends it, so it spans the small of the back and the waist, neither following them in all the way nor bellying out.
// form: { positions, indices, tubes, over }, `over` ({ positions, indices }) what else is worn under its body, KNIT m off which it is lifted where it would lie nearer, by all of it within a string's SPAN, so no edge between two strings is missed; tubes: how much of each vertex each tube carries; ups: the way up each tube. From
// nothing at a tube's top to all of it NECK m down. LEVEL: m between the strings round it, WAYS round it
const LEVEL = 0.02, NECK = 0.14, WAYS = 96, KNIT = 0.004, SPAN = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];
export function cutOver(m, form, tubes, ups, { room: about, sleeves, straight }) {
  const own = new Set(m.bands.flatMap((band) => Array.from({ length: (band.rows + 1) * band.columns }, (_, k) => m.welded.of[bandVertex(band, k % band.columns, Math.floor(k / band.columns))])));
  const seams = m.bands.map((band) => Array.from({ length: band.columns }, (_, c) => at(m.positions, bandVertex(band, c, 0)))), positions = Float64Array.from(m.positions);
  tubes.forEach((mine, t) => {
    const room = t ? sleeves : about, up = ups[t], on = form.tubes[t], all = [...Array(mine.length).keys()].filter((v) => mine[v] > 0.5 && !own.has(m.welded.of[v])); if (!all.length) return;
    const heights = all.map((v) => dot(at(m.positions, v), up)), top = Math.max(...heights), foot = Math.min(...heights);
    const end = seams.reduce((a, b) => (Math.abs(dot(middleOf(b), up) - foot) + long(sub(middleOf(b), at(m.positions, all[heights.indexOf(foot)]))) < Math.abs(dot(middleOf(a), up) - foot) + long(sub(middleOf(a), at(m.positions, all[heights.indexOf(foot)]))) ? b : a)), low = dot(middleOf(end), up);
    const body = { positions: form.positions, indices: form.indices.filter((_, k) => [0, 1, 2].every((e) => on[form.indices[k - (k % 3) + e]] > 0.5)) }, points = [...new Set(body.indices)].map((v) => at(body.positions, v)).filter((p) => dot(p, up) < top && dot(p, up) > low); if (!points.length) return;
    const middle = middleOf(points), across = unit(cross(up, Math.abs(up[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), ahead = cross(across, up), ways = Array.from({ length: WAYS }, (_, w) => add(scale(across, Math.cos(2 * Math.PI * w / WAYS)), scale(ahead, Math.sin(2 * Math.PI * w / WAYS))));
    const levels = Array.from({ length: Math.max(2, Math.floor((top - low) / LEVEL)) }, (_, k) => top - (k + 0.5) * LEVEL), seam = ringRound(end, middle, across, ahead), last = ways.map((_, w) => seam(2 * Math.PI * w / WAYS));
    // (the form goes all the way round down to the highest of its lowest rim: a string about what hangs below that would cut across)
    const rims = rimsOf(body).rings.map((ring) => ring.map(({ u }) => dot(at(body.positions, u), up))), round = Math.max(...rims.reduce((a, b) => (mean(b) < mean(a) ? b : a)));
    // (how far out the string round the form lies each way at each level, one with no form there as the one above; then down
    // each way the least line over them all to the seam)
    const stringAt = (b, h, off, heights = [h]) => { const string = tautRound(b, points, up, heights), from = add(middle, scale(up, h - dot(middle, up))); return ways.map((way) => { const far = dot(sub(string(add(from, scale(way, 0.001)), off), middle), way); return far > 0.01 ? far : null; }); };
    const worn = !t && form.over?.indices.length ? levels.map((h) => stringAt(form.over, h, KNIT, SPAN.map((s) => h + s * LEVEL))) : null, out = levels.map((h) => { return h < round ? ways.map(() => null) : stringAt(body, h, room); });
    out.forEach((row, k) => row.forEach((r, w) => { row[w] = r ?? out[k - 1]?.[w] ?? last[w]; })); out.push(last); levels.push(low);
    const lines = ways.map((_, w) => { const line = []; levels.forEach((h, k) => { const p = [h, out[k][w]]; while (line.length > 1 && (line.at(-1)[1] - line.at(-2)[1]) * (p[0] - line.at(-2)[0]) >= (p[1] - line.at(-2)[1]) * (line.at(-1)[0] - line.at(-2)[0])) line.pop(); line.push(p); }); return line; });
    const between = ([ha, a], [hb, b], h) => a + (b - a) * Math.min(1, Math.max(0, (ha - h) / (ha - hb || 1))), after = (list, h) => { const k = list.findIndex((y) => y <= h); return Math.max(1, k < 0 ? list.length - 1 : k); };
    const lifted = (w, h) => { if (!worn) return 0; const c = after(levels, h), above = worn[c - 1]?.[w % WAYS] ?? 0, below = worn[c]?.[w % WAYS] ?? above; return between([levels[c - 1], above], [levels[c], below], h); };
    const reach = (w, h) => { const line = lines[(w + WAYS) % WAYS], k = after(line.map(([y]) => y), h), c = after(levels, h), close = between([levels[c - 1], out[c - 1][(w + WAYS) % WAYS]], [levels[c], out[c][(w + WAYS) % WAYS]], h); return Math.max(lifted(w, h), close + (between(line[k - 1], line[k], h) - close) * straight); };
    for (let v = 0; v < mine.length; v++) {
      if (!mine[v] || own.has(m.welded.of[v])) continue;
      const p = at(m.positions, v), d = sub(p, middle), [x, z, h] = [dot(d, across), dot(d, ahead), dot(p, up)], r = Math.hypot(x, z) || 1, turn = (Math.atan2(z, x) / (2 * Math.PI) + 1) * WAYS, w = Math.floor(turn), far = reach(w, h) + (reach(w + 1, h) - reach(w, h)) * (turn - w);
      const move = scale(add(scale(across, x), scale(ahead, z)), (far / r - 1) * mine[v] * step(0, NECK, top - h)); for (let e = 0; e < 3; e++) positions[3 * v + e] += move[e];
    }
  });
  return { ...m, positions };
}
// Its points spread along the cloth where shaping pressed them together, as where a sleeve meets the body: one of a face
// lower than LOW of the median face goes towards the middle of its neighbours, along the cloth alone, so its shape stays;
// its bands and rims hold still
const LOW = 0.6, ROUNDS = 60, PACE = 0.5;
export function spread(m) {
  const { of, count, near } = m.welded, P = new Float64Array(3 * count), banded = onBands(m), still = new Uint8Array(count), sides = new Map();
  of.forEach((i, v) => { P.set(at(m.positions, v), 3 * i); if (banded(v)) still[i] = 1; });
  const faces = Array.from({ length: m.indices.length / 3 }, (_, t) => [0, 1, 2].map((e) => of[m.indices[3 * t + e]])).filter((f) => new Set(f).size === 3);
  for (const f of faces) f.forEach((a, e) => { const b = f[(e + 1) % 3], side = Math.min(a, b) * count + Math.max(a, b); sides.set(side, (sides.get(side) ?? 0) + 1); });
  for (const [side, n] of sides) if (n === 1) still[Math.floor(side / count)] = still[side % count] = 1;
  const seen = (f) => { const [a, b, c] = f.map((i) => at(P, i)), n = cross(sub(b, a), sub(c, a)); return { n, height: long(n) / Math.max(long(sub(b, a)), long(sub(c, b)), long(sub(a, c))) }; };
  const low = LOW * median(faces.map((f) => seen(f).height));
  for (let round = 0; round < ROUNDS; round++) {
    const N = new Float64Array(3 * count), pressed = new Float64Array(count), from = P.slice();
    for (const f of faces) { const { n, height } = seen(f); for (const i of f) { for (let e = 0; e < 3; e++) N[3 * i + e] += n[e]; pressed[i] = Math.max(pressed[i], 1 - height / low); } }
    for (let i = 0; i < count; i++) {
      if (still[i] || !pressed[i]) continue;
      const n = unit(at(N, i)), d = sub(middleOf([...near[i]].map((j) => at(from, j))), at(from, i)), along = sub(d, scale(n, dot(d, n)));
      for (let e = 0; e < 3; e++) P[3 * i + e] += PACE * along[e];
    }
  }
  return { ...m, positions: Float64Array.from(m.positions, (_, k) => P[3 * of[Math.floor(k / 3)] + (k % 3)]) };
}
// how far each vertex is from its bands along the cloth, or from those `starts(vertex)` names: 0 there, easing to 1 EASE m away
export const onBands = (m) => { const on = new Set(m.bands.flatMap((band) => Array.from({ length: (band.rows + 1) * band.columns }, (_, k) => m.welded.of[bandVertex(band, k % band.columns, Math.floor(k / band.columns))]))); return (v) => on.has(m.welded.of[v]); };
export function clearOf(m, starts = onBands(m)) {
  const { of, count, near } = m.welded, P = new Float64Array(3 * count), d = new Float64Array(count).fill(Infinity), queue = [];
  of.forEach((i, v) => P.set(at(m.positions, v), 3 * i));
  of.forEach((i, v) => { if (d[i] && starts(v)) { d[i] = 0; queue.push(i); } });
  while (queue.length) { const i = queue.shift(); for (const j of near[i]) { const dj = d[i] + long(sub(at(P, j), at(P, i))); if (dj < d[j] - 1e-9 && dj < EASE) { d[j] = dj; queue.push(j); } } }
  return Float64Array.from(of, (i) => step(0, 1, Math.min(1, d[i] / EASE)));
}
// how far out a ring of points lies at an angle about `middle`, between its two nearest either side
function ringRound(ring, middle, across, ahead) {
  const at2 = ring.map((p) => { const d = sub(p, middle), [x, z] = [dot(d, across), dot(d, ahead)]; return [(Math.atan2(z, x) + 2 * Math.PI) % (2 * Math.PI), Math.hypot(x, z)]; }).sort((a, b) => a[0] - b[0]);
  return (angle) => { const k = at2.findIndex(([a]) => a >= angle), b = at2[k < 0 ? 0 : k], a = at2[(k < 0 ? at2.length : k || at2.length) - 1], gap = ((b[0] - a[0] + 2 * Math.PI) % (2 * Math.PI)) || 1; return a[1] + (b[1] - a[1]) * (((angle - a[0] + 2 * Math.PI) % (2 * Math.PI)) / gap); };
}
// A string pulled taut round a body within a ring, across `axis` between two heights along it: the convex hull of the body's
// sections there, those farther from the ring's middle than it lies (another limb) left out. Gives where it lies from a point,
// `off` it outward (the point itself where the body has no section), and its girth
const REACH = 1.3;
export function tautRound({ positions, indices }, ring, axis, heights) {
  const middle = middleOf(ring), x = unit(cross(axis, Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), y = cross(axis, x), flat = (p) => { const d = sub(p, middle); return [dot(d, x), dot(d, y)]; };
  const out = REACH * Math.max(...ring.map((p) => Math.hypot(...flat(p)))), cut = [];
  for (let t = 0; t < indices.length; t += 3) {
    const p = [0, 1, 2].map((k) => at(positions, indices[t + k])), h = p.map((q) => dot(q, axis));
    for (const height of heights) for (let k = 0; k < 3; k++) { const j = (k + 1) % 3; if ((h[k] < height) !== (h[j] < height)) { const q = flat(add(p[k], scale(sub(p[j], p[k]), (height - h[k]) / (h[j] - h[k])))); if (Math.hypot(...q) < out) cut.push(q); } }
  }
  cut.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turns = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]) > 0, half = (list) => list.reduce((h, p) => { while (h.length > 1 && !turns(h.at(-2), h.at(-1), p)) h.pop(); h.push(p); return h; }, []).slice(0, -1);
  const hull = [...half(cut), ...half([...cut].reverse())];
  const lies = (p, off) => {
    const q = flat(p), l = Math.hypot(...q), [a, b] = [q[0] / l, q[1] / l];
    for (let k = 0; k < hull.length; k++) {
      const [e, f] = [hull[k], hull[(k + 1) % hull.length]], g = [f[0] - e[0], f[1] - e[1]], det = a * g[1] - b * g[0], r = (e[0] * g[1] - e[1] * g[0]) / det, s = (e[0] * b - e[1] * a) / det;
      if (r > 0 && s >= 0 && s <= 1) return add(p, add(scale(x, a * (r + off - l)), scale(y, b * (r + off - l))));
    }
    return p;
  };
  return Object.assign(lies, { girth: hull.reduce((s, p, k) => { const q = hull[(k + 1) % hull.length]; return s + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0) });
}

// Its rest shape (`relaxed`, as positions) with each band's girth drawn in to `ease` less than where it lies, a taut line
// CLEAR off the body under it, as ribbing is knitted: stretched on, it presses and friction holds it; one that hangs, a
// hem, to `hem` less, or loose round it, so its weight pulls the body of the garment straight, and one that stands, a
// collar, to `collar` less
export function undersized(m, relaxed, { ease, hem, collar }, body, up) {
  const { of, count } = m.welded, P = new Float64Array(3 * count), R = new Float64Array(3 * count);
  of.forEach((i, v) => { P.set(at(m.positions, v), 3 * i); R.set(at(relaxed, v), 3 * i); });
  for (const band of m.bands) {
    const rows = Array.from({ length: band.rows + 1 }, (_, r) => Array.from({ length: band.columns }, (_, c) => of[bandVertex(band, c, r)])), ring = rows[0].map((i) => at(P, i)), middle = middleOf(ring);
    const axis = unit(ring.map((p, c) => cross(sub(p, middle), sub(ring[(c + 1) % ring.length], middle))).reduce(add)), last = middleOf(rows.at(-1).map((i) => at(P, i)));
    const { girth } = tautRound(body, ring, axis, [dot(middle, axis), dot(last, axis)]), own = ring.reduce((s, p, c) => s + long(sub(ring[(c + 1) % ring.length], p)), 0);
    if (!girth) continue;
    const rises = dot(unit(sub(last, middle)), up), less = rises < -HANGS ? hem : rises > 0.5 ? collar : ease, share = Math.min(1, ((1 - less) * (girth + 2 * Math.PI * CLEAR)) / own), rest = middleOf(rows.flat().map((i) => at(R, i))), way = unit(sub(middleOf(rows.at(-1).map((i) => at(R, i))), middleOf(rows[0].map((i) => at(R, i)))));
    for (const i of rows.flat()) { const p = sub(at(R, i), rest); R.set(sub(at(R, i), scale(sub(p, scale(way, dot(p, way))), 1 - share)), 3 * i); }
  }
  return Float32Array.from({ length: relaxed.length }, (_, k) => R[3 * of[Math.floor(k / 3)] + (k % 3)]);
}

// ---- its ribs: a patch of the look a band, RIBS across it repeating, which every column of the band lays its own cells
// over in step with those beside it, so each rib is painted once, sharp, and runs on round the opening. The patches lie
// in a strip of the look of their own (STRIP of its height), the garment's own UVs drawn up out of it
const STRIP = 1 / 8, GAP = 1 / 128, ABOVE = 0.008, BELOW = 0.014;
export function laidOut(m, pitch) {
  if (!m.bands.length) return m;
  const uvs = Float64Array.from(m.uvs), own = m.bands[0].first, v = Array.from({ length: own }, (_, i) => m.uvs[2 * i + 1]), low = Math.min(...v), high = Math.max(...v), place = (i) => at(m.positions, i);
  v.forEach((x, i) => { uvs[2 * i + 1] = GAP + ((x - low) * (1 - STRIP - 2 * GAP)) / (high - low); });
  const patches = m.bands.map((band, k) => {
    const cells = Array.from({ length: band.columns }, (_, c) => [0, band.rows].reduce((s, r) => s + long(sub(place(bandVertex(band, c, r, 1)), place(bandVertex(band, c, r)))) / 2, 0)), girth = cells.reduce((s, l) => s + l, 0);
    const count = Math.round(girth / pitch), rib = girth / count, across = Math.ceil(Math.max(...cells) / rib) + 1, width = long(sub(place(bandVertex(band, 0, band.rows)), place(bandVertex(band, 0, 0))));
    const patch = { left: k / m.bands.length + GAP, wide: 1 / m.bands.length - 2 * GAP, across, rib, tall: ABOVE + width + BELOW };
    let along = 0;
    cells.forEach((l, c) => {
      const from = along / rib - Math.floor(along / rib);
      for (let r = 0; r <= band.rows; r++) [from, from + l / rib].forEach((x, s) => uvs.set([patch.left + (patch.wide * x) / across, 1 - STRIP + (STRIP * (ABOVE + (width * r) / band.rows)) / patch.tall], 2 * bandVertex(band, c, r, s)));
      along += l;
    });
    return patch;
  });
  return { ...m, uvs, patches };
}

// Painted in the colour of the cloth each band is knitted to: raised ribs of plaited stitches, darker between, sinking
// into the seam, with the shadow the band's edge throws there
const DEEP = 0.22, STITCH = 0.65;
const ribHeight = (x, y, rib) => {
  const across = 2 * Math.abs(x - Math.floor(x) - 0.5), strand = 0.5 + 0.5 * Math.cos(2 * Math.PI * (y / (STITCH * rib) + 0.6 * across));
  return DEEP * rib * step(-ABOVE, 0, y) * (1 - across ** 2.5 + (1 - across * across) * (0.28 * strand - 0.25 * Math.exp(-((across / 0.16) ** 2))));
};
// Its raglan seams, as a sweater's sleeves are knitted on: over its back from the collar to under each arm, each a line
// the two parts turn into, with the marks beside it where stitches were taken in (MARK m from it, one every EACH). Painted
// over the look: SEAM m wide, SUNK deep; from NEAR of the collar's half width
const SEAM = 0.002, SUNK = 0.0008, MARK = 0.009, EACH = 0.017, NEAR = 0.8;
export function raglan(look, m, up, ahead) {
  const { size, albedo, normal } = look, across = [1, 0, 0], collar = m.bands.map((band) => Array.from({ length: band.columns }, (_, c) => at(m.positions, bandVertex(band, c, 0)))).reduce((a, b) => (dot(middleOf(b), up) > dot(middleOf(a), up) ? b : a)), n = m.positions.length / 3;
  const ends = [0, 1].map((s) => {
    const arm = (v) => m.arms[4 * v + 2 * s] + m.arms[4 * v + 2 * s + 1], under = [...Array(n).keys()].filter((v) => Math.abs(arm(v) - 0.5) < 0.2).map((v) => at(m.positions, v)).reduce((a, b) => (dot(b, up) < dot(a, up) ? b : a)), side = Math.sign(dot(under, across)), wide = Math.max(...collar.map((p) => side * dot(p, across)));
    return [[side * wide * NEAR, dot(middleOf(collar), up)], [dot(under, across), dot(under, up)]];
  });
  const middle = dot(middleOf(collar), ahead), height = new Float32Array(size * size), drawn = new Uint8Array(size * size);
  eachTexel({ ...m, indices: m.indices.filter((_, t, all) => m.layers[all[t - (t % 3)]] === 1) }, size, (k, c, w) => {
    const p = [across, up, ahead].map((axis) => c.reduce((s, v, j) => s + dot(at(m.positions, v), axis) * w[j], 0));
    drawn[k] = 1; if (p[2] > middle) return;
    for (const [a, b] of ends) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]), way = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], d = [p[0] - a[0], p[1] - a[1]], along = d[0] * way[0] + d[1] * way[1], off = d[0] * way[1] - d[1] * way[0];
      if (along < -SEAM || along > l) continue;
      const step2 = (along / EACH - Math.floor(along / EACH) - 0.5) * EACH, mark = Math.exp(-(((Math.abs(off) - MARK) / 0.0022) ** 2) - (((step2 - 0.5 * (Math.abs(off) - MARK)) / 0.0035) ** 2));
      height[k] += -SUNK * Math.exp(-((off / SEAM) ** 2)) + 0.4 * SUNK * Math.exp(-(((Math.abs(off) - 2.2 * SEAM) / SEAM) ** 2)) - 0.6 * SUNK * mark;
    }
  });
  const pitch = Math.sqrt(m.indices.reduce((s, _, k, I) => (k % 3 ? s : s + long(cross(sub(at(m.positions, I[k + 1]), at(m.positions, I[k])), sub(at(m.positions, I[k + 2]), at(m.positions, I[k]))))), 0) / m.indices.reduce((s, _, k, I) => (k % 3 ? s : s + Math.abs((m.uvs[2 * I[k + 1]] - m.uvs[2 * I[k]]) * (m.uvs[2 * I[k + 2] + 1] - m.uvs[2 * I[k] + 1]) - (m.uvs[2 * I[k + 2]] - m.uvs[2 * I[k]]) * (m.uvs[2 * I[k + 1] + 1] - m.uvs[2 * I[k] + 1]))), 0)) / size;
  const h = (k, o) => (drawn[k + o] ? height[k + o] : height[k]);
  for (let k = size; k < size * (size - 1); k++) if (drawn[k] && (height[k] || h(k, 1) || h(k, -1) || h(k, size) || h(k, -size))) {
    const v = unit([(h(k, -1) - h(k, 1)) / (2 * pitch), (h(k, size) - h(k, -size)) / (2 * pitch), 1]); normal.set(v.map((x) => Math.round((x + 1) * 127.5)), 4 * k);
    for (let e = 0; e < 3; e++) albedo[4 * k + e] *= 1 + 0.22 * Math.min(0, height[k] / SUNK);
  }
  return look;
}
export function ribbed(look, m) {
  const { size, albedo, normal } = look, { of } = m.welded, H = 1e-4;
  m.patches?.forEach((patch, k) => {
    const band = m.bands[k], seam = new Set(Array.from({ length: band.columns }, (_, c) => of[bandVertex(band, c, 0)])), texel = (i) => { const [x, y] = [0, 1].map((e) => Math.min(size - 1, Math.floor(m.uvs[2 * i + e] * size))); return 4 * (y * size + x); };
    const beside = Array.from({ length: m.bands[0].first }, (_, i) => i).filter((i) => seam.has(of[i])).map(texel), colour = [0, 1, 2].map((e) => beside.reduce((s, o) => s + albedo[o + e], 0) / beside.length);
    for (let j = Math.round((1 - STRIP) * size); j < size; j++) for (let i = Math.round((k / m.bands.length) * size); i < Math.round(((k + 1) / m.bands.length) * size); i++) {
      const x = (((i + 0.5) / size - patch.left) / patch.wide) * patch.across, y = (((j + 0.5) / size - (1 - STRIP)) / STRIP) * patch.tall - ABOVE, h = (a, b) => ribHeight(x + a / patch.rib, y + b, patch.rib);
      const across = 2 * Math.abs(x - Math.floor(x) - 0.5), n = unit([(h(-H, 0) - h(H, 0)) / (2 * H), (h(0, H) - h(0, -H)) / (2 * H), 1]), shade = (1 - 0.42 * across ** 4 * step(-ABOVE, 0, y)) * (0.72 + 0.28 * step(-0.75 * ABOVE, -0.35 * ABOVE, y)) * (0.93 + 0.07 * (h(0, 0) / (DEEP * patch.rib)));
      albedo.set([...colour.map((c) => c * shade), 255], 4 * (j * size + i)); normal.set([...n.map((c) => Math.round((c + 1) * 127.5)), 255], 4 * (j * size + i));
    }
  });
  return look;
}
