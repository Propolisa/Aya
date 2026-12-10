// Limbs clear: the last word on a limb passing into the world, as a game's collision-aware IK has it. Each limb's parts,
// sized as the intersect check sizes them, are asked of the World (overlap), root to end; a part inside a solid turns its
// bone about its joint just far enough to bring it out along the way out, the end keeping its turn. A held limb (a hand on
// a target or bearing weight, a planted foot) is left as it is held. With `body`, the body's own parts are solids too,
// those the self check compares each part with (a hand kept out of a thigh, a forearm out of the chest). Taken up at once and eased out on a critically damped
// spring, so it never snaps
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { springTo } from '../spring.js';
import { axisAngle, distance, qconj, qmul, twoBoneIk } from '../kinematics.js';
import { capsulesOf, scaleOf, endsOf } from '../../checks/body.js';
import { planted } from '../../checks/frames.js';
import { closestOf, pairsOf } from '../../checks/self.js';
import { carryHeld, skip } from './target.js';

// (LIMBS: each limb's parts, upper, lower and end, by the intersect check's kinds; TAKE: s a turn takes to come in half
// way; RATE: rad/s a part turns at most; TURN: rad a part turns at most; LEVER: m a turn acts at, at least; INSIDE: m into
// a solid its top is read at; FIRM: how firmly a foot the ground stage holds is held)
const LIMBS = { arms: ['arm', 'forearm', 'hand'], legs: ['thigh', 'shin', 'foot'] }, TAKE = 0.01, TURN = 0.6, LEVER = 0.05, UP = [0, 1, 0], GROUND = 'the ground', INSIDE = 0.01, RATE = 8, FIRM = 0.5;
const Q = new Float64Array(4), Q2 = new Float64Array(4);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

defineLayer({
  kind: 'limbs-clear', category: 'contact', stage: 'pose', last: true,
  describe: "Limbs clear: an arm or leg passing into a wall, a ledge, a seat or the ground turns out of it, each part sized as the intersect check sizes it and turned about its own joint just far enough, root to end, a leg whose hip stands over the top it meets tucked up over it; the end keeps its turn. A held hand or planted foot is left as it is held. Taken up at once and eased out on a critically damped spring",
  settings: z.object({
    limbs: z.array(z.enum(Object.keys(LIMBS))).default(['arms']).meta({ description: 'The limbs kept clear (legs: an option, as a planted foot leaves a leg as it is)' }),
    margin: z.number().min(0).max(0.05).default(0.005).meta({ description: 'How far a part keeps off a surface, m' }),
    ease: z.number().positive().max(0.5).default(0.08).meta({ description: 'Seconds a turn takes to ease half out once the limb is clear' }),
    aside: z.array(z.string()).default([]).meta({ description: 'Rules it eases out for while they play or hold' }),
    body: z.boolean().default(false).meta({ description: "The body's own parts kept clear too, those the self check compares each part with: a hand out of a thigh, a forearm out of the chest" }),
  }),
  make: (s, { skeleton }) => {
    const parts = capsulesOf(skeleton), limbs = ['right', 'left'].flatMap((side) => s.limbs.map((kind) => LIMBS[kind].map((k) => parts.find((c) => c.side === side && c.kind === k))))
      .filter((l) => l.every(Boolean)).map(([upper, lower, end]) => ({ parts: [upper, lower, end], chain: [upper.from, upper.to, lower.to], tip: end.start ? null : end.to, legs: end.kind === 'foot', root: parts.find((c) => c.to === upper.from) }));
    if (!limbs.length) return skip;
    // (each part's own body solids: the capsules the self check pairs it with)
    const pairs = pairsOf(skeleton), solidsOf = (part) => pairs.flatMap(([x, y]) => (x.part === part.part ? [y] : y.part === part.part ? [x] : []));
    limbs.forEach((l) => { l.solids = l.parts.map(solidsOf); });
    let scale = null;
    const kept = new Float64Array(4);
    // a part's hit in the pose and the way out of it ({ at, way, far }), or null: up over the top for a leg whose hip
    // stands above it (a knee tucked over a rail or a ledge's edge, as a vault or mantle clears it), else through the
    // nearest side. A leg in the ground is the ground stage's and the feet's layers', an arm on a top bears weight there.
    const hitOf = (f, part, radius, { chain: [a], legs }) => {
      const hit = f.world.overlap(...endsOf(part, f.pose.joint, scale), radius, f.things);
      if (!(hit?.depth > 0 && hit.normal) || (legs ? hit.into === GROUND : hit.normal[1] > 0.7)) return null;
      const root = f.pose.joint[a], inside = hit.at.map((v, k) => v - hit.normal[k] * (radius - hit.depth + INSIDE)), top = legs && Math.abs(hit.normal[1]) < 0.7 ? f.world.surface?.(inside[0], inside[2])?.height : undefined;
      if (top !== undefined && root[1] > top) return { at: hit.at, way: UP, far: top + radius - hit.at[1] + s.margin };
      // (a limb whose root stands past the side it would leave by is reaching through a thin solid: not one to turn back)
      return dot(minus(root, hit.at), hit.normal) < 0 ? null : { at: hit.at, way: hit.normal, far: hit.depth + s.margin };
    };
    // a part's deepest way into the body's own parts ({ at, way, far }), or null
    const bodyHitOf = (f, part, radius, solids) => {
      const [a, b] = endsOf(part, f.pose.joint, scale);
      return solids.reduce((best, solid) => {
        const { p, q, gap } = closestOf(a, b, ...endsOf(solid, f.pose.joint, scale)), depth = radius + solid.radius * scale - gap;
        if (depth <= 0 || gap < 1e-6 || (best && best.far >= depth + s.margin)) return best;
        return { at: p, way: minus(p, q).map((v) => v / gap), far: depth + s.margin };
      }, null);
    };
    // the shortest turn (an axis-angle vector) about `pivot` that carries `at` `far` along `way`, at most TURN rad
    const turnOf = (pivot, { at, way, far }) => {
      const r = minus(at, pivot), along = cross(r, way), l = Math.hypot(...along);
      if (l < LEVER || far <= 0) return null;
      const angle = Math.min(TURN, far / l);
      return along.map((v) => v / l * angle);
    };
    // a bone turned (axis-angle vector, world), the limb's end, when below it, keeping its own turn
    const turnBone = (f, bone, v, end) => {
      kept.set(f.pose.turned[end]);
      f.pose.turn(f.x, bone, axisAngle(Q, v[0], v[1], v[2], Math.hypot(...v)));
      if (bone !== end) f.pose.turn(f.x, end, qmul(Q2, kept, qconj(Q, f.pose.turned[end])));
    };
    // (in at once as a turn grows, out on the spring as it falls, never faster than a limb turns)
    const ease = (xyz, v, dt) => xyz.map((xv, k) => {
      const was = xv[0]; springTo(xv, v?.[k] ?? 0, Math.abs(v?.[k] ?? 0) > Math.abs(was) ? TAKE : s.ease, dt);
      if (Math.abs(xv[0] - was) > RATE * dt) { xv[0] = was + Math.sign(xv[0] - was) * RATE * dt; xv[1] = Math.sign(xv[1]) * Math.min(Math.abs(xv[1]), RATE); }
      return xv[0];
    });
    return (f) => {
      if (!f.world?.overlap) return;
      const on = (f.state.on ??= [1, 0]); springTo(on, s.aside.some((r) => f.rules?.includes(r)) ? 0 : 1, s.ease, f.dt);
      const weight = f.weight * Math.max(0, Math.min(1, on[0])), pose = f.pose.update(f.x, f.body);
      scale ??= scaleOf(skeleton, Array.from(pose.joint));
      const state = (f.state.limbs ??= limbs.map(() => ({ turns: [0, 1, 2].map(() => [[0, 0], [0, 0], [0, 0]]), ways: [null, null, null] })));
      let moved = false;
      limbs.forEach((limb, i) => {
        const { turns, ways } = state[i], [a, b, c] = limb.chain, held = bearing(f, limb) || f.held.some((h) => (h.bone === c || (limb.tip !== null && h.bone === limb.tip)) && (h.hold ?? h.share ?? 1) >= FIRM);
        // (none while the part the limb hangs from, its hip or shoulder, is inside: the body itself is through, no limb's to fix)
        const live = weight > 1e-3 && !(limb.root ? f.world.overlap(...endsOf(limb.root, pose.joint, scale), limb.root.radius * scale, f.things) : f.world.overlap(pose.joint[a], pose.joint[a], 0, f.things))?.depth > 0;
        const pivots = [a, b, limb.legs ? c : b], end = Float64Array.from(pose.joint[c]);
        limb.parts.forEach((part, k) => {
          // (a held limb's arm and forearm are still kept out of the body, its end set back where it is held below)
          const world = live && !held ? hitOf(f, part, part.radius * scale, limb) : null, own = s.body && !(held && k === 2) && weight > 1e-3 ? bodyHitOf(f, part, part.radius * scale, limb.solids[k]) : null;
          const hit = !own || (world && world.far >= own.far) ? world : own;
          // (a way out turned against the one it had is a thin solid passed through: the turn eases on as it was)
          const coherent = hit && !(ways[k] && dot(ways[k], hit.way) < 0);
          if (coherent || !hit) ways[k] = hit?.way ?? null;
          const v = ease(turns[k], coherent ? turnOf(pose.joint[pivots[k]], hit) : null, f.dt).map((x) => x * weight);
          if (Math.hypot(...v) < 1e-6) return;
          turnBone(f, pivots[k], v, c);
          moved = true;
        });
        // (a held end set back where it is held, should a turn taken up while it was free still be easing out)
        if (held && distance(pose.joint[c], end) > 1e-4) { kept.set(pose.turned[c]); twoBoneIk(pose, f.x, a, b, c, end, minus(pose.joint[b], pose.joint[a])); pose.turn(f.x, c, qmul(Q2, kept, qconj(Q, pose.turned[c]))); }
      });
      if (moved) carryHeld(f);
    };
  },
});

// whether an arm bears weight where it is: its hand on the surface under it as low as the checks read a planted hand
function bearing(f, { legs, chain: [, , c] }) {
  const end = f.pose.joint[c];
  return !legs && planted(end[1] - (f.world.ground(end[0], end[2]) ?? -Infinity));
}
