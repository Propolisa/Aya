// Follow Arrow: an arrow loosed with the loose button held on rides with the view. Held past Tap s after the release,
// the view eases out over Ease s onto a chase spot behind and beside the arrow, the arrow a third into the frame, the
// eye and the look each on a critically damped spring in the arrow's own axes (so it never trails a fast one, and stays
// behind it as it turns) and the look led
// along its flight, the field of view widened and the view shaking about the arrow for its speed (the arrow steady in
// the frame). Turning the view steers it: the arrow turns as the view does, Steer times as far. Time
// slows by the Into warp from then and comes back by the Out warp about the impact (keyed in s before and after it, the
// arc's time telling when it comes). It holds on where the arrow stopped, then eases back over Returning s; a miss or a
// ricochet is followed until it rests or Longest s pass. Let go, it all eases back over Let Go s of real time; a tap
// never follows; pressing aim returns at once. Where a steered one strikes is read ahead along its flight. A Time Warp value is slowness: time passes at 1 / scaleAt of it.
import { add, sub, dot, unit, length, cross, springTo, scaleAt } from 'aya';

const easeOut = (u) => 1 - (1 - u) ** 3;
const easeInOut = (u) => u * u * (3 - 2 * u);
const UP = [0, 1, 0];
// (a way's yaw about up and pitch from level, radians)
const anglesOf = (v) => [Math.atan2(v[0], v[2]), Math.atan2(v[1], Math.hypot(v[0], v[2]))];
// (s a steered one is taken to fly on when nothing lies ahead along it)
const FAR = 2;
const wrapped = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// (the arrow's own axes as it flies `way`: its right, its up and along it; a point in them, and back in the scene)
const axesOf = (way) => { const right = unit(cross(way, UP)); return [right, cross(right, way), way]; };
const local = (v, axes) => axes.map((a) => dot(v, a));
const placed = (at, l, axes) => axes.reduce((p, a, k) => add(p, a, l[k]), at);
// (where the eye sits and the point it looks at, in the arrow's axes)
const chase = (i) => ({ eye: [i.side, i.above, -i.behind], look: [0, 0, i.lead] });
const springs = (p) => p.map((x) => [x, 0]);
// (a spring's point in the arrow's axes, moved toward `goal`, so it turns with the arrow and stays behind it)
const follow = (xv, at, axes, goal, halflife, dt) => { xv.forEach((s, k) => springTo(s, goal[k], halflife, dt)); return placed(at, xv.map((s) => s[0]), axes); };
// (how slowly time passes `flown` s after the release, `since` s after the follow began: the Out warp from its first key
// before the impact on, else the Into warp)
function slowness(i, state) {
  const u = state.impact === null ? Math.min(0, state.flown - state.flight) : state.flown - state.impact, out = i.out?.keys ?? [];
  return out.length && u >= out[0].t ? scaleAt(out, u) : scaleAt(i.into?.keys ?? [], state.since);
}
// (back to her over `over` s, from the pull and slowness it had)
const back = (state, over) => Object.assign(state, { phase: 'return', back: 0, over, from: state.pull, slowFrom: state.slow });

export function step(ctx, i, state) {
  const { dt } = ctx.time, newest = i.flying?.at(-1), aimed = i.aiming !== null && i.aiming !== undefined;
  if (i.drawing) state.flight = i.time;
  if (i.drawing && i.drawn) ctx.prompt('fire', 'Loose (hold to follow)');
  if (newest && newest.name !== state.seen && !newest.stuck && i.holding)
    Object.assign(state, { phase: 'armed', name: newest.name, flown: 0, since: 0, impact: null, way: unit(newest.velocity), at: newest.at, pull: 0, slow: 1, steered: false });
  state.seen = newest?.name ?? state.seen;
  if (state.phase === 'off') return { following: false, slowness: 1, turn: null };
  state.flown += dt;
  const arrow = i.flying?.find((p) => p.name === state.name);
  if (arrow) { state.at = arrow.at; if (length(arrow.velocity) > 1e-3) state.way = unit(arrow.velocity); }
  if (state.impact === null && (!arrow || arrow.stuck)) state.impact = state.flown;
  // (a flight past Longest s is let go as if it landed after the Out warp's lead)
  if (state.impact === null && state.flown > i.longest) state.impact = state.flown - Math.min(0, i.out?.keys?.[0]?.t ?? 0);
  const spot = chase(i), axes = axesOf(state.way), seen = (l) => placed(state.at, l, axes);
  if (state.phase === 'armed') {
    if (!i.holding || aimed) { state.phase = 'off'; return { following: false, slowness: 1, turn: null }; }
    if (state.flown < i.tap) return { following: false, slowness: 1, turn: null };
    const from = ctx.view?.from;
    Object.assign(state, { phase: 'chase', eye: springs(local(sub(from ?? seen(spot.eye), state.at), axes)), look: springs(local(sub(from ? add(from, ctx.view.dir, length(sub(seen(spot.look), from))) : seen(spot.look), state.at), axes)) });
  }
  if (aimed) { state.phase = 'off'; return { following: false, slowness: 1, turn: null }; }
  if (state.phase === 'chase') {
    state.since += dt;
    if (!i.holding) back(state, i.letGo);
    else if (state.impact !== null && state.flown - state.impact > i.hold) back(state, i.returning);
  }
  const turn = state.phase === 'chase' && arrow && !arrow.stuck ? steer(ctx, i, state) : (state.own = null);
  if (state.steered && arrow && !arrow.stuck) state.flight = state.flown + (struckIn(ctx, arrow) ?? FAR);
  const eye = follow(state.eye, state.at, axes, spot.eye, i.halflife, dt), look = follow(state.look, state.at, axes, spot.look, i.halflife, dt);
  if (state.phase === 'chase') Object.assign(state, { pull: easeOut(Math.min(1, state.since / i.ease)), slow: slowness(i, state) });
  else {
    // (in real s: motion s times how slowly they pass)
    state.back += dt * state.slow;
    const u = easeInOut(Math.min(1, state.back / state.over));
    Object.assign(state, { pull: state.from * (1 - u), slow: state.slowFrom + (1 - state.slowFrom) * u });
    if (u >= 1) state.phase = 'off';
  }
  ctx.time.scale(1 / state.slow);
  ctx.camera({ from: eye, toward: look, pull: state.pull, zoom: 1 + i.widen * state.pull, shake: i.shake * state.pull, about: state.at });
  return { following: state.phase !== 'off', slowness: state.slow, turn };
}
// (the turn the view made since the last step, Steer times as far, for the arrow followed)
function steer(ctx, i, state) {
  const own = ctx.view?.own && anglesOf(ctx.view.own), was = state.own;
  state.own = own;
  if (!own || !was) return null;
  const yaw = wrapped(own[0] - was[0]) * i.steer, pitch = (own[1] - was[1]) * i.steer;
  if (!yaw && !pitch) return null;
  state.steered = true;
  return { name: state.name, yaw, pitch };
}
// (s until one flying straight on strikes, once it has been steered off its drawn arc)
function struckIn(ctx, arrow) {
  const speed = length(arrow.velocity), hit = speed > 1e-3 && ctx.world?.ray(arrow.at, unit(arrow.velocity), speed * FAR);
  return hit ? length(sub(hit.at, arrow.at)) / speed : null;
}
