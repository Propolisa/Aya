// Motion quality as pure functions of a played track, so any runtime is judged by the same numbers: today's motion
// matching rig, a Pipeline of the new framework, or synthetic frames in a test. The realism measures are the quality
// checks (src/checks), run over the whole track; the course's checks and the recordings played are here.
// A track is { names: joint names, parents, frames }, each frame { dt, at: the root [x, y, z], joints: world [x, y, z] by
// name order, contact: { [joint]: 0 to 1 } (the contact of whichever foot points, ankles or toes, the runtime knows), hands:
// each wrist's height over the surface under it (m, as the recorder's world answers), move: { kind, clip } | null (a move
// playing), row: the gait playing, playing: { set, style, take }, base: the floor under the body }.
import { judge, series, realism, judgedToo, LIMITS } from '../checks/index.js';
import { sum, mean, moveLabel } from '../checks/frames.js';
export { LIMITS, moveLabel };

// which recordings play (dataset, category, take) and how often the motion switches recording, and across datasets or
// categories
export function usage({ frames }) {
  const out = { sets: {}, styles: {}, takes: {}, switches: 0, across: 0, seconds: sum(frames, (f) => f.dt) };
  frames.forEach((f, i) => {
    const p = f.playing; if (!p?.take) return;
    for (const [k, v] of [['sets', p.set], ['styles', p.style], ['takes', p.take]]) out[k][v] = (out[k][v] ?? 0) + 1;
    const q = frames[i - 1]?.playing; if (q?.take && q.take !== p.take) { out.switches++; if (q.set !== p.set || q.style !== p.style) out.across++; }
  });
  return out;
}

// every realism measure of a track in a World (contracts.js, as an engine adapter answers it; none: intersection is not
// judged)
export function measure(track, limits = LIMITS, world = null) {
  return { usage: usage(track), frames: track.frames.length, checks: judge(track, [...realism(limits), ...judgedToo()], world) };
}

// a verdict over the limits: what a player would see
export const problems = (m) => Object.values(m.checks).flatMap((c) => c.problems);

// The course's checks (scripts/course.mjs) on any track: what must happen in a scenario.
// UPRIGHT: m the head must stand over the hips; STAND: m from under the hips each foot may stand in a comfortable stand;
// TOUCHED: m from a thing a wrist must come to touch it
const UPRIGHT = 0.15, STAND = 0.3, TOUCHED = 0.08, EVERYDAY = new Set(['sit', 'stand', 'reach', 'pick', 'put']);

// what a scenario's checks read from its track: the moves played (one per start), where and how high it ends, the head
// over the hips at the least (walking and everyday moves only: a mantle or a roll bends over by design), how far a foot
// ends from under the hips, the highest floor, each target's nearest wrist, and the run's speed kept through its jumps.
// `end` carries what only the runtime knows at the end (held: a move's hold left on the body; crate: where it ended).
export function courseSummary({ names, frames, end = {} }, touches = []) {
  const at = (n) => names.indexOf(n), hips = at('Hips'), head = at('Head'), ankles = ['LeftAnkle', 'RightAnkle'].map(at), wrists = ['RightWrist', 'LeftWrist'].map(at).filter((w) => w >= 0);
  const moves = [], closest = {}, { speed } = series({ names, frames }, [{ id: 'speed' }]), before = [], during = [];
  let upright = Infinity, top = -Infinity;
  frames.forEach((f, i) => {
    const kind = f.move?.kind, playing = moveLabel(f);
    const last = frames[i - 1] ?? {};
    // (a move landed and taken again plays twice)
    if (playing && (playing !== moveLabel(last) || (last.move?.landed && !f.move.landed))) moves.push([kind, f.move.clip, ...(f.move.rule ? [f.move.rule] : [])]);
    if (i && f.dt > 0) { if (kind === 'jump') during.push(speed[i]); else if (!moves.some(([k]) => k === 'jump')) before.push(speed[i]); }
    top = Math.max(top, f.base ?? -Infinity);
    if (!kind || EVERYDAY.has(kind)) upright = Math.min(upright, f.joints[head][1] - f.joints[hips][1]);
    for (const t of touches) for (const w of wrists) closest[t.name] = Math.min(closest[t.name] ?? Infinity, Math.hypot(f.joints[w][0] - t.x, f.joints[w][1] - t.y, f.joints[w][2] - t.z));
  });
  const last = frames.at(-1), stand = Math.max(...ankles.map((a) => Math.hypot(last.joints[a][0] - last.joints[hips][0], last.joints[a][2] - last.joints[hips][2])));
  const lead = mean(before.slice(-15));
  return { moves, rows: [...new Set(frames.map((f) => f.row))], base: last.base, x: last.at[0], z: last.at[2], closest, upright, stand, top, kept: lead > 0.5 ? mean(during) / lead : null, ...end };
}

const within = (v, r) => !r || (v >= r[0] && v <= r[1]);
// a scenario's problems: `want` as course.mjs reads it ({ moves: { kind (or the Rule that played it): least count }, kinds joined by | count together,
// none, keepSpeed, upright, top, stands, row, touched, crate, base, x, z: [from, to] })
export function courseProblems(got, want) {
  const out = [], count = (k) => got.moves.filter(([kind, , rule]) => k.split('|').some((name) => name === kind || name === rule)).length;
  for (const [k, n] of Object.entries(want.moves ?? {})) if (count(k) < n) out.push(`${k} ${count(k)} of ${n}`);
  // a stop or start of the stick's is the gait's own, not a move
  const traversals = got.moves.filter(([k]) => k !== 'stop' && k !== 'start');
  if (want.none && traversals.length) out.push(`moves played: ${traversals.map(([k, , rule]) => rule ?? k).join(', ')}`);
  if (want.keepSpeed && !(got.kept >= want.keepSpeed)) out.push(`the jumps kept ${((got.kept ?? 0) * 100).toFixed(0)}% of the run's speed`);
  if (!(got.upright > (want.upright ?? UPRIGHT))) out.push(`the head came within ${got.upright.toFixed(2)} m of the hips' height (lying or tumbling)`);
  if (want.top !== undefined && !(got.top >= want.top)) out.push(`the floor rose to ${got.top.toFixed(2)} m at most, not ${want.top}`);
  if (got.held) out.push('a hold of a move on the body (its floor, its travel) is left with no move playing: it hovers off a level');
  if (want.stands && !(got.stand <= STAND)) out.push(`ends with a foot ${got.stand.toFixed(2)} m out from under the hips, not standing (a stride left held)`);
  if (want.row && !got.rows.some((r) => r?.startsWith(want.row))) out.push(`no ${want.row} gait played`);
  if (want.touched && !(got.closest[want.touched] < TOUCHED)) out.push(`${want.touched}: the hand came no nearer than ${(got.closest[want.touched] ?? Infinity).toFixed(2)} m`);
  if (want.crate && !(got.crate && within(got.crate[0], want.crate[0]) && within(got.crate[1], want.crate[1]) && Math.abs(got.crate[2]) < 0.05)) out.push(`the crate is at ${got.crate?.map((v) => v.toFixed(2)).join(', ')}`);
  for (const key of ['base', 'x', 'z']) if (!within(got[key], want[key])) out.push(`${key} ${got[key]?.toFixed(2)} not in ${want[key].join(' to ')}`);
  return out;
}
