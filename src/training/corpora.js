// Corpora to act a run out on (replay.js): a built model's cycles, or a synthetic corpus of any size (for scale and the
// quality pass's look until a live run brings real decisions).
import { readModel, loadModel, SOURCE_FIELDS } from '../motion/model.js';
import { Body } from '../motion/synth.js';
import { K } from '../corpus/analysis.js';
import { ROOT } from '../motion/body.js';

// (frames of a clip's pose: one cycle at this many phases)
const PHASES = 12, FPS = 30;
// the set of a clip a model names without its file, by the label its name starts with (src/corpus/corpus.js)
const PREFIX = { ACCAD: 'accad', HOLD: 'hold', CMU: 'cmu', PARC: 'parc', Parkour: 'parkour', ABM: 'abm', Generated: 'generated', Dijon: 'dijon', Bath: 'bath', Dorn: 'dorn' };
// a seeded generator: the same corpus every time
const random = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

// a cycle record (learned/records.js) as channel values at phase th: its mean and each basis term's harmonic
export function channelsAt(coeffs, at, C, terms, th) {
  const x = Float64Array.from({ length: C }, (_, c) => coeffs[at + 1 + c]);
  terms.forEach(([k, c], t) => { x[c] += coeffs[at + 1 + C + 2 * t] * Math.cos((k + 1) * th) - coeffs[at + 2 + C + 2 * t] * Math.sin((k + 1) * th); });
  return x;
}

// a built model's corpus: its clips (set from each one's library key), its cycles at their latent points with their
// spans, periods, speeds, model actions and first harmonics (their phases scrambled, as recorded cycles start anywhere:
// the synchronisation finds them again), its moves at their latent points, each clip's first cycle as the model stores
// it for a pose, and the covariance field
export function modelCorpus(bytes, id = 'model') {
  const { header, arrays } = readModel(bytes), m = loadModel(bytes), { cycles, terms, channels: C, dims } = m;
  const from = arrays[header.sources.buffer], { clips: names, keys = [] } = header.sources, rnd = random(11);
  const atomOf = (slot) => cycles.atoms[slot], span = (atom) => [from[SOURCE_FIELDS * atom + 1], from[SOURCE_FIELDS * atom + 2]];
  const clips = names.map((name, c) => ({ id: name, set: keys[c]?.split('/')[0] ?? PREFIX[name.split(' ')[0]] ?? 'unknown', frames: 0 }));
  for (let a = 0; a < from.length / SOURCE_FIELDS; a++) { const c = clips[from[SOURCE_FIELDS * a]]; c.frames = Math.max(c.frames, Math.ceil(from[SOURCE_FIELDS * a + 2] * FPS)); }
  const n = cycles.count, clip = Int32Array.from({ length: n }, (_, j) => from[SOURCE_FIELDS * atomOf(j)]), kind = new Array(n).fill('styled');
  for (const a of m.actions) for (const j of a.cycles) kind[j] = a.id;
  const first = terms.flatMap(([k], t) => (k === 0 ? [t] : [])), at = (j) => j * cycles.stride;
  const harmonic = { re: [], im: [] };
  for (let j = 0; j < n; j++) {
    const p = rnd() * 2 * Math.PI, cp = Math.cos(p), sp = Math.sin(p), r = first.map((t) => cycles.coeffs[at(j) + 1 + C + 2 * t]), i = first.map((t) => cycles.coeffs[at(j) + 2 + C + 2 * t]);
    harmonic.re.push(Float64Array.from(r, (v, q) => v * cp - i[q] * sp)); harmonic.im.push(Float64Array.from(r, (v, q) => v * sp + i[q] * cp));
  }
  const body = new Body({ ...m.skeleton, offsets: m.skeleton.rest }), seen = new Set();
  for (let j = 0; j < n; j++) {
    if (seen.has(clip[j])) continue; seen.add(clip[j]);
    clips[clip[j]].pose = Array.from({ length: PHASES }, (_, f) => body.fk(channelsAt(cycles.coeffs, at(j), C, terms, 2 * Math.PI * f / PHASES), [0, 0, 0]).at.flat().map((v) => +v.toFixed(3)));
    clips[clip[j]].period = Math.exp(cycles.coeffs[at(j)]);
  }
  const energy = terms.map((_, t) => { let e = 0; for (let j = 0; j < n; j++) e += cycles.coeffs[at(j) + 1 + C + 2 * t] ** 2 + cycles.coeffs[at(j) + 2 + C + 2 * t] ** 2; return e; });
  const total = energy.reduce((a, e) => a + e, 0) || 1;
  return {
    id, label: `the ${id} model's cycles`, sets: [...new Set(clips.map((c) => c.set))], clips,
    skeleton: { names: m.skeleton.names, parents: m.skeleton.parents },
    cycles: { clip, kind, speed: Float64Array.from({ length: n }, (_, j) => Math.hypot(cycles.coeffs[at(j) + 1 + ROOT.forward], cycles.coeffs[at(j) + 1 + ROOT.side])), features: Array.from({ length: n }, (_, j) => Float64Array.from(cycles.points.subarray(j * dims, j * dims + dims))), period: Float64Array.from({ length: n }, (_, j) => Math.exp(cycles.coeffs[at(j)])), spans: Array.from({ length: n }, (_, j) => span(atomOf(j))), harmonic },
    moves: m.moves.map((mv) => ({ clip: from[SOURCE_FIELDS * mv.atom], kind: mv.kind, point: Float64Array.from(mv.point), span: span(mv.atom) })),
    basis: { tau: header.pipeline.basis?.settings?.tau ?? 0.95, kept: terms.length, of: C * K, shares: energy.map((e) => +(e / total).toFixed(5)).sort((a, b) => b - a) },
    field: { width: m.covariance.width, centres: m.covariance.anchors.map((a) => Array.from(a.centre)) },
  };
}

// a synthetic corpus of n clips over a few sets: kinds as blobs in a D-dimensional space, a quality pass's decisions at
// rates like a real corpus's, and first harmonics a phase apart; for scale, never for judging the pipeline
const KINDS = ['walk', 'run', 'turn', 'idle', 'vault', 'strafe'], SETS = ['100style', 'hold', 'cmu', 'parkour'], D = 10, HARMONICS = 6;
export function syntheticCorpus(n = 10000, seed = 7) {
  const rnd = random(seed), gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const centres = KINDS.map(() => Array.from({ length: D }, () => gauss() * 3)), shape = Array.from({ length: HARMONICS }, () => gauss());
  const clips = [], clip = [], kind = [], features = [], period = [], spans = [], re = [], im = [];
  for (let c = 0; c < n; c++) {
    const frames = 90 + Math.floor(rnd() * 600), r = rnd(), cut = Math.floor(rnd() * 20) + 3;
    const quality = r < 0.005 ? { skipped: 'unreadable', flags: ['teleport'] } : r < 0.02 ? { flags: ['joint-speed'], keep: [0, frames] } : r < 0.06 ? { keep: [cut, frames], repair: [] } : r < 0.08 ? { keep: [0, frames], repair: [[frames >> 1, (frames >> 1) + 3]] } : { keep: [0, frames] };
    clips.push({ id: `synthetic ${c}`, set: SETS[c % SETS.length], frames, ...quality });
    if (quality.skipped) continue;
    for (let k = 1 + Math.floor(frames / 300); k > 0; k--) {
      const g = Math.floor(rnd() * KINDS.length), p = rnd() * 2 * Math.PI;
      clip.push(c); kind.push(KINDS[g]); period.push(0.6 + g * 0.15 + rnd() * 0.1); spans.push([k * 2, k * 2 + period.at(-1)]);
      features.push(Float64Array.from(centres[g], (v) => v + gauss()));
      re.push(Float64Array.from(shape, (v) => v * Math.cos(p) + gauss() * 0.2)); im.push(Float64Array.from(shape, (v) => v * Math.sin(p) + gauss() * 0.2));
    }
  }
  return { id: `synthetic-${n}`, label: `a synthetic corpus of ${n} clips`, sets: SETS, clips, skeleton: null, cycles: { clip: Int32Array.from(clip), kind, features, period: Float64Array.from(period), spans, harmonic: { re, im } }, basis: null, field: null };
}
