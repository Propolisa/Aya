// Source clips through the checks: a clip's frames (src/corpus/analysis.js: { root, q } on its skeleton) as a track,
// every source check judged, and a decision what of it the corpus keeps, kept conservative so motion that is only
// unusual stays as recorded: a transient at either end trimmed with a margin, a short pop (a pose that leaves and comes
// back) repaired by interpolating across it, everything else flagged. A decision is data
// ({ keep, repair, weights, exclude, by }); the owner's, where one is kept with the clip's review, stands over the checks'.
// A flagged span is kept with its joints' weights lowered (src/corpus/weights.js).
import { z } from 'zod';
import { judge } from './reading.js';
import './source.js';
import './pose.js';
import { worldPose } from '../corpus/analysis.js';
import { WEIGHT } from '../corpus/weights.js';
export { cleaned } from '../corpus/clean.js';
import { checks } from './registry.js';
import { HUMAN_ADULT, priorOf } from './priors.js';
import { POSE_NAMES, distanceAt } from './pose.js';

export const CLIP_CHECKS = ['transient', 'pop', 'flip', 'teleport', 'joint-speed', 'rom', 'covariance', 'frozen', 'drift'];
const TRIMMED = new Set(['transient']), REPAIRED = new Set(['pop']);
// each check's reading at its limit in the unit a person reads it in (its scores are over that limit, 1 fires)
const SCALES = {
  transient: [() => 1, '× own rate'], pop: [() => 1, '× own rate'], flip: [(s) => s.angle, '°/frame'], teleport: [(s) => priorOf(s.prior).root.speed, 'm/s'],
  'joint-speed': [() => 1, '× limit'], rom: [() => 1, '× range'], covariance: [(s) => distanceAt(s.percentile), 'σ'], frozen: [(s) => s.least, 'frames'], drift: [(s) => s.limit, 'm/s'],
};
export const scaleOf = (id) => { const [at, unit] = SCALES[id]; return { limit: at(checks.get(id).settings.parse({})), unit }; };

export const Policy = z.object({
  margin: z.number().nonnegative().default(0.1).meta({ description: 'Kept clear of a trimmed problem, s' }),
  edge: z.number().nonnegative().default(0.5).meta({ description: 'A problem beginning this near an end is trimmed away with it, s' }),
  trim: z.number().positive().default(1).meta({ description: 'Most trimmed from either end, s: a longer problem is flagged' }),
  repair: z.number().positive().default(0.2).meta({ description: 'Longest pop, flip or teleport repaired by interpolating across it, s' }),
  repairs: z.number().int().nonnegative().default(6).meta({ description: 'Most repairs in a clip: more is how its source is, flagged instead' }),
  shortest: z.number().positive().default(0.5).meta({ description: 'Least left once trimmed, s: a clip trimmed shorter stays whole, flagged' }),
});
const Span = z.tuple([z.number().int(), z.number().int()]);
export const Decision = z.object({
  keep: Span.meta({ description: 'Frames kept, from and to (exclusive)' }),
  repair: z.array(Span).default([]).meta({ description: 'Frames rebuilt from either side, each from and to (inclusive)' }),
  weights: z.array(z.tuple([z.number().int(), z.number().int(), z.number().min(0).max(1), z.array(z.string()).optional()])).default([])
    .meta({ description: "Frames whose joints count less as real data, each from and to (inclusive), the weight and the bones (all when none): flagged spans and the owner's mask" }),
  exclude: z.boolean().default(false).meta({ description: 'Left out of the corpus' }),
  by: z.enum(['checks', 'owner']).default('checks'),
});

// a clip's frames as a track the checks read: world joints and rotations (x, y, z, w) each frame, the bones its source
// did not measure at rest, as the analysis takes them
export function clipTrack(frames, skel, fps) {
  const rest = [1, 0, 0, 0], unmeasured = new Set(frames.unmeasured ?? []), off = [...unmeasured];
  return { names: skel.names, parents: skel.parents, frames: frames.map((f) => {
    const { at, rot } = worldPose(unmeasured.size ? { ...f, q: f.q.map((q, b) => (unmeasured.has(b) ? rest : q)) } : f, skel);
    return { dt: 1 / fps, at: f.root, joints: at, rotations: rot.map(([w, x, y, z]) => [x, y, z, w]), unmeasured: off };
  }) };
}

// what the corpus keeps of a clip of n frames given its problem spans (each with its check)
export function decide(spans, n, policy, fps) {
  const { margin, edge, trim, repair, repairs, shortest } = Policy.parse(policy ?? {}), s = (v) => Math.round(v * fps), most = Math.min(s(trim), n / 2);
  let from = 0, to = n;
  for (const p of spans.filter((x) => TRIMMED.has(x.check))) {
    if (p.from <= s(edge) && p.to < most) from = Math.max(from, Math.min(n, p.to + 1 + s(margin)));
    else if (p.to >= n - 1 - s(edge) && n - p.from <= most) to = Math.min(to, Math.max(0, p.from - s(margin)));
  }
  // (only its owner leaves a clip out: one the trims would leave too short is kept whole)
  if (to - from < s(shortest)) [from, to] = [0, n];
  const inside = spans.filter((p) => p.to >= from && p.from < to), short = inside.filter((p) => REPAIRED.has(p.check) && p.to - p.from + 1 <= s(repair) && p.from > from && p.to < to - 1);
  const fixed = short.length <= repairs ? short : [];
  // (what else a repair covers is its symptom: a turn into the frame after it reads the repaired frame too)
  const mended = (p) => fixed.some((r) => p.from >= r.from && p.to <= r.to + 1);
  const flagged = inside.filter((p) => !mended(p) && !TRIMMED.has(p.check));
  const weights = flagged.map((p) => [Math.max(from, p.from), Math.min(to - 1, p.to), WEIGHT.flagged, ...(p.joints?.length ? [p.joints] : [])]);
  const decision = { keep: [from, to], repair: fixed.map((p) => [p.from, p.to]), weights, exclude: false, by: 'checks' };
  return { decision, flagged: inside.filter((p) => !mended(p)) };
}

// the checks' cache signature: each check's version and settings, the prior and the policy
export const signature = (policy = {}) => JSON.stringify([CLIP_CHECKS.map((id) => [id, checks.get(id).version ?? 1, checks.get(id).settings.parse({})]), HUMAN_ADULT, Policy.parse(policy)]);

// a clip judged: every problem span (with its check), each check's worst reading over its limit and sparkline (with
// `series`, its reading over the limit every frame too), the checks' decision and a grade: clean, fixed (trimmed or
// repaired, nothing left), flagged, or excluded
export function judgeClip(frames, skel, { fps = 30, policy, series = false } = {}) {
  const judged = judge(clipTrack(frames, skel, fps), CLIP_CHECKS.map((id) => ({ id })));
  const spans = Object.entries(judged).flatMap(([check, r]) => r.spans.map((p) => ({ check, ...p }))).sort((a, b) => a.from - b.from);
  const { decision, flagged } = decide(spans, frames.length, policy, fps), checked = Object.fromEntries(Object.entries(judged).map(([id, { summary: { spans, over, ...scores } }]) => [id, series ? { ...scores, over } : scores]));
  return { frames: frames.length, spans, checks: checked, decision, grade: gradeOf(decision, flagged, frames.length) };
}
export const gradeOf = (decision, flagged, n) => (decision.exclude ? 'excluded' : flagged.length ? 'flagged' : decision.keep[0] > 0 || decision.keep[1] < n || decision.repair.length ? 'fixed' : 'clean');

// each joint's disagreement each frame, as the player colours bones: its share of the covariance distance (RMS
// deviations) and its range of motion over its limit, J values a frame each
export function jointExcess(frames, skel, fps = 30) {
  const track = clipTrack(frames, skel, fps), skeleton = { names: skel.names, parents: skel.parents }, J = skel.names.length, n = frames.length;
  const cov = checks.get('covariance').read({}), rom = checks.get('rom').read(checks.get('rom').settings.parse({}));
  const covariance = new Float32Array(n * J), range = new Float32Array(n * J), at = new Map(POSE_NAMES.map((name, k) => [k, skel.names.indexOf(name)]));
  track.frames.forEach((f, i) => {
    const frame = { ...f, skeleton }, c = cov(frame), r = rom(frame);
    if (c) c.joints.forEach((v, k) => { const j = at.get(k); if (j >= 0) covariance[i * J + j] = Math.sqrt(Math.max(0, v) * POSE_NAMES.length); });
    if (r) r.over.forEach(([x], j) => (range[i * J + j] = x));
  });
  return { J, covariance, range };
}
