// node src/motion/model.test.mjs: the builder, the model file and its tiers, the moves' coding, and swapping methods
import assert from 'node:assert/strict';
import { fixtureModel, source } from './fixtures/model.mjs';
import { toesMeasured } from './build.js';
import { readModel, loadModel, tierOf, writeModel, FULL, KIND } from './model.js';
import { methodFor } from './stages.js';
import { actionsOf, pinnedMoves, missingOf } from './model-actions.js';
import { compileRule, Rule } from './rules.js';
import './methods/analysis.js';
import { sampleAt } from './methods/moves.js';
import { moveAsCycle } from './methods/latent.js';
import { K } from '../corpus/analysis.js';
import { JOINTS, rotationOf } from './body.js';

const corpus = methodFor({}, 'analysis')(source), { built, bytes } = await fixtureModel(), model = loadModel(bytes), C = model.channels;

// the gait's sources: tucked arms count for little, and the file keeps it, a take's like cycles as one, and each
// cycle has its mirror, half a cycle on
const analysed = (settings) => methodFor({ stages: { analysis: { method: 'export', settings } } }, 'analysis')(source).cycles, runners = { tucked: ['bath', 'dijon'] };
const elbow = corpus.skeleton.names.indexOf('RightElbow'), knee = corpus.skeleton.names.indexOf('RightKnee'), said = analysed(runners), isTucked = (cy) => runners.tucked.includes(cy.clip.set);
assert.ok(said.some(isTucked) && said.filter(isTucked).every((cy) => cy.weight[elbow] < 0.03 * cy.weight[knee]) && said.some((cy) => cy.weight[elbow] === cy.weight[knee]), 'tucked arms hardly count, their legs in full');
const light = loadModel((await fixtureModel({ stages: { analysis: { method: 'export', settings: runners } } })).bytes), kept = light.cycles.sources.findIndex((x) => x.weight);
assert.ok(kept >= 0, 'the file keeps the weights');
assert.ok(analysed({ repeats: 'once' }).length < corpus.cycles.length && new Set(analysed({ repeats: 'once' }).map((cy) => cy.clip.name)).size === new Set(corpus.cycles.map((cy) => cy.clip.name)).size, 'every take keeps a say');
const even = analysed({ sides: 'even' }), [one, twin] = [even[0], even[corpus.cycles.length]], [right, left] = ['RightElbow', 'LeftElbow'].map((n) => rotationOf(corpus.skeleton.names.indexOf(n)));
const size = (cy, c, k) => Math.hypot(...[0, 1, 2].flatMap((a) => [cy.re[k][c + a], cy.im[k][c + a]]));
assert.ok(Math.abs(size(one, right, 0) - size(twin, left, 0)) < 0.02 && Math.abs(twin.mean[1] + one.mean[1]) < 1e-9, `one side's elbow swings as the other's did: ${size(one, right, 0)}, ${size(twin, left, 0)}`);

// the file reads back as written: the header by its contract, every buffer the same
const file = readModel(bytes);
assert.deepEqual(Object.keys(file.arrays).sort(), Object.keys(built.arrays).sort());
for (const [name, a] of Object.entries(built.arrays)) assert.deepEqual(Array.from(file.arrays[name]), Array.from(a), name);
assert.equal(file.header.pipeline.order.method, 'coverage', 'the pipeline is recorded, defaults filled');

// the same coefficients back: every cycle's tempo, mean and basis terms within half a quantization step of its field
const unit = (s) => s / FULL / 2 + 1e-6, rested = toesMeasured(corpus).cycles;
const scales = Array.from({ length: built.header.basis.terms }, (_, i) => built.arrays.basis.subarray(5 * i, 5 * i + 5)).filter((r) => r[0] === KIND.cycle).map((r) => r[4]);
built.order.forEach(({ kind, i }, atom) => {
  if (kind !== KIND.cycle) return;
  const cy = rested[i], j = model.cycles.atoms.indexOf(atom), got = model.cycles.coeffs.subarray(j * model.cycles.stride, (j + 1) * model.cycles.stride);
  const want = [Math.log(cy.period), ...cy.mean, ...model.terms.flatMap(([k, c]) => [cy.re[k][c], cy.im[k][c]])];
  want.forEach((v, s) => assert.ok(Math.abs(got[s] - v) <= unit(scales[s]), `cycle ${i} slot ${s}: ${got[s]} against ${v}`));
});

// a tier is a prefix: its atoms are the whole model's first ones, unchanged, and its file is smaller
const low = loadModel(bytes, { tier: 'low' }), n = built.header.atoms.tiers.low;
assert.equal(low.cycles.count + low.moves.length, n);
assert.deepEqual(Array.from(low.cycles.coeffs), Array.from(model.cycles.coeffs.subarray(0, low.cycles.count * model.cycles.stride)));
const lowFile = tierOf(file, 'low');
assert.ok(writeModel(lowFile.header, lowFile.arrays).length < bytes.length);
assert.ok(low.actions.every((a) => a.cycles.every((j) => j < low.cycles.count)), 'actions keep only the tier\'s atoms');

// the coverage order covers before it adds detail: every move kind before a second move of any kind, every style
// before a second of any style
const firsts = (list) => list.slice(0, new Set(list).size);
const moveKinds = built.order.filter((a) => a.kind === KIND.move).map((a) => corpus.moves[a.i].kind);
assert.equal(new Set(firsts(moveKinds)).size, new Set(moveKinds).size);
const styles = built.order.filter((a) => a.kind === KIND.cycle && !corpus.cycles[a.i].clip.plain).map((a) => corpus.cycles[a.i].clip.style);
assert.equal(new Set(firsts(styles)).size, new Set(styles).size);

// the moves' DCT holds every joint within 0.6 degrees at every sample, the root and contacts within their tolerances
const timeAt = (u, flight) => (u < 16 ? 0.6 * u / 16 : u < 32 ? 0.6 + flight * (u - 16) / 16 : 0.6 + flight + 0.6 * (u - 32) / 16);
let worstJoint = 0;
built.order.forEach(({ kind, i }, atom) => {
  if (kind !== KIND.move) return;
  const m = corpus.moves[i], played = model.moves.find((x) => x.atom === atom), out = new Float64Array(C);
  m.curves.forEach((row, u) => {
    assert.ok(Math.abs(sampleAt(timeAt(u, played.flight), played.flight) - u) < 1e-6);
    [0, 16, 32, 48].forEach((k) => assert.ok(Math.abs(sampleAt(timeAt(k, played.flight), played.flight, true) - k) < 1e-6, 'smooth timing keeps the landmarks'));
    played.atSample(u, out);
    for (let b = 0; b < (C - JOINTS - 4) / 3; b++) { const r = rotationOf(b); worstJoint = Math.max(worstJoint, Math.hypot(out[r] - row[r], out[r + 1] - row[r + 1], out[r + 2] - row[r + 2]) * 180 / Math.PI); }
    for (const c of [0, 1]) assert.ok(Math.abs(out[c] - row[c]) < 0.06, `move ${i} speed ${c} at ${u}`);
    assert.ok(Math.abs(out[3] - row[3]) < 0.012, `move ${i} height at ${u}`);
  });
  // (its labels as the rules read them: the speed it leaves at, not its latent point)
  assert.ok(Math.abs(played.exit - m.curves.slice(32).reduce((a, r) => a + r[0], 0) / 17) < 0.06, `move ${i} exit speed`);
});
assert.ok(worstJoint <= 0.6, `worst joint ${worstJoint.toFixed(3)} degrees`);

// moves in the latent space: a move taken as one period of a cycle keeps its harmonics, and each move sits by its own
// coefficients among the cycles' components
const wave = moveAsCycle({ flight: 0.4, curves: Array.from({ length: 49 }, (_, i) => [0.5 * Math.cos(4 * Math.PI * i / 49) + 1]) });
assert.ok(Math.abs(wave.mean[0] - 1) < 1e-9 && Math.abs(wave.re[1][0] - 0.5) < 1e-9 && wave.re.length === K && wave.period === 1.6, 'a move as a cycle');
const spread = (points) => { const n = points.length, mid = points[0].map((_, k) => points.reduce((a, p) => a + p[k], 0) / n); return Math.sqrt(points.reduce((a, p) => a + p.reduce((b, v, k) => b + (v - mid[k]) ** 2, 0), 0) / n); };
const movesAt = model.moves.map((x) => x.point.slice(0, model.dims - 3)), cyclesAt = Array.from({ length: model.cycles.count }, (_, j) => Array.from(model.cycles.points.subarray(j * model.dims, (j + 1) * model.dims - 3)));
assert.ok(movesAt.every((p) => p.every(Number.isFinite)) && spread(movesAt) > 0.2 * spread(cyclesAt), `moves spread ${spread(movesAt).toFixed(2)} against the cycles' ${spread(cyclesAt).toFixed(2)}`);
const exiting = loadModel((await fixtureModel({ stages: { latent: { method: 'pca-control', settings: { moves: 'exit' } } } })).bytes);
assert.notDeepEqual(exiting.moves.map((x) => x.point), model.moves.map((x) => x.point), "the 'exit' option still places them where they leave the body");

// swapping methods: the same corpus built with every stage's alternative still loads and plays the same atoms
const other = await fixtureModel({ stages: { basis: { method: 'all' }, latent: { method: 'control' }, covariance: { method: 'local', settings: { count: 4 } }, moves: { method: 'keyframes' }, order: { method: 'energy' } } });
const swapped = loadModel(other.bytes);
assert.ok(swapped.terms.length > model.terms.length, 'every term against the significant ones');
assert.equal(swapped.dims, 4);
assert.equal(swapped.header.covariance.gaussians, 4);
assert.equal(swapped.covariance.at(new Float64Array(4)).channels.length, model.covariance.at(new Float64Array(model.dims)).channels.length);
assert.notDeepEqual(other.built.order, built.order, 'another order');
swapped.moves.forEach((m) => { const own = model.moves.find((x) => built.order[x.atom].i === other.built.order[m.atom].i), a = m.sample(0.3, new Float64Array(C)), b = own.sample(0.3, new Float64Array(C)); a.forEach((v, c) => assert.ok(Math.abs(v - b[c]) < 0.06, `keyframes against DCT, channel ${c}`)); });
// the covariance field: a lower tier keeps fewer of its anchors, and a cycle's mean pose lies nearer than the same pose bent
const field = (await fixtureModel({ stages: { covariance: { method: 'field', settings: { anchors: 8 } } } })).bytes, fielded = loadModel(field);
assert.ok(loadModel(field, { tier: 'low' }).covariance.anchors.length < fielded.covariance.anchors.length, 'a lower tier keeps fewer anchors');
const own = Float64Array.from({ length: C }, (_, c) => fielded.cycles.coeffs[1 + c]), bent = Float64Array.from(own), near = fielded.covariance.at(fielded.cycles.points.subarray(0, fielded.dims));
bent[rotationOf(1)] += 0.5;
assert.ok(near.distance(own) < near.distance(bent), `a cycle's pose ${near.distance(own).toFixed(2)} against bent ${near.distance(bent).toFixed(2)}`);
assert.equal(near.covariance.length, near.channels.length, 'the body solves with a full covariance');
// the Action picker's list: each move action's moves with their sources, ids as the runtime has them, the medoid first
const listed = actionsOf(file), picked = listed.find((a) => a.moves.length > 2), played = model.actions.find((a) => a.id === picked.id).moves;
assert.ok(listed.every((a) => a.moves.length && a.moves.every((m) => m.clip && m.span[1] > m.span[0])), 'every listed action has moves with sources');
assert.deepEqual(picked.moves.map((m) => m.id), played.map((m) => m.id), 'the same move ids as the runtime');
const spreadOf = (m) => picked.moves.reduce((s, o) => s + Math.hypot(...m.point.map((v, i) => v - o.point[i])), 0);
assert.ok(picked.moves.every((m) => spreadOf(picked.typical[0]) <= spreadOf(m) + 1e-9), 'the most typical move is the medoid');
assert.equal(new Set(picked.typical).size, Math.min(4, picked.moves.length));
// a rule's pinned moves alone play; none pinned, every move of its action
const pins = [played[1].id], pinnedRule = compileRule(Rule.schema.parse({ id: 'pinned', name: 'pinned', action: picked.id, moves: pins }));
assert.deepEqual(pinnedMoves(played, pinnedRule.pins), [played[1]]);
assert.equal(pinnedMoves(played, compileRule(Rule.schema.parse({ id: 'any', name: 'any', action: picked.id })).pins), played);
// an action or pinned move the model lacks is warned of, never silently played as nothing
assert.equal(missingOf(listed, { action: picked.id, moves: pins }), '');
assert.equal(missingOf(listed, { action: 'none' }), '');
assert.match(missingOf(listed, { action: 'fly' }), /no fly action: this rule plays no move/);
assert.match(missingOf(listed, { action: picked.id, moves: ['gone@1.00'] }), /1 of its 1 pinned moves are not in the model's .*plays no move/);
console.log(`model: all passed (moves within ${worstJoint.toFixed(2)} degrees)`);
