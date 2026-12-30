// Hands: the fingers of a hand that holds nothing, shaped by what it does. They rest in a loose curl, close toward a soft
// fist the faster the body goes, trail a little as the arm swings, and lie flat on a surface. A hand working through water
// is a flipper: fingers and thumb shut together, flat with a slight cup while its palm catches the water, softer but still
// together as it slips back; drifting, it loosens. As the swimmer steers by it (water.js), its palm turns as far as the
// water has it feathered, toward the side it pushes from.
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { chainOf } from '../bones.js';
import { springTo } from '../spring.js';
import { waterOver } from '../waters.js';
import { fingersInto, looseFingers, palmBasisOf } from '../grips.js';

// CATCH: m/s its palm leads by from where it starts to where it is all flipper; WORKS: m/s through water from where a hand
// drifts to where it works; SHUT: how far its fingers lean together, as knuckles stand wider than fingers do; PACE: m/s
// from where a runner's hand starts closing to where it is closed; TRAIL: curl a m/s2 of the hand's own swing trails by,
// and at most; TURN: the most a feathered palm turns (rad), and N of side push that turn it all the way; BEARS: m over a surface a wrist bears on it from, and no more; LOST: m/s past which it was put there
const CATCH = [0.1, 0.7], WORKS = [0.2, 0.6], SHUT = -1.3, PACE = [1.2, 4], TRAIL = 0.0025, MOST = 0.12, TURN = [0.6, 12], BEARS = [0.05, 0.16], LOST = 20;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), smooth = (t) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); }, mix = (a, b, t) => a + (b - a) * t;
const Curl = (d, description) => z.number().min(0).max(1).default(d).meta({ description: `${description}: 0 open and flat, 1 a soft fist` });

defineLayer({
  kind: 'hands', category: 'secondary', stage: 'pose',
  describe: 'The fingers of hands that hold nothing: a loose curl at rest, closing as the body runs, trailing as the arm swings, shut into a flipper that catches water as a swimmer pulls and slips back through it, and flat on what they bear on',
  settings: z.object({
    rest: Curl(0.36, 'How the hand rests'), run: Curl(0.92, 'How it closes at a run'),
    flat: Curl(0.12, 'How flat it lies on a surface, and cups as its palm catches water'), slip: Curl(0.24, 'How it softens as it slips back through water'),
    halflife: z.number().positive().max(1).default(0.1).meta({ description: 'Seconds it takes to go half way to a new shape' }),
  }),
  make: (s, { skeleton }) => {
    const hips = skeleton.names.indexOf('Hips'), sides = ['Right', 'Left'].flatMap((side) => {
      const c = chainOf(skeleton, `${side.toLowerCase()}_arm`).at(-1); if (c === undefined) return [];
      const length = Math.hypot(...skeleton.rest[c]); return [{ side, c, hand: { palm: [0, -1, 0], fingers: skeleton.rest[c].map((v) => v / length) } }];
    });
    return (f) => {
      const pose = f.pose.update(f.x, f.body), { dt } = f, root = pose.joint[Math.max(hips, 0)], surface = waterOver(f.world, root), state = f.state;
      const pace = (state.root && dt > 0 ? Math.hypot(root[0] - state.root[0], root[2] - state.root[2]) / dt : 0), closing = (state.closing ??= [0, 0]);
      if (dt > 0) { if (pace < LOST) springTo(closing, smooth((pace - PACE[0]) / (PACE[1] - PACE[0])), 0.25, dt); state.root = Array.from(root); }
      for (const { side, c, hand } of sides) {
        const at = pose.joint[c], own = (state[side] ??= { at: Array.from(at), v: [0, 0, 0], curl: [s.rest, 0], fan: [1, 0], trail: [0, 0], turn: [0, 0] });
        if (dt > 0) {
          const v = own.at.map((w, k) => (at[k] - w) / dt), put = Math.hypot(...v) > LOST, [across, , palm] = palmBasisOf(pose.turned[c], hand), along = (w) => w[0] * palm[0] + w[1] * palm[1] + w[2] * palm[2];
          const through = put || surface === null || at[1] >= surface ? 0 : Math.hypot(...v), works = smooth((through - WORKS[0]) / (WORKS[1] - WORKS[0])), catches = smooth((along(v) - CATCH[0]) / (CATCH[1] - CATCH[0]));
          const under = f.world?.ground?.(at[0], at[2]), bears = Number.isFinite(under) ? 1 - smooth((at[1] - under - BEARS[0]) / (BEARS[1] - BEARS[0])) : 0;
          const loose = mix(s.rest, s.run, surface !== null && at[1] < surface ? 0 : closing[0]);
          springTo(own.curl, mix(mix(loose, mix(s.slip, s.flat, catches), works), s.flat, bears), s.halflife, dt);
          springTo(own.fan, mix(1, SHUT, works), s.halflife, dt);
          springTo(own.trail, put ? 0 : clamp(-TRAIL * along(v.map((w, k) => (w - own.v[k]) / dt)), -MOST, MOST), 0.05, dt);
          const { grip, push } = f.working?.[side] ?? { grip: 1, push: [0, 0, 0] }, aside = clamp(-(push[0] * across[0] + push[1] * across[1] + push[2] * across[2]) / TURN[1], -1, 1);
          springTo(own.turn, works * catches * aside * Math.min(TURN[0], Math.acos(Math.sqrt(clamp(grip, 0, 1)))), s.halflife, dt);
          own.at = Array.from(at); own.v = put ? [0, 0, 0] : v;
        }
        if (f.weight && Math.abs(own.turn[0]) > 1e-3) {
          const [, along] = palmBasisOf(pose.turned[c], hand), half = own.turn[0] * f.weight / 2, sin = Math.sin(half);
          pose.turn(f.x, c, [Math.cos(half), along[0] * sin, along[1] * sin, along[2] * sin]);
        }
        if (f.weight) fingersInto(f, side, looseFingers(side, clamp(own.curl[0] + own.trail[0], 0, 1), own.fan[0]), f.weight);
      }
    };
  },
});
