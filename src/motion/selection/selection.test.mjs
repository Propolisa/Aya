// Move selection: scorers summed by weight, filters reject, ties settled in a fixed order, every pick explained.
import assert from 'node:assert/strict';
import { z } from 'zod';
import { defineScorer, defineFilter } from './scorers.js';
import { makeSelect } from './select.js';
import { choiceFor } from '../stages.js';
import { moveLabels, stateAt, statesOf } from './labels.js';
import { edgesOf, chainTo, highestChained } from './chains.js';
import { affordanceOf, fitOf } from '../traversal/affordance.js';

defineScorer({ kind: 'test-rise', describe: 'test', make: () => ({ move }, { want }) => ({ cost: Math.abs(move.rise - want), why: `rise ${move.rise}` }) });
defineScorer({ kind: 'test-flat', describe: 'test', settings: z.object({ by: z.number().default(1) }), make: ({ by }) => () => by });
defineFilter({ kind: 'test-low', describe: 'test', make: () => ({ move }) => (move.rise < 0.5 ? 'too low' : null) });

const moves = [{ id: 'b@1', rise: 1 }, { id: 'a@1', rise: 1, labels: { quality: 0.9 } }, { id: 'c@1', rise: 0.4 }, { id: 'd@1', rise: 1.5 }];
const on = (kind, extra = {}) => ({ kind, enabled: true, weight: 1, settings: {}, ...extra });
const rank = (settings) => makeSelect({ scorers: [on('test-rise')], filters: [], tie: 'order', near: 1e-9, ...settings }).rank(moves, { want: 1 });

assert.equal(rank({})[0].move.id, 'b@1', 'order: the first listed of equal cost');
assert.equal(rank({ tie: 'id' })[0].move.id, 'a@1', 'id: the least id of equal cost');
assert.equal(rank({ tie: 'quality' })[0].move.id, 'a@1', 'quality: the best measured of equal cost');
assert.equal(rank({ tie: 'id' }).map((c) => c.move.id).join(), rank({ tie: 'id' }).map((c) => c.move.id).join(), 'two runs pick the same');
const reordered = makeSelect({ scorers: [on('test-rise')], filters: [], tie: 'id', near: 1e-9 }).rank([...moves].reverse(), { want: 1 });
assert.equal(reordered[0].move.id, 'a@1', 'id: the pick does not hang on the order the model lists moves in');

const filtered = rank({ filters: [on('test-low')] });
assert.deepEqual([filtered.at(-1).move.id, filtered.at(-1).rejected], ['c@1', 'too low'], 'a rejected move ranks last, with why');
assert.ok(!rank({})[0].rejected);

const weighted = rank({ scorers: [on('test-rise', { weight: 2 }), on('test-flat', { settings: { by: 0.5 } })] });
assert.deepEqual(weighted.find((c) => c.move.id === 'd@1').parts, [{ kind: 'test-rise', cost: 1, why: 'rise 1.5' }, { kind: 'test-flat', cost: 0.5 }], 'each scorer\'s weighted cost and why');
assert.equal(weighted.find((c) => c.move.id === 'd@1').total, 1.5);
assert.equal(rank({ scorers: [on('test-rise', { enabled: false })] }).every((c) => c.total === 0), true, 'a scorer turned off counts nothing');

const keep = makeSelect({ scorers: [on('test-rise')], filters: [], tie: 'id', near: 1e-9 }).rank(moves, { want: 1 }, moves[0]);
assert.equal(keep[0].move.id, 'b@1', 'a kept move wins a tie it is in');

// (the stage's default is today's selection: the rule's cost, the warp's strain and lost speed, in the model's order)
const { method, settings } = choiceFor({}, 'select');
assert.equal(method.name, 'scored');
assert.deepEqual(settings.scorers.map((s) => s.kind), ['rule', 'strain', 'momentum', 'source']);
assert.equal(settings.tie, 'order');
// ---- labels: contacts cut to a move's span in its own time, its states read from them
const clip = { quality: 0.8, confidence: 0.9, contacts: [['left hand', 10.2, 11, 'edge'], ['right hand', 10.2, 11.2, 'edge'], ['left foot', 9, 9.9, 'top']], moves: [['hang', 10.2, 11.2, 2.3, 0.7, true]] };
const hang = moveLabels(clip, [9.5, 11], 1.6);
assert.deepEqual(hang.contacts[0], { limb: 'left hand', from: 0.7, to: 1.5, surface: 'edge' });
assert.deepEqual(hang.states, ['ground', 'hang'], 'hands on an edge, no foot down: a hang');
assert.equal(hang.kind, 'hang'); assert.equal(hang.eligible, true);
assert.equal(stateAt([], 0, 1), 'top'); assert.equal(stateAt([{ limb: 'left foot', from: 0, to: 1, surface: 'wall' }], 0.5), 'wall');

// ---- chains: a face too high for one move is reached through a hang
const mv = (id, rise, states) => ({ id, rise, duration: 1, labels: { states } });
const edges = edgesOf([mv('mantle', 1.2, ['ground', 'top']), mv('jump-hang', 1.4, ['ground', 'hang']), mv('climb-up', 1.1, ['hang', 'top']), mv('run', 0, ['ground', 'ground'])]);
assert.deepEqual(chainTo(edges, 1.2).map((m) => m.id), ['mantle'], 'one move when one reaches');
assert.deepEqual(chainTo(edges, 2.5).map((m) => m.id), ['jump-hang', 'climb-up'], 'a jump to a hang, then a climb up');
assert.equal(chainTo(edges, 3.5), null, 'none past what any chain reaches');
assert.equal(highestChained(edges), 2.5);
assert.deepEqual([statesOf({ kind: 'hang', rise: 0 }), statesOf({ kind: 'climb-up', rise: 2.1 })], [['ground', 'hang'], ['hang', 'top']], 'unlabelled hangs and climb-ups chain by their kind');

// a move's affordance: the box and flight its span meets in its clip's labels, its own measures where it has none
const vaultClip = { quality: 1, confidence: 0.9, contacts: [], moves: [['vault', 1, 2, 1, 0.9, true]], boxes: [[1.2, 1.4, 1, 0.4], [5, 6, 2, 3]], flights: [[1.3, 1.7, -0.1, 1.5]] };
assert.deepEqual(moveLabels(vaultClip, [1, 2.5], 0).fit, { height: 1, depth: 0.4, fall: -0.1, gap: 1.5 });
assert.equal(moveLabels({ ...vaultClip, boxes: [], flights: [] }, [1, 2.5], 0).fit, undefined);
const vault = affordanceOf({ height: 1, rise: 0, forward: 2, flight: 0.5, entry: 3, labels: { kind: 'vault', eligible: true, fit: { depth: 0.4 } } });
const mantle = affordanceOf({ height: 0, rise: 0.9, forward: 0.8, flight: 0.6, entry: 1 });
assert.deepEqual([vault.over, vault.height, vault.depth, mantle.over, mantle.height], [true, 1, 0.4, false, 0.9]);
const tolerance = { height: 0.2, depth: 0.3 }, obstacle = { misses: (f, a) => ({ height: f.obstacle - a.height, depth: Math.max(0, f.depth - (a.depth ?? Infinity)) }) };
assert.ok(Math.abs(fitOf(obstacle, vault, { obstacle: 1.1, depth: 0.5 }, { speed: 3 }, tolerance) - 0.2) < 1e-9, 'a vault fits a box near its own, its misses summed');
assert.equal(fitOf(obstacle, vault, { obstacle: 1.5, depth: 0.5 }, { speed: 3 }, tolerance), null, 'not one a box higher than it clears');
assert.equal(fitOf(obstacle, vault, { obstacle: 1, depth: 0.9 }, { speed: 3 }, tolerance), null, 'nor one deeper');
assert.ok(Math.abs(fitOf(obstacle, vault, { obstacle: 1, depth: 0.4 }, { speed: 7 }, tolerance) - 0.8) < 1e-9, 'one met faster than it enters costs its speed off, weighed');
console.log('selection ok');
