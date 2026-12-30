// Foot placement: feet onto uneven ground, the hips lowered to let them
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { chainOf } from '../bones.js';
import { springTo } from '../spring.js';
import { legsOf, legSettings, placeLegs, feetOf, groundNormal, rises } from './legs.js';
import { skip } from './target.js';

// (REST: m an ankle stands over its ground; TOE: m a toe keeps over it; LOOK: m between the points a tread is read at;
// RISER: m off the ground under the ankle past which a side of it is a step, not its tread's slope)
const REST = 0.08, TOE = 0.02, LOOK = 0.05, RISER = 0.04;
// (CONTACT: s a foot's first contact is taken to last)
const CONTACT = 0.3;
// (PLANTED: m a planted foot's ring is drawn across)
const PLANTED = 0.08;
// (MIN_HALFLIFE: s a held foot's offset still eases over, so it never pops as its hold comes)
const MIN_HALFLIFE = 0.02;
const smooth = (v) => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };
// how firmly the frame's held points stand a foot (its ankle or toe bone), 0 to 1
const standing = (f, ankle, toe) => Math.max(0, ...(f.held ?? []).filter((h) => h.bone === ankle || h.bone === toe).map((h) => h.stands ?? 0));

// the highest ground a foot comes down on: under its ankle and toe and, swinging, ahead of its toe along its travel
// (`ahead` s of it), no higher than `step` over the body's floor (a wall's top is no tread). A slope under the
// foot is followed as it goes: ahead, only what stands over that slope's own line counts
function treadOf(f, ankle, toe, [vx, vz], { ahead, step }) {
  const most = f.floor + step, under = (x, z) => { const g = f.ground(x, z); return g <= most ? g : -Infinity; };
  let top = Math.max(under(ankle[0], ankle[2]), under(toe[0], toe[2]));
  const reach = Math.hypot(vx, vz) * ahead, n = Math.ceil(reach / LOOK);
  let grade = 0;
  if (n) {
    const at = under(toe[0], toe[2]), ux = (LOOK * vx * ahead) / reach, uz = (LOOK * vz * ahead) / reach, rise = under(toe[0] + ux, toe[2] + uz) - at, fell = at - under(toe[0] - ux, toe[2] - uz);
    const on = Math.abs(rise) <= RISER, back = Math.abs(fell) <= RISER; grade = (on && back ? (rise + fell) / 2 : on ? rise : back ? fell : 0) / LOOK;
  }
  for (let k = 1; k <= n; k++) top = Math.max(top, under(toe[0] + vx * ahead * k / n, toe[2] + vz * ahead * k / n) - (grade * reach * k) / n);
  return Number.isFinite(top) ? top : f.floor;
}

// what it sees: each foot's ground probe down from its ankle, and the feet planted as rings on their ground
function seeFeet(f, pose, legs, floors, feet, support) {
  legs.forEach((leg, i) => {
    const ankle = Array.from(pose.joint[leg.ankle]), ground = [ankle[0], floors[i], ankle[2]], normal = Array.from(feet[i].normal);
    f.see({ kind: 'ray', at: ankle, to: ground, normal, role: 'probe' });
    if (support[i] > 0.5) f.see({ kind: 'circle', at: ground, radius: PLANTED, normal, role: 'contact' });
  });
}

defineLayer({
  kind: 'foot-placement', category: 'contact', stage: 'pose', solves: true,
  describe: 'Feet set onto uneven ground, as a game\'s foot IK: the ground under each foot (its heel and toe) is traced, each ankle moves by how far its ground lies above or below the ground its planted foot stands on, the hips lower as far as the lower foot needs, the legs solve in closed form as the ground stage solves them, and each foot tilts to the ground; every offset eases on a critically damped spring, so a step never pops',
  settings: z.object({
    ...legSettings,
    span: z.number().min(0.02).max(0.3).default(0.08).meta({ description: 'How far either side of a foot the ground is traced for its slope, m' }),
    floor: z.enum(['planted', 'treads']).default('planted').meta({ description: 'What each foot is set onto', descriptions: {
      planted: 'The ground under it, against the ground its planted foot stands on',
      treads: "The tread it comes down on (a stair's, a slope's): a foot keeps at least the height over it it has over the body's floor, and its rest, so a swinging foot clears the riser ahead and lands on the tread, and a planted one stands on it" } }),
    ahead: z.number().min(0).max(0.5).default(0.12).meta({ description: 'Treads: how far ahead along its travel a swinging foot reads the tread it comes down on, s of its speed' }),
    step: z.number().min(0.1).max(1).default(0.5).meta({ description: "Treads: the highest a tread rises over the body's floor and is still stepped onto, m" }),
    moves: z.boolean().default(true).meta({ description: 'Also while a move plays; off, it gives way to the move as the move fades in' }),
    tilts: z.enum(['ground', 'tread']).default('ground').meta({ description: 'What a foot tilts to', descriptions: {
      ground: "The ground's slope across the span either side of it, a stair's edge too",
      tread: "The slope of the tread it stands on: a side rising or falling a riser off it is a step, so a foot on stairs stays flat on its tread instead of tipping at each edge" } }),
  }),
  make: (s, { skeleton }) => {
    const legs = legsOf(skeleton), toes = ['right_foot', 'left_foot'].map((c) => chainOf(skeleton, c).at(-1));
    if (legs.length < 2 || toes.some((t) => t === undefined)) return skip;
    const goals = legs.map(() => new Float64Array(3)), down = new Float64Array(legs.length), feet = feetOf(legs), floors = new Float64Array(legs.length), rise = new Float64Array(legs.length);
    const treads = s.floor === 'treads', support = new Float64Array(legs.length);
    // (treads: each foot raised as far as its ankle or toe sits under where it belongs over its tread. On stairs (a riser
    // off the body's floor), with its footfall known (`f.footfalls`, from the motion's own future), a swinging foot travels
    // over the treads from the one it left to the one it lands on, eased by how far through its swing it is, clearing
    // the treads ahead only as far as its footfall, so it lands on that tread as its contact comes; and a foot the ground
    // stage stands (its held points' `stands`) eases onto the tread under it, up or down, over its own contact time, no
    // lower than its leg reaches. Its ankle rests at its height over the ground on the first frame, standing, its toe at
    // TOE.)
    const raise = (f, pose) => legs.forEach((leg, i) => {
      const st = (f.state.treads ??= { rests: legs.map((l) => { const a = pose.joint[l.ankle]; return Math.max(REST, Math.min(2 * REST, a[1] - f.ground(a[0], a[2]))); }), stood: legs.map(() => 0), held: legs.map(() => 0), lasted: legs.map(() => CONTACT), left: legs.map(() => null), swung: legs.map(() => 0) });
      const ankle = pose.joint[leg.ankle], toe = pose.joint[toes[i]], hip = pose.joint[leg.hip], was = (f.state.toes ??= legs.map(() => null))[i] ?? toe;
      const v = [(toe[0] - was[0]) / f.dt, (toe[2] - was[2]) / f.dt], fall = f.footfalls?.[i], stepped = (g) => (Math.abs(g - f.floor) <= s.step ? g : f.floor), tread = (x, z) => stepped(f.ground(x, z));
      const under = Math.max(f.ground(ankle[0], ankle[2]), f.ground(toe[0], toe[2])), held = standing(f, leg.ankle, toes[i]), off = Math.abs(under - f.floor), stands = off > RISER && off <= s.step ? held : 0;
      if (held > 0) { st.held[i] += f.dt; st.left[i] = null; } else { if (st.held[i] > 0) st.lasted[i] = st.held[i]; st.held[i] = 0; }
      st.swung[i] = held > 0 ? 0 : st.swung[i] + f.dt; st.left[i] = held > 0 ? null : stepped(st.left[i] ?? under);
      // (on stairs, the floor the swing travels over here: from the tread it left to its footfall's, clearing what lies
      // between; elsewhere the tread ahead)
      const lands = fall && tread(...fall.at), planned = !!fall && st.left[i] !== null && Math.max(Math.abs(lands - f.floor), Math.abs(st.left[i] - f.floor)) > RISER;
      const near = treadOf(f, ankle, toe, planned ? v.map((c) => c * Math.min(1, Math.hypot(fall.at[0] - ankle[0], fall.at[1] - ankle[2]) / (Math.hypot(...v) * s.ahead || 1))) : v, s);
      floors[i] = planned ? Math.max(near, st.left[i] + (lands - st.left[i]) * smooth(st.swung[i] / (st.swung[i] + fall.t))) : near;
      // (a swinging foot keeps its height over the body's floor, over its tread instead; one the ground stage holds already
      // stands on its own ground, so it keeps only as much as it is free)
      const keeps = (floors[i] + Math.max(REST, ankle[1] - f.floor) - ankle[1]) * (1 - held);
      const swing = Math.max(planned ? -Infinity : 0, keeps, near + TOE - toe[1], near + REST - ankle[1]);
      st.stood[i] = Math.max(0, Math.min(1, st.stood[i] + Math.sign(stands - st.stood[i]) * Math.min(Math.abs(stands - st.stood[i]), f.dt / Math.max(st.lasted[i], CONTACT))));
      const h = Math.hypot(ankle[0] - hip[0], ankle[2] - hip[2]), most = s.reach * leg.length, lowest = h < most ? hip[1] - Math.sqrt(most * most - h * h) - ankle[1] : 0;
      const onTread = Math.max(under + st.rests[i] - ankle[1], under + TOE - toe[1], Math.min(0, lowest));
      rise[i] = Math.max(swing + (onTread - swing) * smooth(st.stood[i]), Math.min(0, lowest));
      f.state.toes[i] = [...toe];
    });
    return (frame) => {
      const weight = frame.weight * (s.moves ? 1 : 1 - (frame.moving ?? 0)), f = weight === frame.weight ? frame : { ...frame, weight };
      if (!weight) { frame.state.toes = null; return; }
      const pose = f.pose.update(f.x, f.body), springs = (f.state.feet ??= legs.map(() => [0, 0]));
      legs.forEach((leg, i) => (support[i] = standing(f, leg.ankle, toes[i])));
      if (treads) raise(f, pose);
      else {
        legs.forEach((leg, i) => { const ankle = pose.joint[leg.ankle], toe = pose.joint[toes[i]]; floors[i] = Math.max(f.ground(ankle[0], ankle[2]), f.ground(toe[0], toe[2])); });
        rises(rise, f, legs, floors);
      }
      legs.forEach((leg, i) => {
        const ankle = pose.joint[leg.ankle];
        // (eased only as far as it swings free: a foot the ground stage holds stands where that put it, almost at once)
        springTo(springs[i], rise[i], Math.max(MIN_HALFLIFE, s.halflife * (1 - support[i])), f.dt);
        goals[i].set(ankle); goals[i][1] += springs[i][0] * f.weight; down[i] = -springs[i][0] * f.weight;
        feet[i].floor = floors[i]; feet[i].stands = support[i]; groundNormal(feet[i].normal, f.ground, ankle[0], ankle[2], s.span, s.tilts === 'tread' ? RISER : Infinity);
      });
      if (f.seeing) seeFeet(f, pose, legs, floors, feet, support);
      placeLegs(f, legs, goals, down, feet, s, f.state);
    };
  },
});
