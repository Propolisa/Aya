// Joint weights (weights.js): kept by the compiled clip format, used by the fits, and a partial move filled, not at rest
import assert from 'node:assert/strict';
import { encodeClip, decodeClip } from '../training/pipeline/frames.js';
import { pca, priorOf } from '../training/cluster.js';
import { cleaned } from './clean.js';
import { filled } from '../motion/methods/analysis.js';
import { K } from './analysis.js';

const B = 3, frame = (i) => ({ root: [i, 1, 0], q: Array.from({ length: B }, () => [1, 0, 0, 0]) });
const clip = (n, weights) => Object.assign(Array.from({ length: n }, (_, i) => frame(i)), { unmeasured: [], ...(weights && { weights }) });
const roundTrip = (frames) => { const { block, entry } = encodeClip(frames); return decodeClip(new Float32Array(block.buffer), entry); };

// (the format: none when all measured, one per bone when constant, every frame's when they vary; old entries read as all 1)
assert.equal(roundTrip(clip(4)).weights, undefined);
assert.deepEqual(Array.from(roundTrip(clip(2, Float32Array.from([1, 0.5, 0, 1, 0.5, 0]))).weights), [1, 0.5, 0, 1, 0.5, 0]);
const varying = Float32Array.from({ length: 5 * B }, (_, i) => (i % B === 1 ? i / 15 : 1)), back = roundTrip(clip(5, varying));
assert.ok(back.weights.every((w, i) => Math.abs(w - varying[i]) <= 0.5 / 255));
assert.deepEqual(back.map((f) => f.root), clip(5).map((f) => f.root));

// (a repaired span and the owner's mask lower their frames' joints; the rest stay measured)
const mended = cleaned(clip(6), { keep: [0, 6], repair: [[2, 2]], weights: [[4, 5, 0, ['b']]] }, ['a', 'b', 'c']);
assert.deepEqual(Array.from(mended.weights.subarray(2 * B, 3 * B)), [0.3, 0.3, 0.3].map(Math.fround));
assert.deepEqual(Array.from(mended.weights.subarray(4 * B, 5 * B)), [1, 0, 1]);

// (the prior: binary weights as the unmeasured lists gave them, and a cycle at half weight counting half)
const C = 4 + 3 * B + 4, cycle = (mean, extra = {}) => ({ mean: Float64Array.from({ length: C }, (_, c) => mean[c] ?? 0), re: Array.from({ length: K }, () => new Float64Array(C)), im: Array.from({ length: K }, () => new Float64Array(C)), ...extra });
const arm = 4 + 3 * 2, cycles = [cycle({ [arm]: 1 }), cycle({ [arm]: 3 }), cycle({}, { unmeasured: [arm, arm + 1, arm + 2] })];
assert.equal(priorOf(cycles, [arm]).mean[0], 2);
assert.equal(priorOf([cycle({ [arm]: 1 }), cycle({ [arm]: 3 }, { weight: [1, 1, 0.5] })], [arm]).mean[0], 5 / 3);

// (PCA with a missing feature: a row that lacks it sits where its measured features put it, not where a zero would)
const F = Array.from({ length: 40 }, (_, i) => [i / 10, 2 * i / 10, (i % 3) / 30]), W = F.map(() => null);
F.push([3, 0, 0.02], [3, 6, 0.02]); W.push([1, 0, 1], null);
const { points } = pca(F, 1, undefined, W), zeroed = pca(F, 1).points;
assert.ok(Math.abs(points[40][0] - points[41][0]) < 0.1 && Math.abs(zeroed[40][0] - zeroed[41][0]) > 2, `${points[40][0]} vs ${points[41][0]}`);

// (a move missing an arm takes it from the nearest moves that measured it, not the rest pose)
const row = (a, x) => [0, 0, 0, 1, a, 0, 0, a, 0, 0, x, 0, 0, 0, 0, 0, 0];
const moves = [{ curves: [row(1, 0.5)] }, { curves: [row(2, 0.9)] }, { curves: [row(1.1, 0.5)] }, { curves: [row(1.05, 0)], weight: [1, 1, 0] }];
const [, , , made] = filled(moves.map((m) => ({ ...m, curves: m.curves.map((r) => r.concat([0, 0, 0, 0]).slice(0, C)) })), B);
assert.ok(made.curves[0][arm] > 0.4, `filled ${made.curves[0][arm]}`);

// (a model keeps a partial atom's joint weights with its source, for the Pose Composition overlay's note)
const { sourcesOf, moveId } = await import('../motion/model.js');
const header = { sources: { clips: ['ABM a'], keys: ['abmlegs/a.bvh'], buffer: 's' }, weights: { [moveId('ABM a', 1)]: [1, 0, 1] } };
assert.deepEqual(sourcesOf(header, { s: Float32Array.from([0, 1, 2]) })(0).weight, [1, 0, 1]);

// (a mocap take's bones the camera was unsure of: their frames' weights)
const { withWeights } = await import('../mocap/take.js');
assert.deepEqual(Array.from(withWeights([{ q: [0, 0] }, { q: [0, 0], w: [1, 0.25] }]).weights), [1, 1, 1, 0.25]);
console.log('weights ok');
