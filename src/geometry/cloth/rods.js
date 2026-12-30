// Strands as rods for the store (avbd/world.js PointSet.rods): segments along each strand's points, laid out so that a
// strand hangs under its own weight exactly as it was drawn. From its tip up, what each segment must carry says how far it
// is stretched and which way it leans, and the turn to the one above it at rest is the one whose torque holds that.
const DOWN = [0, -9.81, 0], { max, min, hypot, cos, PI } = Math;
// (a joint is stiffened where its rest turn would lie further than this from the turn it holds, radians)
const LEANS = PI / 3, STIFFER = 1.25;
// (how much harder than its bending a segment is to shear at least, so that its orientation follows its points)
const SHEARS = 20;
const sub = (a, b) => a.map((v, e) => v - b[e]), dot = (a, b) => a.reduce((s, v, e) => s + v * b[e], 0), by = (a, s) => a.map((v) => v * s), size = (a) => hypot(...a), add = (a, b) => a.map((v, e) => v + b[e]), unit = (a) => by(a, 1 / size(a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** quaternions x, y, z, w: a then b's turn in its frame, its inverse, and the least turn from one way to another */
export const times = ([px, py, pz, pw], [x, y, z, w]) => [pw * x + px * w + py * z - pz * y, pw * y - px * z + py * w + pz * x, pw * z + px * y - py * x + pz * w, pw * w - px * x - py * y - pz * z];
const back = ([x, y, z, w]) => [-x, -y, -z, w];
const between = (a, b) => { const q = [...cross(a, b), 1 + dot(a, b)], l = size(q); return l < 1e-9 ? [1, 0, 0, 0] : by(q, 1 / l); };

/** what a turn rests at between a segment and the one before it: `q` its orientation, `pull` 2 k L e (kernels.js orient), `after` what the
 * joint past it asks (0 at a tip), `bend` how hard the joint before it is. The orientation orient() leaves as it is: b runs along
 * (l - V) q, l = |v| + |b|, V q = v q e3⁻¹, and is what both joints ask together */
function turnHeld(q, pull, after, bend) {
  const V = times(times([...pull, 0], q), [0, 0, -1, 0]), v = size(pull), asks = (B) => { const b = sub(by(q, v + B), V); return sub(by(b, B / size(b)), after); };
  for (let k = bend; ; k *= STIFFER) {
    let low = max(0, size(after) - k), high = size(after) + k;
    for (let i = 0; i < 50; i++) { const mid = (low + high) / 2; if (size(asks(mid)) < k) low = mid; else high = mid; }
    const u = asks(high), l = size(u); if (Math.abs(l / k - 1) < 1e-6 && dot(u, q) > l * cos(LEANS / 2)) return { turn: by(u, 1 / l), bend: k };
  }
}

// (whether a strand hung so stays there: its energy curves up every way its points and segments can go, by at least `ROUSED` of their
// weight, 1/s², so nothing grows. Its curving by differences of its slope, three segments apart at once, and its sign by LDLᵀ)
const ROUSED = 4, NUDGE = 1e-6, BLOCK = 6;
function stands({ at, k, lengths, bend, rests, poses, mass, borne }, held) {
  const n = lengths.length, first = held - 1, blocks = n - first, all = BLOCK * blocks, wide = 2 * BLOCK, X = at.map((p) => p.slice()), Q = poses.map((q) => q.slice());
  const slope = () => {
    const g = new Float64Array(all);
    for (let j = first; j < n; j++) {
      const o = BLOCK * (j - first), [x, y, z, w] = Q[j], d = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)], e = sub(X[j + 1], X[j]), f = e.map((v, c) => k[j] * (v - lengths[j] * d[c])), t = cross(d, f);
      for (let c = 0; c < 3; c++) { g[o + 3 + c] += f[c]; if (o) g[o - 3 + c] -= f[c]; g[o + c] -= lengths[j] * t[c]; }
      const p = times(Q[j - 1], rests[j - 1]), u = times(p, back(Q[j])), s = 0.5 * bend[j - 1] * (u[3] < 0 ? -1 : 1); for (let c = 0; c < 3; c++) { g[o + c] -= s * u[c]; if (o) g[o - BLOCK + c] += s * u[c]; }
    }
    return g;
  };
  // (rows of the lower band, the diagonal last)
  const H = new Float64Array(all * wide), put = (r, c, v) => { if (c <= r && r - c < wide) H[wide * r + wide - 1 - r + c] += v; };
  for (let from = 0; from < 3; from++) for (let c = 0; c < BLOCK; c++) {
    const nudged = (much) => { for (let b = from; b < blocks; b += 3) if (c < 3) { const w = [0, 0, 0, 1]; w[c] = much / 2; Q[first + b] = times(w, poses[first + b]); } else X[first + b + 1][c - 3] = at[first + b + 1][c - 3] + much; return slope(); }, up = nudged(NUDGE), down = nudged(-NUDGE);
    for (let b = from; b < blocks; b += 3) { if (c < 3) Q[first + b] = poses[first + b].slice(); else X[first + b + 1][c - 3] = at[first + b + 1][c - 3]; for (let r = BLOCK * max(0, b - 1); r < min(all, BLOCK * (b + 2)); r++) put(r, BLOCK * b + c, (up[r] - down[r]) / (2 * NUDGE)); }
  }
  for (let b = 0; b < blocks; b++) { const i = first + b + 1, o = BLOCK * b + 3, on = borne[i]; for (let r = 0; r < 3; r++) for (let c = 0; c <= r; c++) put(o + r, o + c, (r === c ? -ROUSED * mass[i] : 0) + (on === null ? 0 : on === true ? +(r === c) * FIRM * mass[i] : FIRM * mass[i] * on[r] * on[c])); }
  for (let r = 0; r < all; r++) for (let c = max(0, r - wide + 1); c <= r; c++) {
    const row = wide * r + wide - 1 - r; let sum = H[row + c]; for (let q = max(0, r - wide + 1); q < c; q++) sum -= H[row + q] * H[wide * c + wide - 1 - c + q] * H[wide * q + wide - 1];
    if (c === r) { if (!(sum > 0)) return false; H[row + c] = sum; } else H[row + c] = sum / H[wide * c + wide - 1];
  }
  return true;
}
// (how hard what a strand lies on holds it there, 1/s²; and how much stiffer a strand that would fall over is made at a time, and how often)
const FIRM = 1e5, STURDIER = 1.4, TRIES = 9;

/** strands of `each` points of `points` (a space whose up is y), the first `held` of each held: { masses, rods }, how many joints were `stiffened`, and how much stiffer than told each strand is so that it stands as it was drawn (`sturdier`, 0 where nothing asked made it). `under(i)` is the way out of what a point lies on, true where that holds it every way, or null: it bears of a strand's weight what bends it there. `of(strand)`
 * tells what each weighs (kg/m), bends at (N m²) and stretches at (N for its own length again) */
export function hungRods(points, each, of, held = 2, under = () => null) {
  const count = points.length / 3 / each, n = each - 1, masses = new Float64Array(count * each), rods = { points: [], after: [], lengths: [], stretch: [], bend: [], rests: [], poses: [] }, sturdier = new Float32Array(count); let stiffened = 0;
  for (let s = 0; s < count; s++) {
    const { weight, bends, stretch } = of(s), at = Array.from({ length: each }, (_, i) => [0, 1, 2].map((e) => points[3 * (s * each + i) + e])), { ways: e, l, mass } = weighed(at, weight, held), holds = (i) => under(s * each + i);
    let laid = null, firm = 1; for (let t = 0; t < TRIES; t++, firm *= STURDIER) { laid = hung({ at, e, l, mass, holds }, firm * bends, stretch, held); if (stands(laid, held)) { sturdier[s] = firm; break; } }
    const from = s * each, first = s * n; masses.set(mass, from); stiffened += laid.stiffened;
    for (let i = 0; i < n; i++) { rods.points.push(from + i, from + i + 1); rods.after.push(i + 1 < n ? first + i + 1 : -1); rods.lengths.push(laid.lengths[i]); rods.stretch.push(i < held - 1 ? 0 : laid.k[i]); rods.bend.push(laid.bend[i]); rods.rests.push(...laid.rests[i]); rods.poses.push(...laid.poses[i]); }
  }
  return { masses, rods, stiffened, sturdier, joints: count * (each - held) };
}
/** strands as hungRods has them, but at rest only as bent as `bent` says (each point's change of way there, 0 straight): they hang where they lie only if they were let hang there (aya/hang.js) */
export function setRods(points, each, bent, of, held = 2) {
  const count = points.length / 3 / each, n = each - 1, masses = new Float64Array(count * each), rods = { points: [], after: [], lengths: [], stretch: [], bend: [], rests: [], poses: [], open: [] };
  for (let s = 0; s < count; s++) {
    const { weight, bends, stretch, open = 1 } = of(s), at = Array.from({ length: each }, (_, i) => [0, 1, 2].map((e) => points[3 * (s * each + i) + e])), { ways, l, mass } = weighed(at, weight, held), d = ways.map((w, i) => by(w, 1 / l[i])); let pose = between([0, 0, 1], d[0]), hangs = 0; const pulls = new Array(n);
    for (let i = n - 1; i >= 0; i--) { hangs -= DOWN[1] * mass[i + 1]; pulls[i] = i < held - 1 ? 0 : hangs * max(0, -d[i][1]); } masses.set(mass, s * each);
    for (let i = 0; i < n; i++) { const pull = max(stretch, (SHEARS * bends) / l[i] ** 2), long = l[i] / (1 + pulls[i] / pull); if (i) pose = times(between(d[i - 1], d[i]), pose); rods.points.push(s * each + i, s * each + i + 1); rods.after.push(i + 1 < n ? s * n + i + 1 : -1); rods.lengths.push(long); rods.stretch.push(i < held - 1 ? 0 : pull / long); rods.bend.push(jointOf(bends, l, i, held)); rods.open.push(open); const o = 3 * (s * each + i + 1); rods.rests.push(...(i + 1 < n ? times(times(back(pose), between(d[i], unit(add(d[i], bent.slice(o, o + 3))))), pose) : [0, 0, 0, 1])); rods.poses.push(...pose); }
  }
  return { masses, rods };
}
const weighed = (at, weight, held) => { const ways = at.slice(1).map((p, i) => sub(p, at[i])), l = ways.map(size); return { ways, l, mass: at.map((_, i) => (i < held ? 0 : (weight * (l[i - 1] + (l[i] ?? 0))) / 2)) }; };
// (how hard the joint past segment i is to bend)
const jointOf = (bends, l, i, held) => (4 * bends) / (i < held - 1 ? l[i + 1] / 2 : (l[i] + (l[i + 1] ?? l[i])) / 2);
// a strand laid out so that it hangs as it lies: what hangs on each segment, and so how that lies unloaded, then each joint's rest turn from the tip up
function hung({ at, e, l, mass, holds }, bends, stretch, held) {
  const n = l.length, k = l.map((v) => max(stretch, (SHEARS * bends) / v ** 2) / v), ways = new Array(n); let hangs = [0, 0, 0], stiffened = 0; const borne = new Array(n + 1).fill(null);
  for (let i = n - 1; i >= 0; i--) {
    hangs = hangs.map((v, q) => v + mass[i + 1] * DOWN[q]); const out = holds(i + 1); if (out) { const a = by(e[i], 1 / l[i]), across = (v) => sub(v, by(a, dot(v, a))); if (out === true) { hangs = sub(hangs, across(hangs)); borne[i + 1] = true; } else { const way = across(out), bears = max(0, -dot(across(hangs), way) / max(dot(way, way), 0.05)); hangs = hangs.map((v, q) => v + bears * out[q]); if (bears > 0) borne[i + 1] = out; } }
    ways[i] = i < held - 1 ? e[i] : sub(e[i], by(hangs, 1 / k[i]));
  }
  const lengths = ways.map(size), d = ways.map((w, i) => by(w, 1 / lengths[i])), poses = []; for (let i = 0; i < n; i++) poses.push(i ? times(between(d[i - 1], d[i]), poses[i - 1]) : between([0, 0, 1], d[0]));
  const bend = l.map((_, i) => jointOf(bends, l, i, held)), rests = l.map(() => [0, 0, 0, 1]);
  for (let i = n - 1; i >= held - 1; i--) {
    const after = i + 1 < n ? by(times(poses[i + 1], back(rests[i])), bend[i]) : [0, 0, 0, 0], was = bend[i - 1], { turn, bend: needs } = turnHeld(poses[i], by(e[i], 2 * k[i] * lengths[i]), after, was);
    bend[i - 1] = needs; stiffened += +(needs > was); rests[i - 1] = times(back(poses[i - 1]), turn);
  }
  return { at, k, lengths, bend, rests, poses, mass, borne, stiffened };
}
