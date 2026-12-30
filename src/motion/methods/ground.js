// Ground: how the feet meet the ground, and what counts as touching it. 'feet' settles the hips so the lower foot rests
// on the ground when the motion has it planted, on a critically damped spring (never a jump), and reads contact from the
// limbs themselves: an ankle or wrist near the ground under it and nearly still is down, so a hand on a ledge holds the
// body as a foot does. 'locked', the first, does so and holds each planted foot point where it touched down.
// 'channels' plays the hips as the motion has them and reads contact from its contact channels.
import { z } from 'zod';
import { defineMethod } from '../stages.js';
import { CONTACT_POINTS } from '../body.js';
import { springTo } from '../spring.js';

const LIMBS = ['RightAnkle', 'LeftAnkle', 'RightWrist', 'LeftWrist'], WRISTS = LIMBS.slice(2);
const smooth = (s) => { const t = Math.max(0, Math.min(1, s)); return t * t * (3 - 2 * t); };
// (FEET: each foot's points, in CONTACT_POINTS' order)
// (SHOWN: m/s under which a move's fresh locks hold where their points are shown; LIES: m/s along the ground a point
// lying on it moves at most)
const FEET = [[0, 1], [2, 3]], SHOWN = 1, LIES = 0.25, flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

const Feet = z.object({
  rest: z.number().default(0.08).meta({ description: "An ankle's height over the ground when its foot is flat, m" }),
  toe: z.number().default(0.02).meta({ description: "A toe's height over the ground when it is down, m" }),
  sole: z.enum(['ankle', 'lower']).default('ankle').meta({ description: 'What of a planted foot the hips settle onto the ground', descriptions: {
    ankle: 'Its ankle at its rest, so a foot up on its toes reads as lifted and the hips sink to press it down',
    lower: 'Whichever of its ankle and toe lies lower against its rest, so a foot up on its toes, pushing off, stands as it is, and a fall lands once a toe touches' } }),
  hand: z.number().default(0.06).meta({ description: "A wrist's height over a surface its hand rests on, m" }),
  near: z.number().positive().default(0.08).meta({ description: 'How far over its rest a limb still touches, m' }),
  still: z.number().positive().default(3).meta({ description: 'The fastest a touching limb moves along the ground, m/s' }),
  most: z.number().positive().default(0.15).meta({ description: 'The most the hips settle or rise, m' }),
  halflife: z.number().positive().default(0.06).meta({ description: 'Seconds the hips take to settle half way' }),
  landed: z.enum(['ground', 'kept', 'follows']).default('ground').meta({ description: "The floor of a move that rises onto nothing (a drop, a jump, a stop) once it has landed", descriptions: {
    ground: 'Rises with the ground under the body where that is higher, on a critically damped spring, so steps walked in its tail lift it as they lift the gait',
    kept: 'As the move plays it, whatever the ground under it does',
    follows: "As 'ground', and one that aims at nothing (a jump in stride) lowers with it too, so a tail run down a slope keeps its feet on it; a start or a stop, which never leave the ground, stand on the body's floor throughout, as a turn does" } }),
  soles: z.enum(['recorded', 'contacts']).default('recorded').meta({ description: 'How high a move fitted to no ledge plays its root', descriptions: {
    recorded: 'As its recording has it',
    contacts: "Lowered by how far its feet stand over its floor where they touch down, eased from one touch down to the next over its flight, as motion warping lands a root on its contacts: a move cut from a take on a raised floor, or a landing recorded high, sets each contact on the ground at its contact time" } }),
  stand: z.boolean().default(true).meta({ description: "Standing, the gait's mean travel is held, so the hips sway over the feet and never creep away from them (off: they creep as far as the cycle travels)" }),
  slope: z.number().min(0).default(0).meta({ description: "Seconds the ground's grade the gait leans into takes to ease half way to a new one, so a stair's edge never jerks the body (0: at once)" }),
  stairs: z.enum(['under', 'line', 'walked']).default('under').meta({ description: 'What the hips follow on stairs', descriptions: {
    under: 'The ground under them, eased, so they lag a flight taken at a run and the feet float off its treads',
    line: "At a run, the line through its treads, read ahead along the travel as far as the ease lags, as a game's capsule smooths stairs into a ramp: the hips climb and descend with the flight, lowering only to let the lower foot reach its tread, and a toe pushing off holds as its heel rises; at a walk too, a foot under a higher tread never lifts the hips",
    walked: "As 'line', and walked as a walk has it, with a foot down throughout: at a walk too the hips follow the line, read half as far ahead, so they rise as the stance leg extends; on a flight they rise only as far as every held foot still reaches, and the gait never flies; a foot whose toe lies under a higher tread stands on it as one whose heel does" } }),
});
const feet = ({ rest, toe, sole, hand, near, still, most, halflife, stand, landed, slope, stairs, soles }) => {
  // how far a foot ({ height of its ankle, toe }) lies over the ground, as the sole reads it
  const gap = (a) => (sole === 'lower' ? Math.min(a.height - rest, a.toe - toe) : a.height - rest);
  return {
    limbs: LIMBS, rest, toe, most, stand, landed, slope, stairs, soles, gap,
    // the hips' offset wanted: the lower planted foot brought to its rest over the ground (none while nothing is planted)
    settle: ({ ankles, planted }) => {
      const gaps = ankles.filter((_, f) => planted[f]).map(gap);
      return gaps.length ? -Math.max(-most, Math.min(most, Math.min(...gaps))) : 0;
    },
    // whether a limb touches: near the ground under it and nearly still (once down, it lets go only twice as far up)
    touching: ({ limb, height, speed, down }) => height - (limb.endsWith('Wrist') ? hand : rest) < (down ? 2 * near : near) && speed < still,
    halflife,
  };
};

// Foot locking, as src/motion/synth.js Body.planted: a foot point (ankle, toe) locks where it is as its contact rises
// past `on`, held as firmly as its contact eases from `off` to `on`, the hold following no faster than `rate` s nor
// `cycle` of the gait's period, so it eases in and out; a fresh lock holds at once, as it is where the foot already is.
// Its contact is the motion's channel, or with `contact: near` also how near its rest and how still the point lies, as
// foot contacts are read from height and speed.
// A lock whose ankle lies farther from its hip than `reach` of the leg lets go, as a toe-off does. A foot point touches
// while fully held. The legs reach their locks in closed form ('legs') or by the body's prior solve ('prior').
// With a `release` halflife, while the body stands (a move may play), or in a gait as `released` asks, a lock holds
// fully until its contact falls under `on` (or it is overreached), then lets go as inertialization hands over (Holden's
// foot locking): its offset from the motion's point and that offset's speed spring away, so the foot neither jumps nor
// starts at once.
// Standing still, a foot whose locks lie over `restep` m from where the motion has them steps there, as a game's foot IK
// re-steps: one foot at a time, both fully held, its locks carried along an arc `lift` m high over `step` s, landing its
// ankle `clear` m off what stands beside it (a seat's front).
defineMethod('ground', {
  name: 'locked', describe: "As 'feet', each planted foot point held where it touched down: eased in and out, let go when overreached",
  settings: Feet.extend({
    on: z.number().default(0.5).meta({ description: 'The contact a foot point locks at' }),
    off: z.number().default(0.3).meta({ description: 'The contact under which a lock lets go' }),
    rate: z.number().positive().default(0.12).meta({ description: 'Seconds a hold takes to ease fully in or out' }),
    cycle: z.number().positive().default(0.1).meta({ description: "Nor faster than this share of the gait's period" }),
    reach: z.number().positive().default(1.03).meta({ description: 'A lock whose ankle lies farther from its hip than this share of the leg lets go' }),
    pivot: z.boolean().default(true).meta({ description: "A held toe keeps its place as the heel lifts: the legs set the ankle a foot's length from it, so the foot turns about the toe instead of dragging it" }),
    rises: z.boolean().default(false).meta({ description: "With the pivot, a held toe's heel rises as far as the leg needs to reach it, so a stretched leg pushes off from its toe instead of dragging it" }),
    heel: z.number().min(0).max(1).default(0.5).meta({ description: "With the heel rising, how far past the leg's reach a toe pushing off on stairs at a run may still hold, a share of its foot (about the sine of the foot's pitch at toe-off: 0.85 is 60 degrees). It holds until its contact falls, and lifts as soon as the legs can no longer keep it in place, so it never drags" }),
    soft: z.number().min(0.01).max(0.2).default(0.03).meta({ description: 'The share of a leg eased near full stretch as it reaches its locks (soft IK), so a held foot never snaps the knee straight' }),
    solve: z.enum(['legs', 'prior']).default('legs').meta({ description: "How the legs reach their locks: each leg's two bones in closed form and the foot aimed at its toe, or the body's prior-weighted least squares" }),
    steps: z.number().int().min(1).max(8).default(2).meta({ description: "The prior solve's steps a frame" }),
    release: z.number().min(0).default(0).meta({ description: "The halflife a let-go lock's offset springs away in when `released` asks, s (0: eased out over the rate)" }),
    holds: z.enum(['on', 'off']).default('on').meta({ description: 'How long a lock that springs away holds once fully held', descriptions: {
      on: "Until its contact falls under `on`",
      off: "Until its contact falls under `off`, so a contact wavering about `on` never lets go and grabs again frame after frame" } }),
    released: z.enum(['standing', 'feet', 'whole']).default('standing').meta({ description: 'When a let-go lock springs away over the release halflife', descriptions: {
      standing: 'Only while the body stands; in a gait it eases out over the rate',
      feet: "In a gait too, once a foot's last held point lets go, so a foot lifting off leaves its lock from rest; a heel lifting while its toe holds eases out as it rises",
      whole: "As 'feet', and a heel overreached as its toe lets go springs away with it, so a foot leaving the ground at once never holds its leg straight and then snaps" } }),
    overreach: z.number().min(0).default(0).meta({ description: "With released: whole, how far past its leg's reach a heel lies before it springs away with its toe, m" }),
    shown: z.union([z.boolean(), z.literal('moves')]).default(false).meta({ description: "Standing (true), or standing and through any move ('moves': a sit, a pick up, a mantle), a fresh lock holds its point where it was last shown, after the layers and the balance moved it, so a foot set down never jumps" }),
    second: z.enum(['foot', 'shown', 'motion']).default('motion').meta({ description: "Where a foot's second point locks, its other one already held", descriptions: {
      foot: "In the gait, from the held one as the motion's foot lies, so the two locks lie a foot apart and the pivot never drags the first",
      shown: "As 'foot', and in a move (a stop, a turn), with the other one let go and still springing back to the motion, where it was last shown if the leg reaches it there: a toe set down as its heel's lock springs away lands where the foot is, never where the motion has run on to",
      motion: 'Where the motion has it, which may lie nearer or farther than the foot reaches from the held one' } }),
    restep: z.number().min(0).default(0).meta({ description: 'Standing still, a foot whose locks lie farther than this from where the motion has them steps there, m (0: never)' }),
    resteps: z.enum(['idle', 'spot']).default('idle').meta({ description: 'When a foot steps back under the body', descriptions: {
      idle: 'Only standing with no move playing',
      spot: 'Also standing through a move played at a spot (sitting, standing up) and the walk up to it, so its feet follow the move instead of dragging the legs; not while a hand holds something (reaching, picking up), so the hands stay where they hold' } }),
    step: z.number().positive().default(0.35).meta({ description: 'Seconds a step back under the body takes' }),
    lift: z.number().min(0).default(0.05).meta({ description: 'How high such a step lifts the foot, m' }),
    clear: z.number().min(0).default(0).meta({ description: "How far such a step lands its ankle off what stands beside it (a seat's front), moved away from its hip, so the shin never dips into it, m (0: where the motion has it)" }),
    contact: z.enum(['channels', 'near']).default('channels').meta({ description: 'What sets a foot point down', descriptions: {
      channels: "The motion's contact channels",
      near: "Those, or how near the point lies to its rest over the ground and how still along it, where the motion places it, whichever is more (a blend of gaits shortens its channels' contact)" } }),
    slow: z.number().positive().default(2).meta({ description: "The speed along the ground at which 'near' reads a foot point as off it, m/s" }),
    onto: z.enum(['motion', 'world', 'ground']).optional().meta({ description: 'Where a foot point may take a lock (unset: motion)', descriptions: {
      motion: 'Wherever the motion sets it down',
      world: "Only on what the World reports: within 'near' of its rest over the ground under it, or touching a solid, so a foot set down over an edge or in the air never holds the body there",
      ground: "As 'world', and a point set down over the ground the World reports there (a lower tread, a slope) locks on that ground, its leg eased down to it over the lock's rate, as foot IK sets a footfall on the surface under it" } }),
    touches: z.enum(['held', 'ground']).optional().meta({ description: 'When a foot point touches the ground, as its contact reports it (unset: held)', descriptions: {
      held: 'While its lock holds it fully',
      ground: "That, or while it lies within 'near' of its rest on the ground the World reports and nearly still, held or not (a lock let go out of reach, a foot set down early)" } }),
  }),
  make: (settings) => {
    const { on, off, holds, rate, cycle, reach, solve, steps, shown, restep, resteps, release, released, overreach, pivot, rises, heel: lifts, second, contact, rest, toe, near, slow, soft, onto = 'motion', touches = 'held' } = settings, plain = feet(settings);
    // (on a flight, `stands(at)` the height a point stands at on its tread: one under it reaches as from there; and on
    // stairs at a run, `heel`, a toe whose heel rises reaches `lifts` of its foot further, its ankle raised toward the hip)
    const reachOf = (at, q) => {
      const up = q.stands ? Math.max(0, q.stands(at) - at[1]) : 0, heel = rises && !!q.heel, to = heel ? [0, 0, 0] : q.foot;
      return { from: [at[0] + to[0], at[1] + up + to[1], at[2] + to[2]], far: reach * q.leg + (heel ? lifts * Math.hypot(...q.foot) : 0) };
    };
    // (whether the World bears a lock at `at`: `q.gap(at)`, how far over what it reports there it lies, within `near`)
    const bears = (q, at) => !q.gap || q.gap(at) <= near;
    const lies = ({ limb, height, speed }) => height - (limb.endsWith('Toe') ? toe : rest) < near && speed < LIES;
    const within = (at, q, slack = 0) => { const { from, far } = reachOf(at, q); return Math.hypot(...from.map((v, k) => v - q.hip[k])) <= far + slack; };
    return {
      ...plain, solve, steps, pivot, rises, soft, onto, near, on,
      // where a held point's reach is measured from, and how far from its hip it may lie: { from, far }
      reachOf,
      // a toe pushing off that the legs left at `at`, off its hold: it lets go there, so it is never dragged, its lock
      // springing away from where it is shown (it holds again where it lies if it still can)
      lift: release ? (lock, q, at, dt) => springAway(Object.assign(lock, { at: [...at] }), q, dt) : null,
      limbs: [...CONTACT_POINTS, ...WRISTS],
      // how down a foot point lies where the motion places it, 0 to 1: `height` over the ground, `speed` along it (m/s)
      down: contact === 'near' ? (p, height, speed) => Math.max(0, Math.min(1 - (height - (CONTACT_POINTS[p].endsWith('Toe') ? toe : rest)) / near, 1 - speed / slow)) : null,
      touching: (reading) => (reading.hold === undefined ? plain.touching(reading) : reading.hold >= 1 || (touches === 'ground' && lies(reading))),
      // each foot point's lock ({ at, hold, step } or null) moved on a frame, given its point now ({ at, contact, hip, leg,
      // foot: from it to its ankle, shown: where it was last shown }), whether the body stands (`still`, `idle` with no
      // move playing, `spot` in a move at a spot or walking up to it), whether no move plays (`gait`), whether the motion keeps
      // to its level (`level`: no move, or one that neither rises nor drops) and whether a move steps down off a level (`down`); the held points:
      // their targets, holds and locks (a stepping point lifted, held by its leg)
      hold(locks, points, dt, period, { speed = 0, still = false, idle = false, spot = false, gait = false, level = gait, down = false, world = null } = {}) {
        const step = dt / Math.min(rate, cycle * period), springs = (p) => release && (still || (released !== 'standing' && !keeps(p ^ 1)));
        // (the other point of a foot held fully; with 'whole', while it still holds this frame or this point's lock lies within
        // `overreach` of its reach)
        const keeps = (p) => locks[p]?.hold >= 1 && !locks[p].spring && (released !== 'whole' || (points[p].contact >= (holds === 'off' ? off : on) && within(locks[p].at, points[p])) || !locks[p ^ 1] || within(locks[p ^ 1].at, points[p ^ 1], overreach));
        // (the other foot bears the body while one steps)
        const stepping = restep ? stepBack(locks, points, dt, idle || (resteps === 'spot' && spot), settings, world) : null;
        // (what carries a point let go: a heel its foot's toe while that is fully held, as the legs have it, else the motion)
        const carrierOf = (p) => {
          const toe = CONTACT_POINTS[p].endsWith('Ankle') && locks[p ^ 1], q = points[p ^ 1], by = !!toe && !toe.spring && toe.hold >= 1;
          return { by, off: by ? toe.at.map((v, k) => v - q.at[k]) : STILL, speed: by ? (toe.was ?? q.at).map((v, k) => (v - q.at[k]) / dt) : STILL };
        };
        return points.flatMap((q, p) => {
          if (locks[p]?.spring) {
            const at = letGo(locks[p], q, dt, release, carrierOf(p));
            if (q.contact >= on && bears(q, at) && within(at, q)) locks[p] = { at, hold: 1 };
            else return locks[p].spring ? [{ point: p, hold: 1, lock: at, target: at }] : ((locks[p] = null), []);
          }
          const fresh = q.contact >= on && !locks[p], held = second !== 'motion' && gait && locks[p ^ 1]?.hold >= 1 && locks[p ^ 1], sprung = second === 'shown' && !gait && locks[p ^ 1]?.spring && q.shown && within([q.shown[0], q.at[1], q.shown[2]], q);
          const place = fresh && (held ? held.at.map((v, k) => v + q.at[k] - points[p ^ 1].at[k]) : sprung || (shown && (still || (shown === 'moves' && !gait && speed < SHOWN)) && q.shown) ? [q.shown[0], q.at[1], q.shown[2]] : [...q.at]);
          // (onto the ground: a point set down over what the World reports there locks on it, its leg eased down to it)
          const over = fresh && onto === 'ground' && q.gap ? q.gap(place) : 0;
          if (over > near) place[1] -= over;
          if (fresh && bears(q, place)) locks[p] = { at: place, hold: 0, eased: over > near };
          const lock = locks[p]; if (!lock) return [];
          if (lock.step) return [{ point: p, hold: 1, lock: lock.at, target: [...lock.at] }];
          // (on its level, a lock stops its point sliding but never holds it up: under where it locked, its height follows
          // the motion's point; a move onto or off a level has its feet fitted by the warp)
          lock.top ??= lock.at[1];
          if (level) lock.at[1] = Math.min(lock.top, q.at[1]);
          if (springs(p) && lock.hold >= 1) {
            if (stepping || (q.contact >= (holds === 'off' ? off : on) && within(lock.at, q))) { lock.was = [...q.at]; return [{ point: p, hold: 1, lock: lock.at, target: [...lock.at] }]; }
            springAway(lock, q, dt, carrierOf(p));
            return [{ point: p, hold: 1, lock: [...lock.at], target: [...lock.at] }];
          }
          const want = stepping ? 1 : within(lock.at, q) ? smooth((q.contact - off) / (on - off)) : 0;
          // (easing out, it goes along with the motion's point, as far off it as when it began to: held to its spot on the ground, it would be dragged the farther the longer it takes, and break off)
          // (wanted again before it has let go, it holds where it has come to, not the spot it left behind)
          const easing = release && want < lock.hold;
          if (!easing && lock.off) lock.at = [q.at[0] + lock.off[0], lock.at[1], q.at[2] + lock.off[2]];
          lock.off = easing ? lock.off ?? lock.at.map((v, k) => v - q.at[k]) : null;
          lock.hold = fresh && !lock.eased ? want : lock.hold + Math.max(-step, Math.min(step, want - lock.hold));
          lock.was = [...q.at];
          // (on the World's ground, stepping down off a level, a lock let go out of reach is dropped, so one taken again lies where its point is)
          if (lock.hold <= 0 && (q.contact < off || (onto !== 'motion' && down && !fresh && want <= 0))) { locks[p] = null; return []; }
          const spot = lock.off ? q.at.map((v, k) => v + lock.off[k]) : lock.at;
          return lock.hold > 0 ? [{ point: p, hold: lock.hold, lock: spot, target: q.at.map((v, k) => v + (spot[k] - v) * lock.hold) }] : [];
        });
      },
    };
  },
});

const STILL = [0, 0, 0], MOTION = { by: false, off: STILL, speed: STILL };
// a lock let go: its offset from the motion's point and that offset's speed set to spring away, so it starts from rest
function springAway(lock, q, dt, { by, off, speed } = MOTION) {
  return Object.assign(lock, { spring: lock.at.map((v, k) => [v - q.at[k] - off[k], (q.at[k] - (lock.was ?? q.at)[k]) / -dt - speed[k]]), carried: { by, off, speed }, hold: 0 });
}

// a let-go lock's offset from the motion's point sprung on a frame: where the point is now; the spring dropped once spent
function letGo(lock, q, dt, halflife, carrier) {
  // (handed from its toe to the motion or back, it goes on from where it is and as fast)
  const was = lock.carried ?? MOTION;
  if (was.by !== carrier.by) lock.spring.forEach((xv, k) => { xv[0] += was.off[k] - carrier.off[k]; xv[1] += was.speed[k] - carrier.speed[k]; });
  lock.carried = carrier;
  lock.spring.forEach((xv) => springTo(xv, 0, halflife, dt));
  if (lock.spring.every(([x, v]) => Math.abs(x) < 1e-3 && Math.abs(v) < 1e-2)) lock.spring = null;
  return q.at.map((v, k) => v + carrier.off[k] + (lock.spring?.[k][0] ?? 0));
}

// (CLEARING: s the way off what stands beside a stepping foot takes to settle half way, so a turn of that way glides)
const CLEARING = 0.05;
// how far along the ground a foot is moved to bring its ankle `clear` m off what stands beside it, only ever away from
// its hip (out from under a seat)
function offOf(world, { at: ankle, hip }, clear) {
  const hit = clear > 0 && world?.overlap?.(ankle, ankle, clear);
  return hit?.depth > 0 && hit.normal[0] * (ankle[0] - hip[0]) + hit.normal[2] * (ankle[2] - hip[2]) > 0 ? [hit.normal[0] * hit.depth, 0, hit.normal[2] * hit.depth] : [0, 0, 0];
}

// a step under way carried on, else a standing foot whose locks lie over `restep` m from the motion's set off, the
// farther first, while both feet are fully held: each lock lifted (its hold 0, so it reads as off the ground) and eased
// along its arc to where the motion has its point, kept `clear` off what stands there, held there once it lands. The
// foot stepping, if one is
function stepBack(locks, points, dt, still, { restep, step, lift, clear }, world) {
  const stepping = FEET.find((foot) => foot.some((p) => locks[p]?.step));
  if (stepping) {
    const way = offOf(world, points[stepping[0]], clear), off = (locks[stepping[0]].step.off ??= [[0, 0], [0, 0], [0, 0]]).map((xv, k) => (springTo(xv, way[k], CLEARING, dt), xv[0]));
    for (const p of stepping.filter((k) => locks[k]?.step)) {
      const lock = locks[p], t = lock.step.t = Math.min(1, lock.step.t + dt / step), to = points[p].at.map((v, k) => v + off[k]);
      lock.at = lock.step.from.map((v, k) => v + (to[k] - v) * smooth(t) + (k === 1 ? lift * Math.sin(Math.PI * t) : 0));
      if (t >= 1) Object.assign(lock, { step: null, hold: 1 });
    }
    return stepping;
  }
  if (!still || !FEET.flat().every((p) => locks[p]?.hold >= 1)) return null;
  const miss = (foot) => Math.max(...foot.map((p) => flat(locks[p].at, points[p].at))), foot = miss(FEET[0]) >= miss(FEET[1]) ? FEET[0] : FEET[1];
  if (miss(foot) <= restep) return null;
  for (const p of foot) Object.assign(locks[p], { step: { from: [...locks[p].at], t: 0 }, hold: 0 });
  return foot;
}

defineMethod('ground', {
  name: 'feet', describe: 'The hips settle so the planted foot rests on the ground; contact read from the ankles and wrists near the ground and still',
  settings: Feet, make: feet,
});

defineMethod('ground', {
  name: 'channels', describe: 'The hips as the motion has them; contact read from its contact channels',
  make: () => ({ limbs: [], settle: () => 0, touching: null, halflife: 0.06 }),
});
