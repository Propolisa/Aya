// A face package's hair without what never shows, as locks.mjs --head packs it; for one packed before: node exports/face/seen.mjs <who-face folder> [part ...] (hair_head and hair_head_far). Hair that goes with the head is looked at from all round, in depth pictures as fine as a
// game's at 0.7 m with the head in between, and what shows in none of them is left out, with the points only it had. A bun may come undone (`bun` in kit.json: the last of its part's indices), so what lies under it is looked at
// without it too.
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { basename, join } from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

// (from how many ways, how far off, m, and how many pixels a metre is wide at one; the least a hair is drawn wide, half, in pixels, as hair-shade.js draws it)
const WAYS = 520, OFF = 0.7, SHARP = 1650, SIZE = 900, THIN = 0.3, LOWEST = -0.6, HIGHEST = 0.95;

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

/** from how many of `ways` ways round about each triangle of `hair` { position, normal, hairLike, index } shows, those numbered `first`, `first + step` and so on; `solid` { position, index } is in their way. A hair thinner than it is drawn is
 * left out here and there by its shader, so it hides nothing */
export function shownOf({ position: P, normal: N, hairLike: L, index }, solid, ways = WAYS, first = 0, step = 1) {
  const count = P.length / 3, shown = new Uint16Array(index.length / 3), last = new Int32Array(index.length / 3).fill(-1), depth = new Float32Array(SIZE * SIZE), of = new Int32Array(SIZE * SIZE), seen = new Float32Array(P.length), thin = new Uint8Array(count), behind = new Float32Array(solid.position.length);
  const middle = [0, 1, 2].map((k) => { let s = 0; for (let v = 0; v < count; v++) s += P[3 * v + k]; return s / count; });
  // (a triangle's pixels: told(pixel, depth) for each)
  const fill = (A, a, b, c, told) => {
    const ax = A[3 * a], ay = A[3 * a + 1], az = A[3 * a + 2], bx = A[3 * b], by = A[3 * b + 1], bz = A[3 * b + 2], cx = A[3 * c], cy = A[3 * c + 1], cz = A[3 * c + 2], area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (!area || Math.min(az, bz, cz) < 0.1) return;
    const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), right = Math.min(SIZE - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)), top = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), foot = Math.min(SIZE - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
    for (let j = top; j <= foot; j++) for (let i = left; i <= right; i++) { const x = i + 0.5, y = j + 0.5, u = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / area, v = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / area; if (u >= 0 && v >= 0 && u + v <= 1) told(j * SIZE + i, u * az + v * bz + (1 - u - v) * cz); }
  };
  for (let w = first; w < ways; w += step) {
    // (the ways even all round, by the golden angle, from under the chin to over the head)
    const up = HIGHEST - ((HIGHEST - LOWEST) * (w + 0.5)) / ways, round = 2.399963 * w, r = Math.sqrt(1 - up * up), away = [r * Math.cos(round), up, r * Math.sin(round)], eye = middle.map((v, k) => v + OFF * away[k]), ahead = away.map((v) => -v), right = unit(cross([0, 1, 0], ahead)), over = cross(ahead, right);
    const put = (x, y, z, out, v) => { const dx = x - eye[0], dy = y - eye[1], dz = z - eye[2], d = dx * ahead[0] + dy * ahead[1] + dz * ahead[2]; out[3 * v] = SIZE / 2 + (SHARP * (dx * right[0] + dz * right[2])) / d; out[3 * v + 1] = SIZE / 2 + (SHARP * (dx * over[0] + dy * over[1] + dz * over[2])) / d; out[3 * v + 2] = d; };
    for (let v = 0; v < behind.length / 3; v++) put(solid.position[3 * v], solid.position[3 * v + 1], solid.position[3 * v + 2], behind, v);
    // (each point put aside as far as its hair is wide, across the look at it)
    for (let v = 0; v < count; v++) {
      const x = P[3 * v], y = P[3 * v + 1], z = P[3 * v + 2], tx = eye[0] - x, ty = eye[1] - y, tz = eye[2] - z, nx = N[3 * v], ny = N[3 * v + 1], nz = N[3 * v + 2], sx = ny * tz - nz * ty, sy = nz * tx - nx * tz, sz = nx * ty - ny * tx, own = L[4 * v + 1], wide = Math.max(own, (THIN * Math.hypot(tx, ty, tz)) / SHARP), k = (Math.sign(L[4 * v]) * wide) / (Math.hypot(sx, sy, sz) || 1);
      thin[v] = own < wide ? 1 : 0; put(x + k * sx, y + k * sy, z + k * sz, seen, v);
    }
    depth.fill(Infinity); of.fill(-1); for (let t = 0; t < solid.index.length; t += 3) fill(behind, solid.index[t], solid.index[t + 1], solid.index[t + 2], (o, d) => { if (d < depth[o]) depth[o] = d; });
    const shows = (t) => { if (last[t] !== w) { last[t] = w; shown[t]++; } };
    for (const thins of [0, 1]) for (let t = 0; t < index.length; t += 3) if (thin[index[t]] === thins) fill(seen, index[t], index[t + 1], index[t + 2], thins ? (o, d) => { if (d < depth[o]) shows(t / 3); } : (o, d) => { if (d < depth[o]) { depth[o] = d; of[o] = t / 3; } });
    for (const t of of) if (t >= 0) shows(t);
  }
  return shown;
}

/** the same on all of the machine's cores */
async function shownFast(hair, solid) {
  const step = Math.max(1, availableParallelism() - 2), parts = await Promise.all(Array.from({ length: step }, (_, first) => new Promise((done, fail) => new Worker(new URL(import.meta.url), { workerData: { hair, solid, first, step } }).once('message', done).once('error', fail))));
  return parts[0].map((_, t) => parts.reduce((n, p) => n + p[t], 0));
}

/** a part's triangles that are left, those that show and those that share a point with one, and how many of its last indices are its bun's. The strips that show from most ways come first: they lie outermost, and what is drawn
 * under them later costs no shading */
export async function leftOf(hair, solid, bun = 0, shownBy = shownFast) {
  const { index } = hair, first = index.length - bun, shown = await shownBy(hair, solid); if (bun) (await shownBy({ ...hair, index: index.slice(0, first) }, solid)).forEach((n, t) => { shown[t] = Math.max(shown[t], n); });
  const near = new Uint8Array(hair.position.length / 3); shown.forEach((n, t) => { if (n) for (let k = 0; k < 3; k++) near[index[3 * t + k]] = 1; });
  const sorted = (from, to) => {
    const strips = []; let strip = null, before = []; for (let t = from; t < to; t += 3) { const own = [...index.subarray(t, t + 3)]; if (!own.some((v) => near[v])) continue; if (!strip || !own.some((v) => before.includes(v))) strips.push((strip = { own: [], shows: 0 })); strip.own.push(...own); strip.shows += shown[t / 3]; before = own; }
    return strips.sort((a, b) => b.shows / b.own.length - a.shows / a.own.length).flatMap((s) => s.own);
  };
  const [on, wound] = [sorted(0, first), sorted(first, index.length)]; return { index: Uint32Array.from([...on, ...wound]), bun: wound.length };
}

/** a packed part of the face's files at `at` without what never shows, and `kit` told of it */
export async function showing(at, kit, name) {
  const part = kit.parts.find((p) => p.name === name), list = (file, C = Float32Array) => { const b = readFileSync(join(at, file)); return new C(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }, kinds = Object.fromEntries(Object.entries(part.kinds).map(([k, [size]]) => [k, { size, of: list(`${name}.${k}.f32`) }])), index = list(`${name}.index.u32`, Uint32Array);
  const left = await leftOf({ position: kinds.position.of, normal: kinds.normal.of, hairLike: kinds.hairLike.of, index }, { position: list('head.position.f32'), index: list('head.index.u32', Uint32Array) }, part.bun), to = new Int32Array(part.count).fill(-1); for (const v of left.index) to[v] = 0; let count = 0; for (let v = 0; v < part.count; v++) if (to[v] === 0) to[v] = count++;
  for (const [k, { size, of }] of Object.entries(kinds)) { const out = new Float32Array(size * count); to.forEach((w, v) => { if (w >= 0) out.set(of.subarray(size * v, size * (v + 1)), size * w); }); writeFileSync(join(at, `${name}.${k}.f32`), out); }
  writeFileSync(join(at, `${name}.index.u32`), left.index.map((v) => to[v])); console.log(name, part.count, 'points,', count, 'of them ever show;', index.length / 3, 'triangles,', left.index.length / 3, 'do'); Object.assign(part, { count, triangles: left.index.length / 3, ...(part.bun && { bun: left.bun }) });
}

if (!isMainThread) { const { hair, solid, first, step } = workerData; parentPort.postMessage(shownOf(hair, solid, WAYS, first, step)); }
else if (basename(process.argv[1] ?? '') === 'seen.mjs') {
  const [folder, ...asked] = process.argv.slice(2), at = join(folder, basename(folder).replace(/-face(-\d+)?$/, '')), file = join(at, 'kit.json'), kit = JSON.parse(readFileSync(file, 'utf8'));
  for (const name of asked.length ? asked : ['hair_head', 'hair_head_far']) if (kit.parts.some((p) => p.name === name)) await showing(at, kit, name); writeFileSync(file, JSON.stringify(kit));
}
