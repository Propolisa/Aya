// Time Warp: a Clip's own time scale, as an F-curve over its content time (the time its keys, markers and strips are
// kept in). Its value is how slowly that moment plays: 1 normal, 2 half speed (it lasts twice as long), 0.5 double.
// Played time is its integral, T(t) = ∫ scale; a Clip plays T⁻¹ of the time it is played at, and lasts T(its end).
// Applying it bakes T into the Clip and clears it.
import { z } from 'zod';
import { FKey, keysAt } from './fcurve.js';

export const SCALE = [0.05, 20];
export const WarpCurve = z.object({ keys: z.array(FKey).default([]) })
  .meta({ description: "Its Time Warp: how slowly each moment of its content plays (1 normal, 2 half speed), as an F-curve; none plays it as kept" });

const STEP = 1 / 240;
const clamp = (y) => Math.min(SCALE[1], Math.max(SCALE[0], y));
export const scaleAt = (keys, t) => (keys.length ? clamp(keysAt(keys, t)) : 1);

// The map of a warp's keys: played(t) of a content time, content(T) of a played time, scale(t); made once per keys
function mapOf(keys) {
  const end = Math.max(STEP, ...keys.map((k) => k.t)), n = Math.ceil(end / STEP) + 1, ys = new Float64Array(n), T = new Float64Array(n);
  for (let i = 0; i < n; i++) ys[i] = scaleAt(keys, i * STEP);
  for (let i = 1; i < n; i++) T[i] = T[i - 1] + (ys[i - 1] + ys[i]) * STEP / 2;
  const last = (n - 1) * STEP;
  const played = (t) => {
    if (t <= 0) return t * ys[0];
    if (t >= last) return T[n - 1] + (t - last) * ys[n - 1];
    const p = t / STEP, i = Math.floor(p);
    return T[i] + (T[i + 1] - T[i]) * (p - i);
  };
  const content = (P) => {
    if (P <= 0) return P / ys[0];
    if (P >= T[n - 1]) return last + (P - T[n - 1]) / ys[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (T[mid] <= P) lo = mid; else hi = mid; }
    return (lo + (P - T[lo]) / (T[hi] - T[lo])) * STEP;
  };
  return { played, content, scale: (t) => scaleAt(keys, t) };
}
const maps = new WeakMap();
// a Clip's warp map, or null when it has none
export function timeWarpOf(clip) {
  const keys = clip?.warp?.keys; if (!keys?.length) return null;
  return maps.get(keys) ?? maps.set(keys, mapOf(keys)).get(keys);
}
export const playedTime = (clip, t) => timeWarpOf(clip)?.played(t) ?? t;
export const contentTime = (clip, t) => timeWarpOf(clip)?.content(t) ?? t;

// A warp with the span [a, b] of content lasting k times as long as now, what follows moving along. Never a jolt: the
// slowing eases in and out over a short ramp at each end (Bezier keys, auto clamped, flat where they meet what is
// outside), its level inside found so the span lasts exactly k times as long
export function warpScaled(keys, [a, b], k) {
  const was = (t) => scaleAt(keys, t), r = Math.min(0.25, (b - a) / 3), lasts = (ks) => { const m = mapOf(ks); return m.played(b) - m.played(a); };
  const outside = keys.filter((x) => x.t < a - 1e-6 || x.t > b + 1e-6), inner = keys.filter((x) => x.t > a + r + 1e-6 && x.t < b - r - 1e-6);
  const made = (m) => [...outside, { t: a, v: was(a) }, { t: a + r, v: clamp(was(a + r) * m) }, ...inner.map((x) => ({ ...x, v: clamp(x.v * m) })),
    { t: b - r, v: clamp(was(b - r) * m) }, { t: b, v: was(b) }].sort((p, q) => p.t - q.t);
  // (the level by the secant method: how long the span lasts grows smoothly with it)
  const goal = k * (keys.length ? lasts(keys) : b - a), off = (m) => lasts(made(m)) - goal;
  let [m0, m1] = [k, k * 1.1];
  for (let it = 0; it < 30; it++) {
    const f0 = off(m0), f1 = off(m1); if (Math.abs(f1) < 1e-6 || f1 === f0) break;
    [m0, m1] = [m1, Math.min(SCALE[1], Math.max(SCALE[0], m1 - (f1 * (m1 - m0)) / (f1 - f0)))];
  }
  return made(m1);
}
