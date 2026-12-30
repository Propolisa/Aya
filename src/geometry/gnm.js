// GNM's head as the app has it (public/models/gnm-identity.bin, scripts/gnm-identity.mjs; GNM Head, Google LLC, Apache 2.0): its mean,
// and how people differ from it, the strongest direction first. All of them, or the strongest alone, read from the file's start.
export const FEW = 64;
const loading = new Map();
async function read(url, few) {
  const get = async (range) => { const r = await fetch(url, range && { headers: { Range: `bytes=${range}` } }); if (!r.ok) throw new Error(`GNM's head: ${r.status}`); return { bytes: new Uint8Array(await r.arrayBuffer()), part: r.status === 206 }; };
  const headOf = (b) => { const l = new DataView(b.buffer).getUint32(0, true); return { head: JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + l))), start: (4 + l + 3) & ~3 }; };
  let { bytes } = few ? await get(`0-${2 ** 16 - 1}`) : await get(); const { head, start } = headOf(bytes), { shape, vertices } = head, count = few ? Math.min(few, head.order.length) : head.order.length, end = start + shape.directions.at + 6 * vertices * count;
  if (bytes.length < end) { const more = await get(`${bytes.length}-${end - 1}`); if (more.part) { const all = new Uint8Array(end); all.set(bytes); all.set(more.bytes, bytes.length); bytes = all; } else bytes = more.bytes; }
  const of = (name, T, length = shape[name].length) => new T(bytes.slice(start + shape[name].at, start + shape[name].at + T.BYTES_PER_ELEMENT * length).buffer);
  return { vertices, count, order: head.order, most: head.most, mean: of('mean', Float32Array), skin: of('skin', Uint16Array), eyes: of('eyes', Uint16Array), marks: of('marks', Uint16Array), directions: of('directions', Int16Array, 3 * vertices * count) };
}
/** GNM's head with all its directions, or with the strongest `few` */
export const loadGnm = (few = 0, url = '/models/gnm-identity.bin') => { const key = `${url} ${few}`; if (!loading.has(key)) loading.set(key, read(url, few).catch((e) => { loading.delete(key); throw e; })); return loading.get(key); };
// (how far from any landmark, metres, a head is told by no face, and how often what is guessed there is evened out; those behind its jaw and down its neck, neither in front nor as high as its ears, no picture of a face shows)
const UNTOLD = [0.02, 0.04], EVENED = 40, FRONT = 0.07, ABOVE = 0.24, NECK = [0.2, 0.235]; const loose = new WeakMap();
function looseIn(gnm) {
  if (loose.has(gnm)) return loose.get(gnm); const { mean: M, skin } = gnm, marks = Array.from(gnm.marks).filter((m) => M[3 * m + 2] > FRONT || M[3 * m + 1] > ABOVE), by = new Map(), join = (a, b) => (by.get(a) ?? by.set(a, new Set()).get(a)).add(b); for (let t = 0; t < skin.length; t += 3) for (let k = 0; k < 3; k++) { join(skin[t + k], skin[t + ((k + 1) % 3)]); join(skin[t + ((k + 1) % 3)], skin[t + k]); }
  const out = []; for (const [v, beside] of by) { let near = Infinity; for (const m of marks) near = Math.min(near, (M[3 * v] - M[3 * m]) ** 2 + (M[3 * v + 1] - M[3 * m + 1]) ** 2 + (M[3 * v + 2] - M[3 * m + 2]) ** 2); const u = Math.max(0, Math.min(1, (Math.sqrt(near) - UNTOLD[0]) / (UNTOLD[1] - UNTOLD[0]))); if (u) out.push({ v, much: u * u * (3 - 2 * u), beside: [...beside] }); } loose.set(gnm, out); return out;
}
/** a head's points `P` with what sets it apart from the mean head evened out where no landmark tells of it: down its neck and over its back, where GNM's directions stand up in spikes */
export function evened(P, gnm) {
  const { mean: M } = gnm, D = P.map((x, i) => x - M[i]), places = looseIn(gnm), next = new Float32Array(3 * places.length);
  // (its neck the mean one, as large as its own jaw is wide: what a picture shows of one is no measure of how deep it goes)
  const wide = (A) => { let w = 0; for (let v = 0; v < M.length; v += 3) if (M[v + 1] > NECK[1] && M[v + 1] < NECK[1] + 0.015 && M[v + 2] > -0.02 && Math.abs(M[v]) < 0.07) w = Math.max(w, Math.abs(A[v])); return w; }, size = Math.max(0.9, Math.min(1.12, wide(P) / wide(M))), at = (v, e) => (size - 1) * (M[3 * v + e] - (e === 1 ? NECK[1] : 0)), top = places.filter(({ v }) => Math.abs(M[3 * v + 1] - NECK[1]) < 0.012), shift = [0, 1, 2].map((e) => (e ? top.reduce((s, { v }) => s + D[3 * v + e] - at(v, e), 0) / Math.max(1, top.length) : 0));
  for (const { v, much } of places) { const u = Math.max(0, Math.min(1, (NECK[1] - M[3 * v + 1]) / (NECK[1] - NECK[0]))), by = much * u * u * (3 - 2 * u); if (by) for (let e = 0; e < 3; e++) D[3 * v + e] += by * (at(v, e) + shift[e] - D[3 * v + e]); }
  for (let turn = 0; turn < EVENED; turn++) { places.forEach(({ v, much, beside }, i) => { for (let e = 0; e < 3; e++) { let s = 0; for (const b of beside) s += D[3 * b + e]; next[3 * i + e] = D[3 * v + e] + much * (s / beside.length - D[3 * v + e]); } }); places.forEach(({ v }, i) => { for (let e = 0; e < 3; e++) D[3 * v + e] = next[3 * i + e]; }); }
  return D.map((d, i) => d + M[i]);
}
/** its points of an identity, `by` a coefficient for each of GNM's directions in GNM's own order */
export function personOf(gnm, by) {
  const { mean, directions, order, most, count } = gnm;
  const P = Float32Array.from(mean), n = P.length; for (let k = 0; k < count; k++) { const c = ((by[order[k]] ?? 0) * most[k]) / 32767; if (c) for (let i = 0, at = k * n; i < n; i++) P[i] += c * directions[at + i]; } return evened(P, gnm);
}
/** points and triangles as a mesh with its corners' normals: { positions, normals, indices } */
export function meshOf(positions, indices) {
  const N = new Float32Array(positions.length); for (let t = 0; t < indices.length; t += 3) { const [a, b, c] = [3 * indices[t], 3 * indices[t + 1], 3 * indices[t + 2]], u = [0, 1, 2].map((e) => positions[b + e] - positions[a + e]), w = [0, 1, 2].map((e) => positions[c + e] - positions[a + e]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (const v of [a, b, c]) for (let e = 0; e < 3; e++) N[v + e] += n[e]; }
  for (let v = 0; v < N.length; v += 3) { const l = Math.hypot(N[v], N[v + 1], N[v + 2]) || 1; for (let e = 0; e < 3; e++) N[v + e] /= l; } return { positions, normals: N, indices: Uint32Array.from(indices) };
}
