// Straw target dummies set up ahead of where the archer started, each facing that place, so they stand in the same places
// however the Timeline restores her: a post, a straw body, a head and
// a target face strapped to the chest. Every part is a prop laid in the scene with tags and data, so the World's rays
// meet it and an arrow's hit carries what it struck: the face's rings (gold 10 to white 2), the head 5, the body 1, and
// which dummy, with the place above its head. Each stands on a spring: a hit pushes it over about its foot by the hit's
// momentum and how high it struck, and it rocks back upright, a stone far more than an arrow.
import { add, scale, sub, turnFromTo, unit } from 'aya';

// [radius (m), colour, points, label], the outer ring first; each ring stands a little proud of the one behind it
const RINGS = [[0.25, '#f2efe6', 2, 'White'], [0.2, '#2b2b2b', 4, 'Black'], [0.15, '#3a78c2', 6, 'Blue'], [0.1, '#d23b2f', 8, 'Red'], [0.05, '#f3c534', 10, 'Gold']];
const STRAW = '#c9a55a', POST = '#6b4a2b', BODY = { from: 0.8, to: 1.6, width: 0.45 }, HEAD = 0.3, FACE = 1.25, PROUD = 0.004;
// (the spring: FREQUENCY Hz it rocks at, DAMPING its share of critical, KICK rad/s a hit of 1 kg m/s gives at 1 m up,
// LEAN rad at most; ABOVE m over its head where what it says shows)
const FREQUENCY = 1.4, DAMPING = 0.12, KICK = 0.16, LEAN = 0.5, ABOVE = 0.08;

const qmul = ([aw, ax, ay, az], [bw, bx, by, bz]) => [aw * bw - ax * bx - ay * by - az * bz, aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw];
const qrot = (q, v) => qmul(qmul(q, [0, ...v]), [q[0], -q[1], -q[2], -q[3]]).slice(1);
// the turn of a lean [x, z]: rad about the world's x and z axes
function leanTurn([x, z]) {
  const a = Math.hypot(x, z); if (a < 1e-9) return [1, 0, 0, 0];
  const s = Math.sin(a / 2) / a; return [Math.cos(a / 2), x * s, 0, z * s];
}

function dummy({ at, facing, lean }, index) {
  const up = (h) => add(at, [0, h, 0]), turned = turnFromTo([0, 1, 0], facing), tilt = leanTurn(lean);
  const laid = (label, points) => ({ tags: ['target'], data: { label, points, dummy: index, above: up(BODY.to + HEAD + ABOVE) } });
  // (each part turned about the foot by the lean)
  const leaned = (p) => ({ ...p, at: add(at, qrot(tilt, sub(p.at, at))), rotation: qmul(tilt, p.rotation ?? [1, 0, 0, 0]) });
  return [
    { asset: 'cylinder', at: up(BODY.from / 2), scale: [0.06, BODY.from, 0.06], colour: POST },
    { asset: 'cylinder', at: up((BODY.from + BODY.to) / 2), scale: [BODY.width, BODY.to - BODY.from, BODY.width], colour: STRAW, ...laid('Body', 1) },
    { asset: 'sphere', at: up(BODY.to + HEAD / 2 + 0.02), scale: [HEAD, HEAD, HEAD], colour: STRAW, ...laid('Head', 5) },
    ...RINGS.map(([r, colour, points, label], i) => ({ asset: 'cylinder', at: add(up(FACE), scale(facing, BODY.width / 2 + PROUD * (i + 1))), rotation: turned, scale: [2 * r, 0.01, 2 * r], colour, ...laid(label, points) })),
  ].map(leaned);
}

// a hit's push on a dummy: its momentum across the ground, levered by how high it struck, as a lean's rate
function kick(d, { at, momentum = [0, 0, 0] }) {
  const h = Math.max(0, at[1] - d.at[1]);
  d.rate[0] += momentum[2] * h * KICK; d.rate[1] -= momentum[0] * h * KICK;
}
// a lean rocked back toward upright over `dt` s, on a damped spring
function rock(d, dt) {
  const w = 2 * Math.PI * FREQUENCY;
  for (let k = 0; k < 2; k++) {
    d.rate[k] += (-w * w * d.lean[k] - 2 * DAMPING * w * d.rate[k]) * dt;
    d.lean[k] = Math.max(-LEAN, Math.min(LEAN, d.lean[k] + d.rate[k] * dt));
  }
}

export function step(ctx, { count, distance, apart, struck, smashed }, state) {
  if (!state.dummies) {
    const { at, heading } = ctx.character.start, ahead = [Math.sin(heading), 0, Math.cos(heading)], right = [Math.cos(heading), 0, -Math.sin(heading)];
    state.dummies = Array.from({ length: count }, (_, i) => {
      const [x, , z] = add(add(at, scale(ahead, distance + 4 * i)), scale(right, (i - (count - 1) / 2) * apart)), y = ctx.world?.ground(x, z) ?? at[1];
      return { at: [x, y, z], facing: unit(sub([at[0], y, at[2]], [x, y, z])), lean: [0, 0], rate: [0, 0] };
    });
  }
  for (const hit of [struck, smashed]) { const d = state.dummies[hit?.data?.dummy]; if (d) kick(d, hit); }
  for (const d of state.dummies) rock(d, ctx.time.dt);
  return { props: state.dummies.flatMap(dummy) };
}
