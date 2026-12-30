// Seats, found just in time as smart objects are: a chair (markup tagged seat, sat facing its turn) or any surface at
// sitting height near the body with room to sit on (a bench, a planter's rim, a stair), sat on SEAT.inset m in from
// its edge, facing away from it. The sit plays where the hips end over the seat, walked up to and lined up, lifted by
// how far the seat stands above the recorded one; a rule that holds keeps the seated pose until another plays from it
// (standing up, the seated situation). With the rule's clearance, the hips sit as near the front as keeps the seated
// feet that far before the seat's face, and the body stands far enough out that its feet clear it before it sits.
import { defineSituation, within } from '../situations.js';
import { seatOf } from './measure.js';

// (SEAT: directions looked in, m between samples along each, m in from the edge the hips sit, m of seat past them, m
// the hips sit over the seat's top, the least m the sit starts out in front of it, the least m in from the edge the
// hips sit with a clearance)
const SEAT = { directions: 48, step: 0.05, inset: 0.2, deep: 0.15, over: 0.15, front: 0.3, least: 0.08 };
const toward = (heading) => [Math.sin(heading), Math.cos(heading)];
const seatTarget = (seat, using = false) => ({ name: seat.name ?? 'seat', at: [seat.at[0], seat.top, seat.at[1]], using });

// the nearest seat edge along a direction within `far`: where the ground first rises into the height range from below
function edgeAlong(s, world, rule, [ux, uz]) {
  const top = (d) => world.ground(s.at[0] + ux * d, s.at[2] + uz * d) - s.base;
  for (let d = SEAT.step; d <= rule.distance; d += SEAT.step) {
    const here = top(d);
    if (here < rule.height[0]) continue;
    if (!within(here, rule.height) || top(d - SEAT.step) >= rule.height[0]) return null;
    const deep = SEAT.inset + SEAT.deep, seat = top(d + SEAT.inset);
    return [SEAT.inset, deep].every((k) => Math.abs(top(d + k) - top(d)) < 0.05) ? { distance: d, top: s.base + seat, at: [s.at[0] + ux * (d + SEAT.inset), s.at[2] + uz * (d + SEAT.inset)], heading: Math.atan2(-ux, -uz), edge: SEAT.inset } : null;
  }
  return null;
}
// a chair near the body: its seat's centre, top, facing, size on the ground and how far its front lies ahead of its centre
const chairs = (s, world, rule) => (world.markup?.(s.at, rule.distance) ?? []).filter((m) => m.tags.includes('seat') && m.centre && within(m.centre[1] + m.size[1] / 2 - s.base, rule.height))
  .map((m) => { const heading = m.yaw ?? 0, [fx, fz] = toward(heading); return { name: m.name, distance: Math.hypot(m.centre[0] - s.at[0], m.centre[2] - s.at[2]), top: m.centre[1] + m.size[1] / 2, at: [m.centre[0], m.centre[2]], heading, size: [m.size[0], m.size[2]], edge: (Math.abs(fx) * m.size[0] + Math.abs(fz) * m.size[2]) / 2 }; });

defineSituation({
  kind: 'seat', label: 'Seat', describe: 'A chair, or a surface at sitting height (the height range) with room to sit, within the distance of the body',
  find(s, rule, world) {
    if (!world || s.seated || s.carrying) return null;
    const marked = chairs(s, world, rule), onChair = ({ at }) => marked.some((c) => Math.abs(at[0] - c.at[0]) < c.size[0] / 2 + 0.1 && Math.abs(at[1] - c.at[1]) < c.size[1] / 2 + 0.1);
    const ledges = Array.from({ length: SEAT.directions }, (_, k) => edgeAlong(s, world, rule, toward(2 * Math.PI * k / SEAT.directions))).filter((l) => l && !onChair(l));
    return [...marked, ...ledges].sort((a, b) => a.distance - b.distance)[0] ?? null;
  },
  target: seatTarget,
  cost: (m, s, seat) => Math.abs(seatOf(s.model, m).hips - SEAT.over - (seat.top - s.base)),
  spot(seat, m, s, { clearance = 0 } = {}) {
    const { hips, travel, feet, back } = seatOf(s.model, m), [fx, fz] = toward(seat.heading);
    const inset = clearance ? Math.max(SEAT.least, Math.min(seat.edge, feet - clearance)) : seat.edge, ahead = seat.edge - inset, at = [seat.at[0] + fx * ahead, seat.at[1] + fz * ahead];
    const out = Math.max(SEAT.front, -travel, clearance && inset + back + clearance);
    return { at, from: [at[0] + fx * out, at[1] + fz * out], heading: seat.heading, lift: seat.top - s.base - (hips - SEAT.over), keep: true };
  },
});

defineSituation({
  kind: 'seated', label: 'Seated', describe: 'Sitting: a held sit, stood up from',
  find: (s) => (s.seated?.action === 'sit' ? s.seated.found : null),
  target: (seat) => seatTarget(seat, true),
  cost: () => 0,
  spot: (seat, m, s) => ({ lift: s.seated.spot.lift, out: true }),
});
