// Characters among each other, as game crowds keep them: each Character is the capsules of its body's parts (the
// intersect check's, checks/body.js), and the World answers the others near a place (World.characters). Three steps of
// the motion graph read them, each the established technique for its part:
// - the plan (planner.js) costs the ground crowded by others, so a route goes round a jam where the map gives a way;
// - steer (methods/steer.js) anticipates: the time to collision with each other, from both velocities, turns or slows
//   the asked velocity before paths cross (the power law of Karamouzas, Skinner and Guy 2014);
// - travel (runtime.js) resists: a move into another's parts is taken out along the contact, and an overlap left is
//   eased out half by each, so two meeting push each other apart evenly with no step outside the Characters.
import { capsulesOf, scaleOf, endsOf } from '../checks/body.js';

// (POWER: the power law's scale k, exponent m and horizon t0 s; RELAX: s the asked velocity takes the avoidance over,
// its steady state; MOST: m/s² of avoidance at most; SPACE: m kept beyond touching; NEAR: m the others are looked for
// within; EASE: s an overlap eases out in, half life)
const POWER = { k: 1.5, m: 2, t0: 3 }, RELAX = 0.54, MOST = 20, SPACE = 0.1, NEAR = 6, EASE = 0.05;
// (CROWDED: s a cell's walk costs more for each other standing on it, falling off over SPREAD m)
const CROWDED = 1.5, SPREAD = 0.6;
const flat = (v) => Math.hypot(v[0], v[1]);

// A model's parts as capsules it shows a pose with: capsules(joints) gives [[from, to, radius]], world places
export function partsOf(skeleton) {
  const parts = capsulesOf(skeleton);
  let scale = null;
  return (joints) => { scale ??= scaleOf(skeleton, joints); return parts.map((c) => { const [a, b] = endsOf(c, joints, scale); return [a, b, c.radius * scale]; }); };
}
// a Character's footprint: the circle its parts stand in about [x, z]
export const footprintOf = (capsules, at) => capsules.reduce((r, [a, b, w]) => Math.max(r, Math.hypot(a[0] - at[0], a[2] - at[2]) + w, Math.hypot(b[0] - at[0], b[2] - at[2]) + w), 0);

// the closest points between segments p (p0 to p1) and q: their distance, the points left in P and Q (made once,
// read before the next call)
const P = [0, 0, 0], Q = [0, 0, 0];
function closest(p0, p1, q0, q1) {
  const d1x = p1[0] - p0[0], d1y = p1[1] - p0[1], d1z = p1[2] - p0[2], d2x = q1[0] - q0[0], d2y = q1[1] - q0[1], d2z = q1[2] - q0[2];
  const rx = p0[0] - q0[0], ry = p0[1] - q0[1], rz = p0[2] - q0[2];
  const a = d1x * d1x + d1y * d1y + d1z * d1z, e = d2x * d2x + d2y * d2y + d2z * d2z, f = d2x * rx + d2y * ry + d2z * rz;
  let s = 0, t = 0;
  if (a < 1e-12) t = e < 1e-12 ? 0 : Math.max(0, Math.min(1, f / e));
  else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e < 1e-12) s = Math.max(0, Math.min(1, -c / a));
    else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z, den = a * e - b * b;
      s = den > 1e-12 ? Math.max(0, Math.min(1, (b * f - c * e) / den)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.max(0, Math.min(1, -c / a)); } else if (t > 1) { t = 1; s = Math.max(0, Math.min(1, (b - c) / a)); }
    }
  }
  P[0] = p0[0] + d1x * s; P[1] = p0[1] + d1y * s; P[2] = p0[2] + d1z * s; Q[0] = q0[0] + d2x * t; Q[1] = q0[1] + d2y * t; Q[2] = q0[2] + d2z * t;
  return Math.hypot(P[0] - Q[0], P[1] - Q[1], P[2] - Q[2]);
}
// whether a capsule (or a body, its footprint `reach` m about `at`) can meet another's parts: their circles over the
// ground meet, the broad phase before the parts
const within = (at, reach, o) => Math.hypot(o.at[0] - at[0], o.at[2] - at[2]) <= reach + o.radius;

// how far a capsule passes into the others' parts: { depth, normal [x, y, z] out of them, at } of the deepest, or null
export function overlapOf(from, to, radius, others) {
  let best = null;
  const mid = [(from[0] + to[0]) / 2, 0, (from[2] + to[2]) / 2], reach = Math.hypot(to[0] - from[0], to[2] - from[2]) / 2 + radius;
  for (const o of others) if (within(mid, reach, o)) for (const [a, b, w] of o.capsules) {
    const d = closest(from, to, a, b), depth = radius + w - d;
    if (depth > 0 && (!best || depth > best.depth)) best = { depth, normal: d > 1e-6 ? P.map((v, k) => (v - Q[k]) / d) : [1, 0, 0], at: [...Q], into: `character ${o.id}` };
  }
  return best;
}

// A Character's own parts against the others': each other met, the way out of it over the ground ([x, z], unit) and
// how deep, the deepest pair's
export function contactsOf(own, others) {
  const met = [], at = own[0][0], reach = footprintOf(own, at);
  for (const o of others) {
    if (!within(at, reach, o)) continue;
    let deepest = null;
    for (const [p0, p1, r] of own) for (const [q0, q1, w] of o.capsules) {
      const depth = r + w - closest(p0, p1, q0, q1);
      if (depth <= 0 || (deepest && depth <= deepest.depth)) continue;
      const out = [P[0] - Q[0], P[2] - Q[2]], l = flat(out);
      deepest = { depth, out: l > 1e-6 ? [out[0] / l, out[1] / l] : awayOf(own, o) };
    }
    if (deepest) met.push(deepest);
  }
  return met;
}
// (straight up through each other: apart from where the other stands)
const awayOf = (own, o) => { const d = [own[0][0][0] - o.at[0], own[0][0][2] - o.at[2]], l = flat(d); return l > 1e-6 ? [d[0] / l, d[1] / l] : [1, 0]; };

// A move [dx, dz] resisted by the others the parts meet: what of it runs into each taken out, and over dt s (none: 0)
// the overlap eased out by half (the other eases out its own half), never pushed back by more than it overlaps
export function resisted([dx, dz], own, others, dt) {
  let mx = dx, mz = dz;
  const share = (1 - Math.exp(-dt * Math.LN2 / EASE)) / 2;
  for (const { depth, out } of contactsOf(own, others)) {
    const into = mx * out[0] + mz * out[1];
    if (into < 0) { mx -= into * out[0]; mz -= into * out[1]; }
    mx += out[0] * depth * share; mz += out[1] * depth * share;
  }
  return [mx, mz];
}

// The asked velocity turned from the others ahead (`at` [x, z], `velocity` [x, z] the body's own now, `radius` its
// footprint): each other's time to collision τ from both velocities pushes it away with the power law's force
// k e^(-τ/t0) / τ^m, steadied over RELAX s; an other already overlapping pushes it straight off
export function avoided(asked, { at, velocity, radius }, others) {
  let fx = 0, fz = 0;
  const { k, m, t0 } = POWER;
  for (const o of others) {
    const w = [o.at[0] - at[0], o.at[2] - at[1]], v = [velocity[0] - o.velocity[0], velocity[1] - o.velocity[1]], r = radius + o.radius + SPACE;
    const c = w[0] * w[0] + w[1] * w[1] - r * r;
    if (c < 0) { const l = flat(w) || 1; fx -= w[0] / l * MOST; fz -= w[1] / l * MOST; continue; }
    const a = v[0] * v[0] + v[1] * v[1], b = w[0] * v[0] + w[1] * v[1], disc = b * b - a * c;
    if (a < 1e-9 || disc <= 0) continue;
    const root = Math.sqrt(disc), tau = (b - root) / a;
    if (tau <= 0) continue;
    const scale = -k * Math.exp(-tau / t0) * (m / tau + 1 / t0) / (a * tau ** m);
    fx += scale * (v[0] - (b * v[0] - a * w[0]) / root); fz += scale * (v[1] - (b * v[1] - a * w[1]) / root);
  }
  const f = Math.hypot(fx, fz);
  if (f < 1e-6) return asked;
  const s = Math.min(1, MOST / f) * RELAX;
  return [asked[0] + fx * s, asked[1] + fz * s];
}

// the cost a planner adds a cell for the others standing about it, s: CROWDED for one stood on it, falling off over
// SPREAD m; none past 3 SPREAD
export function crowdCost(others) {
  if (!others.length) return null;
  // (the others by the BIN m square they stand in, each square read with its neighbours: none past 3 SPREAD falls in more)
  const BIN = 3 * SPREAD, bins = new Map(), key = (i, j) => i * 73856093 ^ j * 19349663;
  for (const o of others) { const k = key(Math.floor(o.at[0] / BIN), Math.floor(o.at[2] / BIN)); (bins.get(k) ?? bins.set(k, []).get(k)).push(o.at); }
  return (x, z) => {
    const i = Math.floor(x / BIN), j = Math.floor(z / BIN);
    let c = 0;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const [ox, , oz] of bins.get(key(i + di, j + dj)) ?? []) c += Math.exp(-((ox - x) ** 2 + (oz - z) ** 2) / (2 * SPREAD * SPREAD));
    return c * CROWDED;
  };
}

// The Characters a World holds, as its `characters` answers them: each Character keeps its place in it after its step
// (keep(id, { at, velocity, capsules })), and a World for one of them (among(world, id)) meets the others: they answer
// World.characters, rays strike their parts (tagged character) and overlap finds them as it finds solids
export function crowd() {
  const kept = new Map();
  const near = (id, at, radius) => [...kept].filter(([o, c]) => o !== id && Math.hypot(c.at[0] - at[0], c.at[2] - at[2]) < radius + c.radius).map(([o, c]) => ({ id: o, ...c }));
  return {
    keep(id, { at, velocity, capsules }) { kept.set(id, { at, velocity, capsules, radius: footprintOf(capsules, at) }); },
    drop(id) { kept.delete(id); },
    get size() { return kept.size; },
    among(world, id) {
      const ray = (from, dir, far) => {
        const hit = world.ray(from, dir, far), l = Math.hypot(...dir), unit = dir.map((v) => v / l);
        let best = hit, bestD = hit ? Math.hypot(...hit.at.map((v, k) => v - from[k])) : far;
        for (const o of near(id, from, bestD)) if (passes(from, unit, bestD, o)) for (const [a, b, w] of o.capsules) {
          const t = rayCapsule(from, unit, bestD, a, b, w);
          if (t !== null) { const at = from.map((v, k) => v + unit[k] * t), d = closest(at, at, a, b), n = at.map((v, k) => (v - Q[k]) / (d || 1)); best = { at, normal: n, tags: ['character'], data: null }; bestD = t; }
        }
        return best;
      };
      const overlap = (from, to, radius, things) => {
        const solid = world.overlap?.(from, to, radius, things) ?? null, them = overlapOf(from, to, radius, near(id, from, NEAR));
        return !them ? solid : !solid || them.depth > solid.depth ? them : solid;
      };
      return { ...world, ray, overlap, characters: (at, radius = NEAR) => near(id, [at[0], 0, at[at.length - 1]], radius) };
    },
  };
}
// whether a ray comes within another's footprint over the ground before `far`: the broad phase before its parts
function passes(from, unit, far, o) {
  const ox = o.at[0] - from[0], oz = o.at[2] - from[2], l2 = unit[0] ** 2 + unit[2] ** 2;
  const t = l2 > 1e-9 ? Math.max(0, Math.min(far, (ox * unit[0] + oz * unit[2]) / l2)) : 0;
  return Math.hypot(ox - unit[0] * t, oz - unit[2] * t) <= o.radius;
}
// where a ray first meets a capsule, marched by the distance to it (sphere tracing): t, or null
function rayCapsule(from, unit, far, a, b, w) {
  if (closest(from, from, a, b) <= w) return null; // (from inside it: the easing apart frees it)
  for (let t = 0; t <= far;) {
    const p = from.map((v, k) => v + unit[k] * t), d = closest(p, p, a, b) - w;
    if (d < 1e-3) return t;
    t += Math.max(d, 1e-3);
  }
  return null;
}
