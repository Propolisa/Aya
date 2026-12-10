// Checks made for source motion that read any track whose frames carry joint rotations (frame.rotations): transients a
// clip starts or ends with, pops (a pose that leaves and comes back within a few frames), flips, joints faster or
// further than a body goes (a prior's limits), the root teleporting and frozen frames. Each finds problem spans:
// { from, to (frames, inclusive), severity (times past its limit), joints, reason }, and scores the clip by its worst
// reading over its limit (spans.js).
import { z } from 'zod';
import { defineReading } from './reading.js';
import { dtOf, percentile, round, anatomy } from './frames.js';
import { localsOf, turn, slerp, swingTwist } from './rotations.js';
import { PriorId, priorOf, limitsOf } from './priors.js';
import { runsOf, scored } from './spans.js';

// each joint's turn into a frame from the frame before, degrees a second
const turns = new WeakMap();
export function turnsOf(frame, prev) {
  const now = localsOf(frame), was = localsOf(prev); if (!now || !was) return null;
  if (!turns.has(frame)) turns.set(frame, now.map((q, j) => turn(was[j], q) / dtOf(frame)));
  return turns.get(frame);
}
const fastest = (frame, prev) => { const s = turnsOf(frame, prev); return s && { value: Math.max(...s), speeds: s }; };

// a span over frames from..to of what `hits` found there ([frame, joint, severity] each), the worst named in its reason
function spanOf(from, to, hits, names, say) {
  const inside = hits.filter(([i]) => i >= from && i <= to), worst = inside.reduce((a, h) => (h[2] > a[2] ? h : a), inside[0] ?? [from, 0, 1]);
  return { from, to, severity: round(worst[2], 2), joints: [...new Set(inside.map(([, j]) => names[j]))], reason: say(worst) };
}
// spans of frames whose hits ([frame, joint, severity]) run together
const spansOf = (frames, hits, say, gap = 0) => runsOf(frames.length, ((at) => (i) => at.has(i))(new Set(hits.map(([i]) => i))), gap)
  .map(([from, to]) => spanOf(from, to, hits, frames[0].skeleton.names, say));
const deg = (v) => `${Math.round(v)}°`;
const values = (readings) => readings.map((r) => r?.value ?? 0);
// a check whose spans need more than a fast turn: its reading over the limit is the turn's (kept under 1, as it alone
// fires nothing) where `near` holds, each span's severity over its frames
const shaped = (over, spans, near = () => true) => {
  const out = over.map((v, i) => (near(i) ? Math.min(v, 0.99) : 0));
  for (const p of spans) for (let i = Math.max(0, p.from); i <= p.to; i++) out[i] = Math.max(out[i], p.severity);
  return out;
};

// ---- turns far past a joint's own over the track: its 95th percentile `ratio` times, and `floor`
const Relative = {
  ratio: z.number().positive().default(4).meta({ description: "Times a joint's own 95th percentile turn rate that is far past it" }),
  floor: z.number().nonnegative().default(240).meta({ description: 'Least turn rate that can be far past, degrees a second' }),
};
// the turns past it ([frame, joint, times its limit, rate]) and each frame's fastest over its limit
function outliers(readings, { ratio, floor }) {
  const read = readings.filter(Boolean); if (!read.length) return { hits: [], over: readings.map(() => 0) };
  const usual = read[0].speeds.map((_, j) => percentile(read.map((r) => r.speeds[j]).sort((a, b) => a - b), 0.95)), limits = usual.map((u) => Math.max(floor, ratio * u));
  const over = readings.map((r) => (r ? Math.max(...r.speeds.map((v, j) => v / limits[j])) : 0));
  return { over, hits: readings.flatMap((r, i) => (r ? r.speeds.flatMap((v, j) => (v > limits[j] ? [[i, j, v / limits[j], v]] : [])) : [])) };
}
const second = (frames) => Math.round(1 / dtOf(frames[1] ?? frames[0]));

defineReading({
  id: 'transient', version: 2, label: 'Transients', unit: '°/s', group: 'source',
  describe: "A start or end where joints turn far faster than they do over the rest of the track, as a generator or solver settles: its fastest joint's turn each frame. Reads rotations",
  settings: z.object({
    ...Relative,
    edge: z.number().positive().default(0.5).meta({ description: 'How near either end a transient begins, s' }),
    longest: z.number().positive().default(1).meta({ description: 'Longest a transient lasts, s: a longer one is the motion itself' }),
  }),
  read: () => fastest,
  // from the first frame to the last fast turn of a run that begins near the start, and the same from the end
  summary: (readings, frames, settings) => {
    if (frames.length < 3) return scored([], readings.map(() => 0));
    const { hits, over } = outliers(readings, settings), fps = second(frames), n = frames.length, names = frames[0].skeleton.names;
    const runs = runsOf(n, ((at) => (i) => at.has(i))(new Set(hits.map(([i]) => i))), Math.round(0.1 * fps));
    const say = (at) => ([i, j, x, v]) => `${at} with ${names[j]} turning ${deg(v)}/s at frame ${i}, ${round(x * settings.ratio, 1)}x its own`;
    const first = runs[0], last = runs.at(-1), spans = [];
    if (first && first[0] <= settings.edge * fps && first[1] <= settings.longest * fps) spans.push(spanOf(0, first[1], hits, names, say('starts')));
    if (last && last[1] >= n - 1 - settings.edge * fps && n - last[0] <= settings.longest * fps && last !== first) spans.push(spanOf(last[0] - 1, n - 1, hits, names, say('ends')));
    return scored(spans, shaped(over, spans, (i) => i <= settings.longest * fps || i >= n - 1 - settings.longest * fps));
  },
});

defineReading({
  id: 'pop', version: 2, label: 'Pops', unit: '°/s', group: 'source',
  describe: 'A joint that leaves its path far faster than it moves over the track and comes back within a few frames, as a solver slips: its fastest joint turn each frame. Reads rotations',
  settings: z.object({
    ...Relative,
    longest: z.number().positive().default(0.1).meta({ description: 'Longest a pop lasts, s: no body goes out and back faster' }),
    least: z.number().positive().default(15).meta({ description: 'Least a pop leaves its path by, degrees' }),
  }),
  read: () => fastest,
  // a run of fast turns between two frames on its path (before and after), whose frames between leave the turn from one
  // to the other by more than it turns and by `least`
  summary: (readings, frames, settings) => {
    const { hits, over } = outliers(readings, settings), fps = second(frames), names = frames[0]?.skeleton.names, spans = [];
    for (const [a, b] of runsOf(frames.length, ((at) => (i) => at.has(i))(new Set(hits.map(([i]) => i))), 1)) {
      const before = a - 1, after = b; if (before < 0 || after - before < 2 || after - before - 1 > settings.longest * fps) continue;
      const joints = [...new Set(hits.filter(([i]) => i >= a && i <= b).map(([, j]) => j))], q = (i, j) => localsOf(frames[i])[j];
      const away = joints.map((j) => { let most = 0; for (let i = a; i < after; i++) most = Math.max(most, turn(q(i, j), slerp(q(before, j), q(after, j), (i - before) / (after - before)))); return [j, most, turn(q(before, j), q(after, j))]; })
        .filter(([, most, travel]) => most > settings.least && most > travel);
      if (away.length) spans.push({ from: a, to: after - 1, severity: round(Math.max(...away.map(([, most]) => most / settings.least)), 2), joints: away.map(([j]) => names[j]),
        reason: `${names[away[0][0]]} leaves its path by ${deg(away[0][1])} for ${after - a} frames at frame ${a}` });
    }
    return scored(spans, shaped(over, spans));
  },
});

defineReading({
  id: 'flip', version: 1, label: 'Flips', unit: '°', group: 'source',
  describe: 'A joint turning further in one frame than any body does, as a rotation flips its axis: its largest turn each frame. Reads rotations',
  settings: z.object({ angle: z.number().positive().default(90).meta({ description: 'Turn in one frame that is a flip, degrees' }) }),
  read: () => (frame, prev) => { const s = turnsOf(frame, prev); return s && { value: Math.max(...s) * dtOf(frame), steps: s.map((v) => v * dtOf(frame)) }; },
  summary: (readings, frames, { angle }) => scored(frames.length ? spansOf(frames, readings.flatMap((r, i) => (r ? r.steps.flatMap((v, j) => (v > angle ? [[i, j, v / angle, v]] : [])) : [])), ([i, j, , v]) => `${frames[0].skeleton.names[j]} turns ${deg(v)} in one frame at frame ${i}`) : [], readings.map((r) => (r ? r.value / angle : 0)), readings.map((r) => r?.steps.map((v) => v / angle)), frames[0]?.skeleton.names),
});

defineReading({
  id: 'joint-speed', version: 1, label: 'Joint speed', unit: '×', limit: 1, group: 'source',
  describe: "A joint turning faster than the prior says a body can: its turn rate over its limit, the most of any joint each frame. Reads rotations",
  settings: z.object({ prior: PriorId }),
  read: ({ prior }) => (frame, prev) => {
    const s = turnsOf(frame, prev); if (!s) return null;
    const over = s.map((v, j) => v / (limitsOf(priorOf(prior), frame.skeleton)[j]?.speed ?? Infinity));
    return { value: Math.max(...over), over, speeds: s };
  },
  summary: (readings, frames) => scored(frames.length ? spansOf(frames, readings.flatMap((r, i) => (r ? r.over.flatMap((x, j) => (x > 1 ? [[i, j, x, r.speeds[j]]] : [])) : [])), ([i, j, x, v]) => `${frames[0].skeleton.names[j]} turns ${deg(v)}/s at frame ${i}, ${round(x, 1)}x its limit`) : [], values(readings), readings.map((r) => r?.over), frames[0]?.skeleton.names),
});

defineReading({
  id: 'rom', version: 1, label: 'Range of motion', unit: '×', limit: 1, group: 'source',
  describe: "A joint bent or twisted further than the prior's range: its swing from rest and twist about its bone over their limits, the most of any joint each frame. Reads rotations",
  settings: z.object({ prior: PriorId }),
  read: ({ prior }) => (frame) => {
    if (!frame.rotations) return null;
    const limits = limitsOf(priorOf(prior), frame.skeleton), over = limits.map((l, j) => {
      const st = l && frame.skeleton.parents[j] >= 0 && swingTwist(frame, j); if (!st) return [0];
      return [Math.max(st.swing / l.swing, Math.abs(st.twist) / l.twist), st.swing, st.twist];
    });
    return { value: Math.max(...over.map(([x]) => x)), over };
  },
  summary: (readings, frames) => scored(frames.length ? spansOf(frames, readings.flatMap((r, i) => (r ? r.over.flatMap(([x, swing, twist], j) => (x > 1 ? [[i, j, x, swing, twist]] : [])) : [])), ([i, j, x, swing, twist]) => `${frames[0].skeleton.names[j]} swings ${deg(swing)} and twists ${deg(twist)} at frame ${i}, ${round(x, 1)}x its range`) : [], values(readings), readings.map((r) => r?.over.map(([x]) => x)), frames[0]?.skeleton.names),
});

defineReading({
  id: 'teleport', version: 1, label: 'Teleports', unit: 'm/s', group: 'source',
  describe: "The root moving faster than the prior's fastest body between two frames: a jump in place, not travel",
  settings: z.object({ prior: PriorId }),
  read: () => (frame, prev) => (prev ? { value: Math.hypot(...frame.at.map((v, k) => v - prev.at[k])) / dtOf(frame) } : null),
  summary: (readings, frames, { prior }) => {
    const limit = priorOf(prior).root.speed;
    return scored(frames.length ? spansOf(frames, readings.flatMap((r, i) => (r?.value > limit ? [[i, 0, r.value / limit, r.value]] : [])), ([i, , , v]) => `the root moves ${round(v, 1)} m/s into frame ${i}`) : [], readings.map((r) => (r ? r.value / limit : 0)));
  },
});

defineReading({
  id: 'frozen', version: 1, label: 'Frozen frames', unit: 'm', group: 'source',
  describe: 'Frames repeated without a joint moving, as padding or a dropped stream leaves them: the most any joint moved since the frame before',
  settings: z.object({
    still: z.number().positive().default(1e-4).meta({ description: 'Most a joint may move and stand frozen, m' }),
    least: z.number().int().positive().default(5).meta({ description: 'Fewest frames in a row that count as frozen' }),
  }),
  read: () => (frame, prev) => (prev ? { value: Math.max(...frame.joints.map((p, j) => Math.hypot(...p.map((v, k) => v - prev.joints[j][k])))) } : null),
  // (its reading over its limit: the frames in a row frozen over `least`)
  summary: (readings, frames, { still, least }) => {
    const runs = runsOf(frames.length, (i) => readings[i] && readings[i].value < still), over = readings.map(() => 0);
    for (const [a, b] of runs) for (let i = a; i <= b; i++) over[i] = (b - a + 1) / least;
    return scored(runs.filter(([a, b]) => b - a + 1 >= least).map(([a, b]) => ({ from: a - 1, to: b, severity: 1, joints: [], reason: `${b - a + 2} frames frozen from frame ${a - 1}` })), over);
  },
});

// ---- the planted foot drifting along the travel, as a belt run put back over ground at the wrong speed leaves it: each
// frame the lower toe's speed along the root's way while it stays the lower one and within `near` of its floor (its
// 20th-percentile height), its median over each `window` against `limit`
const along = ([x, z], way) => x * way[0] + z * way[1];
defineReading({
  id: 'drift', version: 1, label: 'Planted drift', unit: 'm/s', group: 'source',
  describe: "A planted foot sliding along the way the body travels, as a treadmill run put back over ground at the wrong belt speed leaves it: the lower toe's median speed along the travel while it stands, over each window. Reads the toes and the root",
  settings: z.object({
    limit: z.number().positive().default(0.15).meta({ description: 'Most a planted toe drifts along the travel, m/s' }),
    near: z.number().positive().default(0.02).meta({ description: 'Most a toe stands over its floor and still stands, m' }),
    window: z.number().positive().default(4).meta({ description: 'Time the drift is measured over, s' }),
    moving: z.number().positive().default(1).meta({ description: 'Least travel speed over the window that is judged, m/s' }),
  }),
  read: () => (frame, prev) => {
    if (!prev) return null;
    const [right, left] = anatomy(frame.skeleton).feet.map(([toe]) => toe); if (right < 0 || left < 0) return null;
    const toe = frame.joints[right][1] < frame.joints[left][1] ? right : left, was = prev.joints[right][1] < prev.joints[left][1] ? right : left;
    return { value: 0, toe: toe === was ? toe : -1, height: frame.joints[toe][1], step: [frame.joints[toe][0] - prev.joints[toe][0], frame.joints[toe][2] - prev.joints[toe][2]] };
  },
  summary: (readings, frames, { limit, near, window, moving }) => {
    const n = frames.length, fps = second(frames), half = Math.max(1, Math.round(window * fps / 2)), over = new Array(n).fill(0), spans = [];
    if (n < 2 * half + 1) return scored([], over);
    const floor = readings.filter(Boolean).map((r) => r.height).sort((a, b) => a - b)[Math.floor(readings.filter(Boolean).length * 0.2)];
    for (let i = half; i < n - half; i++) {
      const a = frames[i - half].at, b = frames[i + half].at, travel = Math.hypot(b[0] - a[0], b[2] - a[2]), speed = travel / (2 * half / fps);
      if (speed < moving) continue;
      const way = [(b[0] - a[0]) / travel, (b[2] - a[2]) / travel], v = [];
      for (let k = i - half + 1; k <= i + half; k++) { const r = readings[k]; if (r && r.toe >= 0 && r.height < floor + near) v.push(along(r.step, way) * fps); }
      if (v.length >= 3) over[i] = Math.abs(v.sort((x, y) => x - y)[v.length >> 1]) / limit;
    }
    for (const [from, to] of runsOf(n, (i) => over[i] > 1, half)) {
      let at = from; for (let i = from; i <= to; i++) if (over[i] > over[at]) at = i;
      spans.push({ from, to, severity: round(over[at], 2), joints: ['RightToe', 'LeftToe'], reason: `the planted foot drifts ${round(over[at] * limit, 2)} m/s along the travel around frame ${at}` });
    }
    return scored(spans, over);
  },
});
