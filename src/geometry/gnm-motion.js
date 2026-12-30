// GNM's own way of moving a face, whole (public/models/gnm-motion.bin, scripts/gnm-motion.mjs; GNM Head, Google LLC, Apache 2.0): how far each of its 383 expression
// directions, and each of its named actions, takes every vertex of its skin.
let loading = null;
export const loadGnmMotion = (url = '/models/gnm-motion.bin') => (loading ??= fetch(url).then((r) => { if (!r.ok) throw new Error(`GNM's motion: ${r.status}`); return r.arrayBuffer(); }).then(motionOf).catch((e) => { loading = null; throw e; }));
export function motionOf(buffer) {
  const l = new DataView(buffer).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, l))), start = (4 + l + 3) & ~3, of = (name, T) => new T(buffer, start + head.shape[name].at, head.shape[name].length);
  return { ...head, directions: head.most.length, of: of('of', Uint16Array), skin: of('skin', Uint16Array), inside: of('inside', Uint16Array), colours: of('colours', Uint8Array), lips: of('lips', Int8Array), outer: of('outer', Uint8Array), bears: of('bears', Uint8Array), starts: of('starts', Uint32Array), entries: of('entries', Int16Array) };
}
/** how much of each direction: of an `expression` (383 of GNM's) and of `actions` ({ a name: how much }) */
export function amountsOf({ directions, expressions, names, most }, { expression = null, actions = null }) {
  const out = new Float32Array(directions); expression?.forEach((v, k) => (out[k] = v)); for (const [n, v] of Object.entries(actions ?? {})) { const k = names.indexOf(n); if (k >= 0) out[expressions + k] = v; } return out.map((v, k) => (v * most[k]) / 32767);
}
/** how far those take one vertex, GNM's metres: what the card works out for all of them (creator/face-skin.js) */
export function movedBy({ starts, entries }, amounts, i) { const out = [0, 0, 0]; for (let q = starts[i]; q < starts[i + 1]; q++) { const w = amounts[entries[4 * q]]; if (w) for (let e = 0; e < 3; e++) out[e] += w * entries[4 * q + 1 + e]; } return out; }
/** how far each of `lists` ([vertex, how much of it] each) goes with every direction in full: a table, so a face's own amounts are all a pose needs */
export function gathered({ starts, entries, directions }, lists) {
  const wide = 3 * directions, table = new Float64Array(wide * lists.length);
  lists.forEach((l, i) => { for (const [v, w] of l) for (let q = starts[v]; q < starts[v + 1]; q++) for (let e = 0; e < 3; e++) table[wide * i + 3 * entries[4 * q] + e] += w * entries[4 * q + 1 + e]; }); return table;
}
/** where list `i` of such a table goes under `amounts` */
export function gatheredBy(table, amounts, i) { const out = [0, 0, 0], from = 3 * amounts.length * i; for (let k = 0; k < amounts.length; k++) if (amounts[k]) for (let e = 0; e < 3; e++) out[e] += amounts[k] * table[from + 3 * k + e]; return out; }
