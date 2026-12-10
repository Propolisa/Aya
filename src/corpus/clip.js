// One clip's analysis, run by training's Node workers (src/training/pipeline):
// its bone rotations summed for the corpus mean, then its cycles and events measured against that mean.
import { FPS, SCANS, readBvh, skeletonOf, localRotations, STRENGTH, PERIODS, REPEAT_LOSS, tracks, autocorrelation, periodOf, harmonicFit, runCycle, controlLabel, facingYaw, offHeading, eventsOf } from './analysis.js';
import { targetSkeleton, retarget, PARC_FORMAT, RETARGETED } from './retarget.js';
import { LICENCES } from './licences.js';
import { weightsOf, spanWeight } from './weights.js';
// (terrains: per set in PARC's format, each clip's boxes)
let skel = null; const terrains = {};
// a clip's frames at FPS, within its cut (HOLD and CMU through the retarget, HOLD's props riding on its frames: frame.props);
// text: its file's text, when the caller has read it already
// (kimodo's takes, the generator's output before any is kept, read as the generated set, given the head end the retarget
// aims along: the generator's head ends in a jaw and eyes)
export const KIMODO = 'kimodo';
export const withHeadEnd = (text) => text.replace(/(JOINT Head\s*\{\s*OFFSET [^\n]*\n\s*CHANNELS [^\n]*\n)(\s*)/, (_, head, pad) => `${head}${pad}End Site\n${pad}{\n${pad}\tOFFSET 0 0.15 0\n${pad}}\n${pad}`);
export const sourcePath = ({ name, set, file }) => (RETARGETED.has(set) || set === KIMODO ? `/data/${set}/${file}` : `/data/100style/${name}.bvh`);
export async function readClip(clip, text) {
  const { set, file, cut } = clip; let f;
  text ??= await (await fetch(sourcePath(clip))).text();
  if (set === KIMODO) f = retarget(withHeadEnd(text), skel ??= await targetSkeleton(), FPS, 'generated').frames;
  else if (RETARGETED.has(set)) {
    skel ??= await targetSkeleton(); const boxes = PARC_FORMAT.has(set) ? (terrains[set] ??= await (await fetch(`/data/${set}/props.json`)).json())[file.replace('.bvh', '')]?.boxes : null;
    f = retarget(text, skel, FPS, set, boxes).frames;
  }
  else {
    const bvh = readBvh(text); skel ??= skeletonOf(bvh.joints);
    const every = Math.round(1 / bvh.frameTime / FPS); f = localRotations(bvh, every).slice(cut ? Math.floor(cut[0] / every) : 0, cut ? Math.floor(cut[1] / every) : undefined);
  }
  return setWeighted(f, set); // (not kept between passes: the whole corpus's frames would not fit in memory)
}
// a clip's frames with its set's weight on every joint (licences.js), where it has one
export function setWeighted(frames, set) {
  const weight = LICENCES[set === KIMODO ? 'generated' : set ?? '100style']?.weight;
  if (weight !== undefined) frames.weights = weightsOf(frames).map((w) => w * weight);
  return frames;
}
export const align = (sums, q) => { const sign = sums[0] * q[0] + sums[1] * q[1] + sums[2] * q[2] + sums[3] * q[3] < 0 ? -1 : 1; for (let k = 0; k < 4; k++) sums[k] += q[k] * sign; };

// a stretch's grade: the root's rise over the ground it covered (0 for one that stays put, such as a stance)
const gradeOf = (X, start, end) => {
  const a = Math.round(start * FPS), b = Math.min(X.length - 1, Math.round(end * FPS)); let d = 0;
  for (let i = a; i < b; i++) d += Math.hypot(X[i][0], X[i][1]) / FPS;
  return d > 0.5 ? (X.height[b] - X.height[a]) / d : 0;
};
const PART = 2; // windows in a part
// whether frames [s, s + n) stand still: the root's mean travel under STILL m/s, and no move (a reach, a turn) made
const STILL = 0.05, still = (X, s, n, moves) => {
  let d = 0; for (let i = s; i < s + n; i++) d += Math.hypot(X[i][0], X[i][1]);
  return d / n < STILL && !moves.some((e) => e.takeoff < (s + n) / FPS && e.landing > s / FPS);
};
// one scan's cyclic windows and runs over the stretches no earlier cycle covers: each window's autocorrelation and period
// within the scan's range, refined by the harmonic fit (the period whose fit explains the most within 5%, then the
// shortest of it, its half and its third that explains nearly as much: a run of several strides fits as well at one
// stride, a true stride loses its left-right difference at half); runs of the scan's minimum length whose periods agree
// within 15% become cycles
function scanCycles(X, scan, weight, earlier, moves) {
  const win = Math.round(scan.window * FPS), hop = Math.round(scan.hop * FPS), windows = [], free = (t) => !earlier.some((c) => t + scan.window > c.start && t < c.end);
  for (let s = 0; s + win <= X.length; s += hop) {
    if (!free(s / FPS)) continue;
    const ac = autocorrelation(X, s, win, weight), { period, strength } = periodOf(ac, scan.periods), w = { start: s / FPS, length: scan.window, period, strength, ac: Array.from(ac.subarray(0, Math.min(ac.length, Math.round(2.6 * FPS))), (x) => Math.round(x * 1000) / 1000) };
    if (strength > STRENGTH) {
      const refine = (T) => { let best = null; for (let f = 0.95; f <= 1.0501; f += 0.01) { const fit = harmonicFit(X, s, win, T * f, weight); if (!best || fit.explained > best.fit.explained) best = { fit, period: T * f }; } return best; };
      let best = refine(period);
      for (const d of [5, 4, 3, 2]) { if (period / d < PERIODS[0]) continue; const short = refine(period / d); if (short.fit.explained >= best.fit.explained - REPEAT_LOSS) { best = short; break; } }
      Object.assign(w, { period: best.period, explained: best.fit.explained, fit: best.fit });
    } else if (scan === SCANS[0] && still(X, s, win, moves)) {
      // (a still stretch, a neutral stand that barely moves, repeats nothing: held as a loop of the longest period, as
      // games author an idle loop, so standing has its plain pose)
      const fit = harmonicFit(X, s, win, PERIODS[1], weight); Object.assign(w, { period: PERIODS[1], explained: fit.explained, fit, still: true });
    }
    windows.push(w);
  }
  const runs = [];
  for (const w of windows) {
    const last = runs.at(-1), prev = last?.windows.at(-1);
    if (!w.fit) continue;
    if (prev && w.start - prev.start <= scan.hop + 1e-9 && !w.still === !prev.still && Math.abs(w.period - last.period) / last.period < 0.15) { last.windows.push(w); last.period = last.windows.reduce((a, x) => a + x.period, 0) / last.windows.length; }
    else runs.push({ windows: [w], period: w.period });
  }
  // a run's cycle, and its parts (PART windows each, on the run's own clock so they share its phase): the parts keep what
  // a run's average loses, such as a dash's top-speed strides between its start and stop, for navigation to choose from
  const cycles = runs.filter((r) => r.windows.length >= scan.runs).map((r) => {
    const held = r.windows[0].still && { still: true };
    const cycle = { start: r.windows[0].start, end: r.windows.at(-1).start + scan.window, period: r.period, windows: r.windows.length, ...held,
      strength: r.windows.reduce((a, w) => a + w.strength, 0) / r.windows.length, explained: r.windows.reduce((a, w) => a + w.explained, 0) / r.windows.length,
      ...runCycle(r.windows.map((w) => w.fit), weight), control: controlLabel(X, r.windows[0].start, r.windows.at(-1).start + scan.window) };
    const measured = (from, to) => { const weight = spanWeight(X.weights, X.bones, Math.round(from * FPS), Math.min(X.length, Math.round(to * FPS))); return weight && { weight }; };
    Object.assign(cycle, measured(cycle.start, cycle.end));
    cycle.parts = [];
    for (let i = 0; i + PART <= r.windows.length; i += PART) {
      const ws = r.windows.slice(i, i + PART), { mean, re, im } = runCycle(ws.map((w) => w.fit), weight, cycle.ref);
      cycle.parts.push({ start: ws[0].start, period: ws.reduce((a, w) => a + w.period, 0) / ws.length, mean, re, im, control: controlLabel(X, ws[0].start, ws.at(-1).start + scan.window), ...measured(ws[0].start, ws.at(-1).start + scan.window), ...held });
    }
    return cycle;
  });
  return { windows, cycles };
}

// (a flight inside a run is the run's own stride, unless it lasts BOUND s or more: a hop, leap or jump in stride)
const BOUND = 0.3;

// a clip's rotations summed per bone, the hips off the heading as their channel is measured; bones the source did not
// measure add nothing (long: a second or more; shorter than a window still holds events, a jump or a climb)
export function rotationSums(frames, skel) {
  const sums = [], B = skel.names.length, w = weightsOf(frames, B);
  frames.forEach((fr, i) => fr.q.map((q, b) => (b ? q : offHeading(q, facingYaw(fr, skel)))).forEach((q, b) => { if (w[i * B + b] > 0) align((sums[b] ??= [0, 0, 0, 0]), q); }));
  return { long: frames.length >= FPS, sums };
}
// a clip's windows, cycles and events against the corpus mean; preview: what the page draws (a few tracks and one fitted
// window); events outside the cyclic runs (a flight inside a run is the run's own; a still stand holds none)
export function analyseClip(frames, name, skeleton, meanQ, weight, { preview = true, labels = null } = {}) {
  const X = tracks(frames, skeleton, meanQ), windows = [], cycles = [];
  if (labels) X.labels = labels;
  const moves = eventsOf(X);
  for (const scan of SCANS) { const found = scanCycles(X, scan, weight, cycles, moves); windows.push(...found.windows); cycles.push(...found.cycles); }
  cycles.sort((a, b) => a.start - b.start); for (const c of cycles) c.grade = gradeOf(X, c.start, c.end);
  const shown = preview && (windows.find((w) => w.fit) ?? null);
  return { type: 'clip', unmeasured: X.unmeasured, name, frames: X.length, skate: X.skate, events: moves.filter((e) => e.label || e.stop || e.start || (!(e.turn || e.seat || e.reach || e.lift || e.stop) && e.flight >= BOUND) || !cycles.some((c) => !c.still && e.takeoff >= c.start && e.takeoff <= c.end)), windows: windows.map(({ fit, ...w }) => w), cycles,
    preview: shown && { start: shown.start, period: shown.period, fit: shown.fit, tracks: Array.from({ length: Math.round(shown.length * FPS) }, (_, i) => Array.from(X[Math.round(shown.start * FPS) + i])) } };
}
