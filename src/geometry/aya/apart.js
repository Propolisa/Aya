// SPDX-License-Identifier: CC0-1.0
// What each triangle of a character's model is, skin, hair or clothes, where one mesh holds them all: the model is drawn from all round in its own
// textures, what tells a picture's pixels apart (creator/apart.worker.js) is asked of each, and every triangle goes by what most of its pixels are.
/** the kinds a pixel can be, as MediaPipe's multiclass segmenter numbers them; NONE: never seen, nor next to what is */
export const KIND = { background: 0, hair: 1, body: 2, face: 3, clothes: 4, other: 5, NONE: 255 }, isSkin = (k) => k === KIND.body || k === KIND.face || k === KIND.NONE;
/** the ways round a head it is looked at from: turned and tipped, radians */
export const ROUND = [[0, 0], [0.7, 0], [-0.7, 0], [1.5, 0], [-1.5, 0], [2.4, 0], [-2.4, 0], [3.14, 0], [0, 0.45]];
/** a picture of `meshes` [{ P, uv, I, texture: { data, width, height } }] about `at`, `wide` metres of them, looked at from [turn, tip]: { data (RGBA), of (the triangle each pixel shows, counted through them all, or -1) } */
export function pictured(meshes, at, [turn, tip], wide = 0.62, N = 256) {
  const data = new Uint8ClampedArray(4 * N * N), of = new Int32Array(N * N).fill(-1), deep = new Float32Array(N * N).fill(-1e9); for (let i = 0; i < N * N; i++) data.set([70, 72, 78, 255], 4 * i);
  const [c, s, u, v] = [Math.cos(turn), Math.sin(turn), Math.cos(tip), Math.sin(tip)], X = [c, 0, -s], D = [s * u, v, c * u], Y = [-s * v, u, -c * v], dot = (a, x, y, z) => a[0] * x + a[1] * y + a[2] * z; let first = 0;
  for (const { P, uv, I, texture: { data: T, width: w, height: h } } of meshes) {
    const n = P.length / 3, S = new Float32Array(3 * n); for (let i = 0; i < n; i++) { const [x, y, z] = [P[3 * i] - at[0], P[3 * i + 1] - at[1], P[3 * i + 2] - at[2]]; S[3 * i] = (0.5 + dot(X, x, y, z) / wide) * N; S[3 * i + 1] = (0.5 - dot(Y, x, y, z) / wide) * N; S[3 * i + 2] = dot(D, x, y, z); }
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, d] = [3 * I[t], 3 * I[t + 1], 3 * I[t + 2]], [ax, ay, bx, by, dx, dy] = [S[a], S[a + 1], S[b], S[b + 1], S[d], S[d + 1]], area = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax); if (Math.abs(area) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, dx))), x1 = Math.min(N - 1, Math.ceil(Math.max(ax, bx, dx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, dy))), y1 = Math.min(N - 1, Math.ceil(Math.max(ay, by, dy))); if (x0 > x1 || y0 > y1) continue;
      // (lit a little from before and above, as a photograph is)
      const e = [0, 1, 2].map((k) => P[b + k] - P[a + k]), f = [0, 1, 2].map((k) => P[d + k] - P[a + k]), m = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...m) || 1, lit = 0.62 + 0.38 * Math.abs(dot(D, m[0] / l, m[1] / l, m[2] / l));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const q = ((bx - x - 0.5) * (dy - y - 0.5) - (by - y - 0.5) * (dx - x - 0.5)) / area, r = ((dx - x - 0.5) * (ay - y - 0.5) - (dy - y - 0.5) * (ax - x - 0.5)) / area, o = 1 - q - r; if (q < 0 || r < 0 || o < 0) continue; const z = q * S[a + 2] + r * S[b + 2] + o * S[d + 2], i = y * N + x; if (z <= deep[i]) continue;
        const [j, k, g] = [2 * I[t], 2 * I[t + 1], 2 * I[t + 2]], U = q * uv[j] + r * uv[k] + o * uv[g], V = q * uv[j + 1] + r * uv[k + 1] + o * uv[g + 1], p = 4 * ((((Math.floor(V * h) % h) + h) % h) * w + (((Math.floor(U * w) % w) + w) % w)); if (T[p + 3] < 128) continue;
        deep[i] = z; of[i] = first + t / 3; data[4 * i] = lit * T[p]; data[4 * i + 1] = lit * T[p + 1]; data[4 * i + 2] = lit * T[p + 2];
      }
    }
    first += I.length / 3;
  }
  return { data, of, size: N };
}
const NEARLY = 0.72;
/** what each triangle of `meshes` is, a list of KINDs a mesh, by `looks` [{ of, kinds (a KIND a pixel) }]: as most of its pixels are, its neighbours smoothing it, and one never seen as what it joins */
export function sorted(meshes, looks) {
  const n = meshes.reduce((s, m) => s + m.I.length / 3, 0), votes = new Float32Array(6 * n); for (const { of, kinds } of looks) of.forEach((t, i) => { if (t >= 0 && kinds[i]) votes[6 * t + kinds[i]]++; }); let first = 0;
  return meshes.map(({ P, I }) => {
    const count = I.length / 3, ids = new Map(), at = Array.from({ length: P.length / 3 }, (_, v) => { const k = [0, 1, 2].map((e) => Math.round(1e5 * P[3 * v + e])).join(); return ids.get(k) ?? ids.set(k, ids.size).get(k); }), round = Array.from({ length: ids.size }, () => []); for (let t = 0; t < count; t++) for (let k = 0; k < 3; k++) round[at[I[3 * t + k]]].push(t);
    const mine = votes.subarray(6 * first, 6 * (first + count)), beside = (t) => [0, 1, 2].flatMap((k) => round[at[I[3 * t + k]]]), best = (v) => { let b = 1; for (let k = 2; k < 6; k++) if (v[k] > v[b]) b = k; return v[b] ? b : KIND.NONE; }, out = new Uint8Array(count); first += count;
    for (let t = 0; t < count; t++) { const all = [...mine.subarray(6 * t, 6 * t + 6)]; if (all.some(Boolean)) for (const q of beside(t)) for (let k = 1; k < 6; k++) all[k] += 0.35 * mine[6 * q + k]; out[t] = best(all); }
    // (a piece sewn of itself is one thing where nearly all that is seen of it is: a hood to its hem, a mask, a face to its hairline)
    const seen = new Uint8Array(count); for (let from = 0; from < count; from++) {
      if (seen[from]) continue; const piece = [from], sum = new Float64Array(6); seen[from] = 1; for (let i = 0; i < piece.length; i++) { for (let k = 1; k < 6; k++) sum[k] += mine[6 * piece[i] + k]; for (const q of beside(piece[i])) if (!seen[q]) { seen[q] = 1; piece.push(q); } }
      const all = sum.reduce((s, v) => s + v, 0), skin = sum[KIND.face] + sum[KIND.body], [most, how] = [KIND.hair, KIND.clothes, KIND.other].map((k) => [k, sum[k]]).concat([[sum[KIND.face] > sum[KIND.body] ? KIND.face : KIND.body, skin]]).reduce((a, b) => (b[1] > a[1] ? b : a)); if (all && how > NEARLY * all) for (const t of piece) out[t] = most;
    }
    let edge = []; out.forEach((k, t) => k !== KIND.NONE && edge.push(t)); while (edge.length) { const next = []; for (const t of edge) for (const q of beside(t)) if (out[q] === KIND.NONE) { out[q] = out[t]; next.push(q); } edge = next; }
    // (and a piece no picture shows is as most of its mesh)
    const many = new Uint32Array(256); for (const k of out) many[k]++; many[KIND.NONE] = 0; const most = many.indexOf(Math.max(...many)); if (many[most]) out.forEach((k, t) => { if (k === KIND.NONE) out[t] = most; }); return out;
  });
}
/** whether a mesh is plainly skin: it is then left whole, scalp and all, however a picture of it was read here and there */
export const plainSkin = (kinds) => kinds.reduce((s, k) => s + (k === KIND.clothes || k === KIND.other), 0) < 0.1 * kinds.length;
/** the triangles of `indices` whose kind `keeps` */
export const those = (indices, kinds, keeps) => { const out = []; for (let t = 0; t < kinds.length; t++) if (keeps(kinds[t], t)) out.push(indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]); return Uint32Array.from(out); };
