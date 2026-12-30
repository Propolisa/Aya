// A person made from one picture of a face: GNM reads the head's shape from it, that head is put on the body followed, and its
// colours are the picture's own where it shows them. The picture is read here and not kept.
import { calibrated, similarity } from '@/motion/engines/babylon-gnm-fit.js';
import { intrinsics } from '@/mocap/gnm/solver.js';
import { isBodyMesh } from '../aya/index.js';
import { laidOut } from '../gnm-card.js';
import { evened, loadGnm, meshOf, personOf } from '../gnm.js';
import { calmOf, openIn, restingAs } from '../gnm-lids.js';
import { stillOf } from './from-clip.js';
import { loadGnmMotion } from '../gnm-motion.js';

// (GNM's landmarks at a corner of its mouth, and either side of where its lips meet, there and on along it to its inmost corner; how far under its chin the head is joined: with a bare neck of its own, which no collar hides; and how far from any landmark a place no longer goes with them; and how firmly one picture's head keeps by what is likely: looser fits its landmarks hardly better, and is no one's)
const CORNER = 135, MEET = [226, 233], ALONG = [MEET, [228, 235], [229, 236], [232, 239]], UNDER = 0.06, FREE = 0.02, HOLD = 1;
/** the head a picture shows, or a short video: { identity, rest, pictured(Q, mirrored) } */
export async function headIn(from, status) {
  const blob = from.type.startsWith('video/') ? await stillOf(from, status, HOLD) : from;
  const bitmap = await createImageBitmap(blob), { width, height } = bitmap, canvas = new OffscreenCanvas(width, height), g = canvas.getContext('2d', { willReadFrequently: true }); g.drawImage(bitmap, 0, 0); const { data } = g.getImageData(0, 0, width, height);
  const { identity, rest: told, neutral, placed, found, landmarks } = await calibrated([new VideoFrame(bitmap, { timestamp: 0 })], status, HOLD), { focal, cx, cy } = intrinsics(width, height), { points } = placed[0];
  const calm = calmOf(neutral), { marks, eyes } = await loadGnm(), rest = restingAs(told, await loadGnmMotion(), calm, eyes), lids = openIn(personOf(await loadGnm(), identity), marks, found);
  return { identity: Array.from(identity), rest, calm, lids, canvas, pictured(Q, mirrored) {
    // (from the body's space to the picture's, by GNM's landmarks in both)
    const own = (p) => (mirrored ? [-p[0], p[1], p[2]] : p), lay = similarity(landmarks.map((v, l) => [own([Q[3 * v], Q[3 * v + 1], Q[3 * v + 2]]), points.slice(3 * l, 3 * l + 3)])), moved = landmarks.map((v, l) => { const from = own([Q[3 * v], Q[3 * v + 1], Q[3 * v + 2]]), to = lay(from); return { from, by: to.map((q, e) => points[3 * l + e] - q) }; });
    // (and as the face in it is held, a smile say: each place goes with the landmarks about it)
    const held = (p) => { const q = own(p), by = [0, 0, 0]; let all = 1 / FREE ** 4; for (const m of moved) { const w = 1 / ((q[0] - m.from[0]) ** 2 + (q[1] - m.from[1]) ** 2 + (q[2] - m.from[2]) ** 2 + 4e-6) ** 2; all += w; for (let e = 0; e < 3; e++) by[e] += w * m.by[e]; } return lay(q).map((v, e) => v + by[e] / all); }, seenAt = new WeakMap(), at = (p) => { let to = seenAt.get(p); if (!to) { const [x, y, z] = held(p); seenAt.set(p, (to = [cx + (focal * x) / z, cy + (focal * y) / z, z])); } return to; }; // (asked of a place several times over)
    const read = (p) => { const [x, y] = at(p).map(Math.round), i = 4 * (y * width + x); return x >= 0 && y >= 0 && x < width && y < height ? [data[i], data[i + 1], data[i + 2]] : null; };
    // (the camera it was taken by, in the body's space: where, which way it looks and what is up to it, and how much it takes in from top to bottom)
    const o = lay(own([0, 0, 0])), M = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((d) => lay(own(d)).map((v, e) => v - o[e])), size2 = M[0].reduce((s, v) => s + v * v, 0), back = (v) => M.map((c) => (c[0] * v[0] + c[1] * v[1] + c[2] * v[2]) / size2), unit = (v) => { const l = Math.hypot(...v); return v.map((x) => +(x / l).toFixed(5)); };
    const view = { at: back(o.map((v) => -v)).map((v) => +v.toFixed(4)), ahead: unit(back([0, 0, 1])), up: unit(back([0, -1, 0])), fov: +(2 * Math.atan(height / 2 / focal)).toFixed(4) };
    // (the usual colour about a place, a hair or a grain of the picture lost in it)
    const about = (p, wide = 0.0015) => { const [x, y, z] = at(p), r = (focal * wide * Math.sqrt(size2)) / z, sum = [0, 0, 0]; let n = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const [u, v] = [x + a * r, y + b * r].map(Math.round), i = 4 * (v * width + u); if (u < 0 || v < 0 || u >= width || v >= height) continue; n++; for (let e = 0; e < 3; e++) sum[e] += data[i + e]; } return n ? sum.map((v) => v / n) : null; };
    // (how squarely a place faces the camera: 1 is head on)
    return { view, at: (p) => { const [x, y] = at(p); return [x / width, y / height]; }, read, about, faces: (p, n) => { const a = lay(own(p)), b = lay(own(p.map((v, e) => v + 0.001 * n[e]))), d = b.map((v, e) => v - a[e]), l = Math.hypot(...d) * Math.hypot(...a) || 1; return -(d[0] * a[0] + d[1] * a[1] + d[2] * a[2]) / l; } };
  } };
}
/** the body followed up to its neck and a picture's head from there up, joined where the first such head was (`laid.cut`): the last one's chin is no measure of this body, as a fit takes them: { meshes, Q (the head's vertices there), own (its skin), known (where its mouth is) } */
export async function wearing(model, { frame, place }, laid, { rest }) {
  const gnm = await loadGnm(), Q = laidOut(evened(Float32Array.from(rest), gnm), laid), cut = laid.cut ?? +(frame.at[1] + place.chin - UNDER).toFixed(4), bone = model.skeleton.names.findIndex((n) => /head$/i.test(n)), high = (P, v) => v.reduce((s, k) => s + P[3 * k + 1], 0) / 3;
  const some = (I, P, keeps) => { const out = []; for (let t = 0; t < I.length; t += 3) { const v = [I[t], I[t + 1], I[t + 2]]; if (keeps(high(P, v))) out.push(...v); } return out; };
  const body = model.meshes.filter(isBodyMesh).map((m) => ({ name: m.name, positions: Array.from(m.positions), normals: Array.from(m.normals), joints: Array.from(m.joints), weights: Array.from(m.weights), indices: some(m.indices, m.positions, (y) => y < cut) })).filter((m) => m.indices.length);
  const part = (name, tris) => { const I = some(tris, Q, (y) => y >= cut), used = [...new Set(I)], to = new Map(used.map((v, k) => [v, k])), mesh = meshOf(Float32Array.from(used.flatMap((v) => [Q[3 * v], Q[3 * v + 1], Q[3 * v + 2]])), I.map((v) => to.get(v))); return { name, positions: Array.from(mesh.positions), normals: Array.from(mesh.normals), joints: used.flatMap(() => [bone, 0, 0, 0]), weights: used.flatMap(() => [1, 0, 0, 0]), indices: Array.from(mesh.indices) }; };
  const own = part('Head', gnm.skin); const mark = (l) => { const v = gnm.marks[l]; return [Q[3 * v], Q[3 * v + 1], Q[3 * v + 2]]; }, [corner, ...middle] = [CORNER, ...MEET].map(mark), half = (p, q) => p.map((v, e) => (v + q[e]) / 2);
  // (the line its lips meet in, from one corner to the other: at each of its places the upper lip's landmark and the lower's, and theirs on its other side)
  const M = (l) => { const v = gnm.marks[l]; return [gnm.mean[3 * v], gnm.mean[3 * v + 1], gnm.mean[3 * v + 2]]; }, other = (l) => { const [x, y, z] = M(l); let best = 0, near = Infinity; gnm.marks.forEach((_, k) => { const [a, b, c] = M(k), d = Math.hypot(a + x, b - y, c - z); if (d < near) { near = d; best = k; } }); return best; }, on = ([p, q], side) => half(mark(side ? other(p) : p), mark(side ? other(q) : q)), quarter = (side) => { const [a, b] = [ALONG[1], ALONG[2]].map((l) => on(l, side)); return a.map((v, e) => v + 0.3 * (b[e] - v)); };
  const line = [on(ALONG[3], 0), quarter(0), half(...middle), quarter(1), on(ALONG[3], 1)].map((p) => p.map((v) => +v.toFixed(5))); return { line, cut, meshes: [...body, own, part('Eyeballs', gnm.eyes)], Q, own, known: { mouth: { corner, middle: middle[0].map((v, e) => (v + middle[1][e]) / 2), sure: true } } };
}
