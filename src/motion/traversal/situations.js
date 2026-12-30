// Traversal situations, measured along the way ahead as traversal systems label ledges: a low thin obstacle with level ground beyond is vaulted, an edge with room below dropped
// off, a gap with footing across jumped, and a jump in stride keeps the run going. An edge the steer method guards (the
// stick not pointing off it) is neither dropped off nor leapt from. Markup decides over the shapes: a tag no-parkour, or
// no-<rule id>, where the move would go forbids it.
import { defineSituation, within } from '../situations.js';
import { STEP } from '../synth.js';

// (m: SAMPLE between samples along the way; FINE, an edge found to; DEEP, the deepest top measured; LAND, ground beyond
// to land on; EDGE, a fall within one sample that makes an edge, a slope has none; TAKEOFF, how far before a lip a
// leap takes off; FOOTING: a gap's far side no more than `fall` below nor `rise` above, `under` over its bottom)
// (TREAD: m past a riser a step's top is read; LEVEL: m a step's top may differ across its width)
const LEVEL = 0.1, TREAD = 0.15, SAMPLE = 0.05, FINE = 0.01, DEEP = 2.5, LAND = 0.5, EDGE = 0.15, TAKEOFF = 0.3, FOOTING = { fall: 3, rise: 1, under: STEP }, G = 9.81;
// (m/s: the least speed asked toward an edge that drops off it; slowing to stop at one, the body stays)
const ASKED = 0.8;

// the first distance in [from, to] where `past(d)` holds, to FINE; null when it never does
function first(from, to, past) {
  let d = from; while (d <= to && !past(d)) d += SAMPLE;
  if (d > to) return null;
  let lo = Math.max(from, d - SAMPLE), hi = d; while (hi - lo > FINE) { const mid = (lo + hi) / 2; if (past(mid)) hi = mid; else lo = mid; }
  return hi;
}
// a point `d` m ahead of the body along the way it looks, at height y
const ahead = (s, d, y = 0) => { const h = s.look ?? s.heading; return [s.at[0] + Math.sin(h) * d, y, s.at[2] + Math.cos(h) * d]; };
// whether markup within `r` m of the point `d` ahead forbids the rule
const forbidden = (s, world, rule, d, y, r = 0.3) => (world?.markup?.(ahead(s, d, y), r) ?? []).some(({ tags }) => tags.includes('no-parkour') || tags.includes(`no-${rule.id}`));

// how deep the top of a face is, from its near face at `near`: where the ground falls back under the top by more than a step
const depthOf = (s, near, top) => (first(near, near + DEEP, (d) => s.rise(d) < top - STEP) ?? near + DEEP) - near;
// whether a face's top has room to stand on: as deep and as wide as the least of the rule's width range, along the way
// and across it (a thin rail met at a slant is deep along the way only); unmeasured, it has
export const roomOn = (s, world, face, r) => !s.rise || depthOf(s, face.edge?.() ?? face.exact(), face.height) >= r.width[0] && (!world || wideOn(s, world, face, r.width[0] / 2));
// the ground `R` m past a face's edge, and `R` m either side of it across the way
function acrossOn(s, world, face, R) {
  const h = s.look ?? s.heading, [x, , z] = ahead(s, (face.edge?.() ?? face.exact()) + R);
  return { top: world.ground(x, z), sides: [1, -1].map((k) => world.ground(x + Math.cos(h) * R * k, z - Math.sin(h) * R * k)) };
}
// whether the top `R` m past a face's edge is level within a step `R` m either side across the way
const wideOn = (s, world, face, R) => { const { top, sides } = acrossOn(s, world, face, R); return sides.every((g) => g > top - STEP); };
// whether that top is level across the way within LEVEL: a flight of stairs met from its side rises one way and falls the other
const levelOn = (s, world, face, R) => { const { top, sides } = acrossOn(s, world, face, R); return sides.every((g) => Math.abs(g - top) <= LEVEL); };

defineSituation({
  kind: 'obstacle', label: 'Obstacle', aims: true,
  describe: 'A face ahead whose top is in the height range and whose depth is in the width range, with level ground beyond to land on: vaulted over',
  find(s, r, world) {
    const f = s.ledge; if (!f || !within(f.height, r.height)) return null;
    const near = f.edge?.() ?? f.exact(), depth = depthOf(s, near, f.height), beyond = s.rise(near + depth + LAND);
    if (!within(depth, r.width) || Math.abs(beyond) > STEP || forbidden(s, world, r, near, f.height)) return null;
    return { distance: f.distance, near, height: beyond, obstacle: f.height, depth, over: depth + LAND, exact: () => near };
  },
  fits: (face, r, s) => within(face.height, r.height) && within(depthOf(s, face.edge?.() ?? face.exact(), face.height), r.width),
  // (a recording of a vault: over a box of about the obstacle's height, level, taking off and running on as fast as the body runs)
  cost: (m, s, o) => (m.height > STEP ? 0 : 10) + Math.abs(m.height - o.obstacle) + Math.abs(m.rise) + 0.2 * (Math.abs(m.entry - s.speed) + Math.abs(m.exit - s.speed)),
});

// a step's top as its edge has it (just past the riser: a ramp rising on beyond is walked), and whether it is deep enough
const stepOf = (s, r, world) => { const f = s.ledge, near = f && (f.edge?.() ?? f.exact()), top = f && s.rise(near + TREAD), depth = f && depthOf(s, near, top); return f && within(top, r.height) && depth >= r.width[0] && (!world || levelOn(s, world, f, r.width[0] / 2)) ? { ...f, height: top, depth } : null; };
defineSituation({
  kind: 'step', label: 'Step up', aims: true,
  describe: 'A face ahead whose top is in the height range and deep enough to stand on (no shallower than the least of the width range): stepped up onto, as a walker takes a high step',
  find: (s, r, world) => { const step = stepOf(s, r, world); return step && !forbidden(s, world, r, step.distance, step.height) ? step : null; },
  fits: (face, r, s, world) => !!stepOf({ ...s, ledge: face }, r, world),
  cost: (m, s, step) => Math.abs(m.rise - step.height) + 0.2 * Math.abs(m.entry - s.speed),
});

defineSituation({
  kind: 'drop', label: 'Drop', aims: true,
  describe: 'An edge ahead within the distance where the ground falls by the height range at once (a flight of stairs is walked down), with room to land below, walked toward: dropped off',
  find(s, r, world) {
    // (a guarded edge is left only on purpose: by a jump press)
    const edge = s.askedSpeed > ASKED && (!s.guarded || s.asked === 'jump') ? first(SAMPLE, r.distance, (d) => s.rise(d - SAMPLE) - s.rise(d) > Math.max(EDGE, r.height[0] - STEP)) : null;
    if (edge === null) return null;
    // (landing as far out as the body's speed carries it while it falls, so a run off a roof clears a ledge partway down,
    // else just below the edge)
    const carried = Math.max(s.speed ?? 0, s.askedSpeed ?? 0) * Math.sqrt(2 * Math.max(0, -s.rise(edge + LAND / 2)) / G);
    const lands = (over) => { const below = s.rise(edge + over), room = s.rise(edge + over + LAND / 2) - below; return within(-below, r.height) && Math.abs(room) <= STEP ? { distance: edge, height: below, over, exact: () => edge } : null; };
    return forbidden(s, world, r, edge, 0) ? null : (carried > LAND / 2 && lands(carried)) || lands(LAND / 2);
  },
  fits: () => false,
  cost: (m, s, d) => Math.abs(m.rise - d.height) + 0.2 * Math.abs(m.entry - s.speed),
});

// s a leap taken off at `up` m/s upward stays in the air past its level landing, falling on `fall` m lower
const longer = (up, fall) => (fall > 0 ? (Math.sqrt(up ** 2 + 2 * G * fall) - up) / G : 0);
// how far a leap reaches across a gap whose far side is `fall` m lower: its widest level leap at `speed`, carried on at
// that speed while the body falls the rest of the way
const reach = (widest, speed, fall) => widest + speed * longer(G * widest / (2 * Math.max(speed, ASKED)), fall);
// (rad either side of the stick's way a leap looks for footing across, in AIM steps; m either side of a landing its top is
// measured to, to find its centre line)
const CONE = 0.5, AIM = 0.05, SIDE = 1;
// the gap along way `h`: its lip, far face and the height of the footing past it, with the landing point; null with none
// (the rise along way `h`, or along the way looked with no other measured)
const riseOf = (s, h) => s.riseAlong?.(h) ?? s.rise;
const lipAlong = (s, r, h) => { const rise = riseOf(s, h); return first(SAMPLE, r.distance, (d) => -rise(d) >= r.height[0]); };
function gapAlong(s, r, h) {
  const rise = riseOf(s, h), lip = lipAlong(s, r, h);
  if (lip === null) return null;
  const under = rise(lip + SAMPLE), footing = (y) => y >= -FOOTING.fall && y <= FOOTING.rise && y > under + FOOTING.under;
  const speed = Math.max(s.askedSpeed ?? 0, s.speed ?? 0), face = first(lip, lip + reach(r.width[1], speed, FOOTING.fall), (d) => footing(rise(d)));
  if (face === null) return null;
  const far = rise(face + LAND / 2);
  if (!footing(far) || Math.abs(rise(face + LAND) - far) > STEP || !within(face - lip, [r.width[0], reach(r.width[1], speed, -far)])) return null;
  return { h, lip, face, far };
}
// the way onto the centre line of the top a landing `d` m along `h` stands on: the middle of its width across the way
function centred(s, world, h, d, top) {
  const [x, z] = [s.at[0] + Math.sin(h) * d, s.at[2] + Math.cos(h) * d], [ax, az] = [Math.cos(h), -Math.sin(h)], under = world.ground(s.at[0], s.at[2]);
  const on = (k) => Math.abs(world.ground(x + ax * k, z + az * k) - under - top) <= STEP;
  const right = first(0, SIDE, (k) => !on(k)) ?? SIDE, left = first(0, SIDE, (k) => !on(-k)) ?? SIDE, mid = (right - left) / 2;
  return Math.atan2(x + ax * mid - s.at[0], z + az * mid - s.at[2]);
}
defineSituation({
  kind: 'gap', label: 'Gap', aims: true,
  describe: "A lip ahead where the ground falls by the height range's least, then footing again across a gap in the width range, run toward: jumped across, aimed within a cone of the stick's way onto the centre line of the top it lands on",
  find(s, r, world) {
    if (Math.max(s.askedSpeed ?? 0, s.speed ?? 0) <= ASKED || s.guarded) return null;
    const look = s.look ?? s.heading, lip = lipAlong(s, r, look);
    if (lip === null) return null;
    // (the lip is the one the stick runs at: a way off it that leaves the top elsewhere, off a narrow top's side, is no leap)
    let g = null;
    for (let k = 0; k <= CONE / AIM && !g; k++) for (const h of k ? [look + k * AIM, look - k * AIM] : [look]) if (!g) { const at = gapAlong(s, r, h); if (at && Math.abs(at.lip - lip) <= LAND) g = at; }
    if (!g || forbidden(s, world, r, g.lip, 0)) return null;
    return { distance: g.lip, height: g.far, width: g.face - g.lip, over: g.face - g.lip + LAND, takeoff: TAKEOFF, exact: () => g.lip, ...(world?.ground && { aim: centred(s, world, g.h, g.face + LAND / 2, g.far) }) };
  },
  fits: () => false,
  // (a leap that carries the body across, taking off TAKEOFF before the lip and landing LAND past the far face, running on;
  // onto a lower side, as much further as the body runs on while it falls the rest of the way)
  cost: (m, s, g) => Math.abs(m.forward + s.speed * longer(G * m.flight / 2, -g.height) - TAKEOFF - g.width - LAND) + Math.abs(m.rise - g.height) + 0.2 * (Math.abs(m.entry - s.speed) + Math.abs(m.exit - s.speed)),
});

// (a held hang: the top its hands hold, the face ahead of the body now)
const faceAhead = (s, [fx, fz, ux, uz]) => (fx - s.at[0]) * ux + (fz - s.at[2]) * uz;
defineSituation({
  kind: 'hang', label: 'Hanging', aims: true, from: 'hang', describe: 'Hanging by the hands from a top, a held hang: climbed up onto it',
  find: (s) => (s.seated?.action === 'hang' && s.seated.ledge && s.seated.face ? { distance: 0, height: s.seated.ledge.height, exact: () => faceAhead(s, s.seated.face) } : null),
  fits: () => false,
  cost: (m, s, h) => Math.abs(m.rise - h.height),
});

// (coming down through the air: a move's flight or a fall, from as far up as the height range)
defineSituation({
  kind: 'landing', label: 'Landing', from: 'air', describe: 'Coming down through the air, a leap or a fall, from a drop within the height range: the landing it ends in, joined in its own flight where it has as far left to fall',
  find: (s, r) => (s.falling && within(s.falling.drop, r.height) ? { distance: 0, height: s.falling.height, left: s.falling.left, exact: () => 0 } : null),
  fits: () => false,
  // (only a landing that falls from its top for as long as the body has left to fall: one with less waits for it to come
  // lower)
  candidates: (moves, s) => moves.filter((m) => s.fallOf(m).time >= s.landingOf(m, s.falling).left),
  cost: (m, s) => Math.abs(m.exit - s.askedSpeed),
});

defineSituation({
  kind: 'stride', label: 'In stride', describe: 'Anywhere, at the body\'s pace: the move that enters as fast as the body goes and leaves as fast as it is asked to, level and over nothing (a jump that keeps the run going, or lands to a stand from a stop)',
  find: () => ({}),
  cost: (m, s) => Math.abs(m.entry - s.speed) + 0.5 * Math.abs(m.exit - s.askedSpeed) + Math.abs(m.rise) + (m.height > STEP ? 1 : 0),
});
