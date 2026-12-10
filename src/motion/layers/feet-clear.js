// Feet clear: feet kept out of the ground and of what stands on it beside them, as a game's foot IK keeps them
import { z } from 'zod';
import { STEP as RISE } from '../synth.js';
import { defineLayer } from '../stages.js';
import { chainOf } from '../bones.js';
import { springTo } from '../spring.js';
import { aim, rotationOf, twoBone } from '../body.js';
import { legsOf } from './legs.js';
import { skip, carryHeld } from './target.js';

// (DEEP: m under the ground at its spot a point lies inside what stands there; PRESS: m a planted sole may press into
// it, the allowance eased in and out over PRESSING s; SINK: m of sinking past that over which a lift eases in;
// PUSHING: s a push takes to settle half way; STEP: m the way out is looked along in, then halved down HALVINGS times; WAYS: the ways along the ground looked in; ASIDE: s
// it takes to ease half out or in for a rule it stands aside for)
const DEEP = 0.02, PRESS = 0.005, PRESSING = 0.1, SINK = 0.01, PUSHING = 0.03, STEP = 0.03, HALVINGS = 4, ASIDE = 0.15;
const WAYS = Array.from({ length: 12 }, (_, k) => [Math.sin(k * Math.PI / 6), Math.cos(k * Math.PI / 6)]), AROUND = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
// the point a foot `length` long from `at` reaches at the height of `tip`, toward it
const reachOf = (at, tip, length) => {
  const dy = Math.max(-length, Math.min(length, tip[1] - at[1])), r = Math.sqrt(length * length - dy * dy) / (Math.hypot(tip[0] - at[0], tip[2] - at[2]) || 1);
  return [at[0] + (tip[0] - at[0]) * r, at[1] + dy, at[2] + (tip[2] - at[2]) * r];
};
// soft IK: a goal within `soft` m of a leg's full reach drawn in toward the hip, so a straight knee eases rather than snaps
const softened = (hip, goal, length, soft) => {
  const d = Math.hypot(goal[0] - hip[0], goal[1] - hip[1], goal[2] - hip[2]), start = length - soft;
  if (!soft || d <= start) return goal;
  const k = (start + soft * (1 - Math.exp((start - d) / soft))) / d;
  return goal.map((v, n) => hip[n] + (v - hip[n]) * k);
};
// (a move of `d` m eased in: none at none, all of it from `over` m on, with no kink at either end)
const eased = (d, over) => (d <= 0 ? 0 : d < over ? d * d * (2 * over - d) / (over * over) : d);

defineLayer({
  kind: 'feet-clear', category: 'contact', stage: 'pose',
  describe: "Feet clear: a foot whose ankle or toe comes within the margin of what stands on the ground (a table, a seat, a wall) is moved along the ground the shortest way out of it, eased in over the margin and on a critically damped spring, so a planted foot stays planted where it is moved to and a swinging one glides past; with floor, a foot sunk into the ground it stands on is lifted out, the heel up as in a push-off, a planted sole let press in half a centimetre. Each foot keeps its turn; the legs solve in closed form, as the solver moves them for the move and no more, so a leg barely moved is barely changed",
  settings: z.object({
    margin: z.number().min(0).max(0.2).default(0.05).meta({ description: 'How far the foot keeps from what stands beside it, m' }),
    push: z.number().min(0.05).max(0.6).default(0.35).meta({ description: 'The most a foot is moved, m: deeper in, it is left' }),
    floor: z.boolean().default(true).meta({ description: 'A foot sunk into the ground it stands on is lifted out' }),
    sunk: z.number().min(0).max(0.2).default(0).meta({ description: "How far under the top of what stands higher than its floor a foot is lifted out of it as well, m, as a foot left on a ledge the body drops from (0: only the floor's)" }),
    ease: z.number().min(0).max(0.3).default(0.12).meta({ description: 'Half-life over which a foot lifted out of the floor settles back once it no longer needs the lift, s, so the knee eases out of it; a foot the motion lifts clear lets go as it rises (0: at once)' }),
    soft: z.number().min(0).max(0.1).default(0.02).meta({ description: "How far short of a leg's full reach its knee starts to straighten softly, m, so a nearly straight leg lifted a little bends smoothly (0: hard)" }),
    edge: z.number().min(0).max(0.3).default(0).meta({ description: "While a move rises onto a top or drops off one, how far under that top a foot is lifted onto it rather than pushed back off it, m, so a foot coming over its edge stands on it and one left on it never sinks in (0: pushed back)" }),
    aside: z.array(z.string()).default([]).meta({ description: 'Rules it eases out for while they play or hold, and back in after (pick, carry, put)' }),
  }),
  make: (s, { skeleton, channels }) => {
    const legs = legsOf(skeleton), toes = ['right_foot', 'left_foot'].map((c) => chainOf(skeleton, c).at(-1));
    if (legs.length < 2 || toes.some((t) => t === undefined)) return skip;
    const feet = toes.map((t) => Math.hypot(...skeleton.rest[t]));
    // a lift ([m, m/s, how far its foot stood clear of the floor]) up to `need` at once, settled back over `ease` s but let
    // go as fast as the foot rises clear of the floor (`clear` m), so the toe never jumps up with it
    const settle = (lift, need, clear, dt) => {
      const was = lift[0], rose = Math.max(0, clear - lift[2]), held = (v) => lift.splice(0, 2, v, (v - was) / dt);
      lift[2] = clear;
      if (s.ease) springTo(lift, need, s.ease, dt);
      if (lift[0] > was - rose) held(Math.max(need, was - rose));
      if (lift[0] < need) held(need);
    };
    // (the ankles' and toes' goals, and where they are: [ankles, toes], a point each leg)
    const pair = () => [legs.map(() => new Float64Array(3)), legs.map(() => new Float64Array(3))], goals = pair(), still = pair();
    const motion = new Float64Array(channels), rest = new Float64Array(channels), turned = legs.flatMap((leg) => [leg.hip, leg.knee, leg.ankle].flatMap((b) => [0, 1, 2].map((k) => rotationOf(b) + k)));
    // (clear: nothing standing over a point within the margin around it, the points moved `t` m along `way`; a point
    // under the floor the body stands on is the floor's)
    // (over its edge: a point within `edge` under the top a move rises onto or drops off, lifted onto it rather than pushed off it)
    const overEdge = (f, g, y) => s.edge > 0 && f.top != null && Math.abs(g - f.top) < DEEP && g - y < s.edge;
    const clear = (f, points, way = [0, 0], t = 0) => points.every(([x, y, z]) => AROUND.every(([u, v]) => { const g = f.ground(x + way[0] * t + u * s.margin, z + way[1] * t + v * s.margin); return g <= Math.max(y, f.floor) + DEEP || overEdge(f, g, y); }));
    // the shortest move along the ground that clears a leg's points, or none
    const pushOf = (f, points) => {
      if (clear(f, points)) return [0, 0];
      let best = null;
      for (const way of WAYS) {
        let t = STEP; while (t <= s.push && t < (best?.t ?? Infinity) && !clear(f, points, way, t)) t += STEP;
        if (t > s.push || t >= (best?.t ?? Infinity)) continue;
        let lo = t - STEP; for (let k = 0; k < HALVINGS; k++) { const mid = (lo + t) / 2; if (clear(f, points, way, mid)) t = mid; else lo = mid; }
        best = { way, t };
      }
      return best ? [best.way[0] * eased(best.t, s.margin), best.way[1] * eased(best.t, s.margin)] : [0, 0];
    };
    // (in the gait, a foot the ground stage holds is not moved along the ground: its push stays as it was when it came
    // down; a move's feet are cleared as it plays them)
    const holding = (f, i) => !f.moving && !f.rules?.some(Boolean) && (f.held ?? []).some((h) => (h.bone === legs[i].ankle || h.bone === toes[i]) && (h.stands ?? h.hold) > 0);
    // (how far a point lies under the ground it stands on: a rise over RISE is what stands on it, not its floor, unless the
    // point lies within `sunk` under its top)
    const under = (f, [x, y, z]) => { const g = f.ground(x, z); return (g - f.floor <= RISE || g - y < s.sunk || overEdge(f, g, y) ? g : f.floor) - y; };
    // the legs solved from the pose `from` to their ankles' goals, each foot turned so its toe goes to its tip, into f.x
    const solve = (f, from, [ankles, toeTips]) => {
      f.x.set(from);
      const nested = f.body.fk(f.x, f.body.position), pole = [Math.sin(f.body.heading), 0, Math.cos(f.body.heading)];
      legs.forEach((leg, i) => twoBone(f.x, f.model.skeleton.meanQ, nested, [leg.hip, leg.knee, leg.ankle], softened(nested.at[leg.hip], ankles[i], leg.length, s.soft), pole));
      const bent = f.body.fk(f.x, f.body.position);
      legs.forEach((leg, i) => aim(f.x, f.model.skeleton.meanQ, bent, leg.ankle, toes[i], reachOf(bent.at[leg.ankle], toeTips[i], feet[i])));
    };
    return (f) => {
      if (!f.weight) return;
      const on = (f.state.on ??= [1, 0]); springTo(on, s.aside.some((r) => f.rules?.includes(r)) ? 0 : 1, ASIDE, f.dt);
      const weight = f.weight * Math.max(0, Math.min(1, on[0])); if (weight < 1e-3) return;
      const pose = f.pose.update(f.x, f.body), pressed = (f.state.pressed ??= legs.map(() => [0, 0])), pushed = (f.state.pushed ??= legs.map(() => [[0, 0], [0, 0]])), lifts = (f.state.lifts ??= legs.map(() => [0, 0, 0]));
      let moved = false;
      legs.forEach((leg, i) => {
        const points = [pose.joint[leg.ankle], pose.joint[toes[i]]];
        if (!holding(f, i)) { const push = pushOf(f, points); pushed[i].forEach((xv, k) => springTo(xv, push[k], PUSHING, f.dt)); }
        const [px, pz] = pushed[i].map(([v]) => v);
        springTo(pressed[i], f.planted?.[i] ? PRESS : 0, PRESSING, f.dt);
        const depth = s.floor ? Math.max(...points.map(([x, y, z]) => under(f, [x + px, y, z + pz]))) : 0, lift = eased(depth - pressed[i][0], SINK);
        settle(lifts[i], lift, Math.max(0, -depth), f.dt);
        const by = [px, lifts[i][0], pz].map((v) => v * weight);
        for (let k = 0; k < 3; k++) for (const p of [0, 1]) { still[p][i][k] = points[p][k]; goals[p][i][k] = points[p][k] + by[k]; }
        moved ||= by.some(Boolean);
      });
      if (!moved) return;
      // (the solver's answer to the move less its answer to none, so its own bend of a leg that stays never shows)
      motion.set(f.x); solve(f, motion, still); rest.set(f.x); solve(f, motion, goals);
      for (const c of turned) f.x[c] = motion[c] + f.x[c] - rest[c];
      f.pose.update(f.x, f.body); carryHeld(f);
    };
  },
});
