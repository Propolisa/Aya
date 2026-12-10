// The one blend wherever a Clip plays: a strip in a Clip (program.js) and a Clip layer on a Character
// (motion/layers/clip.js). A pose here is partial, per part: V its premultiplied value, c its coverage, D its additive
// difference; over a base X it is X(1 - c) + V + D (a rotation: X and V weighed and normalized, then turned by D).
// Replacing places a value over it with a weight, turning as slerp does; adding adds a change from a reference with a
// weight. Weight, mask and influence are all one weight per part fed into these.

// nlerp's weight that turns as slerp does at `a`, between rotations whose dot is `cos`
export function slerpWeight(a, cos) {
  const th = Math.acos(Math.min(1, Math.abs(cos)));
  if (th < 1e-4 || a <= 0 || a >= 1) return a;
  const p = Math.sin(a * th), q = Math.sin((1 - a) * th);
  return p / (p + q);
}

// part o of a partial pose replaced by the value x (at xo) with weight a
export function place({ V, c, D }, k, o, x, xo, a) {
  if (a <= 0) return;
  const at = k.at[o], t = k.types[o];
  c[o] = (1 - a) * c[o] + a;
  if (t.size === 4) {
    const dot = V[at] * x[xo] + V[at + 1] * x[xo + 1] + V[at + 2] * x[xo + 2] + V[at + 3] * x[xo + 3];
    const lx = Math.hypot(x[xo], x[xo + 1], x[xo + 2], x[xo + 3]), lv = Math.hypot(V[at], V[at + 1], V[at + 2], V[at + 3]);
    const b = lv > 1e-9 ? slerpWeight(a, dot / (lx * lv)) : a, s = (b * (dot < 0 ? -1 : 1)) / lx;
    for (let e = 0; e < 4; e++) V[at + e] = (1 - b) * V[at + e] + s * x[xo + e];
  } else for (let e = 0; e < t.size; e++) V[at + e] = (1 - a) * V[at + e] + a * x[xo + e];
  for (let e = 0; e < t.delta; e++) D[k.dat[o] + e] *= 1 - a;
}

// part o of a partial pose turned or moved by the change d (at dop) with weight a
export function add({ D }, k, o, d, dop, a) {
  for (let e = 0; e < k.types[o].delta; e++) D[k.dat[o] + e] += a * d[dop + e];
}

// the additive change of part o from `was` to `now` (full poses in the kind's layout), into `out`
export function changeOf(k, o, was, now, out) {
  const at = k.at[o];
  if (k.types[o].size !== 4) { for (let e = 0; e < k.types[o].size; e++) out[e] = now[at + e] - was[at + e]; return out; }
  const d = qlog(qmul(qconj([was[at], was[at + 1], was[at + 2], was[at + 3]]), [now[at], now[at + 1], now[at + 2], now[at + 3]]));
  out[0] = d[0]; out[1] = d[1]; out[2] = d[2];
  return out;
}

// a partial pose over a base (values in the kind's layout), into `out`
export function over({ V, c, D }, k, base, out) {
  k.parts.forEach((_, o) => {
    const at = k.at[o], dat = k.dat[o], keep = 1 - c[o];
    if (k.types[o].size === 4) {
      const lv = Math.hypot(V[at], V[at + 1], V[at + 2], V[at + 3]), lb = Math.hypot(base[at], base[at + 1], base[at + 2], base[at + 3]) || 1, cos = dot4(base, at, V, at);
      const b = lv > 1e-9 ? slerpWeight(lv / (keep + lv), cos / (lb * lv)) : 0, side = cos < 0 ? -1 : 1;
      const q = [0, 1, 2, 3].map((e) => (1 - b) * base[at + e] * side / lb + (lv > 1e-9 ? b * V[at + e] / lv : 0)), l = Math.hypot(...q) || 1;
      const turned = qmul(q.map((v) => v / l), qexp(D[dat], D[dat + 1], D[dat + 2]));
      for (let e = 0; e < 4; e++) out[at + e] = turned[e];
    } else for (let e = 0; e < k.types[o].size; e++) out[at + e] = keep * base[at + e] + V[at + e] + D[dat + e];
  });
  return out;
}
export const identityOf = (k) => { const b = new Float64Array(k.size); k.types.forEach((t, o) => { if (t.size === 4) b[k.at[o]] = 1; }); return b; };
// a partial pose per kind over nothing: each kind's values
export const resolvedOf = (acc, kinds) => new Map([...acc].map(([kind, a]) => { const k = kinds.get(kind); return [kind, over(a, k, identityOf(k), new Float64Array(k.size))]; }));

// a Clip evaluated alone added to `below` by its change from `ref` (its values alone at its first frame), with weight w
// and each part's own weight (`scale`, per kind, 1 where none)
export function fold(alone, below, w, ref, kinds, scale) {
  const d = [0, 0, 0];
  for (const [kind, now] of resolvedOf(alone, kinds)) {
    const k = kinds.get(kind), into = below.get(kind), s = scale?.get(kind);
    if (into) k.parts.forEach((_, o) => add(into, k, o, changeOf(k, o, ref.get(kind), now, d), 0, w * (s ? s[o] : 1)));
  }
}

// ---- quaternions (w, x, y, z)
export const dot4 = (a, i, b, j) => a[i] * b[j] + a[i + 1] * b[j + 1] + a[i + 2] * b[j + 2] + a[i + 3] * b[j + 3];
export const qmul = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2], a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
export const qconj = (q) => [q[0], -q[1], -q[2], -q[3]];
export const qexp = (x, y, z) => { const a = Math.hypot(x, y, z), s = a > 1e-12 ? Math.sin(a / 2) / a : 0.5; return [Math.cos(a / 2), x * s, y * s, z * s]; };
export const qlog = (q) => { const s = q[0] < 0 ? -1 : 1, n = Math.hypot(q[1], q[2], q[3]), a = 2 * Math.atan2(n, q[0] * s) / Math.max(n, 1e-12); return [q[1] * s * a, q[2] * s * a, q[3] * s * a]; };
