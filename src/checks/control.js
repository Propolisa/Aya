// Control: how a character answers the stick. Each reads a frame's `asked` (the stick's ground velocity [x, z], m/s, as
// the tape asked it) beside the root's travel, its floor (`base`) and the moves played. Settings say when the stick asks.
import { z } from 'zod';
import { defineReading } from './reading.js';
import { recent, dtOf, round, sum, moveLabel } from './frames.js';

const flat = (v) => Math.hypot(v[0], v[1]);
const askedOf = (f) => f.asked ?? [0, 0];
// the root's ground velocity from kept[i] to kept[j]
const travel = (kept, i, j) => { const t = sum(kept.slice(i + 1, j + 1), dtOf), a = kept[i].at, b = kept[j].at; return [(b[0] - a[0]) / t, (b[2] - a[2]) / t]; };
const angle = (v, w) => Math.acos(Math.max(-1, Math.min(1, (v[0] * w[0] + v[1] * w[1]) / (flat(v) * flat(w) || 1))));
// the time of each frame from the track's start, frames read in order
const clock = () => { let t = 0; return (frame, prev) => (prev ? (t += dtOf(frame)) : (t = 0)); };
// (TRAVERSAL: the moves a stick commits to, by kind or by the rule that played them)
const TRAVERSAL = /^(jump|gap|vault|onto|climb|mantle|step|down|drop)$/;
const traversing = (frame) => !!frame.move && (TRAVERSAL.test(frame.move.kind) || TRAVERSAL.test(frame.move.rule ?? ''));
const starts = (frame, prev) => traversing(frame) && moveLabel(frame) !== moveLabel(prev);

// (PUSHED, MOVING: m/s the stick and the root count from; OFF: rad off the stick that is against it; HALF: frames the
// travel is read over; HELD: rad within which, and GRACE s for which, the stick has held its way before the body must
// answer it, so a body still turning or braking from a fresh ask is not against it)
const PUSHED = 0.5, MOVING = 0.5, OFF = 100 * Math.PI / 180, HALF = 4, HELD = 30 * Math.PI / 180, GRACE = 0.5, AGAINST = 0.25;
defineReading({
  id: 'against', label: 'Against the stick', unit: 's', limit: AGAINST, group: 'control',
  describe: 'Moving against the stick: the root travelling more than 100 degrees off the way the stick has asked for half a second or more, out of a traversal move (one taken off plays out). Reads asked, move and the root',
  settings: z.object({ limit: z.number().nonnegative().default(AGAINST).meta({ description: 'Most seconds a tape may move against the stick' }) }),
  read: () => {
    const back = recent(HALF + 1); let way = null, held = 0;
    return (frame, prev) => {
      const kept = back(frame, prev), stick = askedOf(frame), pushed = flat(stick) >= PUSHED;
      held = pushed && way && angle(way, stick) < HELD ? held + dtOf(frame) : 0; way = pushed ? stick : null;
      if (!pushed || held < GRACE || kept.length < HALF + 1 || !kept[0] || traversing(frame)) return { value: 0 };
      const now = travel(kept, 0, HALF);
      return { value: flat(now) > MOVING && angle(now, stick) > OFF ? 1 : 0 };
    };
  },
  // seconds against, and how many times it turned against the stick for a tenth of a second or more
  summary: (readings, frames) => {
    let seconds = 0, run = 0, reversals = 0;
    readings.forEach((r, i) => { if (r?.value) { seconds += dtOf(frames[i]); run += dtOf(frames[i]); } else { if (run >= 0.1) reversals++; run = 0; } });
    return { seconds: round(seconds + 0, 2), reversals: reversals + (run >= 0.1 ? 1 : 0) };
  },
  score: { label: 'Against', unit: 's', better: 'lower', of: (s) => s.seconds },
  problems: (s, { limit }) => (s.seconds > limit ? [`moved against the stick for ${s.seconds} s (${s.reversals} times)`] : []),
});

const COMMIT = 0.5;
defineReading({
  id: 'commit', label: 'Stick to commit', unit: 's', limit: COMMIT, group: 'control',
  describe: 'From the moment the stick asks for a traversal (`from`) to the commit of the first traversal move after it (a jump, vault, mantle, climb, step or drop). Reads move and asked',
  settings: z.object({
    from: z.number().nonnegative().default(0).meta({ description: 'When the stick asks, s into the tape' }),
    early: z.number().nonnegative().default(0.5).meta({ description: 'Seconds before `from` a commit still answers it (the stick on its way there)' }),
    limit: z.number().positive().default(COMMIT).meta({ description: 'Most seconds from the stick to the commit' }),
  }),
  read: ({ from, early }) => {
    const time = clock(); let done = null, asked = false;
    return (frame, prev) => {
      const t = time(frame, prev); if (t < from - early - 1e-6) return null;
      if (done === null && starts(frame, prev)) done = Math.max(0, t - from);
      asked ||= t >= from - 1e-6 && flat(askedOf(frame)) >= PUSHED;
      if (done === null && (!asked || t < from - 1e-6)) return null;
      if (t < from - 1e-6) return { value: done, done: true, move: moveLabel(frame) };
      return { value: done ?? t - from, done: done !== null, move: done !== null && moveLabel(frame) };
    };
  },
  // the seconds to commit, or, never committed, the seconds the tape went on without
  summary: (readings) => { const last = readings.findLast(Boolean), first = readings.find((r) => r?.done); return last ? { seconds: round(last.value, 2), never: !last.done, move: first?.move ?? null } : { seconds: null, never: false, move: null }; },
  score: { label: 'To commit', unit: 's', better: 'lower', of: (s) => s.seconds },
  problems: (s, { limit }) => (s.never ? [`never committed in ${s.seconds} s of the stick asking`] : s.seconds > limit ? [`took ${s.seconds} s from the stick to commit to ${s.move}`] : []),
});

// (REACH: m from a wall's foot the root counts as at it; TALL: m a box rises over the floor to be a wall; WINDOW: frames
// the velocity change is read over; FLIP: m/s along the wall's normal either way that makes a reversal)
const REACH = 0.8, TALL = 1, WINDOW = 3, FLIP = 0.25, JOLT = 10;
// (AROUND: the ways a wall is looked for)
const AROUND = Array.from({ length: 16 }, (_, k) => [Math.sin(k * Math.PI / 8), 0, Math.cos(k * Math.PI / 8)]);
// the nearest wall within REACH of the root, as the World's rays meet it just under TALL over the floor: its distance
// and its outward normal on the ground
function wallNear(world, frame) {
  if (!world?.ray) return null;
  const [x, , z] = frame.at, from = [x, (frame.base ?? 0) + TALL - 0.01, z];
  const hits = AROUND.map((way) => world.ray(from, way, REACH)).filter((h) => h && !h.tags.includes('ground'));
  const d = (h) => Math.hypot(h.at[0] - x, h.at[2] - z), near = hits.sort((a, b) => d(a) - d(b))[0], l = near && (flat([near.normal[0], near.normal[2]]) || 1);
  return near ? { d: d(near), n: [near.normal[0] / l, near.normal[2] / l] } : null;
}
defineReading({
  id: 'jolt', label: 'Wall jolt', unit: 'm/s²', limit: JOLT, group: 'control',
  describe: "At a wall: how sharply the root's ground velocity changes over a tenth of a second (an abrupt stop or a push in and out reads high, a clean stop or slide low), and the times it reverses along the wall's normal. Needs the World's rays",
  settings: z.object({ limit: z.number().positive().default(JOLT).meta({ description: 'Most velocity change at a wall, m/s²' }) }),
  read: () => {
    const back = recent(WINDOW + 2);
    return (frame, prev, world) => {
      const kept = back(frame, prev), wall = wallNear(world, frame);
      if (!wall || kept.length < WINDOW + 2 || !kept[0]) return null;
      const v0 = travel(kept, 0, 1), v1 = travel(kept, WINDOW, WINDOW + 1), span = sum(kept.slice(2), dtOf);
      return { value: flat([v1[0] - v0[0], v1[1] - v0[1]]) / span, normal: v1[0] * wall.n[0] + v1[1] * wall.n[1] };
    };
  },
  summary: (readings, frames) => {
    let worst = 0, at = null, reversals = 0, sign = 0, seconds = 0;
    readings.forEach((r, i) => {
      if (!r) { sign = 0; return; }
      seconds += dtOf(frames[i]);
      if (r.value > worst) { worst = r.value; at = i; }
      const s = Math.abs(r.normal) > FLIP ? Math.sign(r.normal) : 0;
      if (s && sign && s !== sign) reversals++;
      if (s) sign = s;
    });
    return { worst: round(worst, 1), at, reversals, seconds: round(seconds, 2) };
  },
  score: { label: 'Jolt', unit: 'm/s²', better: 'lower', of: (s) => (s.seconds ? s.worst : null) },
  problems: (s, { limit }) => [...(s.worst > limit ? [`jolted ${s.worst} m/s² at a wall (frame ${s.at})`] : []), ...(s.reversals ? [`pushed into and out of a wall ${s.reversals} times`] : [])],
});

// (SETTLE: s after the stick turns the travel is read over; ON: rad off the stick that counts as turned; FELL: m under its
// floor the body may sink before it fell off)
const SETTLE = 0.2, ON = 30 * Math.PI / 180, FELL = 0.15, TURN_LIMIT = 2.5;
defineReading({
  id: 'turned', label: 'Turned on the top', unit: 's', limit: TURN_LIMIT, group: 'control',
  describe: 'After the stick turns (`from`) on a narrow top: the seconds until the body travels within 30 degrees of the stick, kept on the top it started on; a fall fails it. Reads asked, base and the root',
  settings: z.object({
    from: z.number().nonnegative().default(0).meta({ description: 'When the stick turns, s into the tape' }),
    limit: z.number().positive().default(TURN_LIMIT).meta({ description: 'Most seconds the turn may take' }),
  }),
  read: () => {
    const back = recent(Math.round(SETTLE * 30) + 1), time = clock();
    return (frame, prev) => {
      const t = time(frame, prev), kept = back(frame, prev), v = kept[0] && kept.length > 1 ? travel(kept, 0, kept.length - 1) : [0, 0];
      const pushed = flat(askedOf(frame)) > PUSHED;
      return { value: t, base: frame.base ?? 0, pushed, on: pushed && flat(v) > MOVING && angle(v, askedOf(frame)) < ON };
    };
  },
  summary: (readings, frames, { from }) => {
    const read = readings.filter(Boolean), top = read[0]?.base ?? 0, fell = read.some((r) => r.base < top - FELL), turned = read.find((r) => r.value >= from && r.on);
    return { seconds: turned && !fell ? round(turned.value - from, 2) : null, fell, top: round(top, 2), asked: read.some((r) => r.value >= from && r.pushed) };
  },
  score: { label: 'Turned', better: 'higher', of: (s) => (s.asked ? (s.seconds !== null ? 1 : 0) : null) },
  problems: (s, { limit }) => (s.fell ? ['fell off the top while turning'] : !s.asked ? [] : s.seconds === null ? ['never turned to the stick'] : s.seconds > limit ? [`took ${s.seconds} s to turn`] : []),
});

// (DROP: m the floor falls that is a fall; MEANT: the least cosine between the stick and the way off the floor that asked
// for it; RING: m around the last place on the floor the way off is read; STEADY: frames the floor holds before a fall is
// over)
const DROP = 0.3, MEANT = 0.7, RING = 0.3, STEADY = 6;
// the way off a floor `top` high at (x, z): the mean way to where it is lower around it, or (a narrow top, lower on both
// sides) of those the way it went
function wayOff(world, [x, , z], top, went) {
  const low = Array.from({ length: 32 }, (_, k) => [Math.sin(k * Math.PI / 16), Math.cos(k * Math.PI / 16)]).filter(([u, w]) => (world.ground(x + u * RING, z + w * RING) ?? 0) < top - DROP);
  const sum = (weight) => low.reduce((a, u) => [a[0] + u[0] * weight(u), a[1] + u[1] * weight(u)], [0, 0]), all = sum(() => 1), l = flat(went) || 1;
  return flat(all) >= 2 ? all : sum((u) => Math.max(0, (u[0] * went[0] + u[1] * went[1]) / l));
}
defineReading({
  id: 'falls', label: 'Unintended falls', unit: '', limit: 0, group: 'control',
  describe: 'Falls off a floor by more than 0.3 m the stick did not point off (within 45 degrees of the way off the floor it left). Reads base, asked and the root; the way off needs the world',
  settings: z.object({ limit: z.number().nonnegative().default(0).meta({ description: 'Most unintended falls a tape may have' }) }),
  read: () => {
    let top = null, falling = false, steady = 0, onTop = null;
    return (frame, prev, world) => {
      const base = frame.base ?? 0, was = top;
      steady = prev && Math.abs(base - (prev.base ?? 0)) < 0.01 ? steady + 1 : 0;
      if (falling && steady >= STEADY) falling = false;
      top = top === null || base > top || falling ? base : top;
      if (base >= top - 0.05) onTop = frame;
      if (falling || base > top - DROP) return { value: 0 };
      falling = true; top = base;
      const went = [frame.at[0] - onTop.at[0], frame.at[2] - onTop.at[2]], stick = askedOf(frame), way = world ? wayOff(world, onTop.at, was, went) : went;
      const meant = flat(stick) > PUSHED && flat(way) > 0 && Math.cos(angle(way, stick)) > MEANT;
      return { value: meant ? 0 : 1, meant };
    };
  },
  summary: (readings) => ({ falls: readings.filter((r) => r?.value).length, meant: readings.filter((r) => r?.meant).length }),
  score: { label: 'Falls', better: 'lower', of: (s) => s.falls },
  problems: (s, { limit }) => (s.falls > limit ? [`fell off ${s.falls} times the stick did not ask`] : []),
});

// (WINDOW: s the speed made is read over, longer than a step's sway; KEPT: the share of the asked speed it may miss by)
const WINDOW_S = 1, KEPT = 0.1;
// the worst of readings (each { value }, a ratio to 1) and their mean
const ratios = (readings) => { const read = readings.filter(Boolean); return read.length ? { worst: round(read.reduce((w, r) => (Math.abs(r.value - 1) > Math.abs(w - 1) ? r.value : w), 1), 2), mean: round(sum(read, (r) => r.value) / read.length, 2) } : { worst: null, mean: null }; };
const From = z.number().nonnegative().default(2).meta({ description: 'When the body should be up to the asked speed, s into the tape' });
defineReading({
  id: 'asked-speed', label: 'Speed kept', unit: '', limit: KEPT, group: 'control',
  describe: 'The speed made over each second against the speed the stick asks, from `from` on while it asks: 1 keeps it, under 1 falls short (a body held back, slow motion). Reads asked and the root',
  settings: z.object({ from: From, limit: z.number().positive().default(KEPT).meta({ description: 'The share of the asked speed it may miss by' }) }),
  read: ({ from }) => {
    const time = clock(), seconds = [];
    return (frame, prev) => {
      const t = time(frame, prev), stick = flat(askedOf(frame));
      seconds.push([t, frame.at]); while (seconds.length > 2 && t - seconds[1][0] >= WINDOW_S) seconds.shift();
      const [t0, a] = seconds[0], b = frame.at;
      if (t < from + WINDOW_S || stick < PUSHED || t - t0 < WINDOW_S) return null;
      return { value: Math.hypot(b[0] - a[0], b[2] - a[2]) / (t - t0) / stick };
    };
  },
  summary: ratios,
  score: { label: 'Speed kept', better: null, of: (s) => s.worst },
  problems: (s, { limit }) => (s.worst !== null && Math.abs(s.worst - 1) > limit ? [`made ${Math.round(s.worst * 100)}% of the asked speed over a second`] : []),
});

// (stepsAt: a gait's steps a second at a speed v, from its cycle's length, 0.75 + 0.37 v m as the walk, run and sprint
// recorded take it; QUICK: the share past them that reads as legs running faster than the body goes, or slower; FASTEST:
// cycles a second past which the phase was set, a move handing back, not cycled)
const stepsAt = (v) => 2 * v / (0.75 + 0.37 * v), QUICK = 0.3, TAU = 2 * Math.PI, FASTEST = 4;
defineReading({
  id: 'cadence', label: 'Cadence at speed', unit: '', limit: QUICK, group: 'control',
  describe: "The steps the gait takes over each second (two a cycle of its phase, out of moves, the stick asking) from `from` on, against the rate a gait steps at the speed made over them: 1 matches, over 1 is legs cycling faster than the body goes (slow motion), under 1 slower (a glide). Reads phase, move, asked and the root",
  settings: z.object({ from: From, limit: z.number().positive().default(QUICK).meta({ description: 'The share of the matching rate it may miss by' }) }),
  read: ({ from }) => {
    const time = clock(); let kept = [];
    return (frame, prev) => {
      const t = time(frame, prev), turned = prev && ((frame.phase - prev.phase + TAU) % TAU) / TAU;
      if (!prev || frame.phase === undefined || frame.move || flat(askedOf(frame)) < PUSHED || turned > FASTEST * dtOf(frame)) { kept = []; return null; }
      const last = kept.at(-1), cycles = last ? last.cycles + turned : 0, went = last ? last.went + Math.hypot(frame.at[0] - prev.at[0], frame.at[2] - prev.at[2]) : 0;
      kept.push({ t, cycles, went }); while (kept.length > 2 && t - kept[1].t >= WINDOW_S) kept.shift();
      const [first] = kept, span = t - first.t, speed = (went - first.went) / span;
      return t < from || span < WINDOW_S || speed < PUSHED ? null : { value: 2 * (cycles - first.cycles) / span / stepsAt(speed), speed: round(speed, 2) };
    };
  },
  summary: ratios,
  score: { label: 'Cadence', better: null, of: (s) => s.worst },
  problems: (s, { limit }) => (s.worst !== null && Math.abs(s.worst - 1) > limit ? [`stepped at ${Math.round(s.worst * 100)}% of the rate its speed takes`] : []),
});
