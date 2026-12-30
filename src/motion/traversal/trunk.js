// Trunks and poles: a tall, narrow face ahead, found and gripped through
// the World's rays, climbed as games climb poles procedurally. The body faces it OFF m from its surface, carried at the
// height climbed, the stick pushed toward it climbing up and away from it down. Each limb's hold steps up STRIDE m at a
// time in the climbing rhythm, a hand and the opposite foot together while the other pair holds, arcing out from the
// surface as it moves, so the four alternate as the body rises. The rule's layers put the hands and feet on the holds
// (`targets`, by chain); its button lets go.
import { defineSituation, within } from '../situations.js';
import { CANONICAL_RIGHT } from '../handedness.js';
import { fromCharacter } from '../kinematics.js';

// (m, m/s: STRIDE a hold steps up by; HANDS and FEET the holds' middle heights over the floor, within a comfortable reach
// of the shoulders and hips; SIDE out to either side of the face's middle a limb grips; OFF the hips from the surface;
// MOVE the share of a stride a limb moves; LIFT how far out a moving limb arcs; SPEED of the climb; TOP the hands keep
// under the top; CHEST the height a face is looked for at; CLEAR a wrist and an ankle are kept off the surface (a foot's toes reach in to it); ACROSS the step a
// face's width is measured in)
const GRIP = { stride: 0.4, hands: 1.8, feet: 0.45, side: 0.1, off: 0.36, move: 0.45, lift: 0.08, speed: 0.55, top: 0.1, chest: 1.2, clear: { hand: 0.06, foot: 0.18 }, across: 0.025 };
// each limb: its chain, its side (1 right), its pair (a hand moves with the opposite foot), whether it is a hand
const LIMBS = [['right_arm', 1, 0, true], ['left_leg', -1, 0, false], ['left_arm', -1, 1, true], ['right_leg', 1, 1, false]];
const smooth = (t) => t * t * (3 - 2 * t), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// whether nothing reaches chest height around an axis as far out as the widest trunk the rule takes: a pole stands free,
// a building's or a wall's corner does not
const standsFree = (world, [x, z], foot, far) => Array.from({ length: 8 }, (_, k) => (k * Math.PI) / 4).every((a) => world.ground(x + Math.sin(a) * far, z + Math.cos(a) * far) < foot + GRIP.chest);

// a trunk ahead of the body at chest height within the rule's distance, as wide as its width range, standing free and
// as tall over the ground as its height range's least: its axis, the way out from it to the body, its half width, foot
// and top
function trunkAhead(s, world, r) {
  const foot = world.ground(s.at[0], s.at[2]), h = s.heading, dir = [Math.sin(h), 0, Math.cos(h)], side = [Math.cos(h), 0, -Math.sin(h)].map((v) => v * CANONICAL_RIGHT);
  const ray = (w) => world.ray([s.at[0] + side[0] * w, foot + GRIP.chest, s.at[2] + side[2] * w], dir, r.distance + r.width[1]);
  const depth = (hit) => (hit ? (hit.at[0] - s.at[0]) * dir[0] + (hit.at[2] - s.at[2]) * dir[2] : Infinity);
  const hit = ray(0); if (!hit || Math.abs(hit.normal[1]) > 0.3 || depth(hit) > r.distance) return null;
  const edge = (sign) => { let w = 0; while (w <= r.width[1] && depth(ray(sign * (w + GRIP.across))) < depth(hit) + r.width[1]) w += GRIP.across; return w; };
  const [right, left] = [edge(1), edge(-1)], width = right + left + GRIP.across, shift = (right - left) / 2;
  if (!within(width, r.width)) return null;
  const axis = [hit.at[0] + side[0] * shift + dir[0] * width / 2, hit.at[2] + side[2] * shift + dir[2] * width / 2], top = world.ground(axis[0], axis[1]);
  const forbidden = (world.markup?.(hit.at, 0.3) ?? []).some(({ tags }) => tags.includes('no-parkour') || tags.includes(`no-${r.id}`));
  if (top - foot < r.height[0] || forbidden || !standsFree(world, axis, foot, r.width[1])) return null;
  const out = [s.at[0] - axis[0], s.at[2] - axis[1]], l = Math.hypot(...out) || 1;
  return { axis, out: [out[0] / l, out[1] / l], radius: width / 2, foot, top };
}

// each limb's hold at a climbed height: where the climbing rhythm has it, onto the surface a ray finds there
function holdsOf(world, t, height) {
  const heading = Math.atan2(-t.out[0], -t.out[1]), right = CANONICAL_RIGHT, aside = new Float64Array(3), inward = [-t.out[0], 0, -t.out[1]];
  return Object.fromEntries(LIMBS.map(([chain, sign, pair, hand]) => {
    const u = height / GRIP.stride + pair / 2, k = Math.floor(u), f = u - k, moving = f > 1 - GRIP.move ? smooth((f - 1 + GRIP.move) / GRIP.move) : 0;
    const y = t.foot + (k + moving - pair / 2) * GRIP.stride + (hand ? GRIP.hands : GRIP.feet), lift = GRIP.clear[hand ? 'hand' : 'foot'] + GRIP.lift * Math.sin(Math.PI * moving);
    fromCharacter(aside, [sign * GRIP.side, 0, 0], heading, right);
    const near = [t.axis[0] + t.out[0] * t.radius + aside[0], y, t.axis[1] + t.out[1] * t.radius + aside[2]];
    const hit = world.ray([near[0] + t.out[0] * 0.5, y, near[2] + t.out[1] * 0.5], inward, 1), on = hit?.at ?? near;
    return [chain, [on[0] + t.out[0] * lift, on[1], on[2] + t.out[1] * lift]];
  }));
}

defineSituation({
  kind: 'trunk', label: 'Trunk', action: 'climb', hangs: true,
  describe: "A free-standing trunk or pole ahead within the distance (nothing chest high within the width range's most of its middle, so no building's corner), as thick as the width range and at least the height range's least tall: climbed hand over hand, the stick pushed toward it up and away from it down, the hands and feet on holds the rule's layers reach",
  find(s, r, world) {
    const was = s.holding?.[r.id], t = was ?? (world && trunkAhead(s, world, r)); if (!t) return null;
    const up = was ? clamp(s.askedSpeed * Math.cos(s.turn), -1, 1) : 0, height = clamp((was?.height ?? 0) + up * GRIP.speed * s.dt, 0, t.top - t.foot - GRIP.hands - GRIP.stride - GRIP.top);
    return { ...t, height, targets: holdsOf(world, t, height) };
  },
  cost: () => 0,
  floor: (t) => t.foot + t.height,
  guide: (t) => ({ at: [t.axis[0] + t.out[0] * (t.radius + GRIP.off), t.axis[1] + t.out[1] * (t.radius + GRIP.off)], heading: Math.atan2(-t.out[0], -t.out[1]) }),
});
