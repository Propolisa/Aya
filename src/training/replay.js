// A training run acted out again as events (events.js), for the Training editor until the live stream exists and as a
// way to see a built model's space form: the pipeline's own steps (src/training/cluster.js: PCA by subspace iteration,
// k-means and its silhouette sweep) run for real on a corpus's cycles, each pass said as it settles; the clips, phases,
// basis, field, moves and taxonomy labels come from what the corpus holds. A corpus: { id, sets, skeleton, clips: [{ id,
// set, frames, key, pose, keep, repair, flags, skipped, curve }], cycles: { clip, period, speed, features, harmonic, kind },
// moves: [{ clip, kind, point, span }], basis, field, taxonomy (src/corpus/taxonomy/run.mjs's report) }.
import { pca, kmeans, silhouette } from './cluster.js';
import { labelsOf } from './taxonomy.js';

// (ms of replay time each kind of step takes; the clips arrive over READ)
const READ = 6000, PASS = 220, SWEEP = 260, SAMPLE = 600, MAX_K = 12;
// (the passes said while the PCA settles: the first few one by one, then ever further apart)
const said = (it) => it < 6 || Math.abs(Math.log(it / 6) / Math.log(1.35) % 1) < 0.08;

// (emit: each event as it is made, for a run said while it is acted out)
export function reenact(corpus, emit = () => {}) {
  const out = [], { clips, cycles } = corpus; let t = 0;
  const say = (kind, fields) => { const e = { kind, t: Math.round(t), ...fields }; out.push(e); emit(e); };
  const stage = (name, run) => { const t0 = t; say('stage', { stage: name, state: 'start' }); run(); say('stage', { stage: name, state: 'end', ms: Math.round(t - t0), done: 1 }); };
  say('run', { id: corpus.id, sets: corpus.sets, clips: clips.length, skeleton: corpus.skeleton, settings: { replay: corpus.label } });

  const judged = clips.some((c) => c.keep || c.flags || c.skipped);
  stage('analyse', () => clips.forEach((c, index) => {
    t = (index / clips.length) * READ;
    const base = { id: c.id, set: c.set, index, of: clips.length, frames: c.frames };
    if (judged) say('clip', { ...base, stage: 'clean', keep: c.keep, repair: c.repair, flags: c.flags, skipped: c.skipped });
    if (c.skipped) return;
    say('clip', { ...base, stage: 'analyse', ...(c.pose && { pose: { fps: c.pose.length / (c.period ?? 1), frames: c.pose } }) });
    if (c.curve) say('fit', { id: c.id, cycles: c.cycles ?? [], curve: c.curve });
  }));
  t = READ;

  if (cycles.harmonic) stage('phase', () => synchronise(cycles.harmonic, (fields) => { t += PASS / 2; say('phase', fields); }));
  if (corpus.basis) stage('basis', () => { t += 300; say('basis', corpus.basis); });

  const ids = Array.from(cycles.features, (_, i) => i), names = ids.map((i) => clips[cycles.clip[i]].id), spans = cycles.spans.flat();
  let map = null;
  stage('map', () => {
    const F = cycles.features, D = F[0].length, mean = new Float64Array(D); F.forEach((f) => f.forEach((x, j) => (mean[j] += x / F.length)));
    const project = (V) => { const xy = new Float32Array(2 * F.length); F.forEach((f, i) => { for (let e = 0; e < 2; e++) { let s = 0; for (let j = 0; j < D; j++) s += (f[j] - mean[j]) * V[e][j]; xy[2 * i + e] = s; } }); return xy; };
    let first = true;
    const pass = (V, it) => { if (!said(it)) return; t += PASS; say('points', { dims: 2, iteration: it, coords: Array.from(project(V)), ...(first && { ids, clips: names, spans }) }); first = false; };
    const fit = pca(F, Math.min(8, D), pass), explained = fit.values.map((v) => v / fit.total);
    t += PASS; say('points', { dims: 2, iteration: -1, coords: Array.from(project(fit.vectors)), explained, ...(first && { ids, clips: names, spans }), ...(cycles.speed && { speed: Array.from(cycles.speed, (v) => +v.toFixed(2)) }) });
    map = { fit, mean, project: (c) => [0, 1].map((e) => c.reduce((s, x, j) => s + (x - mean[j]) * fit.vectors[e][j], 0)), xy: project(fit.vectors) };
  });

  const moves = corpus.moves ?? [], markNames = moves.map((m) => clips[m.clip].id);
  if (moves.length) { t += PASS; say('marks', { dims: 2, coords: moves.flatMap((m) => map.project(m.point)), kinds: moves.map((m) => m.kind), clips: markNames, spans: moves.flatMap((m) => m.span) }); }
  stage('actions', () => findActions(map, cycles, say, (dt) => (t += dt)));
  if (corpus.taxonomy) stage('labels', () => { t += PASS; say('labels', labelsOf(corpus.taxonomy, names, cycles.spans, markNames, moves.map((m) => m.span))); });
  if (corpus.field) stage('model', () => { t += 600; say('field', { dims: 2, width: corpus.field.width, centres: corpus.field.centres.flatMap(map.project) }); });
  say('done', { ok: true, ms: Math.round(t) });
  return out;
}

// every cycle on one canonical phase, as training puts them (training/fit.js canonicalPhase): the leading
// eigenvector of H = Z Z^H by power iteration from all ones. Said for an even sample: each one's clock (the phase of its
// strongest channel's first harmonic, as recorded) once, then each pass's correction to it; clock less correction is the
// moment of the stride it starts at once set to the shared phase
function synchronise({ re, im }, say, passes = 40) {
  const n = re.length, C = re[0].length, m = Math.min(n, SAMPLE), sample = Array.from({ length: m }, (_, k) => Math.floor(k * n / m));
  const power = Array.from({ length: C }, (_, c) => re.reduce((a, r, j) => a + r[c] ** 2 + im[j][c] ** 2, 0)), strongest = power.indexOf(Math.max(...power));
  const clock = sample.map((i) => +Math.atan2(im[i][strongest], re[i][strongest]).toFixed(4));
  let vr = new Float64Array(n).fill(1), vi = new Float64Array(n);
  say({ iteration: 0, of: passes, clock, phases: sample.map(() => 0) });
  for (let it = 1; it <= passes; it++) {
    const wr = new Float64Array(C), wi = new Float64Array(C);
    for (let j = 0; j < n; j++) for (let c = 0; c < C; c++) { wr[c] += re[j][c] * vr[j] + im[j][c] * vi[j]; wi[c] += re[j][c] * vi[j] - im[j][c] * vr[j]; }
    const nr = new Float64Array(n), ni = new Float64Array(n); let l = 0;
    for (let i = 0; i < n; i++) { let r = 0, q = 0; for (let c = 0; c < C; c++) { r += re[i][c] * wr[c] - im[i][c] * wi[c]; q += re[i][c] * wi[c] + im[i][c] * wr[c]; } nr[i] = r; ni[i] = q; l += r * r + q * q; }
    l = Math.sqrt(l) || 1; let change = 0;
    for (let i = 0; i < n; i++) { nr[i] /= l; ni[i] /= l; change += (nr[i] - vr[i]) ** 2 + (ni[i] - vi[i]) ** 2; }
    vr = nr; vi = ni;
    const phases = sample.map((i) => +Math.atan2(vi[i], vr[i]).toFixed(4));
    say({ iteration: it, of: passes, change: +Math.sqrt(change).toExponential(3), phases, ...(it === passes && { agreement: +agreement(clock.map((c, k) => c - phases[k])).toFixed(4) }) });
  }
}
// how closely the phases agree: the length of their mean direction, 1 when all are one
const agreement = (phases) => Math.hypot(phases.reduce((a, p) => a + Math.cos(p), 0), phases.reduce((a, p) => a + Math.sin(p), 0)) / phases.length;

// the actions as training finds them (train.js findActions): a k-means for each count, the best silhouette whose every
// cluster holds 2% of the cycles; then the chosen count's passes, and each action named by what most of its cycles are
function findActions(map, cycles, say, wait) {
  const P = map.fit.points, n = P.length; let best = null, any = null;
  for (let k = 2; k <= Math.min(MAX_K, n >> 3); k++) {
    const r = kmeans(P, k, 7 + k), sizes = Array.from({ length: k }, (_, j) => r.lab.filter((l) => l === j).length), s = silhouette(P, r.lab);
    const accepted = Math.min(...sizes) >= Math.max(3, n * 0.02);
    if (!any || s > any.s) any = { k, s };
    if (accepted && (!best || s > best.s)) best = { k, s };
    wait(SWEEP); say('sweep', { k, silhouette: +s.toFixed(4), smallest: Math.min(...sizes), accepted });
  }
  const { k, s } = best ?? any ?? { k: 1, s: 0 };
  const starts = [], r = kmeans(P, k, 7 + k, (lab, _, it, start) => (starts[start] ??= []).push(Uint16Array.from(lab)));
  const passes = starts.find((p) => p.at(-1).every((l, i) => l === r.lab[i])) ?? [];
  passes.forEach((labels, iteration) => { wait(PASS); say('clusters', { k, iteration, labels: Array.from(labels) }); });
  wait(PASS); say('clusters', { k, silhouette: +s.toFixed(4), labels: r.lab });
  wait(PASS); say('actions', { actions: Array.from({ length: k }, (_, id) => actionOf(id, r.lab, map.xy, cycles)) });
}
function actionOf(id, labels, xy, cycles) {
  const members = labels.flatMap((l, i) => (l === id ? [i] : [])), counts = new Map();
  for (const i of members) counts.set(cycles.kind[i], (counts.get(cycles.kind[i]) ?? 0) + 1);
  const [[top, most], second] = [...counts].sort((a, b) => b[1] - a[1]);
  const mean = (f) => members.reduce((a, i) => a + f(i), 0) / members.length;
  return { id, name: second && second[1] >= most * 0.4 ? `${top}/${second[0]}` : top, members: members.length, period: +Math.exp(mean((i) => Math.log(cycles.period[i]))).toFixed(3), map: [mean((i) => xy[2 * i]), mean((i) => xy[2 * i + 1])] };
}
