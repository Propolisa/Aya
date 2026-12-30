// SPDX-License-Identifier: CC0-1.0
// What hair is fastened with. A tie grips by friction alone: it slips toward the ends of the hair while more pulls on it than it grips with, and once past them it is off.
const { PI, max, min, abs, cos, atan2, hypot, exp } = Math, GRAVITY = 9.81, HAIR = 1320, WATER = 1000, AIR = 1.2;
// (hair on elastic, by eye: measured on hard rubber and nylon it rubs no less wet than dry, so water loosens a tie by its pull alone; and how much of what is over its hold a slipping tie is slowed by, N s/m)
const RUBS = 0.35, SLOWS = 40;
// (how far a tie slips before it is off, m; how far past it the middle of a bun is; how long a pull lasts to count, s; how soon hair soaks and dries, s, and the water it holds, of its own weight)
const LONG = 0.06, PAST = 0.04, LASTS = 0.05, SOAKS = 0.5, DRIES = 240, HOLDS = 0.5;
// (what the windings of a dry bun hold of what its tie grips with, how much of that water takes, and how much its coming loose does, by eye)
const HELD = 0.55, SLICK = 0.25, LOST = 0.5;
// (a head gone further in a step was set down elsewhere, as cloth has it, m)
const LEAPS = 0.75;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = hypot(...a) || 1; return a.map((v) => v / l); };

/** what a tie stretched to `tension` N bears along the hair before it slips, N: it presses all round, so 2 pi times as hard as it is stretched */
export const gripOf = (tension) => RUBS * 2 * PI * tension;
/** what pulls on a tie along the way `out` of it, N: the hair past it, `kg`, with the `water` it holds (kg), as its place is moved (`moved` m/s²) and as water or air goes by (`flow` m/s past it, of `density`), for a bun `across` m wide, `under` water or not (1 or 0) */
export const tieLoad = (bun, out, about) => dot(loadOf(bun, about), out);
function loadOf({ kg, water = 0, across }, { moved = [0, 0, 0], flow = [0, 0, 0], density = AIR, under = 0 } = {}) {
  const heavy = kg + water, sinks = heavy - under * (kg / HAIR + water / WATER) * WATER, drag = 0.5 * density * 0.5 * PI * (across / 2) ** 2 * hypot(...flow);
  return [0, 1, 2].map((e) => (e === 1 ? -GRAVITY * sinks : 0) - heavy * moved[e] + drag * flow[e]);
}
/** a tie at work on a bun (sway.js bunOf) of a head, stretched to `tension` N: step(dt, place, about) with the place of the head's hair (a matrix by columns), the `wind` about it (m/s) and the height of the `water` over it tells how far it still holds, 1 to 0.
 * `slip` (m), `load` and `grip` (N) are as they were last; again() puts it back.
 * `loose` is how far each rope of the bun has come unwound from its end in, m. The windings hold by rubbing on each other, pressed as the tie presses, `wound` (0 to 1) how tightly they were wound. What turns the bun or pushes across it
 * moves nothing while they hold it. What goes over their hold slips them, for as long as it does and by so much, further on the side pushed at. A looser bun holds less, and a wet one; nothing winds it up again.
 * `set` is how much of its winding hair that is out of it keeps at rest: water takes it, and drying does not give it back */
export function tieAtWork({ at, n, past, ball, count = 0, rest = 0 }, tension, wound = 1) {
  const side = unit(cross(n, abs(n[1]) < 0.9 * hypot(...n) ? [0, 1, 0] : [1, 0, 0])), fresh = { slip: 0, load: 0, off: false, set: 1 };
  let was = null, went = null, pulls = [0, 0, 0], wet = 0, stood = null, spun = 0, twists = 0;
  // (what it knew of how it goes, forgotten)
  const still = () => { was = went = stood = null; spun = twists = 0; pulls = [0, 0, 0]; };
  return Object.assign({
    tension, wound, loose: new Float64Array(count), ...fresh,
    step(dt, M, { wind = [0, 0, 0], water = null } = {}) {
      this.grip = gripOf(this.tension);
      if (this.off || !(dt > 0)) return this.off ? 0 : 1 - this.slip / LONG;
      const turned = (v) => [0, 1, 2].map((r) => M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2]);
      const place = turned(at.map((v, e) => v + n[e] * (PAST + this.slip))).map((v, r) => v + M[12 + r]), way = unit(turned(n)), a = unit(turned(side)), b = cross(way, a);
      if (was && hypot(...place.map((v, e) => v - was[e])) > LEAPS) still();
      const goes = place.map((v, e) => (was ? (v - was[e]) / dt : 0)), under = water !== null && place[1] < water ? 1 : 0;
      wet = under ? min(1, wet + dt / SOAKS) : wet * exp(-dt / DRIES);
      this.set = min(this.set, 1 - wet);
      // (a step's jitter is no pull)
      const lasts = 1 - exp(-dt / LASTS);
      pulls = pulls.map((v, e) => v + ((went ? (goes[e] - went[e]) / dt : 0) - v) * lasts);
      went = was && goes; was = place;
      const flow = goes.map((v, e) => (under ? 0 : wind[e]) - v), pull = loadOf({ kg: past, water: HOLDS * past * wet, across: 2 * ball }, { moved: pulls, flow, density: under ? WATER : AIR, under });
      this.load = dot(pull, way);
      // (how fast it turns about itself, as its side has gone round since)
      const spin = stood ? atan2(-dot(stood, b), dot(stood, a)) / dt : 0;
      twists += ((stood ? (spin - spun) / dt : 0) - twists) * lasts;
      stood = a; spun = spin;
      this.unwinds([dot(pull, a), dot(pull, b)], 0.4 * past * (1 + HOLDS * wet) * ball ** 2 * abs(twists), dt);
      this.slip = min(LONG, this.slip + (max(0, this.load - this.grip) / SLOWS) * dt);
      this.off = this.slip >= LONG;
      return 1 - this.slip / LONG;
    },
    // (its ropes slip by what a push across it, N, and a moment about it, N m, go over their hold)
    unwinds(push, moment, dt) {
      this.works = moment / ball + 0.5 * hypot(...push);
      this.holds = this.wound * HELD * this.grip * (1 - SLICK * wet);
      const from = atan2(push[1], push[0]);
      this.loose.forEach((v, k) => {
        const over = this.works * (1 + 0.5 * cos(from - (2 * PI * k) / count)) - this.holds * (1 - LOST * (v / rest));
        this.loose[k] = min(rest, v + (max(0, over) / SLOWS) * dt);
      });
    },
    again() { Object.assign(this, fresh); this.loose.fill(0); still(); },
  });
}
