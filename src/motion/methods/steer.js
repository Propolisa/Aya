// Steer: how the stick's ask is fitted to the world before travel takes it, as character controllers fit a predicted
// trajectory. Each method's `ask(here)` answers the velocity and facing travel heads for, the way what is ahead is looked
// for along (situations, faces), whether that way is turned away from the heading (`away`: no move is taken there yet)
// and whether the top under it is narrow or the body turns on the spot (`narrow`: the gait's own starts, stops and turns
// held off, the stick turned to on the spot on the heading's `spin` spring, the hips kept `along` the top's line, paced
// along it at `pace`) and whether an edge the
// stick does not point off is guarded (`guarded`: no drop or leap is taken off it).
// `here`: at ([x, z]), heading, speed (m/s now), velocity (the stick's, [x, z] m/s), facing (asked, or null), floor (the
// ground the body stands on), ground(x, z), world, brake (m/s²), moving (a move plays), held (a hold the stick drives, a
// climb), settled (a stepped pivot's feet stand where it sets them), faceAlong(way, far) (the first
// face ahead along a way: { distance, height }), takes(face) (whether a rule takes that face) and style.
import { z } from 'zod';
import { defineMethod } from '../stages.js';
import { RADIUS, AUTO_STEP, STEP } from '../synth.js';
import { avoided } from '../crowd.js';
import { latticed } from '../contracts.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), flat = (v) => Math.hypot(v[0], v[1]), unit = (a) => [Math.sin(a), Math.cos(a)];
// the way looked along: along a held line (a beam's) when the stick is within ALIGN of it either way, as games keep a balance
// walk to its beam, so what is ahead (a gap to the next top) is seen where the line goes; else the stick's way
const ALIGN = 20 * Math.PI / 180;
const alongLine = (line, way) => {
  if (!line) return way;
  const a = Math.atan2(line[0], line[1]);
  return Math.abs(wrap(way - a)) < ALIGN ? a : Math.abs(wrap(way - a - Math.PI)) < ALIGN ? a + Math.PI : way;
};
const asked = (h) => ({ velocity: h.velocity, facing: h.facing, look: h.heading, away: false, narrow: false, guarded: false });

defineMethod('steer', {
  name: 'direct', describe: 'As the stick asks: what is ahead looked for along the heading, a face no rule takes braked before',
  make: () => ({ ask: asked }),
});

// (PUSHED: m/s the stick counts from; AIM: the most rad off the heading the stick's way may be for a move to be taken
// along it; ROOM: m kept
// before a wall; LAG: s the gait lags the asked speed by; WIDE: m to either side a wall reaches, past a post; KEEP: m
// the hips slide along a face at, measured SHIN m over the floor along their way and SIDE rad either side of it, easing
// there over EASE s; PROBE: m between edge samples, STRIDE of them felt at once; FAN: ways either side of the trajectory an edge is looked for along;
// STILL: m/s under which a slowed slide no longer faces its way; CALLOFF: rad off a move's way the stick calls it off at;
// FACED: rad off the stick a pivot ends within; REVERSED: rad off the heading the
// stick turns a pivot at; SPIN: the heading's spring a pivot turns on, rad/s, and its fastest turn; GAIN: 1/s the guard closes the room to its line at, drawing the body back in past it)
// (HALT: m/s² a stop at a face straight ahead brakes at, under a jolt)
const HALT = 9;
const PUSHED = 0.5, AIM = 1.4, ROOM = 0.2, LAG = 0.3, WIDE = 0.35, KEEP = 0.4, SHIN = 0.5, SIDE = Math.PI / 3, EASE = 0.15, PROBE = 0.05, STRIDE = 4, FAN = 4, STILL = 0.3, CALLOFF = 100 * Math.PI / 180, FACED = 0.25, REVERSED = 2.1, GAIN = 2, SPIN = { rate: 9, most: 7 }, QUICK = { rate: 12, most: 10 };
// (a stepped pivot: BRAKE m/s² the hips brake and set off along the top's line at most, JERK m/s³ that changes by,
// CLOSE 1/s the hips' speed closes on the stick's at; a foot set STANCE m to its side of the hips and LEAD s of their
// travel ahead, ROOM m off that (or TWIST rad turned from the heading) before it steps there, over STEP s (DROP s down
// from the air), LIFT m high; REST: m an ankle and a toe stand over the ground)
const PIVOT = { brake: 12, jerk: 200, close: 12, stance: 0.05, lead: 0.12, room: 0.16, twist: 1, step: 0.14, drop: 0.08, lift: 0.06 }, REST = [0.12, 0.02];
// (SPOT: a pivot on the spot, for a stick asked over `run` m/s (a walk turns as it sets off): its stance and step, as
// PIVOT's, the feet hip width apart and stepping at a walk's pace)
// (facing: rad off the heading a facing asked standing still sets the feet stepping round; STEPPED: the hips' spring as they
// turn there, no faster than the steps keep up)
const STEPPED = { rate: 5, most: 3 };
// (facing: rad off the heading a facing asked standing still sets the feet stepping round)
const SPOT = { run: 2, stance: 0.1, step: 0.18, facing: 0.4 };
// (TEETER: m/s the body must move, and toward an edge, to teeter; m short of stopping at it it teeters from. BRACE: m/s
// the body runs into a wall from which a hand braces on it and over which the brace grows full; m off where it would
// stop before the wall it braces within)
const TEETER = { speed: 0.8, toward: 0.4, room: 0.6 }, BRACE = { speed: 1.8, range: 0.4, near: 1 };
// (START: a start, as the gait plays one: the body stands under `speed` m/s, the stick asks over `asked`, within `off` rad
// of the heading, as its recordings all set off straight ahead)
export const START = { speed: 0.4, asked: 1.2, off: 1 };
const FEET = [[0, 1], [2, 3]], clamp = (v, most) => Math.max(-most, Math.min(most, v));
const smooth = (v) => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };

// where the ground first falls away within `most` m along each of `ways`, at least the nearest `count` of them: a sudden
// drop of over AUTO_STEP under the floor and the ground just before it, so a slope or a stair walked down is no edge.
// Felt first a stride apart, on points of the World that every way and the next steps share, and sample by sample only
// about a stride that drops; a gap narrower than a stride, which a foot spans, is no edge
const SAMPLES = [0];
function drops(ground, [x, z], floor, ways, most, count) {
  while (SAMPLES.at(-1) <= most) SAMPLES.push(SAMPLES.at(-1) + PROBE);
  const last = SAMPLES.findIndex((d) => d > most) - 1, hits = ways.map(() => null), before = ways.map(() => floor), sample = (k) => k * PROBE;
  const near = (n) => hits.filter((h) => h && h.d <= sample(n)).length;
  // (a drop met a stride before or after its shared point, from the last ground that stands)
  const fine = (w, n) => {
    const at = (k) => ground(x + w[0] * SAMPLES[k], z + w[1] * SAMPLES[k]);
    let k = Math.max(0, n - 2 * STRIDE), was = k ? at(k) : floor;
    while (k && was < floor - AUTO_STEP / 2) { k = Math.max(0, k - STRIDE); was = k ? at(k) : floor; }
    while (++k <= Math.min(last, n + STRIDE)) { const g = at(k), d = SAMPLES[k]; if (g < Math.min(floor, was) - AUTO_STEP) return { d, w, at: [w[0] * d, w[1] * d] }; was = g; }
    return null;
  };
  // (a stride past the reach, and two past the last one needed: a way almost along an edge meets it late)
  for (let n = STRIDE; n < last + 2 * STRIDE && near(n - 3 * STRIDE) < count; n += STRIDE) ways.forEach((w, i) => {
    if (hits[i]) return;
    const g = ground(latticed(x + w[0] * sample(n), STRIDE), latticed(z + w[1] * sample(n), STRIDE));
    if (g < Math.min(floor, before[i]) - AUTO_STEP / 2) hits[i] = fine(w, n); else before[i] = g;
  });
  return hits.filter(Boolean);
}

// the nearest edge within `reach` m along the ways within 90 degrees of `way`: the way off it and how far it is, square to
// the line through its two nearest points found
function edgeNear(ground, [x, z], floor, way, reach) {
  const hits = drops(ground, [x, z], floor, Array.from({ length: 2 * FAN + 1 }, (_, k) => unit(way + (k - FAN) * Math.PI / (2 * FAN))), reach, 2);
  if (!hits.length) return null;
  const [a, b] = hits.sort((p, q) => p.d - q.d), outward = (p, q) => { const t = [q[0] - p[0], q[1] - p[1]], l = flat(t); if (!l) return a.w; const o = [t[1] / l, -t[0] / l]; return o[0] * a.at[0] + o[1] * a.at[1] < 0 ? [-o[0], -o[1]] : o; };
  if (!b) return { distance: a.d, off: a.w, true: a.w };
  // (and its way off from the two nearest found to the centimetre, `true`, so a stick near `off` degrees from it reads so)
  const fine = (h) => { let [lo, hi] = [h.d - PROBE, h.d]; while (hi - lo > 0.01) { const mid = (lo + hi) / 2; if (ground(x + h.w[0] * mid, z + h.w[1] * mid) < floor - AUTO_STEP) hi = mid; else lo = mid; } return [h.w[0] * hi, h.w[1] * hi]; };
  const off = outward(a.at, b.at);
  return { distance: off[0] * a.at[0] + off[1] * a.at[1], off, true: outward(fine(a), fine(b)) };
}

// whether the top under the body is narrower than `most` m across the way it is narrowest, of WAYS tried: a quick look
// four ways first, a drop on two opposite sides within half of it
const WAYS = 8;
function narrowTop(ground, at, floor, heading, most) {
  const along = (a, far) => (far > 0 && drops(ground, at, floor, [unit(a)], far, 1)[0]?.d) || Infinity, side = (k) => along(heading + k * Math.PI / 2, most / 2) < Infinity;
  if (!((side(0) && side(2)) || (side(1) && side(3)))) return false;
  for (let k = 0; k < WAYS; k++) { const a = k * Math.PI / WAYS, one = along(a, most); if (one < most && one + along(a + Math.PI, most - one) < most) return true; }
  return false;
}

// whether a face a ray met along `u` is a stair's riser: no higher than STEP over the tread before it, walked up, no wall
// (another character is a face to slide along, never a riser to step up)
const riser = (world, { at, tags }, u) => !tags?.includes('character') && world.ground(at[0] + u[0] * PROBE, at[2] + u[1] * PROBE) - world.ground(at[0] - u[0] * PROBE, at[2] - u[1] * PROBE) <= STEP;

// a wall's way out toward the body, from a ray at half its height, else straight back along the way it was met; null for
// a post (a trunk, a pole), met by no ray WIDE m to either side
function wallOut(h, u, face) {
  const y = h.floor + Math.min(face.height, 1) / 2, ray = (side) => h.world?.ray?.([h.at[0] + u[1] * side, y, h.at[1] - u[0] * side], [u[0], 0, u[1]], face.distance + 1);
  if (h.world?.ray && [WIDE, -WIDE].some((side) => !ray(side))) return null;
  const n = ray(0)?.normal, l = n && Math.abs(n[1]) < 0.7 ? Math.hypot(n[0], n[2]) : 0;
  return l ? [n[0] / l, n[2] / l] : [-u[0], -u[1]];
}

defineMethod('steer', {
  name: 'predicted', describe: "The stick fitted to the world along its predicted trajectory: looked ahead along the stick's way, slid along a wall it runs into, kept back from an edge it does not point off, and turned on the spot on a narrow top it reverses on",
  settings: z.object({
    look: z.enum(['heading', 'stick']).default('stick').meta({ description: 'The way what is ahead is looked for along (a gap, a ledge, a wall)',
      descriptions: { heading: 'Where the body faces', stick: "The stick's way while it is pushed, so what is ahead is found where the stick asks, mid-turn; a move is taken there once the body has turned within 80 degrees of it, cutting onto it" } }),
    walls: z.enum(['brake', 'slide']).default('slide').meta({ description: 'A wall the stick runs into',
      descriptions: { brake: 'Braked before along the heading, as before', slide: "The stick's push into it taken out as the body nears, at a rate it can brake at: a stop square to it, a slide along it at an angle" } }),
    guard: z.number().min(0).max(1).default(0.35).meta({ description: 'Room kept from an edge the stick does not point off, m (0: none)' }),
    off: z.number().min(0).max(90).default(45).meta({ description: 'How near straight off an edge the stick points to leave it, degrees' }),
    pivot: z.number().min(0).max(2).default(0.8).meta({ description: 'A top narrower than this, the stick reversed on it, is turned on in place, m (0: never)' }),
    calloff: z.boolean().default(true).meta({ description: 'A move not yet taken off gives way to the stick turned more than 100 degrees from where it goes' }),
    cancel: z.boolean().default(false).meta({ description: "A move the stick asked for gives way to the stick let go before it takes off, so the body brakes to a stop this side of what it goes over, onto or off (a leap only while it can still stop before its lip), and none starts while the stick is let go" }),
    tail: z.boolean().default(false).meta({ description: "A move that has landed on nothing higher than it took off from (a leap, a vault, a drop) gives way to the stick (or a route's plan) turned more than 100 degrees from where it goes, so its run-out never carries the body on against it" }),
    runout: z.boolean().default(false).meta({ description: "A move that has landed on what it leapt or dropped to, rising onto nothing, slides along a wall no rule takes or eases to a stop before it in its run-out, as the gait does, so a leap onto a roof never carries the body on into the building behind it" }),
    teeter: z.boolean().default(false).meta({ description: "The body's momentum toward an edge it barely stops short of, the stick not pointing off it, read out for a teeter layer" }),
    crowd: z.boolean().default(true).meta({ description: 'Other Characters ahead anticipated: the time to collision with each, from both velocities, turns or slows the asked way before their paths cross (crowd.js)' }),
    brace: z.boolean().default(false).meta({ description: 'The body stopping against a wall at speed, the stick pushing into it, read out for a brace layer' }),
    turn: z.enum(['skid', 'stepped']).default('skid').meta({ description: 'How a narrow top reversed on is turned on', descriptions: {
      skid: 'The hips slide to a stop along its line as the heading spins, the feet as the gait has them',
      stepped: "Planted: the hips braked hard along its line and sent the stick's way, the feet set on its line in two or three quick steps, each held where it lands, so none slides" } }),
    spot: z.enum(['gait', 'stepped']).default('gait').meta({ description: 'How the body, standing, turns to a run asked too far off the heading for a start to set off along', descriptions: {
      gait: 'The gait turns on the spot, setting off as it turns',
      stepped: "Stepped round on the spot as a narrow top's stepped pivot is, the hips held, each planted foot held where it stands while the other steps; it sets off once it faces the stick" } }),
  }),
  make: ({ look, walls, guard, off, pivot, calloff, cancel, tail, runout, turn, teeter, brace, spot, crowd }) => {
    // (a pivot under way, the line of the top it turns on, and a stepped one's speed along that line and its rate; held:
    // one on the spot, its hips held)
    let pivoting = false, line = null, pace = null, rate = 0, braced = null, held = false;
    // the edge the body's momentum carries it toward, barely stopping short of it: the way off it and how near, 0 to 1
    const teeterOf = (h, stick) => {
      const speed = flat(h.travel), e = speed > TEETER.speed && edgeNear(h.ground, h.at, h.floor, Math.atan2(h.travel[0], h.travel[1]), RADIUS + TEETER.room + speed ** 2 / (2 * h.brake));
      const toward = e ? h.travel[0] * e.true[0] + h.travel[1] * e.true[1] : 0;
      if (toward < TEETER.toward || (stick && stick[0] * e.true[0] + stick[1] * e.true[1] > Math.cos(off * Math.PI / 180))) return null;
      return { off: e.true, amount: smooth(1 - (e.distance - RADIUS - toward ** 2 / (2 * h.brake)) / TEETER.room) };
    };
    const halt = () => { pivoting = false; line = null; pace = null; rate = 0; held = false; };
    // the hips' speed along the line this frame: closing on the stick's along it, braking and setting off no harder than
    // PIVOT.brake, that changing no faster than PIVOT.jerk
    const brake = (h, way) => {
      pace ??= h.travel[0] * line[0] + h.travel[1] * line[1];
      const aim = clamp((h.velocity[0] * line[0] + h.velocity[1] * line[1] - pace) * PIVOT.close, PIVOT.brake);
      rate += clamp(aim - rate, PIVOT.jerk * h.dt); pace += rate * h.dt;
      return { velocity: [line[0] * pace, line[1] * pace], facing: way, pace };
    };
    return {
      // a stepped pivot's feet (`locks` and `points` as the ground method holds them; `body`: the hips' place [x, z],
      // heading, line, pace, the ground and dt): each foot held where it was set, the one lying farther from where it is
      // set now (or turned too far from the heading) stepping there along an arc while the other holds; the held points, as the
      // ground method answers them
      steps: turn === 'stepped' || spot === 'stepped' ? stepFeet : null, settled: feetSet,
      // (the stick's way, rad, a move not yet taken off gives way to when it is this far off where the move goes)
      calloff: calloff ? CALLOFF : null, cancel, tail: tail ? CALLOFF : null, runout,
      // the hips' move this frame (`h` as ask has it), easing to a stop KEEP from a face met along it or to either side of
      // it, the rest kept: a slide; with `h.brakes`, a face straight ahead is braked for from as far as HALT stops the body
      slide(h, dx, dz, dt) {
        const l = Math.hypot(dx, dz); if (walls !== 'slide' || l < 1e-6 || !h.world?.ray) return [dx, dz];
        const move = [dx, dz], way = Math.atan2(dx, dz), stop = (l / dt) ** 2 / (2 * HALT);
        for (const turn of [0, -SIDE, SIDE]) {
          const ahead = h.brakes && turn === 0, u = unit(way + turn), hit = h.world.ray([h.at[0], h.floor + SHIN, h.at[1]], [u[0], 0, u[1]], KEEP + l + (ahead ? stop : 0)), n = hit?.normal, nl = n && Math.abs(n[1]) < 0.7 ? Math.hypot(n[0], n[2]) : 0;
          if (!nl || riser(h.world, hit, u)) continue;
          const out = [n[0] / nl, n[2] / nl], room = Math.max(0, Math.hypot(hit.at[0] - h.at[0], hit.at[2] - h.at[1]) * -(u[0] * out[0] + u[1] * out[1]) - KEEP), into = -(move[0] * out[0] + move[1] * out[1]);
          const most = ahead ? Math.min(room, Math.sqrt(2 * HALT * room) * dt) : room * Math.min(1, dt / EASE);
          if (into > most) { move[0] += out[0] * (into - most); move[1] += out[1] * (into - most); }
        }
        return move;
      },
      ask(h) {
        const others = crowd && flat(h.velocity) > PUSHED / 5 ? h.world?.characters?.(h.at) : null;
        const v = others?.length ? avoided(h.velocity, { at: h.at, velocity: h.travel ?? [0, 0], radius: RADIUS }, others) : [...h.velocity], push = flat(v), way = Math.atan2(v[0], v[1]), out = { ...asked(h), velocity: v };
        // (looking along a stick turned away from the heading, the body takes no move there until it has turned to it)
        if (look === 'stick' && push > PUSHED && h.facing == null) Object.assign(out, { look: alongLine(h.line, way), away: Math.abs(wrap(way - h.heading)) > AIM });
        // (on a narrow top the gait steps itself, its own starts, stops and turns held off)
        out.narrow = !!pivot && narrowTop(h.ground, h.at, h.floor, h.heading, pivot);
        if (teeter && !h.held && !h.moving) out.teeter = teeterOf(h, push > PUSHED && unit(way));
        // (a brace kept while the body still closes on its wall, the stick let go)
        braced = brace && braced && -(h.travel[0] * braced.normal[0] + h.travel[1] * braced.normal[1]) > STILL ? braced : null;
        // (standing, a facing asked off the heading, an archer turning to her aim: stepped round on the spot, the feet leading)
        if (push < PUSHED && spot === 'stepped' && h.facing != null && !h.held && !h.moving && h.speed < START.speed && !out.narrow) {
          if (!held && Math.abs(wrap(h.facing - h.heading)) > SPOT.facing) { line = unit(h.heading); held = true; }
          pivoting = held && (Math.abs(wrap(h.facing - h.heading)) > FACED || !h.settled);
          if (pivoting) return { ...out, velocity: [0, 0], facing: h.facing, pace: 0, look: h.heading, away: true, spin: STEPPED, stance: SPOT, along: line };
        }
        if (push < PUSHED || h.held) { halt(); if (braced) out.brace = braced; return out; }
        const stop = h.speed ** 2 / (2 * h.brake), u = unit(way);
        // (an edge near the trajectory the stick does not point off is guarded, while a move plays too: no drop or leap
        // is taken off it), looked for as far as the body takes to stop from its speed or the stick's
        const edge = guard && !out.narrow ? edgeNear(h.ground, h.at, h.floor, way, guard + RADIUS + Math.max(h.speed, push) ** 2 / (2 * h.brake)) : null;
        out.guarded = !!edge && u[0] * edge.true[0] + u[1] * edge.true[1] < Math.cos(off * Math.PI / 180);
        if (h.moving) { halt(); return out; }
        // (a narrow top reversed on: turned to the stick on the spot, the hips kept to its line as they slow)
        if (!pivoting && out.narrow && Math.abs(wrap(way - h.heading)) > REVERSED) line = unit(h.heading);
        // (standing, asked to run facing too far off the heading for a start: stepped round on the spot first, to the facing
        // asked, else the stick's way)
        const toward = h.facing ?? way;
        if (!line && !out.narrow && spot === 'stepped' && h.speed < START.speed && push > SPOT.run && Math.abs(wrap(toward - h.heading)) > START.off) { line = unit(h.heading); held = true; }
        // (one on the spot ends with its feet set too, so it sets off from a square stance)
        const to = held ? toward : way;
        pivoting = !!line && (Math.abs(wrap(to - h.heading)) > FACED || (held && !h.settled));
        if (!pivoting) halt();
        if (pivoting) return { ...out, velocity: [0, 0], facing: to, ...(held ? { pace: 0 } : turn === 'stepped' && brake(h, way)), look: way, away: true, narrow: true, spin: held ? QUICK : SPIN, ...(held && { stance: SPOT }), along: line };
        // (a wall ahead along the stick: its push into it no faster than the body can still stop in the room left)
        if (walls === 'slide') {
          const face = h.faceAlong(way, stop + RADIUS + ROOM + 0.5);
          const n = face && !h.takes(face) && wallOut(h, u, face);
          if (n) {
            const square = -(u[0] * n[0] + u[1] * n[1]), room = Math.max(0, (face.exact?.() ?? face.distance) * square - RADIUS - ROOM - h.speed * LAG), into = -(v[0] * n[0] + v[1] * n[1]), most = Math.sqrt(2 * h.brake * room);
            if (into > most) { v[0] += n[0] * (into - most); v[1] += n[1] * (into - most); }
            if (flat(v) > STILL) out.facing ??= Math.atan2(v[0], v[1]);
            // (run into at speed as the body stops before it: a hand braced on it, at a point on its face; the body's own
            // speed into it, not the stick's, so a stick pushed at a wall the body stands by braces nothing)
            const reach = face.exact?.() ?? face.distance, closing = -(h.travel[0] * n[0] + h.travel[1] * n[1]);
            if (brace) out.brace = braced = { at: [h.at[0] + u[0] * reach, h.floor, h.at[1] + u[1] * reach], normal: n, amount: smooth((closing - BRACE.speed) / BRACE.range) * smooth(1 - (reach * square - RADIUS - ROOM - stop) / BRACE.near) };
          }
        }
        // (toward a guarded edge no faster than closes the room to its guard line in half a second, nor than the body can
        // stop in, and drawn back in past that line)
        if (out.guarded) {
          const room = edge.distance - guard, toward = v[0] * edge.off[0] + v[1] * edge.off[1], most = Math.min(Math.sqrt(2 * h.brake * Math.max(0, room)), GAIN * room);
          if (toward > most) { v[0] -= edge.off[0] * (toward - most); v[1] -= edge.off[1] * (toward - most); }
          if (flat(v) > STILL && h.facing == null) out.facing = Math.atan2(v[0], v[1]);
        }
        return out;
      },
    };
  },
});


// each foot's way across the heading to its own side of the hips, the side its hip lies on
const sidesOf = (points, heading) => { const across = [Math.cos(heading), -Math.sin(heading)], [r, l] = FEET.map(([a]) => points[a].hip), side = Math.sign((r[0] - l[0]) * across[0] + (r[2] - l[2]) * across[1]) || 1; return [side, -side].map((k) => [across[0] * k, across[1] * k]); };
// where each foot of a stepped pivot is set now: STANCE to its side of the hips and LEAD s of their travel ahead, along
// the heading, its ankle and toe at their rest over the ground there
function setAt(points, { at, heading, line, pace, ground, stance }) {
  const ahead = [Math.sin(heading), Math.cos(heading)], sides = sidesOf(points, heading);
  return FEET.map((foot, f) => {
    const [a, t] = foot.map((p) => points[p].at), half = Math.sqrt(Math.max(0, (t[0] - a[0]) ** 2 + (t[1] - a[1]) ** 2 + (t[2] - a[2]) ** 2 - (REST[0] - REST[1]) ** 2)) / 2;
    const mid = [0, 1].map((k) => at[k] + sides[f][k] * (stance ?? PIVOT).stance + line[k] * pace * PIVOT.lead);
    return foot.map((p, k) => { const x = mid[0] + ahead[0] * half * (2 * k - 1), z = mid[1] + ahead[1] * half * (2 * k - 1); return [x, ground(x, z) + REST[k], z]; });
  });
}
const flatGap = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
// how far a planted foot, heel to toe, is turned from the heading, rad
const twistOf = (locks, [ankle, toe], heading) => Math.abs(wrap(Math.atan2(locks[toe].at[0] - locks[ankle].at[0], locks[toe].at[2] - locks[ankle].at[2]) - heading));
// (a foot planted: each point fully held, none stepping)
const planted = (locks, foot) => foot.every((p) => locks[p]?.hold >= 1 && !locks[p].pivotStep);
// whether a stepped pivot's feet stand square to set off from: each stepping to where it is set, or planted on its own
// side of the hips and turned no further than TWIST from the heading
const feetSet = (locks, points, { at, heading }) => { const sides = sidesOf(points, heading); return FEET.every((foot, f) => foot.some((p) => locks[p]?.pivotStep) || (planted(locks, foot) && twistOf(locks, foot, heading) < PIVOT.twist
  && (locks[foot[0]].at[0] - at[0]) * sides[f][0] + (locks[foot[0]].at[2] - at[1]) * sides[f][1] > 0)); };
function stepFeet(locks, points, body) {
  const set = setAt(points, body), stepping = FEET.filter((foot) => foot.some((p) => locks[p]?.pivotStep));
  for (const foot of stepping) {
    const f = FEET.indexOf(foot);
    foot.forEach((p, k) => {
      const lock = locks[p], u = lock.pivotStep.t = Math.min(1, lock.pivotStep.t + body.dt / lock.pivotStep.span), to = set[f][k];
      lock.at = lock.pivotStep.from.map((v, i) => v + (to[i] - v) * smooth(u) + (i === 1 ? lock.pivotStep.lift * Math.sin(Math.PI * u) : 0));
      if (u >= 1) Object.assign(lock, { pivotStep: null, hold: 1 });
    });
  }
  if (!stepping.length) {
    // (the foot lying farther from where it is set, or turned too far, steps there from where it is held; with neither
    // planted, both come down at once)
    const down = FEET.map((foot) => planted(locks, foot)), far = (m) => (m[0] >= m[1] ? 0 : 1);
    const miss = FEET.map((foot, f) => (down[f] && twistOf(locks, foot, body.heading) < PIVOT.twist ? Math.max(...foot.map((p, k) => flatGap(locks[p].at, set[f][k]))) : Infinity)), next = far(miss);
    const step = (f) => { for (const p of FEET[f]) { const from = down[f] ? locks[p].at : points[p].shown ?? points[p].at; locks[p] = { at: [...from], hold: 0, pivotStep: { from: [...from], t: 0, span: down[f] ? (body.stance ?? PIVOT).step : PIVOT.drop, lift: down[f] ? PIVOT.lift : 0 } }; } };
    if (!down.some(Boolean)) [0, 1].forEach(step); else if (miss[next] > PIVOT.room) step(next);
  }
  return FEET.flat().filter((p) => locks[p]).map((p) => ({ point: p, hold: 1, lock: locks[p].at, target: [...locks[p].at] }));
}
