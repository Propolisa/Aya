// The model builder, in Node (build.mjs) or a browser: a pipeline's build stages run over a source, a trained export,
// and written as a model file (model.js), its atoms in the order stage's order, so each quality tier is a prefix. What a
// build reads besides its source comes with it: the obstacle labels (move-labels.json's bytes) and file(path), the
// bytes of a trained file a stage reads, or null.
import { gunzipSync, gzipSync } from 'fflate';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { stages, choiceFor, pipelineStages } from './stages.js';
import './methods/index.js';
import { loadModel, writeModel, tierOf, FULL, KIND, CONTACT_RANGES, SOURCE_FIELDS } from './model.js';
import { toXyzw, contactOf, ROOT } from './body.js';
import { locomotion, targetFor } from './target.js';
import { LEAD, qexp, qmul } from '../corpus/analysis.js';
import { evaluate } from './methods/synthesis.js';
import { reachOf, swimmerOf } from './water.js';
import { placesOf } from './rank.js';
import { readTrained, runner, section } from './learned/networks.js';
import { tracksFor } from './runtime.js';
import { channelsOf } from '../corpus/channels.js';
import { SOURCES } from '../corpus/retarget.js';
import { libraryKey } from '../motions/clip-keys.js';
import { cycleRecord, cycleRange } from './learned/records.js';
import { versionOf } from '../training/versions.js';
import { moveLabels } from './selection/labels.js';
import { moveId } from './model.js';

export const TIERS = { low: 1 / 8, medium: 1 / 3, high: 1 };
const CODES = ['period', 'mean', 're', 'im', 'label', 'count', 'dct', 'sample'];

// ---- the gait actions: the plain locomotion cycles by how they carry the body (m/s), the first that fits
const GAITS = [
  ['idle', (f, s) => Math.hypot(f, s) < 0.3, 'speed'], ['backward', (f, s) => f < -0.3 && -f >= Math.abs(s), 'speed'],
  ['strafe', (f, s) => Math.abs(s) >= 0.3 && Math.abs(s) > Math.abs(f), 'sideways speed'],
  ['walk', (f) => f < 1.8, 'speed'], ['jog', (f) => f < 2.8, 'speed'], ['run', (f) => f < 4.5, 'speed'], ['sprint', () => true, 'speed'],
];
export const GAIT_ACTIONS = GAITS.map(([id]) => id);
const gaitOf = (cy) => GAITS.find(([, fits]) => fits(cy.mean[ROOT.forward], cy.mean[ROOT.side]))[0];
// the moves' axes: what sets one of a kind apart, by label
const MOVE_AXES = { start: { speed: 'exit' }, stop: { speed: 'entry' }, turn: { angle: 'turn' }, mantle: { height: 'rise' }, jump: { distance: 'forward' }, step: { height: 'rise' }, down: { height: 'rise' }, roll: { height: 'rise' }, 'wall-run': { distance: 'forward' }, 'wall-kick': { height: 'rise' }, 'climb-up': { height: 'rise' } };
const label = (m, name) => ({ entry: mean(m.curves.slice(0, 16), ROOT.forward), exit: mean(m.curves.slice(32), ROOT.forward) }[name]);
const mean = (rows, c) => rows.reduce((a, r) => a + r[c], 0) / rows.length;
// the groups every tier keeps one of, coarse to fine: each style's walk forward, each gait, each move kind; then each
// style's every take
const groupsOf = (corpus) => ({
  cycles: [
    corpus.cycles.map((cy) => (cy.clip.plain ? `gait ${gaitOf(cy)}` : cy.clip.take === 'FW' ? `style ${cy.clip.style}` : null)),
    corpus.cycles.map((cy) => (cy.clip.plain ? null : `style ${cy.clip.style} ${cy.clip.take}`)),
  ],
  moves: [corpus.moves.map((m) => m.kind)],
});

// ---- each move's contact range over its samples (a cycle's: learned/records.js cycleRange)
const moveRange = (m, C) => [0, 1, 2, 3].flatMap((p) => { const v = m.curves.map((r) => r[contactOf(C, p)]); return [Math.min(...v), Math.max(...v)]; });

// each style as a direction in the latent space: 100STYLE's styles, each one's cycles' mean point less Neutral's, take by
// take (walking forward against walking forward), averaged over the takes both have
function stylesOf(cycles, points, dims) {
  const sums = new Map(), centre = (style, take) => { const s = sums.get(`${style}|${take}`); return s && Array.from(s.at, (v) => v / s.n); };
  cycles.forEach((cy, i) => {
    if (cy.clip.set) return;
    const key = `${cy.clip.style}|${cy.clip.take}`, s = sums.get(key) ?? sums.set(key, { n: 0, at: new Float64Array(dims) }).get(key);
    s.n++; points[i].forEach((v, k) => (s.at[k] += v));
  });
  const styles = [...new Set(cycles.filter((cy) => !cy.clip.set && cy.clip.style !== 'Neutral').map((cy) => cy.clip.style))].sort();
  return styles.map((id) => {
    const takes = [...new Set(cycles.filter((cy) => cy.clip.style === id).map((cy) => cy.clip.take))];
    const diffs = takes.map((take) => [centre(id, take), centre('Neutral', take)]).filter(([a, b]) => a && b).map(([a, b]) => a.map((v, k) => v - b[k]));
    return diffs.length && { id, direction: Array.from({ length: dims }, (_, k) => +(diffs.reduce((a, d) => a + d[k], 0) / diffs.length).toFixed(5)) };
  }).filter(Boolean);
}

// ---- records quantized: each field on its own scale (its largest magnitude), exact fields as whole numbers
function quantize(fields, records) {
  const scale = fields.map((f) => (f.exact ? FULL : 0));
  for (const r of records) r.slots.forEach((f, i) => { if (!fields[f].exact) scale[f] = Math.max(scale[f], Math.abs(r.values[i])); });
  scale.forEach((s, f) => { if (!s) scale[f] = 1; });
  return { scale, records: records.map((r) => Int16Array.from(r.values, (v, i) => Math.round(v / scale[r.slots[i]] * FULL))) };
}

// each labelled move's labels by its id
function labelsOf(moves, spanOf, table) {
  return Object.fromEntries(moves.filter((m) => table[m.clip.name]).map((m) => { const span = spanOf(KIND.move, m); return [moveId(m.clip.name, span[0]), moveLabels(table[m.clip.name], span, m.rise)]; }));
}
const choices = (pipeline) => Object.fromEntries(pipelineStages().map(({ name: s }) => { const { method, settings } = choiceFor(pipeline, s); return [s, { method: method.name, settings }]; }));
const make = (pipeline, stage) => { const { method, settings } = choiceFor(pipeline, stage); return method.make(settings); };

// The model for a pipeline (a Pipeline datablock or { stages }) from a source's bytes (an export, unzipped): { header,
// arrays, order (each atom's source: its kind and index in the corpus), report }. `built` names what built it, a hash of
// the pipeline, source and code; `tell` (training/build-events.js) hears each stage's output as it ends.
const tableOf = (labels) => (labels ? JSON.parse(new TextDecoder().decode(labels)) : {});
const needed = (file) => (path) => file(path) ?? (() => { throw new Error(`no trained file ${path}`); })();
// The toes a cycle has no measure of rest straight and count for nothing: those of a set that marks none (its toes ride the
// foot: corpus/retarget.js), and any held further than toes bend (TOES, deg curled under and up)
const TOES = [-20, 50];
export function toesMeasured(corpus) {
  const { names } = corpus.skeleton, toes = names.flatMap((n, b) => (/Toe$/.test(n) ? [b] : []));
  const cycles = corpus.cycles.map((cy) => {
    const lost = toes.filter((b) => { const bend = (-cy.mean[4 + 3 * b] * 180) / Math.PI; return SOURCES[cy.clip.set]?.toes === 'foot' || bend < TOES[0] || bend > TOES[1]; });
    if (!lost.length) return cy;
    const rested = (values) => { const out = Float32Array.from(values); for (const b of lost) out.fill(0, 4 + 3 * b, 7 + 3 * b); return out; };
    return { ...cy, mean: rested(cy.mean), re: cy.re.map(rested), im: cy.im.map(rested), weight: Array.from(cy.weight ?? names.map(() => 1), (w, b) => (lost.includes(b) ? 0 : w)) };
  });
  return { ...corpus, cycles };
}

export async function buildModel(pipeline, source, { built = '', tell, labels = null, file = () => null } = {}) {
  const lap = timer(tell);
  const analysed = await make(pipeline, 'analysis')(source); lap('analysis', analysed);
  // (the basis as the corpus has it, so a network trained on it still fits)
  const basis = make(pipeline, 'basis')(analysed); lap('basis', basis);
  const corpus = toesMeasured(analysed);
  const latent = make(pipeline, 'latent')({ corpus, basis, file: needed(file) }); lap('latent', latent);
  const covariance = make(pipeline, 'covariance')({ corpus, latent, tiers: TIERS }); lap('covariance', covariance);
  const moves = make(pipeline, 'moves')(corpus.moves, corpus.skeleton); lap('moves', moves);
  const { cycles } = corpus, C = cycles[0].mean.length, dims = latent.dims, point = (i) => Array.from(latent.points[i]);

  // the cycles: [log period, means, each term's re and im], each value its own field
  const cycleFields = [{ code: 'period' }, ...Array.from({ length: C }, (_, c) => ({ code: 'mean', c })), ...basis.terms.flatMap(([k, c]) => [{ code: 're', k, c }, { code: 'im', k, c }])];
  const cycleRecords = cycles.map((cy) => ({ values: cycleRecord(cy, basis.terms), slots: cycleFields.map((_, i) => i) }));
  const cq = quantize(cycleFields, cycleRecords), mq = quantize(moves.fields, moves.records);

  // where each move sits: where the latent method placed it, else the latent point its exit speed asks of the locomotion
  const plain = cycles.map((cy, i) => ({ cy, i })).filter(({ cy }) => cy.clip.plain), walking = locomotion(plain.map(({ cy, i }) => ({ control: [cy.mean[0], cy.mean[1], cy.mean[2]], point: point(i) })), dims);
  const movePoints = corpus.moves.map((m, i) => (latent.moves ? Array.from(latent.moves[i]) : Array.from(targetFor(walking, [label(m, 'exit'), 0, 0]))));

  const order = make(pipeline, 'order')({ corpus, latent, groups: groupsOf(corpus) }); lap('order', order);

  // the buffers, atom by atom in that order
  const n = order.length, index = new Float32Array(3 * n), points = new Float32Array(dims * n), contacts = new Float32Array(CONTACT_RANGES * n), records = [];
  // where each atom comes from: its clip and its span in it (a cycle's one period, a move with its run-up and run-out)
  const clipsByName = new Map([...cycles, ...corpus.moves].map((x) => [x.clip.name, x.clip])), clipNames = [...clipsByName.keys()];
  const clipIndex = new Map(clipNames.map((name, c) => [name, c])), sources = new Float32Array(SOURCE_FIELDS * n);
  // (in the clip as its file has it: a trimmed clip's times start where its trim does)
  const spanOf = (kind, x) => (kind === KIND.cycle ? [x.start, x.start + x.period] : [x.takeoff - LEAD, x.landing + LEAD]).map((t) => t + (x.clip.offset ?? 0));
  let offset = 0;
  order.forEach(({ kind, i }, a) => {
    const q = kind === KIND.cycle ? cq.records[i] : mq.records[i]; records.push(q);
    const from = kind === KIND.cycle ? cycles[i] : corpus.moves[i]; sources.set([clipIndex.get(from.clip.name), ...spanOf(kind, from)], SOURCE_FIELDS * a);
    index.set([kind, offset, q.length], 3 * a); offset += q.length;
    points.set(kind === KIND.cycle ? point(i) : movePoints[i], dims * a);
    contacts.set(kind === KIND.cycle ? cycleRange(cycles[i], C) : moveRange(corpus.moves[i], C), CONTACT_RANGES * a);
  });
  const atoms = new Int16Array(offset); let at = 0; for (const r of records) { atoms.set(r, at); at += r.length; }
  const rows = [...cycleFields.map((f, j) => [KIND.cycle, f, cq.scale[j]]), ...moves.fields.map((f, j) => [KIND.move, f, mq.scale[j]])];
  const basisRows = Float32Array.from(rows.flatMap(([kind, f, s]) => [kind, CODES.indexOf(f.code), f.k ?? 0, f.c ?? 0, s]));

  const atomsOf = (kind, keep) => order.flatMap(({ kind: k, i }, a) => (k === kind && keep(i) ? [a] : []));
  const actions = [
    ...GAITS.map(([id, , axis]) => ({ id, axes: { [axis]: axis === 'sideways speed' ? 'mean side' : 'mean forward' }, atoms: atomsOf(KIND.cycle, (i) => cycles[i].clip.plain && gaitOf(cycles[i]) === id) })),
    ...[...new Set(corpus.moves.map((m) => m.kind))].map((id) => ({ id, axes: MOVE_AXES[id] ?? {}, atoms: atomsOf(KIND.move, (i) => corpus.moves[i].kind === id) })),
  ].filter((a) => a.atoms.length);
  const tiers = Object.fromEntries(Object.entries(TIERS).map(([t, share]) => [t, Math.ceil(n * share)]));
  const header = {
    version: 1, built, stage: versionOf('model'), pipeline: choices(pipeline),
    skeleton: { names: corpus.skeleton.names, parents: corpus.skeleton.parents, rest: corpus.skeleton.offsets, orient: corpus.skeleton.meanQ.map(toXyzw) },
    channels: channelsOf(corpus.skeleton).names,
    buffers: { atoms: { scale: 1 / FULL } },
    basis: { terms: rows.length, buffer: 'basis' },
    atoms: { cycles: cycles.length, moves: corpus.moves.length, buffer: 'atoms', tiers, index: 'index' },
    latent: { dims, buffer: 'latent' }, sources: { clips: clipNames, keys: clipNames.map((name) => libraryKey(clipsByName.get(name))), sets: clipNames.map((name) => clipsByName.get(name).set ?? '100style'), buffer: 'sources' }, actions,
    covariance: { buffer: 'covariance', ...covariance.header }, contacts: { buffer: 'contacts' },
    styles: stylesOf(cycles, latent.points, dims),
    ...(corpus.slope && { slope: { channels: corpus.slope.channels, buffer: 'slope', range: corpus.slope.range } }),
    ...(latent.networks && { networks: latent.networks.header }),
    labels: labelsOf(corpus.moves, spanOf, tableOf(labels)),
    weights: Object.fromEntries(order.flatMap(({ kind, i }, a) => { const { weight } = kind === KIND.cycle ? cycles[i] : corpus.moves[i]; return weight ? [[a, weight]] : []; })),
  };
  const arrays = { index, latent: points, sources, contacts, basis: basisRows, covariance: covariance.data, ...(corpus.slope && { slope: Float32Array.from(corpus.slope.b) }), ...latent.networks?.arrays, atoms };
  // (a model that swims keeps what each of its cycles can do in water, and where a trained ranking puts them)
  const { travel: swims, synthesis } = header.pipeline;
  if (swims?.method === 'swum') header.reach = reachesOf(loadModel(writeModel(header, arrays)), swims.settings?.power);
  if (header.reach && synthesis?.method === 'tracks' && synthesis.settings?.weights) rankedIn({ header, arrays }, pipeline, needed(file)(synthesis.settings.weights));
  lap('assembled', { header, order });
  return { header, arrays, order, report: { cycles: cycles.length, moves: corpus.moves.length, terms: basis.terms.length, significant: basis.significant, energy: basis.energy, explained: latent.explained, times: lap.times } };
}

function timer(tell) { let t = performance.now(); const lap = (name, output) => { const now = performance.now(); lap.times[name] = Math.round(now - t); t = now; tell?.(name, output); }; lap.times = {}; return lap; }

// what a model is built from: the pipeline, the source and any trained file a stage reads (the build's own code counts
// by its declared version, header.stage: src/training/versions.js)
export function builtHash(pipeline, source, { labels = null, file = () => null } = {}) {
  const picked = choices(pipeline), h = sha256.create().update(utf8ToBytes(JSON.stringify(picked))).update(new Uint8Array(source));
  if (labels) h.update(labels);
  for (const { settings } of Object.values(picked)) { const bytes = typeof settings.weights === 'string' && file(settings.weights); if (bytes) h.update(bytes); }
  return bytesToHex(h.digest()).slice(0, 16);
}

// an export's bytes, unzipped
export const unzipped = (gzipped) => { const z = gunzipSync(gzipped); return z.buffer.slice(z.byteOffset, z.byteOffset + z.byteLength); };

// each tier's file size, as written and gzipped
export const tierSizes = (model) => Object.fromEntries(Object.keys(model.header.atoms.tiers).map((t) => {
  const part = tierOf(model, t), bytes = writeModel(part.header, part.arrays);
  return [t, { atoms: model.header.atoms.tiers[t], cycles: part.header.atoms.cycles, moves: part.header.atoms.moves, bytes: bytes.length, gzip: gzipSync(bytes).length }];
}));

// the trained stroke ranking in a model (rank.js): its network for a situation, and every moment of every stroke placed
function rankedIn({ header, arrays }, pipeline, bytes) {
  const { networks } = readTrained(bytes), loaded = loadModel(writeModel(header, arrays)), { tracks } = tracksFor(loaded, make(pipeline, 'synthesis'), make(pipeline, 'travel'));
  const { places, scales } = placesOf(tracks, runner(networks.moment), loaded.cycles.atoms, header.atoms.cycles + header.atoms.moves), { header: spec, arrays: own } = section('situation', networks.situation, 'f32');
  Object.assign(arrays, own, { places }); header.networks = { ...header.networks, situation: spec }; header.rank = { buffer: 'places', scales };
}

// what each cycle can do in water, by its atom, as its strokes there push the body: [x, y, z of the way it goes in the frame
// it was recorded in, m/s] (water.js reachOf)
function reachesOf(model, power = 1) {
  const { count, stride, coeffs, atoms } = model.cycles, C = model.channels, body = swimmerOf(model.skeleton), out = [];
  const hips = (x) => qmul(model.skeleton.meanQ[0], qexp([x[4], x[5], x[6]]));
  for (let j = 0; j < count; j++) {
    const own = coeffs.subarray(j * stride, (j + 1) * stride), { way, speed } = reachOf(body, (phase) => evaluate(model, own, phase, new Float64Array(C)), Math.exp(own[0]), hips, own[1 + ROOT.turn], { power });
    out[atoms[j]] = [...way, speed].map((v) => +v.toFixed(4));
  }
  return Array.from(out, (r) => r ?? null);
}

// a model file built from a gzipped export, and its report as build.mjs writes it beside the model
export async function buildModelFile(pipeline, gzipped, { labels = null, file = () => null, tell } = {}) {
  const source = unzipped(gzipped), model = await buildModel(pipeline, source, { built: builtHash(pipeline, source, { labels, file }), tell, labels, file });
  const sizes = tierSizes(model);
  tell?.done(sizes, gzipped.length);
  return { model, bytes: writeModel(model.header, model.arrays), report: { id: pipeline.id ?? 'default', sizes, today: gzipped.length, ...model.report } };
}
