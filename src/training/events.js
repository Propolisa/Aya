// The training run's event stream: what the pipeline (src/training/pipeline) says as it runs, one JSON object per line
// (NDJSON), served live over Server-Sent Events at /api/train/events and saved with the run (<export>.events.ndjson)
// so a viewer draws a live run and a replay the same way. Every event has { kind, t } (t: ms since the run began).
// Arrays of numbers are plain arrays; points and coordinates are row-major flat lists with their width given.
export const KINDS = {
  run: 'a run began: { id, trains: export|build|learned (the model it makes: the statistical export, the model file of a pipeline, the learned decompressor), sets: [set], clips (count), export (file name), settings: { workers, tolerance, tau } (build: { pipeline: { stage: { method, settings } } }; learned: those of train.py), skeleton: { names, parents } (for clip poses) }',
  stage: 'a stage began or ended: { stage: compile|clean|rotations|obstacles|analyse|taxonomy|phase|basis|map|actions|sequences|prior|slope|export|model (export), analysis|basis|latent|covariance|moves|order|assembled|tiers (build), train|evaluate (learned), state: start|end, ms (end only), cached (end: items reused), done (end: items computed) }',
  clip: 'a clip passed a stage: { stage, id (clip name), set, index, of, ms, cached (bool), frames, flags: [quality flag] , skipped (reason, when left out), keep: [from, to] and repair: [[from, to]] (clean: the frames kept and those rebuilt), pose: { fps, frames: [[joint x, y, z, flat] per frame] } (on run.skeleton, as training read it; for at most a few clips a second) }',
  fit: 'a clip\'s cycles found: { id, cycles: [{ start, end, period, explained, windows }], events (count), curve: { channel, raw: [..], fitted: [..] } (its heaviest track over one window, at most a few clips a second) }',
  phase: 'angular synchronisation: { iteration, of, change (step size of the phase vector), agreement (mean phaseFit, last only), phases: [rad] (the correction each pass makes for an even sample of the cycles, the same sample each pass), clock: [rad] (on the first: the phase of the strongest channel in that sample, as recorded) }',
  basis: 'the significant terms: { tau, kept (count), of (all terms), energy (share kept), shares: [each term\'s share of the energy, largest first] }',
  points: 'cycles in the latent map: { dims, ids: [cycle index], clips: [clip name], coords: [flat, ids.length x dims], explained: [variance share per dim], spans: [flat, start and end s in its clip per id], speed: [m/s per id], iteration, of (a pass while the PCA settles: ids, clips and speed may come on the first or last only) }',
  marks: 'moves (recorded move windows) in the same map: { dims, coords: [flat, moves x dims], kinds: [move kind], clips: [clip name], spans: [flat, start and end s in its clip] }',
  labels: 'the action taxonomy over the map (src/corpus/taxonomy): { types: [{ id, name, group }], points: [type index per cycle, -1 unlabelled], why: [source and why per cycle], marks: [type index per move], markWhy: [..], coverage: { clips, built, gaps: [type id], agreement: { type: { both, metadata, detector } }, types: { id: { name, group, clips, metadata, detector, windows } } } }',
  sweep: 'one k of the k-means sweep: { k, silhouette, smallest (cluster size), accepted (bool) }',
  clusters: 'the chosen clustering: { k, silhouette, labels: [action per cycle, same order as points.ids] }; a k-means pass while it runs: { k, iteration, labels }',
  actions: 'the actions: { actions: [{ id, name, period, members, map: [x, y] }] }',
  anchors: 'the prior\'s anchors: { channels: [index], mean: [..], sd: [..] }',
  styles: 'style directions in the latent space (model build): { origin: [..] (the centre of Neutral), styles: [{ id, direction: [..] }] }',
  field: 'the covariance field\'s anchors in the latent map (model build): { dims, centres: [flat, anchors x dims], width (the kernel\'s, in latent units) }',
  moves: 'one-off moves coded (model build): { method, channels, samples (per channel, as analysed), kinds: [{ kind, count, numbers (mean per move as coded), samples (mean per move as analysed) }] }',
  order: 'which atoms come first (model build): { method, tiers: { tier: atoms }, ranks: [atom position per cycle, same order as points.ids] }',
  tiers: 'the levels written: { tiers: [{ tier, atoms, cycles, moves, bytes, gzip }], source (bytes of the export built from) }',
  learn: 'the losses of a learned network at a step: { step, of, train, test (held out, when a fold is), and each term: latent, reading, feet, test reading, test feet }',
  network: 'a network as it runs: { name, layers: [{ inputs, outputs, activation }], parameters, bytes: { f32, i8 }, runtime: [{ backend, us (per decode), where }] }',
  joints: 'reconstruction error per joint, decoded against the truth over the phases of each cycle: { names, train: [mm], held: [mm] (cycles of the held-out fold, when there is one) }',
  held: 'a cycle decoded against its truth: { pick (median|worst: its error among those judged), id (clip), span: [s, s], held (bool: its fold was left out of training), error (mm, mean over joints), fps, original: [[joint x, y, z, flat] per frame], decoded: [..] }',
  metric: 'a number worth plotting: { name, value, unit }',
  done: 'the run ended: { ok, ms, export, model, error (when not ok), cancelled (bool) }',
};

const start = Date.now();
// an event of a known kind, stamped with its time in the run
export function event(kind, fields = {}, t0 = start) {
  if (!(kind in KINDS)) throw new Error(`unknown training event kind: ${kind}`);
  return { kind, t: Date.now() - t0, ...fields };
}
export const toLine = (e) => `${JSON.stringify(e)}\n`;
export const parseLines = (text) => text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
