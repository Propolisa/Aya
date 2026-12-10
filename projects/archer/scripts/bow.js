// A recurve bow in the bow hand. A riser through the fist and two limbs that bend as a real bow does: the string never
// stretches, so a draw bends the limbs until tip to nock to tip is the string's length again, most near their roots, and
// their recurved tips unroll a little. Raised, the bow stands upright along the fist, its string hooked in the string
// hand's fingers once they reach it; lowered, it swings to hang by her side, pointing ahead and down, clear of her body. While the string is
// held: the arrow nocked from the string to the rest (the quiver's `arrow`, else a plain shaft), the arc an arrow loosed now would fly and a reticle where it lands.
import { add, cross, dot, length, lerp, scale, sub, unit } from 'aya';
import { sight } from './sight.js';
import { arrowProps } from './quiver.js';

// (m) the riser, each limb, the brace height (string to grip at rest), the arrow and where it rests above the fist
const RISER = 0.34, LIMB = 0.56, BRACE = 0.2, ARROW = 0.78, REST = 0.07;
// (rad) the limbs leave the riser leaning a little toward the target; their tips recurve this far forward
const REFLEX = 0.08, RECURVE = 1.1, CURL = 0.72, SEGMENTS = 10;
const SHOWN = 0.15;
const WOOD = '#4a2c17', LIMBS = '#2b2018', STRING = '#ece6d4', SHAFT = '#c9a36b';
// (the grip in the closed fist, and the string at the fingers as the motion knows them, in each wrist's frame: x along the
// hand, z the thumb's side; drawn, the string and the arrow's nock sit there)
const PALM = [0.08, -0.035, 0], FINGERS = [-0.11, 0.02, 0.012];
// (the bow carried: its upper limb back and up, at CARRY rad below level ahead; how firmly the hand holds before the
// string is on its fingers; the arrow's shaft beside the riser's middle, m)
const CARRY = 0.5, HOOKED = 0.98, SHELF = 0.02;
// (let go, the string rings back through its rest: Hz, and the share of critical damping)
const RING = 9, DAMPING = 0.22;
// (the hold over which the closing fingers take the string from its rest)
const TAKE = 0.6;

// a limb's points in the bow's plane, [up, ahead] from its root, bent back by `k` (rad per m at the root, less toward the
// tip) and recurving forward over its last part
function limb(k) {
  const ds = LIMB / SEGMENTS, points = [[0, 0]];
  let angle = -REFLEX, up = 0, ahead = 0;
  for (let i = 0; i < SEGMENTS; i++) {
    const u = (i + 0.5) / SEGMENTS, recurve = u > CURL ? (2 * RECURVE * (u - CURL)) / ((1 - CURL) ** 2 * LIMB) : 0;
    angle += (k * (1.25 - u) - recurve) * ds;
    up += Math.cos(angle) * ds; ahead -= Math.sin(angle) * ds;
    points.push([up, ahead]);
  }
  return points;
}
// the bow's points from the grip, [up, ahead]: the riser, then each limb from its end, the upper first
const RISER_AT = REST - 0.01;
const bowOf = (k) => {
  const l = limb(k);
  return { upper: l.map(([u, a]) => [RISER_AT + RISER / 2 + u, a]), lower: l.map(([u, a]) => [RISER_AT - RISER / 2 - u, a]) };
};
const tips = (k) => { const b = bowOf(k); return [b.upper.at(-1), b.lower.at(-1)]; };
// (the bend that braces it: the string straight between the tips BRACE behind the grip; the string's length so)
const braced = (() => { let lo = 0, hi = 8; for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2, [t] = tips(mid); if (-t[1] < BRACE) lo = mid; else hi = mid; } return lo; })();
const STRING_LENGTH = (() => { const [a, b] = tips(braced); return Math.hypot(a[0] - b[0], a[1] - b[1]); })();
const MOST = braced * 4;
// the bend with the string's middle at `nock` ([up, ahead, aside] from the grip): the string as long as ever
function bendFor(nock) {
  const span = (k) => tips(k).reduce((sum, t) => sum + Math.hypot(t[0] - nock[0], t[1] - nock[1], nock[2]), 0);
  if (span(braced) <= STRING_LENGTH) return braced;
  let lo = braced, hi = MOST;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (span(mid) > STRING_LENGTH) lo = mid; else hi = mid; }
  return hi;
}

const across = (v, axis) => unit(sub(v, scale(axis, dot(v, axis))));

// the string's middle let go: sprung back toward `rest` and past it, ringing out; small steps keep it steady at any rate
function ring(state, rest, dt) {
  const w = 2 * Math.PI * RING, n = Math.ceil(dt * w / 0.3), h = dt / n;
  for (let i = 0; i < n; i++) for (let d = 0; d < 3; d++) {
    state.v[d] += (-w * w * (state.mid[d] - rest[d]) - 2 * DAMPING * w * state.v[d]) * h;
    state.mid[d] += state.v[d] * h;
  }
}

export function step(ctx, { draw, raised, held, drawing, arrow, arc, hit, at, normal }, state) {
  const { pose, view } = ctx, { dt } = ctx.time, wrist = pose.at('LeftWrist'), elbow = pose.at('LeftElbow');
  if (!wrist || !elbow || !pose.at('RightWrist')) return { props: [] };
  const grip = pose.fromBone('LeftWrist', PALM), nock = pose.fromBone('RightWrist', FINGERS);
  // the bow's frame: `up` along the bow, `ahead` from the string to the target; raised along the fist, carried by her side
  const right = unit(sub(pose.at('RightHip'), pose.at('LeftHip'))), forward = unit(cross(right, [0, 1, 0]));
  const heldUp = unit(sub(pose.fromBone('LeftWrist', [0.075, 0, 1]), grip)), heldAhead = across(sub(wrist, elbow), heldUp);
  const carriedUp = unit(add(scale(forward, -Math.cos(CARRY)), [0, Math.sin(CARRY), 0])), carriedAhead = scale(right, -1);
  const up = unit(lerp(carriedUp, heldUp, raised)), ahead = across(lerp(carriedAhead, heldAhead, raised), up), aside = cross(up, ahead);
  const local = (p) => { const d = sub(p, grip); return [dot(d, up), dot(d, ahead), dot(d, aside)]; };
  const world = ([u, a, s = 0]) => add(add(add(grip, scale(up, u)), scale(ahead, a)), scale(aside, s));
  // the string's middle: taken by the fingers as they close on it, drawn with them, and let go at once, ringing back
  // through its rest between the tips
  const [restTop, restBottom] = tips(braced), still = [(restTop[0] + restBottom[0]) / 2, (restTop[1] + restBottom[1]) / 2, 0], nocked = local(nock);
  state.mid ??= [...still];
  if (state.hooked && held <= HOOKED) state.let = true;
  if (held <= 0) state.let = false;
  state.hooked = held > HOOKED && !state.let;
  const u = state.let ? 0 : Math.max(0, Math.min(1, (held - TAKE) / (HOOKED - TAKE))), taken = u * u * (3 - 2 * u);
  if (!state.hooked) ring(state, still, dt);
  if (taken > 0) {
    const to = state.hooked ? nocked : state.mid.map((m, d) => m + (nocked[d] - m) * taken);
    state.v = to.map((m, d) => (m - state.mid[d]) / Math.max(dt, 1e-6)); state.mid = to;
  }
  const hooked = state.hooked, bow = bowOf(bendFor(state.mid)), [top, bottom] = [bow.upper.at(-1), bow.lower.at(-1)];
  const inBowHand = (p) => ({ bone: 'LeftWrist', at: pose.toBone('LeftWrist', p) });
  // (hooked, at the nock the fingers hold, so the arrow drawn from it points the way it flies)
  const string = hooked ? { bone: 'RightWrist', at: FINGERS } : inBowHand(world(state.mid));
  const props = [
    { asset: 'tube', points: [[RISER_AT - RISER / 2, 0.012], [RISER_AT - 0.02, -0.018], [RISER_AT + 0.04, -0.018], [RISER_AT + RISER / 2, 0.012]].map(world).map(inBowHand), radius: 0.016, colour: WOOD },
    { asset: 'tube', points: bow.upper.map(world).map(inBowHand), radius: 0.01, colour: LIMBS },
    { asset: 'tube', points: bow.lower.map(world).map(inBowHand), radius: 0.01, colour: LIMBS },
    { asset: 'line', points: [inBowHand(world(top)), string, inBowHand(world(bottom))], colour: STRING },
  ];
  // (the arrow on its rest: above the fist, on the side of the riser away from her body, nocked on the string; its tip
  // is where a loosed arrow leaves from, and the way it points the way it flies)
  const away = Math.sign(dot(aside, sub(grip, pose.at('Chest4') ?? wrist))) || 1, rest = add(add(grip, scale(up, REST)), scale(aside, away * SHELF));
  // (kept as they were the moment the string is let go)
  if (!state.let) { const way = unit(sub(rest, nock)); state.arrow = { tip: add(nock, scale(way, ARROW)), way }; }
  const { tip, way } = state.arrow, shown = Math.min(1, draw / SHOWN);
  const inHands = { nocked: pose.toBone('RightWrist', sub(tip, scale(way, ARROW))), tipped: pose.toBone('LeftWrist', tip) };
  if (!arrow && (!drawing || !hooked)) return { props, tip, way, ...inHands };
  // (the quiver's arrow from the fingers to the rest as they bring it to the string)
  const toTip = { bone: 'LeftWrist', at: pose.toBone('LeftWrist', tip) }, from = hooked ? string : { bone: 'RightWrist', at: FINGERS };
  props.push(...(arrow ? arrowProps(arrow, from, toTip) : [{ asset: 'tube', points: [string, toTip], radius: 0.004, colour: SHAFT }]));
  if (drawing && hooked) props.push(...sight({ arc, hit, at, normal }, shown, view));
  return { props, tip, way, ...inHands };
}
