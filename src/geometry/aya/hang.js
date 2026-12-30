// Grown hair let hang: its strands bend and stretch under what they weigh and come to rest on the body and on the hair
// they lie on, at rest straight but for the bend their hair keeps, and every guide goes along with its strand.
import { nearOf, POINT } from './groom.js';

const { hypot, max, min, sqrt } = Math, GRAVITY = 9.81;
// (how many rounds, how far a point may fall in one, m, how hard a body holds what lies on it, 1/s², and how much of that it holds it back by as it slides; at rest once none goes further than CALM, m; no step longer than STEP, m; how many places of its matrix lie beside each other)
const ROUNDS = 40, FALLS = 0.1, HARD = 2e4, RUBS = 0.3, CALM = 2e-5, STEP = 0.02, WIDE = 9;
const smooth = (a, b) => (x) => { const t = max(0, min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, add = (a, b, s = 1) => a.map((v, e) => v + s * b[e]), sub = (a, b) => add(a, b, -1), dot = (a, b) => a.reduce((s, v, e) => s + v * b[e], 0), unit = (a) => { const l = hypot(...a) || 1; return a.map((v) => v / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** what each point of a strand weighs (kg) and how long its segments are unloaded (m), from its line as it hangs grown */
export function ladenOf(line, weight, stretch, held = 2) {
  const e = line.slice(1).map((p, i) => sub(p, line[i])), l = e.map((v) => hypot(...v)), mass = line.map((_, i) => (i < held ? 0 : (weight * (l[i - 1] + (l[i] ?? 0))) / 2)), lengths = l.slice(); let hangs = 0;
  for (let i = l.length - 1; i >= held - 1; i--) { hangs += GRAVITY * mass[i + 1]; lengths[i] = l[i] / (1 + (hangs * max(0, -e[i][1] / l[i])) / stretch); }
  return { mass, lengths };
}

// one strand's line where it comes to rest: Newton's steps to where all that pulls at it is even, none longer than STEP
function rested(line, { weight, bends, stretch, rests, keeps: sets, off }, near, held = 2) {
  const n = line.length, all = 3 * (n - held), { mass, lengths } = ladenOf(line, weight, stretch, held), x = line.map((p) => p.slice()), keeps = line.map((p, i) => (i < held ? 0 : min(off, max(0.002, near(p)[0])))), ways = (l, i) => unit(sub(l[i + 1], l[i - 1])), was = line.map((p, i) => (i && i < n - 1 ? { way: ways(line, i), bent: sub(unit(sub(line[i + 1], p)), unit(sub(p, line[i - 1]))).map((v) => v * sets[i]) } : null)), bentNow = (i) => turnedBy(was[i].way, ways(x, i), was[i].bent), grips = new Array(n).fill(null), clear = new Float64Array(n), H = new Float64Array(all * WIDE), g = new Float64Array(all);
  const put = (i, j, v, way = null) => { if (i < held || j < held) return; const [r, c] = [3 * (i - held), 3 * (j - held)]; for (let e = 0; e < 3; e++) for (let f = 0; f < 3; f++) { const much = way ? v * way[e] * way[f] : e === f ? v : 0; if (much && c + f <= r + e) H[(r + e) * WIDE + WIDE - 1 - (r + e) + c + f] += much; } }, pull = (i, f, s) => { if (i >= held) for (let e = 0; e < 3; e++) g[3 * (i - held) + e] += s * f[e]; };
  for (let round = 0; round < ROUNDS; round++) {
    H.fill(0); g.fill(0);
    for (let i = held; i < n; i++) {
      const m = mass[i], bed = rests[i] * m; put(i, i, (m * GRAVITY) / FALLS + bed); pull(i, [0, -m * GRAVITY, 0], 1); pull(i, sub(line[i], x[i]), bed);
      if (clear[i] > 0) continue; const [far, out] = near(x[i]), hard = HARD * m; clear[i] = far - keeps[i]; if (clear[i] >= 0) { grips[i] = null; continue; }
      const way = unit(out), push = hard * (keeps[i] - far); put(i, i, hard, way); pull(i, way, push);
      // (a point is asked after again once it may have come that near; it holds on where it touched, and slides on as far as it is pulled harder than it rubs)
      grips[i] ??= x[i].slice(); let slid = sub(grips[i], x[i]); slid = add(slid, way, -dot(slid, way)); const l = hypot(...slid), most = (RUBS * push) / hard; if (l > most) { slid = slid.map((v) => (v * most) / l); grips[i] = add(x[i], slid); } else { put(i, i, hard); put(i, i, -hard, way); } pull(i, slid, hard);
    }
    for (let i = held - 1; i < n - 1; i++) { const e = sub(x[i + 1], x[i]), l = hypot(...e), d = unit(e), k = stretch / lengths[i], t = k * (l - lengths[i]), across = max(0, t) / l; pull(i, d, t); pull(i + 1, d, -t); for (const [a, b, s] of [[i, i, 1], [i + 1, i + 1, 1], [i + 1, i, -1]]) { put(a, b, s * across); put(a, b, s * (k - across), d); } }
    for (let i = 1; i < n - 1; i++) { const [l0, l1] = [lengths[i - 1], lengths[i]], w = (2 * bends) / (l0 + l1), c = [1 / l0, -1 / l0 - 1 / l1, 1 / l1], set = bentNow(i), turns = [0, 1, 2].map((e) => c[0] * x[i - 1][e] + c[1] * x[i][e] + c[2] * x[i + 1][e] - set[e]); for (let a = 0; a < 3; a++) { pull(i - 1 + a, turns, -w * c[a]); for (let b = 0; b <= a; b++) put(i - 1 + a, i - 1 + b, w * c[a] * c[b]); } }
    // (LLᵀ in its band, then down and up it)
    for (let r = 0; r < all; r++) { const R = r * WIDE + WIDE - 1 - r; for (let c = max(0, r - WIDE + 1); c <= r; c++) { const C = c * WIDE + WIDE - 1 - c; let v = H[R + c]; for (let q = max(0, r - WIDE + 1); q < c; q++) v -= H[R + q] * H[C + q]; H[R + c] = c < r ? v / H[C + c] : sqrt(max(v, 1e-12)); } let v = g[r]; for (let q = max(0, r - WIDE + 1); q < r; q++) v -= H[R + q] * g[q]; g[r] = v / H[R + r]; }
    for (let r = all - 1; r >= 0; r--) { const R = r * WIDE + WIDE - 1 - r; g[r] /= H[R + r]; for (let q = max(0, r - WIDE + 1); q < r; q++) g[q] -= H[R + q] * g[r]; }
    let most = 0; for (let i = held; i < n; i++) most = max(most, hypot(g[3 * (i - held)], g[3 * (i - held) + 1], g[3 * (i - held) + 2])); const share = min(1, STEP / most); for (let i = held; i < n; i++) { const o = 3 * (i - held); clear[i] -= share * hypot(g[o], g[o + 1], g[o + 2]); for (let e = 0; e < 3; e++) x[i][e] += share * g[o + e]; } if (most < CALM) break;
  }
  return { line: x, bent: x.map((_, i) => (was[i] ? bentNow(i) : [0, 0, 0])) };
}
// (what turns way a into way b, the least there is, done to v)
const turnedBy = (a, b, v) => { const c = cross(a, b), w = 1 + dot(a, b); return w < 1e-6 ? v : add(add(v, cross(c, v)), cross(c, cross(c, v)), 1 / w); };

/** the strands of a groom (sway.js) where they come to rest on a body, `near(place)` how far off it and the way out on `head`, and the groom with them: { groom, sways } */
export function hung(groom, sways, near, { middle, up, k = 1 }) {
  const { points: n, count: all, taut } = groom, { points, rests, off, leads } = sways, line = new Float64Array(sways.line), bent = new Float64Array(line.length), told = groom.line.slice(), from = [], to = [];
  for (let s = 0; s < sways.count; s++) { const o = s * points, was = Array.from({ length: points }, (_, i) => Array.from(line.subarray(3 * (o + i), 3 * (o + i) + 3))), { line: now, bent: keeps } = rested(was, { weight: sways.weight[s], bends: sways.bends[s], stretch: sways.stretch[s], rests: rests.subarray(o, o + points), keeps: sways.keeps.subarray(o, o + points), off }, near); from.push(was); to.push(now); now.forEach((p, i) => { line.set(p, 3 * (o + i)); bent.set(keeps[i], 3 * (o + i)); }); }
  // (each point as the strand's points on both sides of it would take it along, as hair-shade.js draws them: carried by their pieces alone it would have their corners)
  const way = (l, i) => unit(sub(l[min(points - 1, i + 1)], l[max(0, i - 1)])), taken = (s, i, p, place) => { const v = turnedBy(way(from[s], i), way(to[s], i), place ? sub(p, from[s][i]) : p); return place ? add(to[s][i], v) : v; };
  // (past the jaw it runs beside its strand as it did there: how it lay on the shoulders before it was let hang is no shape of its own)
  const low = smooth(-0.11, -0.17), beside = (p) => low(dot(sub(p, middle), up) / k), straight = (s, t) => { const i = min(points - 2, Math.floor(t)); return add(from[s][i], sub(from[s][i + 1], from[s][i]), t - i); };
  for (let g = 0; g < all; g++) { const s = leads[g]; if (s < 0 || taut[g]) continue; let off = [0, 0, 0]; for (let j = 0; j < n; j++) { const o = (g * n + j) * POINT, t = (points - 1) * (j / (n - 1)) ** ((groom.packs[g] || 1) / sways.packs[s]), i = min(points - 2, Math.floor(t)), both = (p, place) => { const [a, b] = [i, i + 1].map((q) => taken(s, q, p, place)); return add(a, sub(b, a), t - i); }; const was = Array.from(told.subarray(o, o + 3)), on = straight(s, t), own = sub(was, on), share = beside(was); if (share < 1) off = own; if (j) told.set(both(add(on, add(own, sub(off, own), share)), true), o); told.set(unit(both(Array.from(told.subarray(o + 4, o + 7)), false)), o + 4); } }
  return { groom: { ...groom, line: told, ...nearOf(told, all, n) }, sways: { ...sways, line, bent } };
}
