// Which stages a learned model could improve, measured on a pipeline's model: what each frame stage costs a character a
// frame, how well synthesis predicts cycles it has not seen (5 folds), how much of a style's pose its latent direction
// plays, how often the covariance prior is asked, and how far the cycles' contacts stray from one shared phase.
// Usage: node tools/learn/assess.mjs [pipeline .json] [--out assess.json] [--held out/folds/lmm-{fold}.bin]
//   --held-only: only the held-out errors, as JSON
//   --held: synthesis held out by networks trained without each fold (train.py --holdout), in place of the pipeline's own
import { readFileSync, writeFileSync } from 'node:fs';
import { stages, methodFor } from '../../src/motion/stages.js';
import { createCharacter } from '../../src/motion/runtime.js';
import { TAPES, play } from '../../src/motion/tapes.js';
import { rowIndex } from '../../src/motion/neighbours.js';
import { CONTACT_RANGES } from '../../src/motion/model.js';
import { ModelBody, contactOf, JOINTS, ROOT } from '../../src/motion/body.js';
import { modelFor, runGym } from './gym.mjs';
import { readDataset } from './data.mjs';
import { readTrained, runner } from '../../src/motion/learned/networks.js';

const args = process.argv.slice(2), flag = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const heldOnly = args.includes('--held-only') && !!args.splice(args.indexOf('--held-only'), 1);
const outFile = flag('--out'), heldFiles = flag('--held'), pipeline = args[0] ? JSON.parse(readFileSync(args[0], 'utf8')) : { id: 'default', stages: {} };
const model = await modelFor(pipeline), C = model.channels, TAU = 2 * Math.PI, DEG = 180 / Math.PI;
const mean = (l) => l.reduce((a, v) => a + v, 0) / (l.length || 1), rms = (l) => Math.sqrt(mean(l.map((v) => v * v)));

// ---- cost: every frame stage's methods timed as the runtime calls them, over the ledge gym's fast tapes
function timeStages() {
  const spent = {}, restore = [];
  for (const [name, stage] of stages) {
    if (stage.when !== 'frame') continue;
    for (const m of stage.methods.values()) {
      const make = m.make; restore.push(() => { m.make = make; });
      m.make = (settings) => {
        const made = make(settings);
        for (const [k, f] of Object.entries(made)) if (typeof f === 'function') made[k] = (...a) => { const t = performance.now(), r = f.apply(made, a); spent[name] = (spent[name] ?? 0) + performance.now() - t; return r; };
        return made;
      };
    }
  }
  return { spent, restore: () => restore.forEach((r) => r()) };
}
async function measureCost() {
  const costs = timeStages(); let asked = 0; const at = model.covariance.at; model.covariance.at = (z) => { asked++; return at(z); };
  const gym = await runGym(pipeline, model); costs.restore(); model.covariance.at = at;
  const perFrame = Object.fromEntries(Object.entries(costs.spent).map(([k, v]) => [k, +(1000 * v / gym.frames).toFixed(1)]));
  const cost = { totalUs: +(1000 * gym.ms / gym.frames).toFixed(1), stagesUs: perFrame, covarianceAsked: +(asked / gym.frames).toFixed(3) };
  console.log(`cost a character a frame: ${cost.totalUs} us, stages (us) ${JSON.stringify(perFrame)}; covariance asked ${cost.covarianceAsked} times a frame`);
  return cost;
}
const cost = heldOnly ? null : await measureCost();

// ---- a cycle's channels at a phase from its record ([log period, means, terms' re and im])
const PHASES = 16;
function channelsAt(coeffs, phase, out = new Float64Array(C)) {
  for (let c = 0; c < C; c++) out[c] = coeffs[1 + c];
  model.terms.forEach(([k, c], t) => { out[c] += coeffs[1 + C + 2 * t] * Math.cos((k + 1) * phase) - coeffs[2 + C + 2 * t] * Math.sin((k + 1) * phase); });
  return out;
}
const body = new ModelBody(model.skeleton); Object.assign(body, { position: [0, 0, 0], base: 0, heading: 0 });
const hips = model.skeleton.names.indexOf('Hips'), neck = model.skeleton.names.indexOf('Neck');
const relative = (x) => { const { at } = body.fk(x, [0, 0, 0]); return at.map((p) => p.map((v, k) => v - at[hips][k])); };

// errors of a predicted record against the true one: joint angle (deg) and joint position (cm) over the cycle, mean speed
// (m/s), period (%), contact (0 to 1)
export function recordError(truth, guess) {
  const angle = [], place = [], contact = [], a = new Float64Array(C), b = new Float64Array(C);
  for (let i = 0; i < PHASES; i++) {
    const phase = TAU * i / PHASES; channelsAt(truth, phase, a); channelsAt(guess, phase, b);
    for (let c = JOINTS; c < C - 4; c++) angle.push((a[c] - b[c]) * DEG);
    for (let p = 0; p < 4; p++) contact.push(a[contactOf(C, p)] - b[contactOf(C, p)]);
    const pa = relative(a), pb = relative(b); pa.forEach((p, j) => place.push(100 * Math.hypot(...p.map((v, k) => v - pb[j][k]))));
  }
  return { angle: rms(angle), place: rms(place), speed: Math.hypot(truth[1 + ROOT.forward] - guess[1 + ROOT.forward], truth[1 + ROOT.side] - guess[1 + ROOT.side]), period: 100 * Math.abs(Math.exp(guess[0] - truth[0]) - 1), contact: rms(contact) };
}
const summary = (errors) => Object.fromEntries(Object.keys(errors[0]).map((k) => [k, +mean(errors.map((e) => e[k])).toFixed(3)]));

// ---- held out: the training set's cycles in 5 folds (folds.js), each fold's predicted at its own point by a field made
// from the other four: fieldFor(fold, rows) answers (point, record) => the predicted record
const set = readDataset(), RECORD = set.record;
export function heldOut(fieldFor, sample = 600) {
  const errors = [];
  for (let f = 0; f < 5; f++) {
    const train = [], test = []; set.folds.forEach((g, j) => (g === f ? test : train).push(j));
    const field = fieldFor(f, train);
    for (const j of test.filter((_, i) => i % Math.ceil(test.length * 5 / sample) === 0)) {
      const record = set.records.subarray(j * set.width, j * set.width + RECORD);
      errors.push(recordError(record, field(set.pca.subarray(j * set.dims, (j + 1) * set.dims), set.records.subarray(j * set.width, (j + 1) * set.width))));
    }
  }
  return summary(errors);
}
// a field over some of the set's cycles as the pipeline's synthesis mixes them, at their PCA points
function kernelField(_, rows) {
  const n = rows.length, take = (a, w) => { const out = new Float64Array(n * w); rows.forEach((j, i) => out.set(a.subarray(j * w, (j + 1) * w), i * w)); return out; };
  const records = take(set.records, set.width), points = take(set.pca, set.dims), coeffs = new Float64Array(n * RECORD), ranges = new Float64Array(n * CONTACT_RANGES);
  for (let i = 0; i < n; i++) { coeffs.set(records.subarray(i * set.width, i * set.width + RECORD), i * RECORD); ranges.set(records.subarray(i * set.width + RECORD, (i + 1) * set.width), i * CONTACT_RANGES); }
  const m = { dims: set.dims, cycles: { count: n, stride: RECORD, coeffs, points, ranges, index: rowIndex(points, set.dims) } }, out = blended();
  return (z) => synthesis.blend(m, z, out).coeffs;
}
const synthesis = methodFor(pipeline, 'synthesis'), blended = () => ({ coeffs: new Float64Array(model.cycles.stride), ranges: new Float64Array(CONTACT_RANGES), atoms: [] });
// a trained file's decompressor, from the PCA point or from the control and the compressor's code of the record
function trainedField(fold) {
  const { header, networks } = readTrained(new Uint8Array(readFileSync(heldFiles.replace('{fold}', fold)))), decode = runner(networks.decompressor), out = new Float32Array(decode.outputs);
  if (header.input === 'pca') return (z) => decode.run(Float32Array.from(z), out);
  const encode = runner(networks.compressor), code = new Float32Array(header.latent);
  return (_, record) => { encode.run(Float32Array.from(record.subarray(0, set.record)), code); return decode.run(Float32Array.from([...[0, 1, 2].map((c) => (record[1 + c] - header.control.mean[c]) / header.control.scale[c]), ...code]), out); };
}
const held = heldOut(heldFiles ? trainedField : kernelField);
if (heldOnly) { console.log(JSON.stringify(held)); process.exit(0); }
console.log(`held out, ${heldFiles ?? pipeline.stages?.synthesis?.method ?? 'model synthesis'}: ${JSON.stringify(held)}`);

// ---- styles: each 100STYLE style's walk forward against Neutral's, in the data and as its latent direction plays it
const leanOf = (x) => { const p = relative(x); return Math.atan2(p[neck][2], p[neck][1]) * DEG; };
const meanPose = (coeffs) => { const x = new Float64Array(C); for (let c = 0; c < C; c++) x[c] = coeffs[1 + c]; return x; };
const clipCentre = (clip) => {
  const rows = model.cycles.clips.flatMap((c, j) => (c === clip ? [j] : [])), x = new Float64Array(C), z = new Float64Array(model.dims);
  for (const j of rows) { for (let c = 0; c < C; c++) x[c] += model.cycles.coeffs[j * model.cycles.stride + 1 + c] / rows.length; for (let k = 0; k < model.dims; k++) z[k] += model.cycles.points[j * model.dims + k] / rows.length; }
  return rows.length ? { x, z, speed: x[ROOT.forward] } : null;
};
export function styleFidelity(field) {
  const neutral = clipCentre('Neutral_FW'), from = leanOf(meanPose(field(neutral.z)));
  return [...model.styles].flatMap(([id, d]) => {
    const shown = clipCentre(`${id}_FW`); if (!shown) return [];
    const data = leanOf(shown.x) - leanOf(neutral.x), played = leanOf(meanPose(field(neutral.z.map((v, k) => v + d[k])))) - from;
    return [{ id, data: +data.toFixed(2), played: +played.toFixed(2) }];
  });
}
const whole = blended(), styles = styleFidelity((z) => synthesis.blend(model, z, whole).coeffs);
const leanKept = (list) => +(list.reduce((a, s) => a + s.played * Math.sign(s.data), 0) / list.reduce((a, s) => a + Math.abs(s.data), 0)).toFixed(3);
console.log(`style lean, data against played (deg): ${styles.map((s) => `${s.id} ${s.data}/${s.played}`).join(', ')}; kept ${leanKept(styles)}`);

// the same through the runtime: each style asked at full amount at the speed its walk forward was recorded at, against
// the plain walk at Neutral's, the trunk's lean after 2.5 s
const walk = (style, speed) => ({ duration: 4, world: { ground: () => 0 }, intent: () => ({ velocity: [0, speed], style }) });
const runtimeLean = (style, speed) => mean(play(createCharacter(model, { pipeline }), walk(style, speed)).slice(150).map((f) => { const j = f.state.joints; return Math.atan2(j[neck][2] - j[hips][2], j[neck][1] - j[hips][1]) * DEG; }));
const plain = runtimeLean({}, clipCentre('Neutral_FW').speed), played = styles.map((s) => ({ ...s, runtime: +(runtimeLean({ [s.id]: 1 }, clipCentre(`${s.id}_FW`).speed) - plain).toFixed(2) }));
const keptRuntime = leanKept(played.map((s) => ({ ...s, played: s.runtime }))), missRuntime = +mean(played.map((s) => Math.abs(s.runtime - s.data))).toFixed(2);
console.log(`style lean through the runtime (deg): ${played.map((s) => `${s.id} ${s.data}/${s.runtime}`).join(", ")}; kept ${keptRuntime}, off by ${missRuntime} deg a style`);

// ---- contact timing: where on the shared phase each locomotion cycle's right foot comes down, and how far they spread
const onsets = [...new Set(model.actions.flatMap((a) => a.cycles))].flatMap((j) => {
  const c = model.cycles.coeffs.subarray(j * model.cycles.stride, (j + 1) * model.cycles.stride), x = new Float64Array(C);
  for (let i = 0; i < 64; i++) { const was = channelsAt(c, TAU * (i - 1) / 64, x)[contactOf(C, 0)], now = channelsAt(c, TAU * i / 64, x)[contactOf(C, 0)]; if (was < 0.5 && now >= 0.5) return [TAU * i / 64]; }
  return [];
});
const R = Math.hypot(mean(onsets.map(Math.cos)), mean(onsets.map(Math.sin))), spread = +(Math.sqrt(-2 * Math.log(R)) * DEG).toFixed(1);
console.log(`right foot comes down at one shared phase within ${spread} deg (circular sd, ${onsets.length} locomotion cycles)`);

if (outFile) writeFileSync(outFile, JSON.stringify({ cost, held, styles: played, keptLean: leanKept(styles), keptRuntime, missRuntime, contactSpread: spread }, null, 1));
