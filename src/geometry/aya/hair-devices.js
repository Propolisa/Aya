// SPDX-License-Identifier: CC0-1.0
// What hair is fastened with. A tie grips by friction alone: it slips toward the ends of the hair while more pulls on it than it grips with, and once past them it is off.
const { PI, max, min, hypot, exp } = Math, GRAVITY = 9.81, HAIR = 1320, WATER = 1000, AIR = 1.2;
// (hair on elastic, by eye: measured on hard rubber and nylon it rubs no less wet than dry, so water loosens a tie by its pull alone; and how much of what is over its hold a slipping tie is slowed by, N s/m)
const RUBS = 0.35, SLOWS = 40;
// (how far a tie slips before it is off, m; how far past it the middle of a bun is; how long a pull lasts to count, s; how soon hair soaks and dries, s, and the water it holds, of its own weight)
const LONG = 0.06, PAST = 0.04, LASTS = 0.05, SOAKS = 0.5, DRIES = 240, HOLDS = 0.5;

/** what a tie stretched to `tension` N bears along the hair before it slips, N: it presses all round, so 2 pi times as hard as it is stretched */
export const gripOf = (tension) => RUBS * 2 * PI * tension;
/** what pulls on a tie along the way `out` of it, N: the hair past it, `kg`, with the `water` it holds (kg), as its place is moved (`moved` m/s²) and as water or air goes by (`flow` m/s past it, of `density`), for a bun `across` m wide, `under` water or not (1 or 0) */
export function tieLoad({ kg, water = 0, across }, out, { moved = [0, 0, 0], flow = [0, 0, 0], density = AIR, under = 0 } = {}) {
  const heavy = kg + water, sinks = heavy - under * (kg / HAIR + water / WATER) * WATER, drag = 0.5 * density * 0.5 * PI * (across / 2) ** 2 * hypot(...flow);
  return out.reduce((s, o, e) => s + o * ((e === 1 ? -GRAVITY * sinks : 0) - heavy * moved[e] + drag * flow[e]), 0);
}
/** a tie at work on a bun (sway.js bunOf) of a head, stretched to `tension` N: step(dt, place, about) with the place of the head's hair (a matrix by columns), the `wind` about it (m/s) and the height of the `water` over it tells how far it still holds, 1 to 0.
 * `slip` (m), `load` and `grip` (N) are as they were last; again() puts it back */
export function tieAtWork({ at, n, past, ball }, tension) {
  let was = null, went = null, pulls = [0, 0, 0], wet = 0; const start = { slip: 0, load: 0, off: false }, across = 2 * ball;
  return Object.assign({
    tension, ...start,
    step(dt, M, { wind = [0, 0, 0], water = null } = {}) {
      this.grip = gripOf(this.tension); if (this.off || !(dt > 0)) return this.off ? 0 : 1 - this.slip / LONG;
      const p = at.map((v, e) => v + n[e] * (PAST + this.slip)), place = [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]), way = [0, 1, 2].map((r) => M[r] * n[0] + M[4 + r] * n[1] + M[8 + r] * n[2]), l = hypot(...way), goes = place.map((v, e) => (was ? (v - was[e]) / dt : 0)), under = water !== null && place[1] < water ? 1 : 0;
      // (a step's jitter is no pull)
      const lasts = 1 - exp(-dt / LASTS); pulls = pulls.map((v, e) => v + ((went ? (goes[e] - went[e]) / dt : 0) - v) * lasts); wet = under ? min(1, wet + dt / SOAKS) : wet * exp(-dt / DRIES); went = was && goes; was = place;
      this.load = tieLoad({ kg: past, water: HOLDS * past * wet, across }, way.map((v) => v / l), { moved: pulls, flow: goes.map((v, e) => (under ? 0 : wind[e]) - v), density: under ? WATER : AIR, under });
      this.slip = min(LONG, this.slip + (max(0, this.load - this.grip) / SLOWS) * dt); this.off = this.slip >= LONG; return 1 - this.slip / LONG;
    },
    again() { Object.assign(this, start); was = went = null; pulls = [0, 0, 0]; },
  });
}
