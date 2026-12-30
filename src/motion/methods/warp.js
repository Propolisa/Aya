// Warp: how a traversal move is fitted to the world (motion warping): how far from its face it starts, how fast its clock
// runs, and how its root is bent so it lands on its marks. Each method answers `takeoff(fit, m, speed)`, the distance from
// the face a move is started (or committed to) at, `start(fit, m, now)`, its plan (kept with the move, so plain data),
// and `step(fit, m, move, dt)`: the move's clock advance this frame, the scale on its recorded forward speed, the forward
// speed added (m/s), the side speed added (m/s, `side`, when it keeps its line), the turn rate added (rad a second of its clock), the lift onto the ledge (m) and the fastest the root may run (m/s, `most`); or { waiting } while
// the body still runs up to where it starts, at the pace the plan's `approach` asks (m/s), with the gait's `phase` to
// start on in `within` s, its cadence changed by `stride` at most. `fit` is the runtime's: the lead-in and travel as the
// transition plays them, the face ahead, the body's place, heading and speed.
import { z } from 'zod';
import { defineMethod } from '../stages.js';
import { ModelBody, ROOT, CONTACT_POINTS, contactOf } from '../body.js';
import { RADIUS } from '../synth.js';
import { chainOf } from '../bones.js';
import { endsHanging, startsHanging } from '../selection/labels.js';

const smooth = (s) => { const t = Math.max(0, Math.min(1, s)); return t * t * (3 - 2 * t); };
// a bump over [0, 1] that is 0 at both ends and adds 1 in all: 6 s (1 - s), and how much of it is left from s
const bump = (s) => (s <= 0 || s >= 1 ? 0 : 6 * s * (1 - s)), bumpLeft = (s) => (s >= 1 ? 0 : 1 - 3 * s * s + 2 * s * s * s);
const Over = z.number().default(0.25).meta({ description: 'How far past its face a move carries the body at least, m' });

// how far from its face the recording took off: its box as measured, else `take`
const takeoffOf = (m, take) => (m.distance > 0 && Math.abs(m.height - m.rise) < 0.25 ? m.distance : take);
const lift = (move, m, t) => (move.ledge ? (move.ledge.height - m.rise) * smooth((t - m.lead) / m.flight) : 0);

// ---- a move's marks in its own frame (the root starts at 0 and runs forward), at every GRID s of its clock: its travel,
// and its travel with each moment weighed by how much of a stretch eased out by take-off is left then; its pace at any
// moment, where it takes off, its pace entering, how far it turns, and where and when its first foot lands on top
// (PACE: s a recording's pace is its mean speed over, its steps smoothed out)
// (ALIGNED: the least s left an aimed move closes its offset from its line over, so a late one never jerks)
const GRID = 1 / 60, FOOT_ROOM = 0.1, ON_TOP = 0.25, PACE = 0.25, ALIGNED = 0.25, PASS = 0.1;
const bodies = new WeakMap(), marks = new WeakMap(), joints = new WeakMap();
// ---- a move's clearance: the floor its feet stand on once landed (the middle height of its toes planted on top, else
// its toes' lowest over its last STAND s), the top a move up rises onto (that floor), the nearest a face can stand with
// nothing passing under that top (the frontmost knee, ankle, toe, wrist or head more than UNDER m below it, LIMB, HAND or
// HEAD m thick), when a leg first crosses that face, and its hips' rise up to then as a share; a move fitted by its legs
// ends at least ROOM m past its face, on top
const LIMB = 0.06, HAND = 0.1, HEAD = 0.12, UNDER = 0.08, ROOM = 0.15, STAND = 0.25, LEGS = ['left_leg', 'right_leg', 'left_foot', 'right_foot'], TOES = ['left_foot', 'right_foot'];
const WRISTS = ['left_arm', 'right_arm'];
const WALL = 0.15, HUNG = 0.3;
// (a move up grips its top with a hand while its wrist lies within GRIP m over the top and moves slower than HELD m/s, from
// half its lead-in on, for LEAST s or more)
const GRIP = [-0.05, 0.25], HELD = 0.6, LEAST = 0.1;
// (a move rising UP m or more sets its feet on its top: each foot's first footfall there, its ankle down within ON_EDGE m
// of the top, is carried FOOT_ROOM past the face from LIFT s after it lifts off, over SWING s at most; a foot that would be
// carried farther than CARRY m is left as recorded, its face measured amiss)
export const UP = 0.45;
const ON_EDGE = 0.05, LIFT = 0.2, SWING = 0.3, CARRY = 0.3, PAIRS = [['RightAnkle', 'RightToe'], ['LeftAnkle', 'LeftToe']].map((names) => names.map((n) => CONTACT_POINTS.indexOf(n)));
const legsOf = (skeleton) => [...new Set(LEGS.flatMap((c) => chainOf(skeleton, c).slice(1)))];
const topOf = (m, floor) => (m.rise > DOWN ? floor : null);
// where the face stands in a move's frame: as far past its take-off as its box measured, but behind its first foot on
// top; a move down (dropping DOWN m or more) takes off at its edge
const DOWN = 0.1;
// (m: a joint this near the ground below has touched it: an ankle over its sole, a wrist over the palm)
const TOUCH = { foot: 0.15, hand: 0.1 };
// (or, by its legs, where they clear its top; a move down by `stance`, just past its last foot down on its top)
const faceOf = (mark, m, take, legs = false, stance = false) => (m.rise < -DOWN ? (stance && mark.left !== null ? mark.left : mark.takeoff) : legs && mark.clear !== null ? mark.clear : Math.min(mark.takeoff + takeoffOf(m, take), mark.foot - FOOT_ROOM));
// a move's hips' rise (or fall) from their lowest (highest) before `until` (s) to their height then, as a share of the way
// at each moment (the most yet, so it never falls back); eased in time where the hips hardly move
const RISE = 0.1;
function hipShare(hips, until) {
  const end = Math.max(1, Math.min(hips.length - 1, Math.round(until / GRID))), way = hips[end] >= hips[0] ? 1 : -1, h = (i) => way * hips[i];
  let low = 0;
  for (let i = 1; i <= end; i++) if (h(i) < h(low)) low = i;
  const span = h(end) - h(low), share = new Float64Array(hips.length).fill(1);
  for (let i = 0, most = 0; i < end; i++) {
    most = i < low ? 0 : Math.max(most, span > RISE ? (h(i) - h(low)) / span : smooth((i - low) / Math.max(1, end - low)));
    share[i] = Math.max(0, Math.min(1, most));
  }
  return (t) => share[Math.max(0, Math.min(hips.length - 1, Math.round(t / GRID)))];
}
// when a move's hips are highest between `from` and `to` (s): where a leap's flight down onto a lower top starts falling
function apexOf(hips, from, to) {
  let top = Math.round(from / GRID); for (let i = top; i <= Math.min(hips.length - 1, Math.round(to / GRID)); i++) if (hips[i] > hips[top]) top = i;
  return top * GRID;
}
// ---- a move over a top `height` m high from `from` to `to` m past its face (which stands at `face` in the move's frame),
// its root carried `extra` m further by landing than recorded: how far its hips rise at each GRID s so its legs (LIMB m
// thick) and hands (PALM) more than `slack` m under the top pass over it, the least lift at every moment spread smoothly
// over RAMP s either side (an obstacle vaulted from its face to its far side, or the top a drop leaves behind its edge)
const PALM = 0.04, RAMP = 0.2, BEHIND = 1;
export function obstacleLift(model, mark, m, { face, height, from = 0, to, extra, slack = -Infinity }) {
  const { legAt, handAt } = jointsOf(model, m), n = legAt.length, need = new Float64Array(n), lift = new Float64Array(n), span = Math.max(mark.land - m.lead, GRID);
  for (let i = 0; i < n; i++) {
    const t = i * GRID, shift = t < m.lead ? 0 : extra * (1 - bumpLeft((t - m.lead) / span)) - face, over = ([y, z]) => z + shift > from - LIMB && z + shift < to + LIMB && y < height - slack;
    need[i] = Math.max(0, ...legAt[i].filter(over).map(([y]) => height + LIMB - y), ...handAt[i].filter(over).map(([y]) => height + PALM - y));
  }
  const reach = Math.round(RAMP / GRID);
  for (let i = 0; i < n; i++) for (let j = Math.max(0, i - reach); j <= Math.min(n - 1, i + reach); j++) lift[i] = Math.max(lift[i], need[j] * smooth(1 - Math.abs(i - j) / reach));
  return Array.from(lift, (v) => +v.toFixed(4));
}
const sampled = (list, t) => list[Math.max(0, Math.min(list.length - 1, Math.round(t / GRID)))];
// how far before the face a move took off, as its marks show
export const takeoffGap = (model, m, take = 0.3) => { const mark = marksOf(model, m); return faceOf(mark, m, take) - mark.takeoff; };
// every move's marks made ahead of their first use, as engines stream data in before it is needed: each call makes
// marks until `until()` says its time is up, and answers whether any are left (a move's joints wait for their first use)
export const marksAhead = (model) => {
  const moves = model.moves ?? [], n = +moves.length;
  let i = 0;
  return (until) => {
    while (i < n && !until()) marksOf(model, moves[i++]);
    return i < n;
  };
};
// a move's marks from its tables (GRID s apart) and the values its samples gave, the tables read as functions of its
// clock
const tableOf = (v, n) => (t) => { const u = Math.max(0, Math.min(n - 1, t / GRID)), i = Math.min(n - 2, Math.floor(u)); return v[i] + (v[i + 1] - v[i]) * (u - i); };
function marked(m, tables, v) {
  const n = tables.travel.length, at = tableOf(tables.travel, n), mean = (t) => (at(t + PACE / 2) - at(t - PACE / 2)) / PACE, veer = tableOf(tables.heading, n);
  return { passes: v.passes, grip: v.grip, left: v.left, takeoff: v.takeoff, foot: v.foot, land: v.land, touch: v.touch, entry: v.entry, turn: v.turn, floor: v.floor, clear: v.clear, cross: v.cross, apex: v.apex,
    falls: v.falls, grips: v.grips, at, eased: tableOf(tables.eased, n), pace: (t) => mean(Math.max(PACE / 2, Math.min(m.duration - PACE / 2, t))), forward: tableOf(tables.speed, n),
    hips: tableOf(tables.hips, n), side: tableOf(tables.side, n), veer: (t) => veer(t) - v.turn * t / m.duration, rose: hipShare(tables.hips, v.cross), tables };
}

// ---- a model's marks made ahead, as a package carries them (marks.bin): Float64s, the moves' count, then each move's
// block's length and its block: n, its values (NaN for none), each foot's fall [1, t, z, from] or [0, 0, 0, 0], each
// wrist's grips (a count, then [from, to] each), and its six tables. Its joints are made on first use.
const or = (v) => v ?? NaN, orNull = (v) => (Number.isNaN(v) ? null : v);
const blockOf = (d) => {
  const t = d.tables;
  return [t.travel.length, d.passes, or(d.grip), or(d.left), d.takeoff, d.foot, d.land, d.touch, d.entry, d.turn, d.floor, or(d.clear), d.cross, or(d.apex),
    ...d.falls.flatMap((f) => (f ? [1, f.t, f.z, f.from] : [0, 0, 0, 0])), ...d.grips.flatMap((g) => [g.length, ...g.flat()]), ...t.travel, ...t.eased, ...t.speed, ...t.side, ...t.heading, ...t.hips];
};
function unblock(model, m, b) {
  const n = b[0]; let k = 14;
  const falls = PAIRS.map(() => { const f = b[k] ? { t: b[k + 1], z: b[k + 2], from: b[k + 3] } : null; k += 4; return f; });
  const grips = WRISTS.map(() => { const c = b[k++], runs = []; for (let r = 0; r < c; r++, k += 2) runs.push([b[k], b[k + 1]]); return runs; });
  const table = () => b.slice(k, (k += n));
  const tables = { travel: table(), eased: table(), speed: table(), side: table(), heading: table(), hips: table() };
  const values = { passes: b[1], grip: orNull(b[2]), left: orNull(b[3]), takeoff: b[4], foot: b[5], land: b[6], touch: b[7], entry: b[8], turn: b[9], floor: b[10], clear: orNull(b[11]), cross: b[12], apex: orNull(b[13]), falls, grips };
  return marked(m, tables, values);
}
// (every SENTINEL-th move's marks made again as a package's are taken: any differing, from a model or code they were not
// made by, and none is used)
const SENTINEL = 64, ROUNDING = 1e-6, baked = new WeakMap();
export function bakeMarks(model) {
  const blocks = (model.moves ?? []).map((m) => blockOf(marksOf(model, m)));
  return new Uint8Array(Float64Array.from([blocks.length, ...blocks.flatMap((b) => [b.length, ...b])]).buffer);
}
// a package's marks taken for its model where they are its own: null, else why they were not
export function useMarks(model, bytes) {
  const moves = model.moves ?? [], b = new Float64Array(bytes.slice().buffer), at = new Map();
  if (b[0] !== moves.length) return `made for ${b[0]} moves, the model has ${moves.length}`;
  for (let i = 0, k = 1; i < moves.length; i++, k += b[k] + 1) {
    if (k >= b.length) return 'cut short';
    at.set(moves[i], b.subarray(k + 1, k + 1 + b[k]));
  }
  // (engines round a sine or a power's last digits differently: only more than rounding is another model's)
  const same = (x, y) => x.length === y.length && x.every((v, i) => Object.is(v, y[i]) || Math.abs(v - y[i]) < ROUNDING);
  for (let i = 0; i < moves.length; i += SENTINEL) if (!same(blockOf(marksMade(model, moves[i])), at.get(moves[i]))) return `move ${i}'s differ from its marks made now: another model or code made them`;
  baked.set(model, at);
  return null;
}
// a move's legs' and wrists' [y, z] at each sample, as marksMade makes them: a baked move's on first use, from its
// baked travel
export function jointsOf(model, m) {
  if (joints.has(m)) return joints.get(m);
  const travel = marksOf(model, m).tables.travel, x = new Float64Array(model.channels), legs = legsOf(model.skeleton), wrists = wristsOf(model.skeleton), legAt = [], handAt = [];
  for (let i = 0; i < travel.length; i++) {
    m.sample(Math.min(i * GRID, m.duration), x);
    const at = bodyOf(model).fk(x, [0, 0, travel[i]]).at;
    legAt.push(legs.map((k) => [at[k][1], at[k][2]])); handAt.push(wrists.map((k) => [at[k][1], at[k][2]]));
  }
  joints.set(m, { legAt, handAt });
  return joints.get(m);
}
const wristsOf = (skeleton) => WRISTS.map((c) => chainOf(skeleton, c).at(-1)).filter((j) => j !== undefined);
const bodyOf = (model) => bodies.get(model) ?? bodies.set(model, Object.assign(new ModelBody(model.skeleton), { heading: 0, base: 0 })).get(model);
export function marksOf(model, m) {
  if (marks.has(m)) return marks.get(m);
  const block = baked.get(model)?.get(m), made = block ? unblock(model, m, block) : marksMade(model, m);
  marks.set(m, made);
  return made;
}
// a move's marks made from its samples
function marksMade(model, m) {
  const body = bodyOf(model);
  const C = model.channels, x = new Float64Array(C), n = Math.ceil(m.duration / GRID) + 1, travel = new Float64Array(n), eased = new Float64Array(n), speed = new Float64Array(n), side = new Float64Array(n), heading = new Float64Array(n);
  const ankles = CONTACT_POINTS.map((p) => model.skeleton.names.indexOf(p.replace('Toe', 'Ankle'))), legs = legsOf(model.skeleton), toes = TOES.map((c) => legs.indexOf(chainOf(model.skeleton, c).at(-1)));
  const toePoints = CONTACT_POINTS.flatMap((p, k) => (/Toe$/.test(p) ? [[k, model.skeleton.names.indexOf(p)]] : [])), planted = [];
  const hips = new Float64Array(n), legAt = [], wrists = wristsOf(model.skeleton), handAt = [], headAt = [], head = chainOf(model.skeleton, 'head').at(-1);
  let landed = null, turn = 0;
  const feet = PAIRS.map(() => ({ y: new Float64Array(n), z: new Float64Array(n), down: new Uint8Array(n) }));
  for (let i = 0; i < n; i++) {
    const t = i * GRID; m.sample(Math.min(t, m.duration), x); speed[i] = x[ROOT.forward]; side[i] = x[ROOT.side]; heading[i] = turn; turn += x[ROOT.turn] * GRID; hips[i] = x[ROOT.height];
    if (i) { travel[i] = travel[i - 1] + (speed[i - 1] + speed[i]) / 2 * GRID; eased[i] = eased[i - 1] + (speed[i - 1] + speed[i]) / 2 * GRID * (1 - smooth((t - GRID / 2) / m.lead)); }
    const at = body.fk(x, [0, 0, travel[i]]).at;
    legAt.push(legs.map((j) => [at[j][1], at[j][2]])); handAt.push(wrists.map((j) => [at[j][1], at[j][2]])); if (head !== undefined) headAt.push([at[head][1], at[head][2]]);
    PAIRS.forEach((pair, f) => { const a = at[ankles[pair[0]]]; feet[f].y[i] = a[1]; feet[f].z[i] = a[2]; feet[f].down[i] = +pair.some((k) => x[contactOf(C, k)] >= 0.5); });
    if (landed) for (const [k, j] of toePoints) if (x[contactOf(C, k)] >= 0.5 && at[j][1] >= m.rise - ON_TOP) planted.push(at[j][1]);
    if (landed || t < m.lead) continue;
    const p = CONTACT_POINTS.findIndex((_, k) => x[contactOf(C, k)] >= 0.5 && at[ankles[k]][1] >= m.rise - ON_TOP);
    if (p >= 0) landed = { t, foot: at[ankles[p]][2] };
  }
  const at = tableOf(travel, n), mean = (t) => (at(t + PACE / 2) - at(t - PACE / 2)) / PACE, pace = (t) => mean(Math.max(PACE / 2, Math.min(m.duration - PACE / 2, t)));
  const land = landed?.t ?? m.lead + m.flight, floor = planted.length ? planted.sort((a, b) => a - b)[planted.length >> 1] : Math.min(...legAt.slice(-Math.ceil(STAND / GRID)).flatMap((p) => toes.map((k) => p[k][0]))), top = topOf(m, floor);
  const under = (points, margin) => points.filter(([y]) => y < top - UNDER).map(([, z]) => z + margin);
  // (a move ending in a hang on a wall, or starting in one: its hands, on the lip there, stand for its face, and for its
  // top when it ends hanging; one whose legs swing more than WALL m past its hands over that HUNG s hangs under a bar, and
  // takes no wall)
  const ends = endsHanging(m), hung = ends ? handAt.at(-1) : startsHanging(m) ? handAt[0] : null, hanging = hung && (ends ? legAt.slice(-Math.ceil(HUNG / GRID)) : legAt.slice(0, Math.ceil(HUNG / GRID))).flat();
  const held = hung && Math.max(...hanging.map(([, z]) => z)) - Math.max(...hung.map(([, z]) => z)) <= WALL ? hung : null, grip = ends && held ? held.reduce((a, [y]) => a + y, 0) / held.length + PALM : null;
  const clear = held ? Math.max(...held.map(([, z]) => z), ...hanging.map(([, z]) => z + LIMB)) : top === null ? -Infinity : Math.max(...legAt.flatMap((p) => under(p, LIMB)), ...handAt.flatMap((p) => under(p, HAND)), ...under(headAt, HEAD));
  const crossed = legAt.findIndex((p) => p.some(([, z]) => z > clear)), cross = Number.isFinite(clear) && crossed > 0 ? Math.min(crossed * GRID, land) : land;
  // (each foot's first footfall on top, where its ankle lands, and when its carry onto the top begins)
  const falls = feet.map(({ y, z, down }) => {
    const i = m.rise > UP ? y.findIndex((v, k) => k * GRID >= m.lead && down[k] && v >= floor - ON_EDGE) : -1;
    return i < 0 ? null : { t: i * GRID, z: z[i], from: Math.max(i * GRID - SWING, (down.lastIndexOf(1, i - 1) + 1) * GRID + LIFT) };
  });
  // (a move down's last foot down on its top before it lands, nearer the top than the ground below: its ankle FOOT_ROOM on)
  const lefts = m.rise < -DOWN ? feet.map(({ y, z, down }) => { for (let i = Math.min(n - 1, Math.round(land / GRID)); i >= 0; i--) if (down[i] && y[i] > m.rise / 2) return z[i]; return -Infinity; }) : [];
  const left = lefts.some(Number.isFinite) ? Math.max(...lefts) + FOOT_ROOM : null;
  // (a move down's first touch of the ground below after take-off, by a foot or a hand: where its fall ends, a roll's too)
  const near = (k) => [...legAt[k].map((p) => p[0] - TOUCH.foot), ...handAt[k].map((p) => p[0] - TOUCH.hand)].some((y) => y < m.rise);
  const touched = m.rise < -DOWN ? legAt.findIndex((_, k) => k * GRID > m.lead && near(k)) : -1, touch = touched > 0 ? Math.min(touched * GRID, land) : land;
  // (how often its feet pass each other, more than PASS m apart, front to back while both are off the ground: legs running
  // through the air)
  let passes = 0, ahead = 0;
  for (let i = Math.round(m.lead / GRID); i <= Math.min(n - 1, Math.round(land / GRID)); i++) {
    if (feet[0].down[i] || feet[1].down[i]) continue;
    const dz = feet[0].z[i] - feet[1].z[i], now = dz > PASS ? 1 : dz < -PASS ? -1 : 0;
    if (now && ahead && now !== ahead) passes++;
    if (now) ahead = now;
  }
  const values = { passes, grip, left, takeoff: at(m.lead), foot: landed?.foot ?? Infinity, land, touch, entry: pace(0), turn, floor: m.rise > DOWN ? floor : m.rise, clear: Number.isFinite(clear) ? clear : null, cross, apex: m.rise > -DOWN ? apexOf(hips, m.lead, land) : null, falls, grips: m.rise > UP ? gripsOf(handAt, floor, m.lead / 2) : WRISTS.map(() => []) };
  joints.set(m, { legAt, handAt });
  return marked(m, { travel, eased, speed, side, heading, hips }, values);
}
// each wrist's grips on a move's top, [from, to] s, as its marks show them (handAt: [y, z] a wrist, every GRID s; a
// hold, once taken, kept while it moves under twice HELD, so one noisy frame never splits it)
function gripsOf(handAt, top, after) {
  return WRISTS.map((_, w) => {
    const runs = []; let from = null;
    for (let i = 1; i < handAt.length; i++) {
      const [y, z] = handAt[i][w], [y0, z0] = handAt[i - 1][w], on = i * GRID >= after && y - top > GRIP[0] && y - top < GRIP[1] && Math.hypot(y - y0, z - z0) / GRID < HELD * (from === null ? 1 : 2);
      if (on && from === null) from = i * GRID;
      if ((!on || i === handAt.length - 1) && from !== null) { if (i * GRID - from >= LEAST) runs.push([from, i * GRID]); from = null; }
    }
    return runs;
  });
}

// Motion warping (as games fit a vault to its obstacle): committed `commit` s of running ahead, the body runs up at its
// pace (braking to the fastest the move takes) and starts the move where its lead-in, as played, takes off as far from
// the face as the recording's foot shows it was. The lead-in meets the body's pace in time as far as `pace` allows (its
// clock faster or slower, so the feet keep their place) and in space for the rest (its stride stretched up to `stretch`,
// easing back to its own by take-off); its flight plays up to `air` times as fast when it was entered faster than
// recorded, its own clock again once landed; with `stride`, the run-up's cadence is steered so the gait
// reaches the phase nearest the move's first pose as it gets there (the take-off foot). The distance the root still has to
// its next mark (take-off, then the first foot on top, at least `over` past the face) is met by a bump of speed over
// what is left of that stretch, solved again each frame, so the root never jumps and anything that held it back is made
// up (or as far past it as what was found asks: a vault clears its obstacle's top, a leap its gap); the lift onto the
// ledge is done by the time that foot lands. Any move but a turn keeps the heading it starts with:
// the turn its recording makes in all is taken out, spread over it (orientation warping). Landing on top, a move up's feet
// may be carried onto it, as foot IK sets a footfall on its target (`feet`, m each), and the body stands on it from its
// first footfall (`onTop`).
// (EASE: s a clock's rate eases over; WAIT: m from its start, or from its face past the body's radius, within which a
// move starts: a body pressed against its face gets no nearer)
// (PUSH: s a flight's speed eases up over to what it needs, as a take-off pushes, for PUSHING s after it; SLOWEST: the slowest a ballistic
// flight's clock runs against its recording's; ROLL: m/s² a landing slows at most, the stick pushed past PUSHED m/s)
const PUSH = 0.05, PUSHING = 0.1, SLOWEST = 0.8, ROLL = 6, PUSHED = 0.5;
const KEPT = 0.5, RUN = 2, EASE = 0.15, WAIT = 0.05, GAIT = ['start', 'stop', 'turn'], CLEAR = 0.02, GRAVITY = 9.81;
// how far a grip from `from` to `to` s is in at t: eased in over the REACH s before it, out over the REACH s after
const REACH = 0.3, gripped = (t, from, to) => (t < from ? smooth(1 - (from - t) / REACH) : t > to ? smooth(1 - (t - to) / REACH) : 1);
defineMethod('warp', {
  name: 'warped', describe: "Motion warping: started where its lead-in takes off at the face as recorded, its pace met in time then in space, its root bent onto take-off and the first foot on top",
  settings: z.object({
    take: z.number().default(0.3).meta({ description: 'How far from the face a move whose recording measured none takes off, m' }),
    pace: z.tuple([z.number().positive(), z.number().positive()]).default([0.6, 1.6]).meta({ description: "The slowest and fastest a lead-in's clock runs against its recording's, to meet the body's pace" }),
    stretch: z.number().min(1).default(1).meta({ description: "The most a lead-in's stride is stretched or shrunk for the rest" }),
    air: z.number().min(1).default(1.3).meta({ description: "The fastest a flight's clock runs against its recording's" }),
    commit: z.number().min(0).default(0.5).meta({ description: 'Seconds of running before its start the body commits to a move' }),
    over: z.number().default(0).meta({ description: 'How far past the face the root is at least when the first foot lands on top, m (below 0: as far as its recording had it, as a mantle lands short of its face)' }),
    stride: z.number().min(0).max(0.5).default(0).meta({ description: "The most the run-up's cadence changes so the move starts on its own foot" }),
    keep: z.boolean().default(false).meta({ description: "The lead-in's clock follows its recording's pace, so the body keeps its own up to take-off rather than slowing as the recording does" }),
    risen: z.number().min(0.1).max(1).default(1).meta({ description: 'The share of the way from take-off to the first foot on top by which a ledge higher or lower than recorded is risen to, so the feet clear its face (the rig rises by 0.55 of the flight)' }),
    face: z.enum(['marks', 'legs']).default('marks').meta({ description: "Where a move's face stands in its own frame", descriptions: { marks: 'Its box as measured from take-off, behind its first foot on top', legs: 'Where its body clears its top: just past the frontmost knee, ankle, toe, wrist or head below it' } }),
    late: z.enum(['push', 'join']).default('push').meta({ description: 'A move started where the body has already passed its start', descriptions: { push: 'Its root pushed back onto its marks', join: 'Joined part-way through its lead-in, where as much of it is left as the body has room for' } }),
    obstacle: z.enum(['recorded', 'cleared']).default('recorded').meta({ description: 'How a move over an obstacle passes its top', descriptions: { recorded: 'At the height its recording passed its own', cleared: 'Its hips raised as little and as smoothly as lets its legs and hands clear the top (an obstacle vaulted, the top behind the edge a drop leaves), planned as it starts' } }),
    drift: z.enum(['recorded', 'straight']).default('recorded').meta({ description: "How a move that aims at nothing (a jump in stride, not the gait's own start, stop or turn) strays sideways from the line it starts on", descriptions: { recorded: 'As its recording strays, its turn taken out', straight: "Not at all: its sideways travel, and what its forward travel gains sideways while it faces off its line, taken out as it plays, so it keeps the line it was asked along and clear of what lies beside it" } }),
    lean: z.number().min(0).max(45).default(0).meta({ description: "The most a move up leans its upper body back about the hips, degrees, so the head stays off its face until it rises over the top (0: none)" }),
    clearance: z.number().min(0).max(0.3).default(0).meta({ description: "Clearance-aware warping: until a move up lands, its root runs no faster than its plan once the body's parts under the top come within this many seconds of its face, so a run-up carried in too fast (the gait still fading out) never passes into it (0: off)" }),
    runup: z.enum(['kept', 'switched']).default('kept').meta({ description: "The move a body still runs up to", descriptions: { kept: 'The one picked as it committed', switched: "Switched for another of its rule's moves that can start where the body already is and fits the pace it runs now better, so a pick made early and slower gives way" } }),
    push: z.number().min(0).default(0).meta({ description: "The most speed a stretch's bump adds on average to meet its next mark, m/s, so a mark out of reach is met later rather than in a leap (0: no limit)" }),
    shortest: z.number().min(0).max(0.5).default(0).meta({ description: "The shortest stretch that pushes, s: a shorter one (a take-off a moment before the first foot lands) pushes nothing, what it misses met over the next, so no push is crammed into a few frames (0: every stretch pushes)" }),
    leap: z.enum(['recorded', 'lip']).default('recorded').meta({ description: 'Where a leap across a gap takes off', descriptions: { recorded: "As far before its lip as its recording's box was measured", lip: 'As far before its lip as the gap asks (its take-off room), so a long jump whose recording measured a box far off still takes off at the lip and its flight carries it across' } }),
    momentum: z.number().min(0).default(0).meta({ description: "How much a traversal's pick, entered running, weighs the speed it would lose in its first half second, as motion matching weighs a velocity mismatch: the body's speed less the lowest its lead-in then plays at the clock that meets it, m/s, times this, added to its rule's cost (0: the rule's cost alone)" }),
    edge: z.enum(['takeoff', 'stance']).optional().meta({ description: 'Where a move down stands its edge in its own frame (unset: takeoff)', descriptions: { takeoff: 'Where its root takes off', stance: 'Just past its last foot down on its top, so it never steps on past the edge before it drops' } }),
    strain: z.number().min(0).default(0).meta({ description: "How much a leap's pick weighs the push its root would need to land as far past the gap as it asks, or a move up's to take off where the body stands when met nearer its face than it takes off: the mean speed that push adds over its flight, m/s, times this, added to its rule's cost (0: the rule's cost alone)" }),
    rise: z.enum(['share', 'hips']).default('share').meta({ description: 'How a ledge higher or lower than recorded is risen to', descriptions: { share: "Eased in over the `risen` share from take-off to the first foot on top", hips: "Along the move's own hips' rise, done by the time a leg first crosses the face" } }),
    landing: z.enum(['recorded', 'top']).default('recorded').meta({ description: 'Where a move up sets down the feet that land on its top', descriptions: { recorded: "Where its recording sets them, at its face's lip if it stood there: the body's floor rises to the top once its root is over it", top: "Each foot's first footfall on the top carried 10 cm past the face over the last of its swing (at most 30 cm, nor past the top's middle), as foot IK sets a footfall on its target, and the body stands on the top from its first footfall" } }),
    hands: z.enum(['recorded', 'top']).default('recorded').meta({ description: 'Where a move up sets the hands that grip its top', descriptions: { recorded: 'Where its recording has them', top: "On the top at its lip, as contact IK sets a hand on the surface its motion grips: each grip eased in as the hand reaches for it and out as it lets go, for the grip layer to set" } }),
    falls: z.enum(['recorded', 'gravity']).default('recorded').meta({ description: "How long a drop, or a leap onto a lower top, deeper than its recording's falls", descriptions: { recorded: "As long as its recording's: the extra depth is met over the same time", gravity: "As long as gravity takes over the whole depth: its flight's clock runs slower, its take-off and landing as recorded, so the body never falls faster than g" } }),
    carry: z.enum(['recorded', 'ballistic']).default('recorded').meta({ description: 'How fast the root crosses the ground in the air', descriptions: { recorded: 'As its recording plays, bumped to meet its marks', ballistic: "Taken off running, at one speed from take-off to landing, as a body with mass flies: the speed it took off at, eased up to the stick's or to what reaches its landing mark; its run-up eases up to the stick's pace and, the stick held, its landing rolls on" } }),
    airtime: z.enum(['recorded', 'gravity']).default('recorded').meta({ description: "How long a leap's flight across a gap lasts", descriptions: { recorded: "As its recording's, up to `air` times as fast", gravity: "As long as gravity takes to carry its hips up to their highest and down to its first foot on top (the lift onto the far side with them): a floaty recording's clock runs faster through the air, so the leap lands as its recorded contact comes and never hovers" } }),
  }),
  make: ({ take, pace, stretch, air, commit, over, stride, keep, risen, face: faceBy, rise, late, obstacle, runup, drift, clearance, lean, push, shortest, momentum, strain, edge, leap, airtime, falls, landing, hands, carry }) => {
    const legs = faceBy === 'legs', faceAt = (mark, m, found) => (leap === 'lip' && found?.takeoff != null ? mark.takeoff + found.takeoff : faceOf(mark, m, take, legs, edge === 'stance'));
    // (a move from a hang is lifted whole: it starts with its hands on the lip)
    const lifted = (mark, m, t) => (startsHanging(m) ? 1 : rise === 'hips' ? mark.rose(t) : smooth((t - m.lead) / Math.max(risen * (mark.land - m.lead), GRID)));
    // (a drop deeper than recorded: its extra depth met in full by the first touch of the ground, so the body lands on it)
    const fallen = (mark, m, t) => Math.min(1, lifted(mark, m, t) / Math.max(lifted(mark, m, mark.touch), GRID));
    const liftOf = (mark, m, ledge) => ledge.height - (mark.grip ?? (legs ? mark.floor : m.rise));
    // (s a leap down falls from its highest to its landing below)
    const fallFrom = (mark, m, ledge) => Math.sqrt(2 * Math.max(0, mark.hips(mark.apex) - mark.hips(mark.touch) - liftOf(mark, m, ledge)) / GRAVITY);
    // (a leap down's hips from its highest: as gravity takes them `fell` s on, no lower than its landing's)
    const fellTo = (mark, m, move, fell) => Math.max(liftOf(mark, m, move.ledge), Math.min(0, mark.hips(mark.apex) - GRAVITY * fell ** 2 / 2 - mark.hips(move.t)));
    // (a leap down's clock from its highest: on to its landing as its fall ends)
    const fallRate = (mark, m, move, t, fast) => { const left = fallFrom(mark, m, move.ledge) - (move.fell ?? 0); return left > 0 ? clamp((mark.touch - t) / left, 0, fast) : fast; };
    // (a drop, or a leap onto a lower top, deeper than recorded: its extra depth met as it falls, gravity-true)
    const sinks = (m, ledge) => falls === 'gravity' && !!ledge && ledge.height < Math.min(-DOWN, m.rise - DOWN);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    // how far each foot is carried for its first footfall on top to land FOOT_ROOM past the face (`face` in the move's
    // frame), nor past the middle of a top `deep` m deep
    const carried = (mark, face, deep) => mark.falls.map((f) => { const need = f ? Math.max(0, Math.min(FOOT_ROOM, deep / 2) + face - f.z) : 0; return need > CARRY ? 0 : need; });
    // how many times as fast as recorded a leap's flight plays for its hips (lifted onto the far side) to rise and fall as
    // gravity has them, or a drop deeper than recorded (slower, under 1), 1 when they already do or it is neither
    const ballistic = (mark, m, ledge) => {
      const deeper = sinks(m, ledge), leap = airtime === 'gravity' && ledge?.takeoff != null && !deeper;
      const land = deeper ? mark.touch : mark.land, fall = (h) => Math.sqrt(2 * Math.max(0, h) / GRAVITY);
      if (!(leap || deeper) || land <= m.lead) return 1;
      const lift = liftOf(mark, m, ledge);
      // (a leap down rises as recorded, then falls from its highest to the top below)
      if (deeper && mark.apex !== null) return Math.min(1, (land - mark.apex) / Math.max(fallFrom(mark, m, ledge), GRID));
      const y = (t) => mark.hips(t) + lift * (deeper ? fallen : lifted)(mark, m, t), n = Math.ceil((land - m.lead) / GRID);
      const top = Math.max(...Array.from({ length: n + 1 }, (_, i) => y(m.lead + (land - m.lead) * i / n)));
      const rate = (land - m.lead) / Math.max(fall(top - y(m.lead)) + fall(top - y(land)), GRID);
      return leap ? Math.max(1, rate) : Math.min(1, rate);
    };
    // the lead-in's clock rate and stride stretch to enter at `speed`; how far it then carries the body from t to take-off
    const paceAt = (mark, speed) => { if (mark.entry <= 0.3) return [1, 1]; const rate = clamp(speed / mark.entry, ...pace); return [rate, clamp(speed / (rate * mark.entry), 1 / stretch, stretch)]; };
    const leadLeft = (mark, m, k, t) => mark.at(m.lead) - mark.at(t) + (k - 1) * (mark.eased(m.lead) - mark.eased(t));
    // the moment of its lead-in from which it runs `short` m less to take-off than from its start
    const joinAt = (mark, m, k, short) => { const all = leadLeft(mark, m, k, 0); let [lo, hi] = [0, m.lead]; for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2; if (all - leadLeft(mark, m, k, mid) < short) lo = mid; else hi = mid; } return lo; };
    const startAt = (mark, m, speed, found) => faceAt(mark, m, found) + leadLeft(mark, m, paceAt(mark, speed)[1], 0) - mark.takeoff;
    // the mean speed a move up's flight would be pushed back by to take off where the body stands, met nearer its face than it takes off
    const nearer = (mark, m, found) => { const short = faceAt(mark, m, found) - mark.takeoff - (found.exact?.() ?? found.distance); return short > 0 ? strain * short / Math.max(mark.land - m.lead, GRID) : 0; };
    // the mean speed a leap's flight bump would add for the first foot down to land as far past the gap as `found` asks
    const strained = (fit, m, speed, found) => {
      if (found?.takeoff == null) return found && m.rise > DOWN ? nearer(marksOf(fit.model, m), m, found) : 0;
      // (a leap down runs on at its pace for as long as it falls past its recording's landing)
      const mark = marksOf(fit.model, m), fell = sinks(m, found) && mark.apex !== null ? speed * Math.max(0, fallFrom(mark, m, found) - (mark.touch - mark.apex)) : 0;
      const short = Math.max(over, found?.over ?? -Infinity) - (mark.at(mark.land) + fell - faceAt(mark, m, found));
      return short > 0 ? strain * short * clamp(paceAt(mark, speed)[0], 1, air) / Math.max(mark.land - m.lead, GRID) : 0;
    };
    // the speed a traversal entered running (RUN m/s or more) would lose over its first KEPT s, its lead-in's clock and stride met to it
    const lost = (fit, m, speed) => {
      if (speed < RUN) return 0;
      const mark = marksOf(fit.model, m), [rate, k] = paceAt(mark, speed);
      let lowest = Infinity; for (let t = 0; t <= KEPT; t += GRID * 3) lowest = Math.min(lowest, mark.pace(t) * rate * k);
      return momentum * Math.max(0, speed - lowest);
    };
    return {
      runup, lost: momentum ? lost : null, startsAt: (fit, m, speed, found) => startAt(marksOf(fit.model, m), m, speed, found), strain: strain ? strained : null,
      takeoff: (fit, m, speed, found) => startAt(marksOf(fit.model, m), m, speed, found) + speed * commit,
      // where a move leaves the ground and lands, m before and past its face (`ledge` as start takes it), for drawing
      marks(fit, m, ledge) { const mark = marksOf(fit.model, m), face = faceAt(mark, m, ledge); return { takeoff: face - mark.takeoff, landing: mark.at(mark.land) - face }; },
      start(fit, m, { ledge, speed }) {
        const mark = marksOf(fit.model, m), face = faceAt(mark, m, ledge), past = mark.at(mark.land) - face;
        // (a move ending in a hang lands nowhere: it ends where its hands take the lip)
        const extra = endsHanging(m) ? 0 : Math.max(past, over, ledge?.over ?? -Infinity) - past, top = obstacle === 'cleared' && (ledge?.obstacle ? { height: ledge.obstacle, to: ledge.depth } : m.rise < -DOWN && ledge ? { height: 0, from: -BEHIND, to: 0, slack: UNDER } : null);
        const cleared = top && obstacleLift(fit.model, mark, m, { face, extra, ...top }), onto = landing === 'top' && ledge && mark.falls.some(Boolean) ? carried(mark, face, fit.depth(fit.faceAt(ledge.exact))) : null;
        return { cleared, onto, face: ledge && fit.faceAt(ledge.exact), over: ledge?.over ?? null, approach: ledge && !startsHanging(m) ? Math.min(speed, pace[1] * stretch * Math.max(mark.entry, 0.3)) : null, phase: ledge && stride && !startsHanging(m) ? fit.phaseOf(m) : null, rate: 1, stretch: 1, push: 0, airborne: ballistic(mark, m, ledge), sinks: sinks(m, ledge) };
      },
      step(fit, m, move, dt) {
        const mark = marksOf(fit.model, m);
        if (move.approach !== null) {
          const still = fit.ahead(move.face) - startAt(mark, m, fit.speed(), move.ledge);
          if (still > WAIT && fit.ahead(move.face) > RADIUS + WAIT) return { waiting: true, phase: move.phase, within: still / Math.max(fit.speed(), 0.5), stride };
          [move.rate, move.stretch] = paceAt(mark, fit.speed()); move.approach = null; move.speed = fit.speed();
          if (late === 'join' && still < 0) move.t = joinAt(mark, m, move.stretch, -still);
        }
        // (the lead-in's clock: at the rate it started with, or following its recording's pace to keep the body's)
        // (ballistic, a run-up slower than the run the stick asks: its lead-in's clock eases up to that pace, as a runner
        // speeds into a take-off)
        if (carry === 'ballistic' && m.rise <= UP && move.t < m.lead && mark.entry > 0.3 && fit.asked() >= RUN) { const asked = clamp(fit.asked() / mark.entry, ...pace); if (move.rate < asked) move.rate += (asked - move.rate) * (1 - Math.exp(-dt / EASE)); }
        const t = move.t, clockAt = (u) => (keep && move.speed ? clamp(move.speed / (move.stretch * Math.max(mark.pace(u), 0.3)), ...pace) : move.rate);
        // (a leap down slows its clock from its highest and keeps its pace over the ground, so it falls as g has it)
        const lead = clockAt(t), fast = Math.max(clamp(clockAt(m.lead), 1, air), move.airborne ?? 1), down = move.sinks && mark.apex !== null, k = t < m.lead ? move.stretch + (1 - move.stretch) * smooth(t / m.lead) : 1;
        const flight = down ? fast + (fallRate(mark, m, move, t, fast) - fast) * smooth((t - mark.apex) / EASE) : move.airborne < 1 ? move.airborne : fast, landed = smooth((t - (move.airborne < 1 ? mark.touch : mark.land)) / EASE);
        const rate = t < m.lead ? lead + (flight - lead) * smooth((t - m.lead + EASE) / EASE) : flight + (1 - flight) * landed;
        if (down && t > mark.apex) move.fell = (move.fell ?? 0) + dt;
        // (a move from a hang stands on its top once it lands there, however it lands: nothing else bears the body)
        const out = { grip: hands === 'top' && move.ledge ? mark.grips.map((runs) => Math.max(0, ...runs.map(([from, to]) => gripped(t, from, to)))) : null, feet: move.onto?.map((need, f) => (need ? need * smooth((t - mark.falls[f].from) / Math.max(mark.falls[f].t - mark.falls[f].from, GRID)) : 0)), onTop: (!!move.onto || startsHanging(m)) && t >= mark.land, advance: rate * dt, scale: (down && t >= m.lead ? fast + (1 - fast) * landed : rate) * k, turn: m.kind === 'turn' ? 0 : -mark.turn / m.duration, forward: 0, lift: (move.ledge ? (down ? (t > mark.apex ? fellTo(mark, m, move, move.fell) : 0) : liftOf(mark, m, move.ledge) * (move.sinks ? fallen : lifted)(mark, m, t)) : 0) + (move.cleared ? sampled(move.cleared, t) : 0) };
        const [from, to] = t < m.lead ? [0, m.lead] : t < mark.land ? [m.lead, mark.land] : legs && t < m.duration ? [mark.land, m.duration] : [];
        // (a move aimed at what it found (a ledge, a gap's far side) closes onto the line to it by its landing, from where the
        // body is each frame, as motion warping aligns to a target; straight: one aimed at nothing cancels the recording's
        // drift across the line it started on; a move at a spot, a touch or a sit, keeps its recorded drift)
        const straighten = () => {
          if (move.spot || GAIT.includes(m.kind)) return out;
          if (move.face && move.ledge) out.side = -fit.across(move.face) / Math.max((mark.land - t) / Math.max(rate, 1e-3), ALIGNED);
          else if (drift === 'straight' && !move.ledge) out.side = -(mark.side(t) * rate + (mark.forward(t) * out.scale + out.forward) * Math.tan(mark.veer(t) - (move.veer ??= mark.veer(t))));
          return out;
        };
        // (clearance: no faster toward the face than closes in `clearance` s the room its parts under the top keep, its plan excepted)
        // (lean: how far back the spine pitches about the hips, as the pose stands now, so the head's far side keeps HEAD_ROOM off the face)
        if (lean && move.face && move.ledge && m.rise > DOWN) out.lean = (joints) => leanFrom(fit.model.skeleton, joints, move.face, move.base + move.ledge.height, lean);
        // (and landed with the stick held, but for a leap onto what lies across a gap, it rolls on from that speed, slowing
        // no faster than ROLL, so the gait takes over from it)
        const rolling = carry === 'ballistic' && move.flew >= RUN && move.ledge?.takeoff == null && t >= mark.land && fit.asked() > PUSHED ? move.flew - ROLL * (move.rolled = (move.rolled ?? 0) + dt) : 0;
        const roomed = () => { if (rolling > 0) out.forward = Math.max(out.forward, rolling - mark.forward(t) * out.scale); if (clearance && move.face && move.ledge && m.rise > DOWN && t < mark.land) out.most = Math.max(mark.forward(t) * out.scale + out.forward, Math.max(0, fit.room(move.face, move.base + move.ledge.height) - CLEAR) / clearance); return straighten(); };
        // (ballistic, a move rising less than a step taken off running: in the air at the speed it took off at, pushed up
        // only as it leaves the ground to what its landing mark needs at its slowest clock, its mark met by its flight's
        // clock, which runs as slow or fast as that speed takes to get there; nothing in the air speeds it up)
        const flying = carry === 'ballistic' && m.rise <= UP && t >= m.lead && t < mark.land && (move.flew ??= fit.speed()) >= RUN;
        const fly = (needs = 0, clock = out.advance / dt) => {
          if (t < m.lead + PUSHING && move.flew < needs) move.flew += (needs - move.flew) * (1 - Math.exp(-dt / PUSH));
          out.advance = clock * dt; out.forward = move.flew - mark.forward(t) * out.scale; return roomed();
        };
        // (a leap down flies as it took off: no push across its flight)
        if (!move.face || to === undefined || (down && to === mark.land)) return flying ? fly() : roomed();
        if ((to - from) / rate < shortest) return roomed();
        // (the distance left to the stretch's mark against what the move still runs as played, met by the bump left of it)
        const s = (t - from) / (to - from), left = (to - from) * bumpLeft(s) / rate, past = mark.at(to) - faceAt(mark, m, move.ledge);
        const still = fit.ahead(move.face) + (to === m.lead || endsHanging(m) ? past : Math.max(past, to === mark.land ? over : ROOM, move.over ?? -Infinity)), runs = to === m.lead ? leadLeft(mark, m, move.stretch, t) : mark.at(to) - mark.at(t);
        if (flying) return still > CLEAR ? fly(still * SLOWEST / (to - t), clamp((to - t) * move.flew / still, SLOWEST, air)) : fly();
        // (landed, the body runs on by its own momentum: past its landing the push only carries it further, never back)
        const wanted = (still - runs) / left, least = from >= mark.land ? 0 : -Infinity;
        if (left > 0.15 * (to - from) / rate) move.push = Math.max(least, push ? clamp(wanted, -push, push) : wanted);
        out.forward = move.push * bump(s);
        return roomed();
      },
    };
  },
});

// the lean back about the hips, at most `most` degrees, that keeps the head (its joint and its top, HEAD_ROOM thick) off a
// face ([x, z, along x, along z]) while under its top
const HEAD_ROOM = 0.12, HEAD_TOP = 0.14, DEG = Math.PI / 180;
function leanFrom(skeleton, joints, [fx, fz, ux, uz], top, most) {
  const head = chainOf(skeleton, 'head').at(-1), neck = skeleton.parents[head], hips = joints[0], before = (p) => (fx - p[0]) * ux + (fz - p[2]) * uz;
  const up = joints[head].map((v, k) => v - joints[neck][k]), l = Math.hypot(...up) || 1, tip = joints[head].map((v, k) => v + up[k] / l * HEAD_TOP);
  let angle = 0;
  for (const p of [joints[head], tip]) {
    if (p[1] - HEAD_ROOM > top) continue;
    const d = before(hips) - before(p), h = p[1] - hips[1], room = before(hips) - HEAD_ROOM, r = Math.hypot(d, h);
    if (d > room && r > 1e-6) angle = Math.max(angle, Math.acos(Math.max(-1, Math.min(1, room / r))) - Math.atan2(h, d));
  }
  return Math.min(Math.max(0, angle), most * DEG);
}

// Today's first cut: started as far ahead as the body runs in `lead` s, its lead-in played at the transition's pace and
// whatever of the ledge it falls short of added over its flight
defineMethod('warp', {
  name: 'reach', describe: "Started `lead` s of running ahead of the face; what it falls short of the ledge added over its flight",
  settings: z.object({ take: z.number().default(0.3).meta({ description: 'The least distance from the face a move starts at, m' }), lead: z.number().default(0.5).meta({ description: 'Seconds of running ahead of the face it starts at' }), over: Over }),
  make: ({ take, lead, over }) => ({
    takeoff: (fit, m, speed) => take + speed * lead,
    start: (fit, m, { ledge, speed }) => ({ further: ledge ? Math.max(0, ledge.distance + over - fit.travelOf(m, speed)) / m.flight : 0 }),
    step: (fit, m, move, dt) => ({ advance: dt, scale: fit.played(move.t, m, move.entered), turn: 0, forward: move.t >= m.lead && move.t < m.lead + m.flight ? move.further : 0, lift: lift(move, m, move.t) }),
  }),
});

// timed: started where its lead-in, as the transition plays it, takes off as far from the face as its recording did;
// the frame's overshoot made up over the lead-in
defineMethod('warp', {
  name: 'timed', describe: 'Started where its lead-in takes off as far from the face as its recording did',
  settings: z.object({ take: z.number().default(0.3).meta({ description: 'How far from the face a move whose recording measured none takes off, m' }), over: Over }),
  make: ({ take, over }) => ({
    takeoff: (fit, m, speed) => fit.leadOf(m, speed) + takeoffOf(m, take),
    start(fit, m, { ledge, speed }) {
      if (!ledge) return { further: 0, closing: 0 };
      const closing = (ledge.distance - takeoffOf(m, take) - fit.leadOf(m, speed)) / m.lead;
      return { closing, further: Math.max(0, ledge.distance + over - fit.travelOf(m, speed) - closing * m.lead) / m.flight };
    },
    step(fit, m, move, dt) {
      const t = move.t, forward = t < m.lead ? move.closing * bump(t / m.lead) : t < m.lead + m.flight ? move.further : 0;
      return { advance: dt, scale: fit.played(t, m, move.entered), turn: 0, forward, lift: lift(move, m, t) };
    },
  }),
});
