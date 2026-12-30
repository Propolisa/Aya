// A Wearable's look baked from what it covers, as a cage bake (Substance, Marmoset): each texel of its own UVs casts
// a ray in along its interpolated normal from a cage CAGE outside and takes the colour where it first meets the covered
// surface as modelled, among the triangles facing its way (where the ray meets none, as past its hem, the colour of the
// nearest such point). So it shows what the eye sees of the original, its folds covering what they cover,
// and never lands on the inside of a rolled hem or cuff. What the original hides inside its folds (its own shape over it) is
// left out. It takes the colour alone, its normal map flat: no fold of the original is painted on, as the cloth folds for
// real. Islands are padded PAD texels for filtering and mips.
// Plain arrays: images { data (RGBA), w, h }, UVs glTF's (v down); a page, a worker or Node bake the same.
import { surfaceOf } from './surface.js';
import { normalsOf } from './fit.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => scale(a, 1 / (Math.hypot(...a) || 1)), at = (p, i, n = 3) => Array.from({ length: n }, (_, e) => p[n * i + e]);
const PAD = 16, CAGE = 0.03;
// (a flat normal map of `size` texels square)
const flat = (size) => Uint8ClampedArray.from({ length: 4 * size * size }, (_, i) => [128, 128, 255, 255][i % 4]);

export const sample = (img, u, v) => {
  const x = (u - Math.floor(u)) * img.w - 0.5, y = (v - Math.floor(v)) * img.h - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, out = [0, 0, 0, 0];
  for (const [dx, dy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
    const o = 4 * ((((y0 + dy) % img.h) + img.h) % img.h * img.w + ((((x0 + dx) % img.w) + img.w) % img.w));
    for (let e = 0; e < 4; e++) out[e] += img.data[o + e] * w;
  }
  return out;
};

// garment: { positions, uvs, indices } fitted; source: { positions, normals, uvs (as modelled), indices (the covered
// triangles) };
// images: { albedo } of the source's material. { albedo, normal } RGBA of `size` texels square
export function bakeLook(garment, from, images, size = 1024) {
  const source = { ...from, indices: shown(from.positions, outward(from.positions, from.normals, from.indices)) };
  const gn = normalsOf(garment.positions, garment.indices), surface = surfaceOf(source.positions, source.indices);
  // (where a point of the garment lands on the source: its UV)
  const land = (p, n) => {
    const hit = surface.hit(add(p, scale(n, CAGE)), scale(n, -1), 2 * CAGE, n), c = hit.triangle >= 0 ? hit : surface.closest(...p, 2, n);
    if (c.triangle < 0) return null;
    const w = [c.u, c.v, c.w]; return w.reduce((uv, share, k) => uv.map((x, e) => x + share * source.uvs[2 * source.indices[3 * c.triangle + k] + e]), [0, 0]);
  };
  const albedo = new Uint8ClampedArray(4 * size * size), filled = new Uint8Array(size * size);
  eachTexel(garment, size, (k, c, w) => {
    const mix = (arr) => c.reduce((s, v, j) => s.map((q, e) => q + arr[3 * v + e] * w[j]), [0, 0, 0]), uv = land(mix(garment.positions), unit(mix(gn)));
    if (uv) { albedo.set([...sample(images.albedo, ...uv).slice(0, 3), 255], 4 * k); filled[k] = 1; }
  });
  pad(albedo, filled, size);
  return { albedo, normal: flat(size), size };
}
// each texel a mesh's UVs cover: its place, the triangle's corners there and their shares
export function eachTexel({ indices: I, uvs: U }, size, use) {
  for (let k = 0; k < I.length; k += 3) {
    const c = [I[k], I[k + 1], I[k + 2]];
    const px = c.map((v) => [U[2 * v] * size - 0.5, U[2 * v + 1] * size - 0.5]), area = (px[1][0] - px[0][0]) * (px[2][1] - px[0][1]) - (px[1][1] - px[0][1]) * (px[2][0] - px[0][0]);
    if (Math.abs(area) < 1e-12) continue;
    const x0 = Math.max(0, Math.floor(Math.min(...px.map((p) => p[0])))), x1 = Math.min(size - 1, Math.ceil(Math.max(...px.map((p) => p[0]))));
    const y0 = Math.max(0, Math.floor(Math.min(...px.map((p) => p[1])))), y1 = Math.min(size - 1, Math.ceil(Math.max(...px.map((p) => p[1]))));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const w0 = ((px[1][0] - x) * (px[2][1] - y) - (px[1][1] - y) * (px[2][0] - x)) / area, w1 = ((px[2][0] - x) * (px[0][1] - y) - (px[2][1] - y) * (px[0][0] - x)) / area, w2 = 1 - w0 - w1;
      if (w0 >= -1e-4 && w1 >= -1e-4 && w2 >= -1e-4) use(y * size + x, c, [w0, w1, w2]);
    }
  }
}
// a look of plain colours: a mesh's vertices' (RGB, 0 to 255) over its UVs, its normal map flat; and a painted shirt
// over it, given on the mesh as imported (mesh.js), its edge EDGE wide (m)
const EDGE = 0.0015, TURNS = 0.08;
export function bakeColours(mesh, colours, painted, size = 1024) {
  const albedo = new Uint8ClampedArray(4 * size * size), normal = flat(size), filled = new Uint8Array(size * size);
  eachTexel(mesh, size, (k, c, w) => { albedo.set([0, 1, 2, 3].map((e) => (e === 3 ? 255 : c.reduce((s, v, j) => s + colours[3 * v + e] * w[j], 0))), 4 * k); filled[k] = 1; });
  if (painted.shirt) {
    const { colour, armhole: [ax, ay, ar], neckline: [ny, front, back] } = painted.shirt, neck = painted.joints.Neck[2], cloth = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
    // (how far inside it a place lies: outside its armholes and its neckline, no further out than an armhole's middle)
    const inside = ([x, y, z]) => Math.min(Math.hypot(Math.abs(x) - ax, y - ay) - ar, Math.hypot(x, y - ny) - (back + (front - back) * Math.min(1, Math.max(0, 0.5 + (z - neck) / TURNS))), ax - Math.abs(x));
    eachTexel(painted, size, (k, c, w) => { const a = Math.min(1, Math.max(0, 0.5 + inside(c.reduce((s, v, j) => add(s, scale(at(painted.positions, v), w[j])), [0, 0, 0])) / EDGE)); for (let e = 0; e < 3; e++) albedo[4 * k + e] += a * (cloth[e] - albedo[4 * k + e]); });
  }
  pad(albedo, filled, size);
  return { albedo, normal, size };
}
// triangles wound to face as their vertices' normals do (a double-sided mesh's winding may not)
function outward(shape, normals, indices) {
  const out = Uint32Array.from(indices);
  for (let k = 0; k < out.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => at(shape, out[k + j])), along = [0, 1, 2].reduce((s, j) => add(s, at(normals, out[k + j])), [0, 0, 0]);
    if (dot(cross(sub(b, a), sub(c, a)), along) < 0) [out[k + 1], out[k + 2]] = [out[k + 2], out[k + 1]];
  }
  return out;
}
// the triangles of a shape not covered by itself: nothing of it lies just outside their middle
const OVER = [0.005, 0.01, 0.02, 0.03], TOUCH = 0.003;
function shown(shape, indices) {
  const surface = surfaceOf(shape, indices), kept = [];
  for (let k = 0; k < indices.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => at(shape, indices[k + j])), n = unit(cross(sub(b, a), sub(c, a))), mid = scale(add(add(a, b), c), 1 / 3);
    if (!OVER.some((d) => surface.closest(...add(mid, scale(n, d)), TOUCH).triangle >= 0)) kept.push(indices[k], indices[k + 1], indices[k + 2]);
  }
  return Uint32Array.from(kept);
}
// empty texels beside filled ones take their mean, PAD texels out, so filtering at an island's edge finds no gap
function pad(img, filled, size) {
  const beside = (k) => [k % size ? k - 1 : -1, (k + 1) % size ? k + 1 : -1, k - size, k + size].filter((q) => q >= 0 && q < size * size);
  let edge = filled.reduce((list, f, k) => { if (f) for (const q of beside(k)) if (!filled[q]) list.add(q); return list; }, new Set());
  for (let r = 0; r < PAD; r++) {
    const add = [...edge].map((k) => { const near = beside(k).filter((q) => filled[q]); return [k, [0, 1, 2, 3].map((e) => near.reduce((s, q) => s + img[4 * q + e], 0) / near.length)]; });
    for (const [k, v] of add) { img.set(v, 4 * k); filled[k] = 1; }
    edge = new Set(add.flatMap(([k]) => beside(k).filter((q) => !filled[q])));
  }
}
