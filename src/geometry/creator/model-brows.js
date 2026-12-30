// A model's painted brows read as hairs: laid one after another along the paint's own grain until they cover the skin as the paint does,
// each a root, a way, one bend and a length, as Aya's own brow hairs are (lashes.js). And the picture without them, for the skin under.
const linear = (v) => ((v /= 255) < 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), encoded = (v) => 255 * (v < 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), LIGHT = [0.2126, 0.7152, 0.0722], between = (xs, ys, x) => { if (x <= xs[0]) return ys[0]; let i = 1; while (i < xs.length - 1 && x > xs[i]) i++; const t = clamp((x - xs[i - 1]) / (xs[i] - xs[i - 1])); return ys[i - 1] + t * (ys[i] - ys[i - 1]); };
const sub = (a, b) => a.map((v, k) => v - b[k]), dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const share = (list, q) => { const s = Float32Array.from(list).sort(); return s[clamp(Math.floor(q * s.length), 0, s.length - 1)]; };
/** how thick a brow hair is (mm), and the box a brow lies in from between the eyes: aside, up, back (metres) */
const WIDE = 0.052, BOX = { aside: [0.002, 0.068], up: [0.004, 0.04], back: -0.022 }, MOST = 5200, BETWEEN = 0.4;
// (a coat has three depths: the lowest hairs in the others' shade and close to the skin, the highest in the light and standing off it: how many, how light, how high)
const COAT = [[0.46, 0.5, 0.12], [0.8, 1.05, 0.3], [1, 1.9, 0.55]];
export const DARKEST = 0.35, LIGHTEST = 2.3;
// (blurred by a gauss of `s` pixels, one way then the other)
function blurred(a, w, h, s) {
  if (s < 0.2) return Float32Array.from(a); const n = Math.ceil(3 * s), g = Array.from({ length: 2 * n + 1 }, (_, i) => Math.exp(-0.5 * ((i - n) / s) ** 2)), all = g.reduce((p, v) => p + v, 0), once = (from, step, lines, long, next) => { const to = new Float32Array(from.length); for (let l = 0; l < lines; l++) for (let i = 0; i < long; i++) { let t = 0; for (let k = -n; k <= n; k++) t += g[k + n] * from[l * next + clamp(i + k, 0, long - 1) * step]; to[l * next + i * step] = t / all; } return to; };
  return once(once(a, 1, h, w, w), w, w, h, 1);
}
// (the largest patch of `on` that hangs together)
function largest(on, weigh, w, h) {
  const seen = new Int32Array(on.length), sums = [0]; for (let i = 0; i < on.length; i++) { if (!on[i] || seen[i]) continue; const id = sums.length, stack = [i]; sums.push(0); seen[i] = id; while (stack.length) { const p = stack.pop(), x = p % w; sums[id] += weigh[p]; for (const q of [x && p - 1, x < w - 1 && p + 1, p >= w && p - w, p < w * (h - 1) && p + w]) if (q !== false && q >= 0 && on[q] && !seen[q]) { seen[q] = id; stack.push(q); } } }
  const best = sums.indexOf(Math.max(...sums)); return Uint8Array.from(seen, (v) => +(best > 0 && v === best));
}
// (the skin's places and ways laid over its picture, for the triangles about one brow)
function patchOf({ positions, normals, uvs, indices }, picture, mid, eyes, side) {
  const P = (i) => [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]], N = (i) => [normals[3 * i], normals[3 * i + 1], normals[3 * i + 2]], frac = (v) => v - Math.floor(v), U = (i) => [frac(uvs[2 * i]) * picture.width, frac(uvs[2 * i + 1]) * picture.height];
  const inside = (i) => { const q = sub(P(i), mid); return q[0] * side > BOX.aside[0] && q[0] * side < BOX.aside[1] && q[1] > BOX.up[0] && q[1] < BOX.up[1] && q[2] > BOX.back && eyes.every((e) => Math.hypot(...sub(P(i), e)) > 0.0145); }, some = [];
  for (let t = 0; t < indices.length; t += 3) { const c = [indices[t], indices[t + 1], indices[t + 2]]; if (c.every(inside)) some.push(c); } if (some.length < 12) return null;
  const near = [0, 1].map((e) => share(some.map((c) => U(c[0])[e]), 0.5)), kept = some.filter((c) => c.every((i) => U(i).every((v, e) => Math.abs(v - near[e]) < 0.2 * picture.width))), all = kept.flatMap((c) => c.map(U)), lo = [0, 1].map((e) => Math.floor(Math.min(...all.map((u) => u[e])))), hi = [0, 1].map((e) => Math.ceil(Math.max(...all.map((u) => u[e])))), w = hi[0] - lo[0], h = hi[1] - lo[1];
  const at = new Float32Array(3 * w * h), way = new Float32Array(3 * w * h), on = new Uint8Array(w * h), sizes = [];
  for (const c of kept) {
    const [a, b, d] = c.map((i) => U(i).map((v, e) => v - lo[e])), [A, B, D] = c.map(P), [NA, NB, ND] = c.map(N), area = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]); if (Math.abs(area) < 1e-6) continue; sizes.push(Math.sqrt(Math.hypot(...cross(sub(B, A), sub(D, A))) / Math.abs(area)));
    for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], d[1]))); y < Math.min(h, Math.ceil(Math.max(a[1], b[1], d[1])) + 1); y++) for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], d[0]))); x < Math.min(w, Math.ceil(Math.max(a[0], b[0], d[0])) + 1); x++) {
      const u = ((x + 0.5 - a[0]) * (d[1] - a[1]) - (y + 0.5 - a[1]) * (d[0] - a[0])) / area, v = ((b[0] - a[0]) * (y + 0.5 - a[1]) - (b[1] - a[1]) * (x + 0.5 - a[0])) / area; if (u < -0.02 || v < -0.02 || u + v > 1.02) continue; const i = y * w + x; on[i] = 1; for (let e = 0; e < 3; e++) { at[3 * i + e] = A[e] + u * (B[e] - A[e]) + v * (D[e] - A[e]); way[3 * i + e] = NA[e] + u * (NB[e] - NA[e]) + v * (ND[e] - NA[e]); }
    }
  }
  return { lo, w, h, at, way, on, mm: 1000 * share(sizes, 0.5) };
}
/** the brows of a model read off its picture: { colour (linear), hairs: [{ root, way, curl, long, wide, tone, rank, side }] (metres; `side` 0 its right), bare: [{ at, width, height, rgb }] what the picture is without them }, or null where it has none.
 * `skin` { positions, normals, uvs, indices } at rest, `eyes` the middles of its eyes, right first, `picture` { data (rgba), width, height }, `random` () => 0 to 1 */
export function browsOf(skin, eyes, picture, random = Math.random) {
  const mid = eyes[0].map((v, e) => (v + eyes[1][e]) / 2), hairs = [], bare = [], colours = [], some = (a, b) => a + (b - a) * random();
  for (const [index, eye] of eyes.entries()) {
    const side = Math.sign(eye[0] - mid[0]), p = patchOf(skin, picture, mid, eyes, side); if (!p) return null; const { w, h, at, way, on, mm, lo } = p, n = w * h, px = (v) => v / mm, blur = (a, s) => blurred(a, w, h, s);
    const c = [0, 1, 2].map((e) => Float32Array.from({ length: n }, (_, i) => linear(picture.data[4 * ((lo[1] + Math.floor(i / w)) * picture.width + lo[0] + (i % w)) + e]))), L = Float32Array.from({ length: n }, (_, i) => dot(LIGHT, c.map((q) => q[i]))), ax = Float32Array.from({ length: n }, (_, i) => (at[3 * i] - mid[0]) * side), ay = Float32Array.from({ length: n }, (_, i) => at[3 * i + 1] - mid[1]);
    // (where the brow is: the largest dark patch over the eye)
    const zone = Uint8Array.from({ length: n }, (_, i) => +(on[i] && ax[i] > 0.004 && ax[i] < 0.066 && ay[i] > 0.009 && ay[i] < 0.037)), usual = share(L.filter((_, i) => zone[i]), 0.75), open = blur(Float32Array.from(L, (v, i) => (zone[i] && v > 0.8 * usual ? v : 0)), px(5)), many = blur(Float32Array.from(L, (v, i) => +(zone[i] && v > 0.8 * usual)), px(5)), about = L.map((_, i) => (many[i] > 0.02 ? open[i] / many[i] : usual));
    const dark = blur(Float32Array.from(L, (v, i) => +(zone[i] && v < 0.9 * about[i])), px(0.6)), patch = largest(Uint8Array.from(dark, (v) => +(v > 0.42)), Float32Array.from(L, (v) => Math.max(0, 1 - v / usual)), w, h), spread = blur(Float32Array.from(patch), px(0.8)), brow = Uint8Array.from(spread, (v) => +(v > 0.04)), edge = blur(Float32Array.from(brow), px(0.5)), inBrow = L.filter((_, i) => brow[i]); if (inBrow.length < 60) return null;
    // (the skin under it, brought in from its edge, the nearest first)
    const free = Float32Array.from({ length: n }, (_, i) => +(on[i] && !brow[i] && ay[i] > 0.006)), under = c.map(() => new Float32Array(n)), got = new Float32Array(n);
    for (const r of [2, 4, 8, 14]) { const g = blur(free, px(r)), q = c.map((k) => blur(k.map((v, i) => v * free[i]), px(r))); for (let i = 0; i < n; i++) { const now = clamp(6 * g[i]) * (1 - got[i]); q.forEach((k, e) => (under[e][i] += (k[i] / (g[i] + 1e-6)) * now)); got[i] += now; } }
    under.forEach((k) => k.forEach((v, i) => (k[i] = v / Math.max(got[i], 1e-6)))); const U = Float32Array.from({ length: n }, (_, i) => dot(LIGHT, under.map((k) => k[i])));
    // (how much of it hair covers, for hair as dark as the darkest paint)
    const deepest = share(inBrow, 0.06), colour = c.map((k) => 0.9 * share(k.filter((_, i) => brow[i] && L[i] <= deepest), 0.5)), lightest = dot(LIGHT, colour); colours.push(colour);
    const goal = blur(Float32Array.from({ length: n }, (_, i) => clamp((U[i] - L[i]) / Math.max(U[i] - lightest, 1e-3)) * clamp(1.5 * edge[i])), 0.5).map((v) => clamp(1.12 * v) ** 1.75);
    // (which way hair runs: along the grain where that is sure, else as brows grow: up at the nose, out along the arch, falling at the end)
    const fine = blur(L, 1.2), slope = (a, i, step) => (a[clamp(i + step, 0, n - 1)] - a[clamp(i - step, 0, n - 1)]) / 2, gx = fine.map((_, i) => slope(fine, i, 1)), gy = fine.map((_, i) => slope(fine, i, w)), [xx, yy, xy] = [gx.map((v) => v * v), gy.map((v) => v * v), gx.map((v, i) => v * gy[i])].map((a) => blur(a, px(0.45))), X = blur(ax, 2), Y = blur(ay, 2), along = ax.filter((_, i) => brow[i]), from = share(along, 0.02), to = share(along, 0.98), far = (i) => clamp((ax[i] - from) / (to - from)), vx = new Float32Array(n), vy = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = 0.5 * Math.atan2(2 * xy[i], xx[i] - yy[i]) + Math.PI / 2, d = [Math.cos(t), Math.sin(t)], up = between([0, 0.12, 0.35, 0.7, 1], [1.3, 0.9, 0.4, 0.02, -0.45], far(i)), out = between([0, 0.12, 0.35], [0.35, 0.7, 1], far(i)), g = [out * slope(X, i, 1) + up * slope(Y, i, 1), out * slope(X, i, w) + up * slope(Y, i, w)], l = Math.hypot(...g) + 1e-12, with_ = d[0] * g[0] + d[1] * g[1], sure = Math.hypot(xx[i] - yy[i], 2 * xy[i]) / (xx[i] + yy[i] + 1e-12), trust = sure * clamp((Math.abs(with_) / l - 0.35) / 0.4) * Math.sign(with_), k = goal[i] + 0.05; vx[i] = k * (d[0] * trust + (0.45 * g[0]) / l); vy[i] = k * (d[1] * trust + (0.45 * g[1]) / l); }
    const VX = blur(vx, px(0.5)), VY = blur(vy, px(0.5)), acc = new Float32Array(n), shown = new Float32Array(n), piled = new Float32Array(n), want = goal.reduce((s, v, i) => s + v * brow[i], 0), chances = new Float32Array(n); let has = 0, all = 0, made = 0;
    const walk = (x, y, long, back) => { const o = []; let hx = 0, hy = 0; for (let k = 0; k < long; k++) { const i = Math.floor(y) * w + Math.floor(x); if (x < 0 || y < 0 || x >= w || y >= h) break; const l = Math.hypot(VX[i], VY[i]) + 1e-9; let dx = (back * VX[i]) / l, dy = (back * VY[i]) / l; if (k) { dx = 0.75 * hx + 0.25 * dx; dy = 0.75 * hy + 0.25 * dy; const m = Math.hypot(dx, dy) + 1e-9; dx /= m; dy /= m; } o.push([x, y]); x += dx; y += dy; hx = dx; hy = dy; if (back > 0 && goal[i] < 0.04 && o.length > 8) break; } return o; };
    for (let tries = 0; tries < 14000 && made < MOST; tries++) {
      if (tries % 60 === 0) { if (has >= 0.985 * want) break; const left = blur(goal.map((v, i) => clamp(v - acc[i]) * brow[i]), 1); all = 0; for (let i = 0; i < n; i++) chances[i] = all += left[i] ** 2; if (!(all > 0)) break; }
      const pick = random() * all; let a = 0, b = n - 1; while (a < b) { const m = (a + b) >> 1; if (chances[m] < pick) a = m + 1; else b = m; } const x = (a % w) + random(), y = Math.floor(a / w) + random(), f = far(a), long = (f > 0.15 ? some(5.5, 8.5) : some(4, 6.5)) * (1 - (0.35 * Math.max(0, f - 0.6)) / 0.4) / mm, back = some(0, 0.8) * long, path = [...walk(x, y, back, -1).reverse(), ...walk(x, y, long - back, 1).slice(1)], cell = ([u, v]) => clamp(Math.floor(v), 0, h - 1) * w + clamp(Math.floor(u), 0, w - 1), dense = path.reduce((s, q) => s + goal[cell(q)], 0) / path.length;
      if (path.length * mm < 2.6 || !path.every((q) => on[cell(q)]) || dense < 0.03 || path.slice(path.length / 5).filter((q) => piled[cell(q)] > 9).length > 0.28 * path.length) continue;
      const laid = new Map(), thick = (WIDE * some(0.75, 1.1)) / mm; path.forEach(([u, v], k) => { const t = k / (path.length - 1), much = thick * between([0, 0.3, 0.75, 1], [0.85, 1, 0.7, 0.15], t), x0 = Math.floor(u - 0.5), y0 = Math.floor(v - 0.5), fx = u - 0.5 - x0, fy = v - 0.5 - y0; for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const qx = x0 + ox, qy = y0 + oy; if (qx < 0 || qy < 0 || qx >= w || qy >= h) continue; laid.set(qy * w + qx, (laid.get(qy * w + qx) ?? 0) + much * (ox ? fx : 1 - fx) * (oy ? fy : 1 - fy)); } });
      let gain = 0; for (const [i, v] of laid) { const now = 1 - (1 - acc[i]) * (1 - clamp(v)); gain += (acc[i] - goal[i]) ** 2 - (now - goal[i]) ** 2; } if (gain <= 0.0012 * path.length) continue;
      for (const [i, v] of laid) { const now = 1 - (1 - acc[i]) * (1 - clamp(v)); if (brow[i]) has += now - acc[i]; acc[i] = now; } path.slice(path.length / 5).forEach((q) => piled[cell(q)]++); made++;
      // (in space: a root, the way it sets out along the skin and one bend, off by least squares over ten places)
      const ten = Array.from({ length: 10 }, (_, k) => { const i = cell(path[Math.round((k * (path.length - 1)) / 9)]); return [at[3 * i], at[3 * i + 1], at[3 * i + 2]]; }), root = ten[0]; let s2 = 0, s3 = 0, s4 = 0; const b1 = [0, 0, 0], b2 = [0, 0, 0]; ten.forEach((q, k) => { const t = k / 9; s2 += t * t; s3 += t ** 3; s4 += t ** 4; q.forEach((v, e) => { b1[e] += t * (v - root[e]); b2[e] += t * t * (v - root[e]); }); }); const det = s2 * s4 - s3 * s3, first = b1.map((v, e) => (v * s4 - b2[e] * s3) / det), bend = b2.map((v, e) => (v * s2 - b1[e] * s3) / det), length = Math.hypot(...first); if (length < 1e-4) continue;
      const depth = random(), [, light, lifts] = COAT.find(([upTo]) => depth <= upTo);
      const tone = clamp((light * between([0.3, 0.8], [1.29, 0.75], dense) - DARKEST) / (LIGHTEST - DARKEST)); for (const [i, v] of laid) shown[i] += clamp(v) * (DARKEST + (LIGHTEST - DARKEST) * tone - shown[i]);
      hairs.push({ root, way: first.map((v) => v / length), curl: bend.map((v) => v / length), long: length, wide: (0.5 * thick * mm) / 1000, tone, lifts, rank: 0, side: index });
    }
    // (between the hairs stays what of the paint they do not cover, each as light as it is drawn: both together are as dark as it was)
    const covered = blur(acc, px(BETWEEN)), lighter = blur(shown, px(BETWEEN)), paint = c.map((k) => blur(k, px(BETWEEN))), rgb = new Uint8Array(3 * n); for (let i = 0; i < n; i++) for (let e = 0; e < 3; e++) { const k = on[i] ? clamp(1.6 * edge[i]) : 0, left = Math.max(0.2 * paint[e][i], Math.min(under[e][i], (paint[e][i] - lighter[i] * colour[e] * DRAWN[e]) / Math.max(1 - covered[i], 0.15))); rgb[3 * i + e] = Math.round(encoded(c[e][i] * (1 - k) + left * k)); } bare.push({ at: lo, width: w, height: h, rgb, cover: has / want });
  }
  // (fewer by the slider takes hairs evenly from all over)
  hairs.forEach((q) => (q.rank = random())); return { colour: colours[0].map((v, e) => (v + colours[1][e]) / 2), hairs, bare };
}
/** the ways a skin faces at its points, where its mesh has none told */
export const skinWays = ({ positions, indices }) => { const N = new Float32Array(positions.length), P = (i) => [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]]; for (let t = 0; t < indices.length; t += 3) { const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]], f = cross(sub(P(b), P(a)), sub(P(c), P(a))); for (const i of [a, b, c]) f.forEach((v, e) => (N[3 * i + e] += v)); } for (let i = 0; i < N.length; i += 3) unit([N[i], N[i + 1], N[i + 2]]).forEach((v, e) => (N[i + e] = v)); return N; };
let kept = null;
/** the brow hairs last read off a model (browsOf's), or null */
export const browsRead = () => kept?.hairs ?? null;
// (hairs drawn over each other look lighter and less red than the paint they are read off: by how much, measured on three brows)
const DRAWN = [0.93, 0.78, 0.7];
/** the colour of the brow hairs last read, linear, or null */
export const browColour = () => kept && kept.colour.map((v, e) => v * DRAWN[e]);
/** a model's brows read, once for a skin and its picture, and kept for the hair to grow from; null where none are painted */
export function readBrows(skin, eyes, picture, paint = null) { if (kept?.of !== picture.data) { let seed = 5; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, got = browsOf({ ...skin, normals: skin.normals ?? skinWays(skin) }, eyes, picture, random); kept = got && { ...got, of: picture.data, picture, paint }; } return kept; }
const bared = new Map();
/** a skin's picture without the brows read off it, for hair to stand on; the picture itself where none were read of it */
export function bareOf(paint) {
  if (!paint || kept?.paint !== paint) return paint; const was = bared.get(paint); if (was) return Object.assign(was, { fine: paint.fine, photo: paint.photo }); const data = new Uint8Array(kept.of), { width, height } = kept.picture, B = globalThis.BABYLON;
  for (const { at: [x, y], width: w, height: h, rgb } of kept.bare) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let e = 0; e < 3; e++) data[4 * ((y + j) * width + x + i) + e] = rgb[3 * (j * w + i) + e];
  const bare = B.RawTexture.CreateRGBATexture(data, width, height, paint.getScene(), true, false, B.Constants.TEXTURE_TRILINEAR_SAMPLINGMODE, B.Constants.TEXTURETYPE_UNSIGNED_BYTE, 0, !!paint.getInternalTexture()?._useSRGBBuffer); Object.assign(bare, { name: `${paint.name} without brows`, gammaSpace: paint.gammaSpace, wrapU: paint.wrapU, wrapV: paint.wrapV, anisotropicFilteringLevel: paint.anisotropicFilteringLevel, fine: paint.fine, photo: paint.photo }); bared.set(paint, bare); return bare;
}
