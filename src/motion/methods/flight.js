// Flight: how the hips rise and fall while nothing holds the body up. 'ballistic' (the established ballistic root) carries
// the hips' height on gravity from the vertical speed they took off with until a foot is held again, then hands back to
// the clip's height on a spring over `landing` s; only the root's height takes the arc, the pose is the clip's.
// 'airborne', the first, does so whenever no foot is firmly held, a move's run-up and landing included, and lands where
// the lower foot meets the ground. 'clip' keeps the height the motion has. Each method moves its state ({ y, v, air,
// offset }) on a frame, given what holds the body (`held`: any foot held, `firm`: one firmly held, `moving`: a move plays,
// `flying`: in its own flight, `ledge`: a move fitted to a ledge plays, up onto it or down off it, `absorbed`: a landing
// move plays that takes up its own impact), `floor`, the least
// offset that keeps the lower foot on the ground, and `tread`, the higher ground under the feet, and answers the offset to
// add to the clip's height `y`.
import { z } from 'zod';
import { defineMethod } from '../stages.js';
import { springTo } from '../spring.js';

export const flightState = () => ({ y: null, v: 0, air: null, offset: [0, 0], tread: null, since: null, rising: false, absorbing: false, landed: false, stood: 0, bend: null, falling: 0 });
// (LANDS: m/s down at which hips meeting a floor land on it at once, as a fall does; RISES: m the ground under the feet
// comes up by in a frame, and STEPPED: s after, for the floor to be met on a spring; FALLS: m over the ground the arc may
// carry the lower foot for its flight to be a stride's, not a fall; SETTLES: s a fall lasts before its stop is landed on)
const LANDS = 2.5, RISES = 0.02, STEPPED = 0.4, FALLS = 0.3, SETTLES = 0.15;
// (NEAR: m over the gait's next footfall an arc may pass and still land as it meets the floor; STANCE: s the body stands
// before a stride's flight, longer than a foot's touch between flights)
const NEAR = 0.05, STANCE = 0.05;
// an offset under a floor drawn up to it on a critically damped spring of half-life `halflife`, from as fast as it went
const rise = ([at, speed], floor, halflife, dt) => { const xv = [at - floor, speed]; springTo(xv, 0, halflife, dt); return [floor + xv[0], xv[1]]; };

const Settings = z.object({
  gravity: z.number().positive().default(9.81).meta({ description: 'm/s²' }),
  landing: z.number().positive().default(0.06).meta({ description: 'Seconds the landing takes to ease half way back to the clip' }),
  bends: z.enum(['eased', 'ballistic']).optional().meta({ description: "With lands: footfall, how an arc is bent onto the footfall (unset: eased)", descriptions: {
    eased: 'Eased in and out over the flight, which softens its fall',
    ballistic: 'By its take-off speed alone, so it falls at gravity all the way down and lands on the footfall' } }),
  flies: z.enum(['clip', 'arc']).optional().meta({ description: "A move's own flight begun while the hips already fly on an arc (unset: clip)", descriptions: {
    clip: 'Handed back to the clip over the landing time',
    arc: 'Carried on along the arc while it runs over the clip, so the hips never drop onto the clip mid-air (a leap across a gap keeps its own flight, which the warp times to gravity)' } }),
  meets: z.number().min(0).default(0.06).meta({ description: 'Seconds the hips take to rise half way onto a floor that comes up under them in the air (a foot coming down on a higher tread); 0: at once' }),
  feet: z.enum(['lower', 'planted']).default('lower').meta({ description: 'Which feet the floor is kept under while the gait plays', descriptions: {
    lower: 'The lower foot, swinging or not, so a run comes down onto its feet as they meet the ground',
    planted: 'Each as far as it is planted, so a swinging foot over the next tread lifts nothing until it comes down' } }),
  absorb: z.number().min(0).default(0).meta({ description: "Seconds a hard landing takes to absorb: the hips go on down at the speed they land at as the knees and hips flex under them, taken up on a spring of half that half-life (deeper the harder it lands), the pose easing from the fall's into the landing's (0: the hips stop on the ground at once)" }),
  lands: z.enum(['floor', 'footfall']).default('floor').meta({ description: "Where the gait's own flights come down", descriptions: {
    floor: 'Where the arc meets the floor under the lower foot, as it falls',
    footfall: "On the gait's next footfall: the arc is bent onto the height that rests the landing foot on the ground the World reports there, by the time the gait's contact comes, as motion warping lands a root on its mark, so a stride never lands high and holds its foot in the air" } }),
  gait: z.enum(['arc', 'recorded']).default('arc').meta({ description: "The gait's own flights (a run's strides)", descriptions: {
    arc: 'Carried on the arc from take-off like any flight, above the recording where it rises higher',
    recorded: "Never above the hips as held on the recording while the arc keeps the lower foot within a stride's reach of the ground: where it would rise higher it starts again from there, so a run lands when its recording does; ground falling away further is fallen to" } }),
});
// how far an arc in the air is bent at this moment to come down on the gait's next footfall ({ t: s until it, hips: the
// hips' height that rests its foot there }), planned as it takes off from a stance: how far the arc passes over that
// height by then, eased out over the flight (one that comes down sooner, or passes within NEAR, lands on the floor as it
// meets it; one over by more than FALLS is a drop, not a stride)
function bent(k, footfall, gravity, dt, ballistic = false) {
  const { y, v, t } = k.air;
  if (k.air.plan === undefined) {
    const at = t + (footfall?.t ?? 0), miss = footfall && footfall.hips - (y + v * at - gravity * at * at / 2);
    k.air.plan = footfall && t <= dt && k.air.stood >= STANCE && miss < -NEAR && miss >= -FALLS ? { at, miss } : null;
  }
  return k.air.plan ? k.air.plan.miss * (ballistic ? Math.min(1, t / k.air.plan.at) : smooth(t / k.air.plan.at)) : 0;
}
const smooth = (s) => { const t = Math.max(0, Math.min(1, s)); return t * t * (3 - 2 * t); };
// the arc while `inAir(frame)`: from where and as fast as the hips left, never under `frame.floor` when `grounded`
const ballistic = ({ gravity, landing, meets, feet, gait, absorb, lands, bends, flies }, inAir, grounded) => ({
  feet, absorb,
  arc(k, frame) {
    const { y, dt } = frame, v = k.y === null ? 0 : (y - k.y) / dt, rose = frame.tread - (k.tread ?? frame.tread) > RISES; k.tread = frame.tread; k.since = rose ? 0 : (k.since ?? Infinity) + dt;
    k.landed = false;
    if ((inAir(frame) || (flies === 'arc' && k.air && k.offset[0] > 0 && frame.moving && frame.flying && !frame.leaps && !frame.firm)) && k.y !== null) {
      k.air ??= { y: k.y + k.offset[0], v: k.v + k.offset[1], t: 0, stood: k.stood }; k.stood = 0;
      k.air.t += dt;
      const height = k.air.y + k.air.v * k.air.t - gravity * k.air.t ** 2 / 2, speed = k.air.v - gravity * k.air.t;
      const held = [...k.offset]; springTo(held, 0, landing, dt);
      const bend = lands === 'footfall' ? bent(k, !frame.moving && frame.landing, gravity, dt, bends === 'ballistic') : 0;
      k.offset = [height - y + bend, speed - v + (bend - (k.bend ?? bend)) / dt]; k.bend = bend;
      // (a recorded gait's flight never rises over the hips as held: the arc starts again from there)
      if (gait === 'recorded' && !frame.moving && k.offset[0] - frame.floor < FALLS && k.offset[0] > held[0]) { k.offset = held; k.air = { y: y + held[0], v: v + held[1], t: 0 }; }
      // (a floor that came up under the hips, a foot onto a higher tread, or that an arc bent onto its footfall comes down
      // on, is met on a spring; one the hips come down onto, or fall onto faster than LANDS, is landed on; one already
      // further over them than a frame's fall, a lip the feet caught, is met on the spring however fast they fall)
      if (grounded && k.offset[0] < frame.floor) {
        const through = frame.floor - k.offset[0] > -speed * dt;
        k.offset = meets && (through || ((k.since < STEPPED || k.rising || !!k.air.plan) && speed > -LANDS)) ? rise(k.offset, frame.floor, meets, dt) : [frame.floor, 0]; k.rising = k.offset[0] < frame.floor; k.air = null;
        k.landed = absorb > 0 && speed < -LANDS && !frame.moving;
        if (k.landed) { k.offset[1] = speed - v; k.absorbing = true; }
      }
    } else {
      // (hips that came down fast and stopped, a move's own landing as much as a fall's, are landed on: the knees take it up)
      // (after a fall that lasted: a place settled in a frame or two lands nothing)
      if (absorb > 0 && !frame.absorbed && !k.absorbing && k.v < -LANDS && k.falling >= SETTLES && v > k.v / 2) { k.offset[1] = k.v - v; k.absorbing = true; k.landed = true; }
      k.air = null; k.bend = null; k.stood += dt; springTo(k.offset, 0, k.absorbing ? absorb / 2 : landing, dt); k.absorbing &&= Math.abs(k.offset[0]) > 1e-3;
    }
    k.falling = v < 0 ? k.falling + dt : 0; k.y = y; k.v = v;
    return k.offset[0];
  },
});

defineMethod('flight', {
  name: 'airborne', describe: "Whenever no foot is held (in a move, firmly), outside a move's own flight, the hips fly on gravity until the lower foot meets the ground: a stride's foot pushes the body up until it has let go",
  settings: Settings.extend({
    climbs: z.enum(['fall', 'held']).default('held').meta({ description: "A move fitted to a ledge, up onto it or down off it, before its flight", descriptions: { fall: 'Falls on gravity whenever no foot is firmly held, as any move does', held: 'Played at the heights its recording has, as the warp fits them: its hips never sag under them to spring back up at take-off' } }),
  }),
  make: (settings) => ballistic(settings, ({ held, firm, moving, flying, ledge }) => (moving ? !firm && !(flying || (ledge && settings.climbs === 'held')) : !held), true),
});

defineMethod('flight', {
  name: 'ballistic', describe: 'In the air the hips fall on gravity from their take-off speed; landed, they ease back to the clip',
  settings: Settings,
  make: (settings) => ballistic(settings, ({ held, moving }) => !moving && !held),
});

defineMethod('flight', { name: 'clip', describe: 'The hips at the height the motion has them, in the air as on the ground', make: () => ({ arc: () => 0 }) });
