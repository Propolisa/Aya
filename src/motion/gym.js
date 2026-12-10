// The Gym: a generated test level, its scenarios (tapes of intents) and the metrics expected of them, so any two runtimes
// are compared on the same tapes. Generators are registered like stage methods, so a new kind of test is one more.
import { z } from 'zod';
import { defineType } from '../core/doc.js';
import { defineRefs } from '../core/refs.js';
import { LIMITS, measure, problems, courseSummary, courseProblems } from './metrics.js';
import { checks, judge } from '../checks/index.js';
import { touchesOf } from './runtimes/pipeline.js';

const Vec2 = z.tuple([z.number(), z.number()]), Vec3 = z.tuple([z.number(), z.number(), z.number()]);
// a box standing on flat ground: its foot's centre, size, top (m), turn about y, and markup tags (World.markup answers them)
export const Box = z.object({ name: z.string(), x: z.number(), z: z.number(), width: z.number(), depth: z.number(), height: z.number(), yaw: z.number().default(0), tags: z.array(z.string()).default([]) });
// a chair (its seat 0.33 m up, a back behind it), the sitter facing yaw; a thing to touch; an item laid on the
// ground (an Item's id, its size); a pool: water at `level` over a bowl `depth` deep, flat over `radius` and rising over
// `bank` m to the ground around
export const Chair = z.object({ x: z.number(), z: z.number(), yaw: z.number().default(0) });
export const Touch = z.object({ name: z.string(), x: z.number(), y: z.number(), z: z.number(), tags: z.array(z.string()).optional(), post: z.boolean().optional() });
export const LaidItem = z.object({ name: z.string(), item: z.string(), x: z.number(), z: z.number(), yaw: z.number().default(0), size: Vec3 });
export const Pool = z.object({ name: z.string(), x: z.number(), z: z.number(), radius: z.number(), bank: z.number(), depth: z.number(), level: z.number() });
export const Level = z.object({ boxes: z.array(Box).default([]), world: z.enum(['level', 'town']).default('level'), chairs: z.array(Chair).default([]), touches: z.array(Touch).default([]), items: z.array(LaidItem).default([]), water: z.array(Pool).default([]), start: Vec3.default([0, 0, 0]) });
// (world: the boxes on flat ground, or the town, its own boxes and terrain, the boxes then left out)
// a scenario's tape in legs: each [seconds, wanted ground velocity, style amounts, facing (rad; the velocity's when left
// out)], and taps: [seconds, action] a button pressed then (use, jump); goal: a place asked for at the start; `want` is
// what must happen (metrics.js courseProblems); action: what it tests, the parity scoreboard's row; checks: more checks it
// is judged by, with its own settings (when its stick asks)
export const Scenario = z.object({
  id: z.string(), name: z.string(), start: Vec3, heading: z.number().default(0),
  legs: z.array(z.tuple([z.number().positive(), Vec2, z.record(z.string(), z.number()).default({}), z.number().nullable().optional()])),
  taps: z.array(z.tuple([z.number().min(0), z.string()])).default([]), goal: Vec2.optional(), action: z.string().optional(),
  want: z.record(z.string(), z.unknown()).default({}),
  checks: z.array(z.object({ id: z.string(), settings: z.record(z.string(), z.unknown()).default({}) })).default([]),
});
// (done: what the scenario wants happened, its course checks met, realism aside)
const Summary = z.object({ passed: z.boolean(), done: z.boolean().optional(), problems: z.array(z.string()), metrics: z.record(z.string(), z.number().nullable()) });
const Run = z.object({ at: z.string(), runtime: z.string(), scenarios: z.record(z.string(), Summary), error: z.string().optional() });

export const generators = new Map();
/** @param {{ name: string, describe: string, settings: import('zod').ZodObject, make: (settings: object) => { level: object, scenarios: object[] } }} g */
export const defineGenerator = (g) => (generators.set(g.name, g), g);
defineRefs('generators', () => [...generators.values()].map((g) => ({ id: g.name, name: g.name[0].toUpperCase() + g.name.slice(1), describe: g.describe, settings: g.settings })));

export const Gym = defineType({
  name: 'Gym', collection: 'gyms',
  describe: 'A generated test level, its scenarios and the metrics expected of them; gym.run compares two runtimes on its tapes',
  doc: 'gym.new makes one from a generator (ledges: the mantle test), gym.generate remakes its level and scenarios from its settings, gym.run plays every scenario on two runtimes (rig: today\'s motion matching; rig:low, rig:high: its other exports; pipeline:<id>: a Pipeline of the new framework; character:<id>: a Character, its pipeline with its layers and rules) and keeps the results, gym.report compares them.',
  schema: z.object({
    generator: z.string().default('ledges'),
    settings: z.record(z.string(), z.unknown()).default({}),
    level: Level.default({ boxes: [], start: [0, 0, 0] }),
    scenarios: z.array(Scenario).default([]),
    limits: z.object(Object.fromEntries(Object.entries(LIMITS).map(([k, v]) => [k, z.number().default(v)]))).default(LIMITS),
    results: z.record(z.string(), Run).default({}),
  }),
});

// scenarios of the gyms to watch one after another, in their order (gym.playlist_save keeps the Gym list's selection)
export const Playlist = defineType({
  name: 'Playlist', collection: 'playlists',
  describe: 'Scenarios of the gyms to watch one after another in the 3D Viewport; gym.watch_playlist plays it, gym.playlist_open selects them',
  schema: z.object({ items: z.array(z.object({ gym: z.string(), scenario: z.string() })).default([]) }),
});

// a gym's level and scenarios from its generator and settings (the generator's defaults fill the rest)
export function generate(gym) {
  const g = generators.get(gym.generator);
  if (!g) throw new Error(`no gym generator ${gym.generator}; there are ${[...generators.keys()].join(', ')}`);
  const settings = g.settings.parse(gym.settings ?? {});
  return { settings, ...g.make(settings) };
}

// a scenario as a tape: [dt, Intent] per frame at `fps`, each press on the frame it falls in, the goal on the first
export function tapeOf(scenario, fps = 30) {
  const frames = scenario.legs.flatMap(([seconds, velocity, style, facing]) => Array.from({ length: Math.round(seconds * fps) }, () => [1 / fps, { velocity, style, ...(facing != null && { facing }) }]));
  for (const [at, action] of scenario.taps ?? []) { const f = frames[Math.min(frames.length - 1, Math.round(at * fps))]; if (f) f[1] = { ...f[1], action }; }
  if (scenario.goal && frames.length) frames[0][1] = { ...frames[0][1], goal: scenario.goal };
  return { start: { position: scenario.start, heading: scenario.heading }, frames };
}

const round = (v, digits = 2) => (v === null || v === undefined || !Number.isFinite(v) ? null : +v.toFixed(digits));
// the frames a check's summary points at: its worst (at) or each one it found (frame)
const framesIn = (s) => (Array.isArray(s) ? s.flatMap(framesIn) : s && typeof s === 'object' ? [s.at, s.frame].filter(Number.isInteger) : []);
const MARKS = 60;
// a track's numbers against a scenario in its level's World (contracts.js): its quality checks' scores and problems, its
// course checks (the things to touch the runtime gave, else the World's), the few numbers compared side by side, and
// marks: the frame each problem points at (a course problem at the end)
export function verdict(track, scenario, limits = LIMITS, world = null) {
  const m = measure(track, limits, world), own = judge(track, scenario.checks ?? [], world), got = courseSummary(track, track.touches ?? (world ? touchesOf(world) : []));
  const missed = courseProblems(got, scenario.want), found = [...problems(m), ...Object.values(own).flatMap((c) => c.problems), ...missed], judged = { ...m.checks, ...own }, last = track.frames.length - 1;
  const marks = [...Object.entries(judged).flatMap(([check, c]) => (c.problems.length ? [...new Set(framesIn(c.summary))].map((frame) => ({ frame: Math.min(frame, last), check, problem: c.problems[0] })) : [])),
    ...missed.map((problem) => ({ frame: last, check: 'course', problem }))].slice(0, MARKS);
  return {
    passed: !found.length, done: !missed.length, problems: found, marks,
    metrics: { problems: found.length, ...Object.fromEntries(Object.entries(judged).map(([id, c]) => [id, c.score])), moves: got.moves.length, base: round(got.base), top: round(got.top) },
  };
}
export const summarize = (...args) => { const { marks, ...summary } = verdict(...args); return summary; };

// what a scenario tests, to pick scenarios by: its action, the moves it wants and the checks it adds
export const kindsOf = (s) => [...new Set([s.action, ...Object.keys(s.want?.moves ?? {}).flatMap((k) => k.split('|')), ...(s.checks ?? []).map((c) => c.id)].filter(Boolean))];
// what its tape does: the styles held, the buttons pressed, a goal, and its fastest pace
const PACES = [[0.1, 'standing'], [2, 'walk'], [4.5, 'run'], [Infinity, 'sprint']];
export function tagsOf(s) {
  const fastest = Math.max(0, ...s.legs.map(([, v]) => Math.hypot(...v)));
  return [...new Set([...s.legs.flatMap(([, , style = {}]) => Object.keys(style).filter((k) => style[k] > 0.5)), ...(s.taps ?? []).map(([, a]) => a), ...(s.goal ? ['goal'] : []), PACES.find(([v]) => fastest < v)[1]])];
}
// a gym's scenario ids picked by what they test, their tape and their verdict on a runtime (worse: more problems there
// than on `than`), in the gym's order
export function pick(gym, { kind, tag, verdict: wanted, runtime, than } = {}) {
  const sum = (r, id) => gym.results?.[r]?.scenarios[id];
  const verdicts = { failing: (id) => sum(runtime, id)?.passed === false, passing: (id) => sum(runtime, id)?.passed === true,
    worse: (id) => (sum(runtime, id)?.problems.length ?? -1) > (sum(than, id)?.problems.length ?? Infinity) };
  return gym.scenarios.filter((s) => (!kind || kindsOf(s).includes(kind)) && (!tag || tagsOf(s).includes(tag)) && (!wanted || verdicts[wanted](s.id))).map((s) => s.id);
}

// what a scenario wants, in words: the moves, where it ends, what it touches and keeps, and the checks it adds
const ENDS = { base: 'ends at height', x: 'ends at x', z: 'ends at z' };
export function wantOf({ want = {}, checks = [] }) {
  return [...Object.entries(want.moves ?? {}).map(([k, n]) => `${k.split('|').join(' or ')}${n > 1 ? ` x${n}` : ''}`), ...(want.none ? ['no moves'] : []),
    ...(want.touched ? [`touches ${want.touched}`] : []), ...(want.keepSpeed ? [`keeps ${want.keepSpeed * 100}% of its speed`] : []), ...(want.row ? [`a ${want.row} gait`] : []),
    ...(want.top !== undefined ? [`reaches ${want.top} m`] : []), ...(want.crate ? ['moves the crate'] : []), ...(want.stands ? ['ends standing'] : []),
    ...Object.entries(ENDS).filter(([k]) => want[k]).map(([k, label]) => `${label} ${want[k][0]} to ${want[k][1]} m`), ...checks.map((c) => c.id)].join(', ') || 'moves cleanly';
}

// which way each compared number is better (a check's score says its own); the rest are shown, not judged
const betterOf = (key) => (key === 'problems' ? 'lower' : checks.get(key)?.score?.better);
const better = (key, a, b) => {
  const way = betterOf(key);
  if (!way || a === null || b === null || a === undefined || b === undefined || a === b) return null;
  return (way === 'lower') === (a < b) ? 0 : 1;
};
// two runs side by side: per scenario and number, both values and which is better (0, 1 or null), and the totals
export function compare(gym, runtimes) {
  const runs = runtimes.map((r) => gym.results?.[r]);
  const rows = gym.scenarios.map((s) => {
    const sums = runs.map((run) => run?.scenarios[s.id]);
    const metrics = Object.fromEntries(Object.keys(sums.find(Boolean)?.metrics ?? {}).map((k) => { const v = sums.map((x) => x?.metrics[k] ?? null); return [k, { values: v, better: better(k, ...v) }]; }));
    return { id: s.id, name: s.name, passed: sums.map((x) => x?.passed ?? null), done: sums.map((x) => x?.done ?? null), problems: sums.map((x) => x?.problems ?? []), metrics };
  });
  const passed = runs.map((run) => (run ? Object.values(run.scenarios).filter((x) => x.passed).length : null));
  const wins = [0, 1].map((side) => rows.reduce((a, r) => a + Object.values(r.metrics).filter((m) => m.better === side).length, 0));
  return { runtimes, rows, passed, wins, errors: runs.map((run) => run?.error ?? null) };
}

// the parity scoreboard of a runtime against a reference (the rig), action by action (Scenario.action): the scenarios
// each does (what it wants happened), their problems a tape (realism and course), their mean deepest clipping (cm, the
// intersect check), those the reference does and it does not, and whether it is at parity (every scenario the
// reference does done, with no more problems a tape and no deeper clipping)
export function scoreboard(gym, [reference, runtime]) {
  const { rows } = compare(gym, [reference, runtime]), actions = new Map();
  gym.scenarios.forEach((s, k) => (actions.get(s.action ?? s.name) ?? actions.set(s.action ?? s.name, []).get(s.action ?? s.name)).push(rows[k]));
  const mean = (rs, side, key, scale = 1) => { const v = rs.map((r) => r.metrics[key]?.values[side]).filter((x) => x !== null && x !== undefined); return v.length ? +(v.reduce((a, x) => a + x, 0) * scale / v.length).toFixed(key === 'problems' ? 2 : 0) : null; };
  const noWorse = ([a, b]) => (b ?? Infinity) <= (a ?? Infinity) || a === null;
  return [...actions].map(([action, rs]) => {
    const done = [0, 1].map((side) => rs.filter((r) => r.done[side]).length), problems = [0, 1].map((side) => mean(rs, side, 'problems')), clipping = [0, 1].map((side) => mean(rs, side, 'intersect', 100)), missed = rs.filter((r) => r.done[0] && !r.done[1]);
    return { action, scenarios: rs.length, done, problems, clipping, missed: missed.map((r) => ({ name: r.name, problems: r.problems[1] })), parity: !missed.length && done[1] >= done[0] && (problems[1] ?? Infinity) <= (problems[0] ?? Infinity) && noWorse(clipping) };
  });
}

// the ledge gym, the mantle test: a ledge per height in its own lane, each approached square at every speed from far
// enough back to reach it, the stick let go once on top
export const LEDGES = { from: 0.5, to: 2.2, step: 0.1, speeds: [1.5, 3.5, 6], lane: 4, width: 2, depth: 8, settle: 1.5 };
const LedgeSettings = z.object({
  from: z.number().default(LEDGES.from).meta({ description: 'Lowest ledge, m' }),
  to: z.number().default(LEDGES.to).meta({ description: 'Highest ledge, m' }),
  step: z.number().positive().default(LEDGES.step).meta({ description: 'Height step between ledges, m' }),
  speeds: z.array(z.number().positive()).default(LEDGES.speeds).meta({ description: 'Approach speeds, m/s' }),
  lane: z.number().positive().default(LEDGES.lane).meta({ description: 'Lane spacing, m' }),
  width: z.number().positive().default(LEDGES.width).meta({ description: 'Ledge width, m' }),
  depth: z.number().positive().default(LEDGES.depth).meta({ description: 'Ledge depth, m: room to land and stop on top' }),
  settle: z.number().positive().default(LEDGES.settle).meta({ description: 'Seconds the stick is let go at the end' }),
});
// metres from the start to the face: room to reach full speed at a runner's 4 m/s^2 and hold it 1.5 s
export const runUp = (speed) => 2 + speed * 1.5 + speed ** 2 / 8;
export const heights = ({ from, to, step }) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => +(from + i * step).toFixed(3));

defineGenerator({
  name: 'ledges', describe: 'Ledges from 0.5 to 2.2 m in 10 cm steps at three approach speeds: the mantle test', settings: LedgeSettings,
  make: (s) => {
    const hs = heights(s), laneX = (i) => +((i - (hs.length - 1) / 2) * s.lane).toFixed(3);
    const boxes = hs.map((h, i) => ({ name: `ledge ${h.toFixed(1)}`, x: laneX(i), z: s.depth / 2, width: s.width, depth: s.depth, height: h, yaw: 0, tags: ['ledge', 'mantle'] }));
    const scenarios = hs.flatMap((h, i) => s.speeds.map((v) => ({
      id: `ledge-${h.toFixed(1)}-${v}`, name: `ledge ${h.toFixed(1)} m at ${v} m/s`, start: [laneX(i), 0, -runUp(v)], heading: 0,
      legs: [[+((runUp(v) + 1.5) / v + 1).toFixed(2), [0, v], { freerun: 1 }], [s.settle, [0, 0], { freerun: 1 }]],
      want: { moves: { 'step|onto|climb|mantle': 1 }, base: [+(h - 0.05).toFixed(2), +(h + 0.05).toFixed(2)] },
    })));
    return { level: { boxes, start: [laneX(0), 0, -runUp(s.speeds[0])] }, scenarios };
  },
});

// the gym's results for one runtime, from its tracks by scenario id, judged in its level's World
export const runOf = (gym, runtime, tracks, error, world = null) => ({
  at: new Date().toISOString(), runtime, ...(error ? { error } : {}),
  scenarios: Object.fromEntries(gym.scenarios.filter((s) => tracks[s.id]).map((s) => [s.id, summarize(tracks[s.id], s, gym.limits, world)])),
});
