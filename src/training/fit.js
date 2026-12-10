// The corpus fit: every cycle on one canonical phase, the significant terms, cycles mapped (PCA) and clustered (k-means,
// silhouette) into actions, each clip's sequences, the body's prior and the slope fit. No page: training runs it in Node too.
import { K } from '../corpus/analysis.js';
import { state, termWeight } from './state.js';
import { pca, kmeans, silhouette, priorOf } from './cluster.js';
import { significantTerms, mapFeatures, featureWeights } from '../corpus/channels.js';
import { bonesOf, channelWeight } from '../corpus/weights.js';

// (what training's event stream shows: an even sample, at most every SHOWN.ms while a step runs; quiet: no stream)
const SHOWN = { phases: 200, points: 2000, dims: 3, terms: 64, ms: 150 }, PHASE_PASSES = 80, quiet = () => {};
const evenly = (n, m) => Array.from({ length: Math.min(n, m) }, (_, k) => Math.floor(k * n / Math.min(n, m)));
const every = (ms) => { let last = -Infinity; return () => { const now = performance.now(); if (now - last < ms) return false; last = now; return true; }; };
const SAMPLE = 2000; // (cycles: what the phase agreement's normaliser and the silhouette are measured on in a large corpus)
// Put every cycle on one canonical phase by angular synchronisation (Singer 2011): each pair's first harmonics, as body
// motion, say how far apart their phases are (the angle of their inner product) and how surely (its size); the leading
// eigenvector of that Hermitian matrix gives every cycle the phase most consistent with all the others, alike cycles
// counting most. Then the same phase is the same moment of the cycle across all of them: no template, no pairs tuned.
export function canonicalPhase(cycles, emit = quiet) {
  const C = state.weight.length, n = cycles.length, zr = new Float64Array(n * C), zi = new Float64Array(n * C);
  cycles.forEach((cy, i) => { const u = channelWeights(cy); let l = 0; for (let c = 0; c < C; c++) { const w = termWeight(0, c, cy.period) * u[c]; zr[i * C + c] = cy.re[0][c] * w; zi[i * C + c] = cy.im[0][c] * w; l += zr[i * C + c] ** 2 + zi[i * C + c] ** 2; } l = Math.sqrt(l) || 1; for (let c = 0; c < C; c++) { zr[i * C + c] /= l; zi[i * C + c] /= l; } });
  // (H = Z Z^H, H_ij = <z_j, z_i>, has rank at most C: H v is Z (Z^H v), O(n C), never the n x n matrix)
  const adjoint = (vr, vi) => { const wr = new Float64Array(C), wi = new Float64Array(C); for (let j = 0; j < n; j++) for (let c = 0; c < C; c++) { const ar = zr[j * C + c], ai = zi[j * C + c]; wr[c] += ar * vr[j] + ai * vi[j]; wi[c] += ar * vi[j] - ai * vr[j]; } return [wr, wi]; };
  const apply = (wr, wi) => { const nr = new Float64Array(n), ni = new Float64Array(n); for (let i = 0; i < n; i++) { let r = 0, m = 0; for (let c = 0; c < C; c++) { const ar = zr[i * C + c], ai = zi[i * C + c]; r += ar * wr[c] - ai * wi[c]; m += ar * wi[c] + ai * wr[c]; } nr[i] = r; ni[i] = m; } return [nr, ni]; };
  let vr = new Float64Array(n).fill(1), vi = new Float64Array(n);
  // (the sample's clock as recorded: the phase of the channel strongest over it)
  const shown = evenly(n, SHOWN.phases), strength = new Float64Array(C); for (const i of shown) for (let c = 0; c < C; c++) strength[c] += Math.hypot(zr[i * C + c], zi[i * C + c]);
  const strongest = strength.indexOf(Math.max(...strength)), clock = shown.map((i) => +Math.atan2(zi[i * C + strongest], zr[i * C + strongest]).toFixed(3));
  for (let it = 0; it < PHASE_PASSES; it++) {
    const [nr, ni] = apply(...adjoint(vr, vi)); let l = 0; for (let i = 0; i < n; i++) l += nr[i] ** 2 + ni[i] ** 2; l = Math.sqrt(l) || 1;
    let change = 0; for (let i = 0; i < n; i++) change += (nr[i] / l - vr[i]) ** 2 + (ni[i] / l - vi[i]) ** 2;
    vr = nr.map((x) => x / l); vi = ni.map((x) => x / l);
    emit('phase', { iteration: it + 1, of: PHASE_PASSES, change: Math.sqrt(change), phases: shown.map((i) => +Math.atan2(vi[i], vr[i]).toFixed(3)), ...(it === 0 && { clock }) });
  }
  // how well each agrees with the rest once all are phased: |sum_j H_ij e^(-i phi_j)| (again through Z) over sum_j |H_ij|,
  // that sum estimated on an even sample of SAMPLE cycles
  const phi = Array.from({ length: n }, (_, i) => Math.atan2(vi[i], vr[i]));
  const [agree, agreeI] = apply(...adjoint(phi.map(Math.cos), phi.map((x) => -Math.sin(x))));
  const step = Math.max(1, Math.ceil(n / SAMPLE)), sample = Array.from({ length: Math.ceil(n / step) }, (_, k) => k * step);
  cycles.forEach((cy, i) => {
    let all = 0; for (const j of sample) { let r = 0, m = 0; for (let c = 0; c < C; c++) { const ar = zr[i * C + c], ai = zi[i * C + c], br = zr[j * C + c], bi = zi[j * C + c]; r += ar * br + ai * bi; m += ai * br - ar * bi; } all += Math.hypot(r, m); }
    cy.phaseFit = Math.hypot(agree[i], agreeI[i]) / ((all * n / sample.length) || 1);
    for (const x of [cy, ...(cy.parts ?? [])]) for (let k = 0; k < K; k++) { const a = -(k + 1) * phi[i], ca = Math.cos(a), sa = Math.sin(a); for (let c = 0; c < C; c++) { const r = x.re[k][c], m = x.im[k][c]; x.re[k][c] = r * ca - m * sa; x.im[k][c] = r * sa + m * ca; } }
  });
}
export function findActions(final = false, emit = quiet) {
  const cycles = state.cycles; if (cycles.length < 8) return;
  canonicalPhase(cycles, emit);
  emit('phase', { iteration: PHASE_PASSES, of: PHASE_PASSES, agreement: cycles.reduce((a, c) => a + c.phaseFit, 0) / cycles.length });
  const sig = significantTerms(cycles, state.tauTrain, state); state.significant = sig;
  const shares = Array.from(sig.total).sort((a, b) => b - a).slice(0, SHOWN.terms).map((e) => +(e / sig.sum).toPrecision(3));
  emit('basis', { tau: state.tauTrain, kept: sig.kept.length, of: sig.total.length, energy: sig.kept.reduce((a, t) => a + sig.total[t], 0) / sig.sum, shares });
  const F = cycles.map((cy) => mapFeatures(cy, sig.kept, state)), W = cycles.map((cy) => featureWeights(cy, sig.kept, state));
  // (a view of the map settling: an even sample of the cycles projected on each pass's components)
  const ids = evenly(cycles.length, SHOWN.points), spans = ids.flatMap((i) => [cycles[i].start, cycles[i].end]), throttle = every(SHOWN.ms), watching = (f) => (emit === quiet ? undefined : f);
  let mu; const projected = (V) => { mu ??= F[0].map((_, j) => F.reduce((a, f) => a + f[j], 0) / F.length); return ids.flatMap((i) => V.slice(0, SHOWN.dims).map((v) => +v.reduce((s, x, j) => s + x * (F[i][j] - mu[j]), 0).toFixed(3))); };
  const { points, values, total } = pca(F, 8, watching((V, pass) => throttle() && emit('points', { dims: SHOWN.dims, iteration: pass, coords: projected(V), ...(pass === 0 && { ids, clips: ids.map((i) => cycles[i].clip.name), spans }) })), W);
  cycles.forEach((cy, i) => (cy.map = points[i])); state.explainedByMap = values.slice(0, 2).reduce((a, b) => a + b, 0) / total;
  emit('points', { dims: SHOWN.dims, ids, clips: ids.map((i) => cycles[i].clip.name), spans, coords: ids.flatMap((i) => points[i].slice(0, SHOWN.dims).map((x) => +x.toFixed(3))), explained: values.map((v) => v / total) });
  if (!final) return;
  // the count with the best silhouette whose every cluster holds at least 2% of the cycles (no clusters of a few
  // outliers); failing that the best silhouette at any size; failing that one action
  let best = null, any = null;
  for (let k = 2; k <= Math.min(12, cycles.length >> 3); k++) {
    const r = kmeans(points, k, 7 + k, watching((lab, cen, iteration) => throttle() && emit('clusters', { k, iteration, labels: ids.map((i) => lab[i]) }))), sizes = Array.from({ length: k }, (_, j) => r.lab.filter((l) => l === j).length), s = silhouette(points, r.lab);
    if (!any || s > any.s) any = { ...r, k, s };
    const accepted = Math.min(...sizes) >= Math.max(3, cycles.length * 0.02); if (accepted && (!best || s > best.s)) best = { ...r, k, s };
    emit('sweep', { k, silhouette: s, smallest: Math.min(...sizes), accepted });
  }
  best ??= any ?? { k: 1, lab: cycles.map(() => 0), s: 0 };
  state.actions = Array.from({ length: best.k }, (_, j) => actionModel(cycles.filter((_, i) => best.lab[i] === j), j));
  cycles.forEach((cy, i) => (cy.action = best.lab[i]));
  state.silhouette = best.s;
  emit('clusters', { k: best.k, silhouette: best.s, labels: ids.map((i) => best.lab[i]) });
}
// a cycle's weight on each channel (corpus/weights.js)
const channelWeights = (cy) => { const C = state.weight.length, B = state.skeleton.names.length, w = bonesOf(cy, B); return Float64Array.from({ length: C }, (_, c) => channelWeight(w, c, B)); };
// cycles' mean pose and harmonics, each by its share `w` and per channel by how much it measured it
function weightedMean(cycles, w) {
  const C = state.weight.length, mean = new Float64Array(C), re = Array.from({ length: K }, () => new Float64Array(C)), im = Array.from({ length: K }, () => new Float64Array(C)), sum = new Float64Array(C);
  const u = cycles.map((cy, i) => channelWeights(cy).map((x) => x * w[i]));
  u.forEach((row) => row.forEach((x, c) => (sum[c] += x)));
  cycles.forEach((cy, i) => { for (let c = 0; c < C; c++) { const f = sum[c] ? u[i][c] / sum[c] : 0; if (!f) continue; mean[c] += cy.mean[c] * f; for (let k = 0; k < K; k++) { re[k][c] += cy.re[k][c] * f; im[k][c] += cy.im[k][c] * f; } } });
  return { mean, re, im };
}
// an action's oscillator: its members' mean tempo, pose and (canonically phased) harmonics; its energy per term and bone
export function actionModel(members, id) {
  const C = state.weight.length, n = members.length, period = Math.exp(members.reduce((a, m) => a + Math.log(m.period), 0) / n);
  const { mean, re, im } = weightedMean(members, members.map(() => 1));
  const energy = re.map((r, k) => r.map((x, c) => (Math.hypot(x, im[k][c]) * termWeight(k, c, period)) ** 2)), bone = new Float64Array(state.skeleton.names.length);
  energy.forEach((row) => row.forEach((e, c) => { if (c >= 4) bone[Math.floor((c - 4) / 3)] += e; else bone[0] += e; }));
  const sum = bone.reduce((a, b) => a + b, 0) || 1, takes = {};
  for (const m of members) takes[m.clip.take] = (takes[m.clip.take] ?? 0) + 1;
  const lock = members.reduce((a, m) => { const u = channelWeights(m), e = energy[0].map((x, c) => x * u[c]); return a + m.lock[0].reduce((s, x, c) => s + x * e[c], 0) / (e.reduce((s, x) => s + x, 0) || 1); }, 0) / n;
  return { id, period, mean, re, im, energy, bone: bone.map((b) => b / sum), members: n, takes, lock, map: members[0].map.map((_, j) => members.reduce((a, m) => a + m.map[j], 0) / n), name: Object.entries(takes).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t]) => t).join('/') };
}

// ---- the sequences: each clip's cycles of one action (cluster), on the canonical phase, averaged by how many windows
// each spans: a performance of one thing (Angry walking forward; a transition clip's walk and its run apart)
export function buildSequences() {
  const byClip = new Map();
  for (const cy of state.cycles) { const key = `${cy.clip.name}${state.actions.length > 1 ? ` ${state.actions[cy.action].name}` : ''}`; (byClip.get(key) ?? byClip.set(key, []).get(key)).push(cy); }
  state.sequences = [...byClip].map(([name, cycles]) => {
    const w = cycles.map((c) => c.windows), total = w.reduce((a, b) => a + b, 0), clip = cycles[0].clip;
    const period = Math.exp(cycles.reduce((a, c, i) => a + Math.log(c.period) * w[i], 0) / total);
    return { name, clip, period, ...weightedMean(cycles, w), cycles: cycles.length, map: cycles[0].map.map((_, j) => cycles.reduce((a, c, i) => a + c.map[j] * w[i], 0) / total) };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
// The prior the body's constraint solve works under (cluster.js priorOf), over the root's height and every joint's rotation
export function buildPrior() { state.prior = priorOf(state.cycles, [3, ...state.skeleton.names.flatMap((_, b) => [4 + 3 * b, 5 + 3 * b, 6 + 3 * b])]); }
// How walking's mean pose changes with grade, from Camargo's level and ramp walking (AddBiomechanics): per measured
// channel, the least-squares slope of its cycles' means against their grade (rise over run), over its walking cycles
export function buildSlope() {
  const cycles = state.cycles.filter((c) => /Camargo2021_.*_(ramp|levelground)_/.test(c.clip.name) && c.grade !== undefined && c.mean[0] > 0.5 && Math.abs(c.grade) < 0.45);
  if (cycles.length < 20) return;
  // (each channel by weighted least squares over the cycles that measured it; one fewer than 20 cycles measured is left out)
  const g = cycles.map((c) => c.grade), u = cycles.map(channelWeights), fit = state.prior.channels.map((ch) => {
    const w = u.map((x) => x[ch]), sw = w.reduce((a, x) => a + x, 0); if (sw < 20) return null;
    const gm = g.reduce((a, x, i) => a + w[i] * x, 0) / sw, m = cycles.reduce((a, c, i) => a + w[i] * c.mean[ch], 0) / sw, gv = g.reduce((a, x, i) => a + w[i] * (x - gm) ** 2, 0);
    return [ch, cycles.reduce((a, c, i) => a + w[i] * (g[i] - gm) * (c.mean[ch] - m), 0) / gv];
  }).filter(Boolean), channels = fit.map(([ch]) => ch), b = fit.map(([, v]) => v);
  state.slope = { channels, b, cycles: cycles.length, range: [Math.min(...g), Math.max(...g)] };
}

