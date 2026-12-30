// A model's lashes read as hairs: each card laid flat as its picture has it, every hair in it followed from the lid to its tip, and told as one that grows from where it stands on the card.
const sub = (a, b) => a.map((v, k) => v - b[k]), add = (a, b, f = 1) => a.map((v, k) => v + f * b[k]), dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0), far = (a, b) => Math.hypot(...sub(a, b)), middle = (l) => l.toSorted((a, b) => a - b)[l.length >> 1];
// (how faint a hair may be, how far aside the next row may have it and how many rows it may be lost for, pixels; how short one may be, how much of its card's height it runs at the least, how far up that one from the lid begins, and how near another a hair parts from it, pixels)
const SEEN = 0.16, ASIDE = 2.2, LOST = 3, SHORT = 0.0012, RUNS = 0.16, BEGINS = 0.2, PARTS = 6;

/** the cards of a mesh: its triangles that hang together, points at one place with one picture's place taken as one */
function cardsOf({ positions: P, uvs: U, indices: I }) {
  const at = new Map(), one = Array.from({ length: P.length / 3 }, (_, v) => { const k = `${Math.round(2e5 * P[3 * v])} ${Math.round(2e5 * P[3 * v + 1])} ${Math.round(2e5 * P[3 * v + 2])} ${Math.round(4e3 * U[2 * v])} ${Math.round(4e3 * U[2 * v + 1])}`; if (!at.has(k)) at.set(k, at.size); return at.get(k); });
  const up = Array.from({ length: at.size }, (_, i) => i), top = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, cards = new Map();
  for (let t = 0; t < I.length; t += 3) for (const e of [1, 2]) up[top(one[I[t + e]])] = top(one[I[t]]);
  for (let t = 0; t < I.length; t += 3) { const k = top(one[I[t]]); (cards.get(k) ?? cards.set(k, []).get(k)).push([I[t], I[t + 1], I[t + 2]]); } return [...cards.values()];
}
/** where on a card a place of its picture (0 to 1) lies in space, or null beside it */
function laid(card, P, U) {
  const all = card.map((t) => { const [a, b, c] = t.map((v) => [U[2 * v], U[2 * v + 1]]), den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); return { a, b, c, den, at: t.map((v) => [P[3 * v], P[3 * v + 1], P[3 * v + 2]]) }; }).filter((t) => Math.abs(t.den) > 1e-14);
  return (u, v) => { let best = -0.02, got = null; for (const { a, b, c, den, at } of all) { const l = ((b[1] - c[1]) * (u - c[0]) + (c[0] - b[0]) * (v - c[1])) / den, m = ((c[1] - a[1]) * (u - c[0]) + (a[0] - c[0]) * (v - c[1])) / den, in_ = Math.min(l, m, 1 - l - m); if (in_ > best) { best = in_; got = [0, 1, 2].map((e) => l * at[0][e] + m * at[1][e] + (1 - l - m) * at[2][e]); } } return got; };
}
// (a row's ridges, told between pixels)
const ridges = (r) => { const l = []; for (let i = 1; i < r.length - 1; i++) if (r[i] > SEEN && r[i] >= r[i - 1] && r[i] > r[i + 1]) l.push([i + (0.5 * (r[i - 1] - r[i + 1])) / (r[i - 1] - 2 * r[i] + r[i + 1] - 1e-9), i]); return l; };
// (how much of a row a hair covers, out to the hollows beside it)
const covers = (soft, r, i) => { let a = i, b = i; while (a > 0 && a > i - 4 && soft[a - 1] <= soft[a]) a--; while (b < r.length - 1 && b < i + 4 && soft[b + 1] <= soft[b]) b++; let s = 0; for (let k = a; k <= b; k++) s += r[k]; return s; };
function blurred(rows) {
  const kernel = (s) => { const l = [-2, -1, 0, 1, 2].map((k) => Math.exp((-k * k) / (2 * s * s))), all = l.reduce((a, b) => a + b); return l.map((v) => v / all); }, [down, over] = [kernel(0.6), kernel(0.8)], n = rows.length, w = rows[0].length, clamp = (i, m) => Math.max(0, Math.min(m - 1, i));
  const half = rows.map((r) => Float32Array.from(r, (_, x) => over.reduce((s, k, q) => s + k * r[clamp(x + q - 2, w)], 0))); return rows.map((r, y) => Float32Array.from(r, (_, x) => down.reduce((s, k, q) => s + k * half[clamp(y + q - 2, n)][x], 0)));
}
// (a hair's line as it grows: straight off its root and bent once, as near its places as such a one comes)
function grownAs(line) {
  const long = line.slice(1).reduce((s, p, i) => s + far(p, line[i]), 0); let t = 0, a = 0, b = 0, c = 0; const x = [0, 0, 0], y = [0, 0, 0];
  line.forEach((p, i) => { if (!i) return; t += far(p, line[i - 1]) / long; const d = sub(p, line[0]); a += t * t; b += t ** 3; c += t ** 4; d.forEach((v, e) => { x[e] += t * v; y[e] += t * t * v; }); });
  const det = a * c - b * b, way = x.map((v, e) => (c * v - b * y[e]) / det), curl = y.map((v, e) => (a * v - b * x[e]) / det); let off = 0; t = 0; line.forEach((p, i) => { if (i) t += far(p, line[i - 1]) / long; off = Math.max(off, far(p, line[0].map((v, e) => v + t * way[e] + t * t * curl[e]))); }); return { root: line[0], way: way.map((v) => v / long), curl: curl.map((v) => v / long), long, off };
}
/** the lashes of `mesh` { positions, uvs, indices } with its `picture` { data, width, height } (four a pixel, the first row first), about `eyes`, right and left: each { side (0 right, 1 left), root, way, curl, long, wide, top (an upper lid's), rank } in metres */
export function lashesIn(mesh, { data, width: W, height: H }, eyes) {
  const { positions: P, uvs: U } = mesh, hairs = [];
  for (const card of cardsOf(mesh)) {
    const all = card.flat(), us = all.map((v) => U[2 * v] * W), vs = all.map((v) => U[2 * v + 1] * H), [x0, x1, y0, y1] = [Math.floor(Math.min(...us)), Math.ceil(Math.max(...us)), Math.floor(Math.min(...vs)), Math.ceil(Math.max(...vs))], w = x1 - x0, h = y1 - y0; if (Math.min(w, h) < 6) continue;
    const place = laid(card, P, U), rows = Array.from({ length: h }, (_, y) => Float32Array.from({ length: w }, (_, x) => data[4 * (Math.min(H - 1, Math.max(0, y0 + y)) * W + Math.min(W - 1, Math.max(0, x0 + x))) + 3] / 255)), soft = blurred(rows), byEnd = (f) => { const o = all.toSorted((a, b) => f * (U[2 * a + 1] - U[2 * b + 1])).slice(0, 3); return [0, 1, 2].map((e) => o.reduce((s, v) => s + P[3 * v + e], 0) / 3); };
    let ends = [0.08, 0.92].map((f) => place((x0 + x1) / 2 / W, (y0 + f * h) / H)); if (ends.some((e) => !e)) ends = [byEnd(1), byEnd(-1)]; const side = Math.abs(eyes[0][0] - ends[0][0]) < Math.abs(eyes[1][0] - ends[0][0]) ? 0 : 1, ball = eyes[side], low = far(ends[1], ball) < far(ends[0], ball); let live = []; const done = [];
    for (let k = 0; k < h; k++) {
      const y = low ? h - 1 - k : k, free = new Set(ridges(soft[y]));
      for (const q of live) { const n = q.x.length, want = q.x[n - 1] + (n > 4 ? (q.x[n - 1] - q.x[n - 5]) / 4 : 0); let near = null; for (const r of free) if (Math.abs(r[0] - want) < (near ? Math.abs(near[0] - want) : ASIDE)) near = r; if (near) { q.x.push(near[0]); q.y.push(y); q.w.push(covers(soft[y], rows[y], near[1])); q.gap = 0; free.delete(near); } else q.gap++; }
      done.push(...live.filter((q) => q.gap > LOST)); live = live.filter((q) => q.gap <= LOST); for (const [x, i] of free) live.push({ x: [x], y: [y], w: [covers(soft[y], rows[y], i)], gap: 0 });
    }
    // (one that begins higher up lay with another till there: it has that one's way from the lid)
    const runs = [...done, ...live], begins = (q) => (low ? h - 1 - q.y[0] : q.y[0]) / h, whole = runs.filter((q) => begins(q) <= BEGINS);
    for (const q of runs) { if (begins(q) <= BEGINS) continue; let from = null, by = PARTS; for (const o of whole) { const i = o.y.findIndex((y) => Math.abs(y - q.y[0]) <= 1), d = i < 0 ? Infinity : Math.abs(o.x[i] - q.x[0]); if (d < by) { by = d; from = [o, i]; } } q.lost = !from; if (from) { const [o, i] = from; q.own = i; q.x.unshift(...o.x.slice(0, i)); q.y.unshift(...o.y.slice(0, i)); q.w.unshift(...o.w.slice(0, i)); } }
    for (const q of runs) {
      const own = q.own ?? 0; if (q.lost || q.x.length - own < Math.max(10, RUNS * h)) continue; const line = q.x.map((x, i) => place((x0 + x + 0.5) / W, (y0 + q.y[i] + 0.5) / H)).filter(Boolean); if (line.length < 6) continue; const told = grownAs(line), parted = line.slice(own); if (parted.length < 6 || parted.slice(1).reduce((s, p, i) => s + far(p, parted[i]), 0) < SHORT) continue;
      const m = q.x.length >> 1, [mid, beside] = [0.5, 3.5].map((o) => place((x0 + q.x[m] + o) / W, (y0 + q.y[m] + 0.5) / H)), pixel = mid && beside ? far(mid, beside) / 3 : null; hairs.push({ ...told, side, top: dot(sub(told.root, ball), [0, 1, 0]) > 0, wide: pixel && middle(q.w.slice(own, own + Math.ceil((q.w.length - own) / 3))) * pixel });
    }
  }
  const usual = middle(hairs.map((q) => q.wide).filter(Boolean)); hairs.forEach((q) => (q.wide ??= usual)); return hairs;
}
let kept = null;
/** the lashes last read off a model (lashesIn's), or null */
export const lashesRead = () => (kept?.hairs.length ? kept.hairs : null);
/** a model's lashes read, once for a picture, and kept to grow from; each with its chance to be there where fewer are asked for */
export function readLashes(mesh, picture, eyes) { if (kept?.of !== picture.data) { let seed = 7; const hairs = lashesIn(mesh, picture, eyes); hairs.forEach((h) => (h.rank = (seed = (seed * 16807) % 2147483647) / 2147483647)); kept = { of: picture.data, hairs }; } return kept.hairs; }
