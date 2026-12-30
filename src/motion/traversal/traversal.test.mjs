// node src/motion/traversal/traversal.test.mjs: the World over a level's scene and the town,
// the course gym, the traversal situations as rules find them, and the presets made through their commands
import assert from 'node:assert/strict';
import { levelWorld } from '../../engines/babylon/index.js';
import { canonicalWorld } from '../handedness.js';
import { townHeight } from '../../scenes/town/town.js';
import { Gym, generate, tapeOf, scoreboard } from '../gym.js';
import '../gyms/course.js';
import { compileRule, Rule } from '../rules.js';
import { createDoc } from '../../core/doc.js';
import { call } from '../../core/commands.js';
import '../../core/builtins.js';
import './presets.commands.js';
import { RULE_PRESETS, CHARACTER_PRESETS } from './presets.js';
import { fixtureModel } from '../fixtures/model.mjs';
import { loadModel } from '../model.js';
import { createCharacter } from '../runtime.js';
import { characterSetup } from '../characters.js';

// ---- a World over a level's boxes: the ground is the highest top over a point, rays meet faces with their normals,
// markup tags
const level = await levelWorld({ boxes: [{ name: 'bench', x: 0, z: 2, width: 2, depth: 0.4, height: 0.45, tags: ['no-parkour'] }, { name: 'turned', x: 5, z: 0, width: 1, depth: 3, height: 1, yaw: Math.PI / 2, tags: [] }] });
// (meshes keep their points as 32-bit floats)
const near = (a, b) => Math.abs(a - b) < 1e-6;
assert.ok(near(level.ground(0, 2.1), 0.45)); assert.ok(near(level.ground(0, 2.3), 0));
assert.ok(near(level.ground(5, 1), 0), 'a turned box is 3 m along x, 1 m along z'); assert.ok(near(level.ground(6.4, 0), 1));
const hit = level.ray([0, 0.2, 0], [0, 0, 1], 5);
assert.ok(near(hit.at[2], 1.8) && near(hit.normal[2], -1) && hit.tags.includes('no-parkour'), 'a ray meets the bench face on');
assert.equal(level.ray([0, 0.6, 0], [0, 0, 1], 5), null, 'and passes over it');
assert.ok(level.sweep(0.3, [0, 0.5, 0], [0, 0.5, 4]), 'a sweep low enough meets the bench');
assert.deepEqual(level.markup([0, 0, 1.6], 0.3).map((m) => m.tags).filter((t) => !t.includes('ground')), [['no-parkour']]);

// ---- the town: the terrace, the crate on it, the shop roof, the dock, a rail, the café's markup
const town = await levelWorld({ world: 'town' });
assert.ok(Math.abs(town.ground(0, -16) - townHeight(0, -16)) < 1e-3, 'the terrain under no box');
for (const [x, z, h] of [[0, 15, 0.9], [1, 15.4, 1.5], [-4, 19, 2.9], [17, 10.5, 1.2], [13, -1, 0.6], [0, 5, 0]]) assert.ok(Math.abs(town.ground(x, z) - h) < 1e-3, `the town at ${x}, ${z}`);
assert.ok(town.markup([-15, 0, 2], 0.3).some((m) => m.tags.includes('no-parkour')), 'the café tables are no parkour');

// ---- the course gym: the town and the course's traversal scenarios, each with the action it tests
const gym = Gym.schema.parse({ id: 'course', name: 'course', generator: 'course' }), { level: town0, scenarios } = generate(gym);
assert.equal(town0.world, 'town');
assert.ok(scenarios.length >= 30 && scenarios.every((s) => s.action), 'every scenario says what it tests');
const jumps = scenarios.find((s) => s.name === 'jump walking, twice'), tape = tapeOf(jumps);
assert.deepEqual(jumps.taps, [[0.667, 'jump'], [2.5, 'jump']]);
assert.equal(tape.frames.length, 120); assert.equal(tape.frames[20][1].action, 'jump'); assert.equal(tape.frames[75][1].action, 'jump');
assert.deepEqual(jumps.want.moves, { 'jump|gap': 2 }, 'a gap jump counts as a jump');
const goal = scenarios.find((s) => s.action === 'route');
assert.ok(goal.goal && tapeOf(goal).frames[0][1].goal === goal.goal && !tapeOf(goal).frames[1][1].goal, 'a goal is asked on the first frame');
assert.deepEqual(scenarios.find((s) => s.name === 'off the terrace, walking').want.moves, { 'down|gap|drop': 1 });

// ---- the scoreboard: per action, what each runtime does and its problems a tape; parity is doing all the reference does
const two = [scenarios.find((s) => s.name === 'bench, freerun'), scenarios.find((s) => s.name === 'low wall, freerun')];
const run = (done, problems) => ({ at: '', runtime: '', scenarios: Object.fromEntries(two.map((s, k) => [s.id, { passed: false, done: done[k], problems: [], metrics: { problems: problems[k] } }])) });
const [vaults] = scoreboard({ ...gym, scenarios: two, results: { rig: run([true, true], [2, 2]), new: run([true, false], [1, 1]) } }, ['rig', 'new']);
assert.deepEqual([vaults.action, vaults.done, vaults.problems, vaults.clipping, vaults.parity, vaults.missed.map((m) => m.name)], ['vault', [2, 1], [2, 1], [null, null], false, ['low wall, freerun']]);

// ---- situations along the way ahead: s.rise(d) is the ground d m ahead over the ground here
const now = (rise, over = {}) => ({ speed: 3, askedSpeed: 3, asked: null, style: { freerun: 1 }, rise, ledge: null, takeoff: () => 2, climbable: () => true, ...over });
// (the faces below stand 1 m ahead, as the runtime finds them: its distance, its top, and its exact distance)
const face = (rise) => ({ distance: 1, height: rise(1), exact: () => 1 });
const rule = (preset, over = {}) => compileRule(Rule.schema.parse({ id: preset, name: preset, ...RULE_PRESETS[preset].rule, ...over }));
const bench = (d) => (d >= 1 && d < 1.4 ? 0.45 : 0), wall = (d) => (d >= 1 ? 0.9 : 0), terrace = (d) => (d >= 1 ? -0.9 : 0), gap = (d) => (d >= 1 && d < 2.5 ? -3 : 0);
const vault = rule('vault'), at = (rise) => now(rise, { ledge: face(rise) });
assert.ok(vault.when(at(bench)), 'a bench is vaulted');
const found = (r, s) => (r.when(s), r.found(s));
assert.ok(Math.abs(found(vault, at(bench)).depth - 0.4) < 0.02 && found(vault, at(bench)).height === 0, 'over its 0.4 m top, to the level ground beyond');
assert.ok(!vault.when(at(wall)), 'a deep top is no vault');
assert.ok(!vault.when(now(bench, { ledge: face(bench), style: {} })), 'walking, a rule of freerunning plays no move');
assert.ok(!vault.fits(face(bench), { rise: bench }) && vault.fits(face(bench), { rise: bench, style: { freerun: 1 } }), 'walking, the bench is a wall');
assert.ok(!vault.when(now(bench, { ledge: face(bench), takeoff: () => 0.5 })), 'too far to take off yet');
const mantle = rule('mantle'), rail = (d) => (d >= 1 && d < 1.1 ? 0.9 : 0);
assert.ok(mantle.when(at(wall)) && !mantle.when(at(rail)), 'a wall top is mantled onto, a rail with no room on top is not');
// (a rail 0.1 m thick along x at z 1, met 70 degrees off square: deep along the way, thin across it)
const slant = 70 * Math.PI / 180, world = { ground: (x, z) => (Math.abs(z - 1) < 0.05 ? 0.9 : 0) }, slanted = (d) => world.ground(Math.sin(slant) * d, Math.cos(slant) * d);
assert.ok(!mantle.when(now(slanted, { at: [0, 0, 0], heading: slant, world, ledge: { distance: 2.8, height: 0.9, exact: () => 2.78 } })), 'a rail met at a slant is no ledge');
const drop = rule('drop');
assert.ok(Math.abs(found(drop, now(terrace)).distance - 1) < 0.02 && found(drop, now(terrace)).height === -0.9, 'a ledge is dropped off, walking too');
assert.ok(!drop.when(now(gap)), 'a gap is no drop: no room to land below');
assert.ok(!drop.when(now(terrace, { askedSpeed: 0.2 })), 'slowing to stop at an edge, the body stays');
const leap = rule('gap'), across = now(gap), g = found(leap, across);
assert.ok(g && Math.abs(g.width - 1.5) < 0.02 && g.height === 0 && g.over > g.width, 'a gap is leapt to footing across');
assert.ok(leap.cost({ forward: 0.3 + g.width + 0.5, rise: 0, entry: 3, exit: 3 }, across) < 0.05, 'by a leap as long as the gap');
const jump = rule('jump');
assert.ok(!jump.when(now(() => 0)) && jump.when(now(() => 0, { asked: 'jump' })), 'a jump waits for its button');
assert.ok(jump.cost({ entry: 3, exit: 3, rise: 0, height: 0 }, now(() => 0)) < jump.cost({ entry: 0, exit: 0, rise: 0, height: 0 }, now(() => 0)), 'running, a running jump');
assert.ok(rule('mantle').when(at(wall)) && !rule('climb').when(at(wall)), 'a 0.9 m wall is mantled, not climbed');
const kerb = (d) => (d >= 1 ? 0.4 : 0);
assert.ok(rule('step').when(now(kerb, { ledge: face(kerb), style: {} })) && !rule('step').when(now(bench, { ledge: face(bench), style: {} })), 'walking, a high step is taken, a bench is not');

// ---- presets as commands: a rule or a character from a preset, plain datablocks; a character's rules made once
const doc = createDoc(), ctx = { doc }, make = (name, input) => call(ctx, name, input);
doc.set(['pipelines', 'p'], { id: 'p', name: 'p', stages: {} }); doc.commit('pipeline');
make('rule.from_preset', { preset: 'vault', id: 'hop' });
assert.equal(doc.get(['rules', 'hop', 'situation']), 'obstacle');
make('data.set', { path: 'rules["hop"].height', value: [0.3, 0.8] });
make('character.from_preset', { preset: 'runner' });
assert.deepEqual(doc.get(['characters', 'runner', 'rules']), CHARACTER_PRESETS.runner.rules);
assert.equal(doc.get(['characters', 'runner', 'pipeline']), 'p');
make('character.from_preset', { preset: 'walker', id: 'stroller' });
assert.deepEqual(doc.get(['characters', 'stroller', 'rules']), ['step', 'drop', 'jump'], 'a walker steps up, drops and jumps, never parkour');
assert.equal(Object.keys(doc.get(['rules'])).length, 16, 'the walker follows the runner\'s drop and jump, made once');
assert.equal(doc.get(['styles', 'balance', 'amount']), 1.5, 'the balance rule comes with the balance style it plays');
assert.throws(() => make('character.from_preset', { preset: 'walker', id: 'stroller' }), /exists/);
doc.undo();
assert.equal(doc.get(['characters', 'stroller']), undefined, 'undo takes back the character');
make('character.from_preset', { preset: 'default' });
const preset = doc.get(['characters', 'default']);
assert.deepEqual(preset.rules, [...CHARACTER_PRESETS.runner.rules, 'sit', 'stand', 'stand-to-walk', 'touch', 'high-five', 'carry', 'pick', 'put', 'sneak', 'wade'], 'default follows the runner\'s rules, then the townsperson\'s');
assert.deepEqual(preset.layers.map((l) => l.kind), ['foot-placement', 'feet-clear', 'lean', 'spring-bones', 'hands', 'teeter', 'brace', 'grip', 'limbs-clear']);
assert.ok(preset.pipeline === 'default' && doc.get(['pipelines', 'default']).stages.warp && doc.get(['items', 'crate']) && doc.get(['styles', 'sneak']), 'on a pipeline of its own, with the crate it carries and the sneak it plays');

// ---- beams and trunks over a World of boxes: a garden wall's narrow top, a trunk, a wide block
const yard = await levelWorld({ boxes: [{ name: 'wall', x: 0, z: 0, width: 0.3, depth: 6, height: 1.8 }, { name: 'trunk', x: 5, z: 0, width: 0.4, depth: 0.4, height: 4.5 }, { name: 'block', x: -5, z: 0, width: 2, depth: 2, height: 1 }] });
const model = loadModel((await fixtureModel()).bytes);
const there = (at, over = {}) => ({ world: yard, at, base: yard.ground(at[0], at[2]), heading: 0, turn: 0, speed: 1, askedSpeed: 1, asked: null, style: { freerun: 1 }, dt: 1 / 30, model, move: null, holding: {}, ...over });
const beam = rule('balance'), walkway = found(beam, there([0.08, 2.7, 0]));
assert.ok(walkway && Math.abs(walkway.width - 0.3) < 0.05 && Math.abs(walkway.at[0]) < 0.02 && Math.abs(walkway.along[1]) > 0.99, 'a wall\'s narrow top is a beam: its line and way found');
assert.ok(beam.when(there([0.08, 2.7, 0], { askedSpeed: 0 })) && !beam.when(there([0.08, 2.7, 0], { turn: Math.PI / 2 })), 'stood on or walked along, not stepped off across');
assert.ok(!beam.when(there([-5, 1.9, 0])) && !beam.when(there([0, 2.7, 0], { move: 'jump' })), 'a wide top is no beam, nor a rail crossed in a move');
const onWall = there([0.08, 2.7, 0]); beam.when(onWall);
assert.deepEqual(beam.guide(onWall), { at: walkway.at, along: walkway.along }, 'it guides the body onto its line');

const tree = rule('climb-tree'), trunk = found(tree, there([5, 0.9, -0.7]));
assert.ok(trunk && Math.abs(trunk.axis[0] - 5) < 0.03 && Math.abs(trunk.axis[1]) < 0.03 && Math.abs(trunk.radius - 0.2) < 0.03 && trunk.top === 4.5 && trunk.height === 0, 'a trunk ahead: its axis, girth and top through the World\'s rays');
assert.ok(Object.values(trunk.targets).every(([x, , z]) => Math.abs(z + 0.2) < 0.25 && Math.abs(x - 5) < 0.2) && trunk.targets.right_arm[1] > trunk.targets.right_leg[1] + 1, 'each limb holds on to its face, the hands above the feet');
const corner = [-60.59, 1.6, 67.44];
assert.ok(!found(tree, there(corner, { world: town, base: town.ground(corner[0], corner[2]), heading: 0.59 })), "a building's corner is no trunk");
assert.ok(!tree.when(there([5, 0.9, -0.7], { style: {} })) && !tree.when(there([5, 0.9, -2])), 'it takes freerunning and near enough');
const climbing = (over) => there([5, 0.9, -0.44], { holding: { 'climb-tree': trunk }, askedSpeed: 0, style: {}, ...over });
const held = climbing();
assert.ok(tree.when(held) && tree.found(held).height === 0, 'once on, it keeps it whatever is asked, the stick let go holding still');
const pushed = climbing({ askedSpeed: 1 });
assert.ok(tree.when(pushed) && tree.found(pushed).height > 0 && tree.floor(pushed) > 0, 'pushed toward the trunk, the body climbs, carried at the height climbed');
assert.ok(!tree.when(climbing({ asked: 'jump' })), 'its button lets go');
const still = climbing(), spot = tree.when(still) && tree.guide(still);
assert.ok(spot && Math.abs(spot.heading) < 1e-9, 'facing it');

// ---- the rules played: a body climbs a trunk and lets go to land standing; one walks a wall's top on its line
const runner = (rules, position) => {
  const data = { rules: Object.fromEntries(rules.map((id) => [id, RULE_PRESETS[id].rule])), styles: { balance: RULE_PRESETS.balance.styles.balance } };
  return createCharacter(model, { ...characterSetup({ rules, layers: [], pipeline: '' }, data, model), position, heading: 0 });
};
const playFor = (c, seconds, intent, out = []) => { for (let i = 0; i < seconds * 30; i++) out.push(c.update(1 / 30, { intent: intent(i), world: yard })); return out; };
const climber = runner(['climb-tree'], [5, -1.3]), frames = [];
playFor(climber, 4, () => ({ velocity: [0, 1], style: { freerun: 1 } }), frames);
const high = climber.inspect().base;
playFor(climber, 0.5, () => ({ velocity: [0, 0] }), frames);
assert.ok(high > 1 && Math.abs(climber.inspect().base - high) < 0.15, `the body climbs (${high.toFixed(2)} m) and holds still with the stick let go`);
playFor(climber, 2, (i) => ({ velocity: [0, 0], ...(i < 3 && { action: 'jump' }) }), frames);
const events = frames.flatMap((f) => f.events);
assert.ok(events.some((e) => e.kind === 'commit' && e.action === 'climb') && events.some((e) => e.kind === 'land' && e.action === 'climb'), 'a climb commits and lets go as a move does');
assert.ok(climber.inspect().base < 0.05 && climber.inspect().move === null && frames.every((f) => f.pose.every(Number.isFinite)), 'let go, it falls to the ground and stands, no jump played');
const walker = runner(['balance'], [0.06, -2.5]);
playFor(walker, 2, () => ({ velocity: [0, 1] }));
assert.ok(Math.abs(walker.inspect().position[0]) < 0.02 && walker.inspect().base > 1.75, 'along the wall\'s top, drawn onto its line');

// ---- a wall run: a wall 0.55 m to the right (Babylon's +x, facing +z) found at a sprint, run along on a gravity-true arc
// for three strides at most, its feet planted on the wall stride by stride, the near foot first; none on the left, none
// walking. The runtime asks the World in canonical axes, where the right is -x.
const walled = canonicalWorld(await levelWorld({ boxes: [{ name: 'wall', x: 0.75, z: 4, width: 0.4, depth: 6, height: 3, tags: [] }] }));
const wallRule = compileRule(Rule.schema.parse({ id: 'wall-run-right', name: 'wall-run-right', ...RULE_PRESETS['wall-run-right'].rule }));
const runAt = (speed, side = 'right') => ({ world: walled, at: [0, 1, 1.5], base: 0, heading: 0, speed, askedSpeed: speed, style: { freerun: 1 }, holding: {}, dt: 1 / 30, ...(side === 'left' && { heading: Math.PI, at: [0, 1, 6.5] }) });
assert.ok(!wallRule.when(runAt(2)), 'not walking');
const s0 = runAt(6); assert.ok(wallRule.when(s0)); const w0 = wallRule.found(s0);
assert.ok(Math.abs(w0.gap - 0.55) < 0.01 && w0.side === 1 && w0.length >= 2.5 && w0.ends <= 3 * 0.26 + 1e-9);
let w = w0, peak = 0; const heights = [];
for (let k = 0; k < 40; k++) { const s = { ...runAt(6), holding: { 'wall-run-right': w } }; if (!wallRule.when(s)) break; w = wallRule.found(s); heights.push(w.height); peak = Math.max(peak, w.height); }
assert.ok(heights.length / 30 <= w0.ends + 1e-9 && peak > 0.2 && Math.abs(peak - w0.rise ** 2 / (2 * 9.81)) < 0.03, `a gravity arc: ${peak.toFixed(2)} m high for ${(heights.length / 30).toFixed(2)} s`);
assert.ok(Object.values(w0.targets).every((p) => Math.abs(p[0] + 0.45) < 0.01), 'a plant on the wall face, the ankle off it');
assert.ok(!wallRule.when(runAt(6, 'left')), 'the right-hand rule takes no wall on the left');
// (the left-hand rule on the same wall run the other way mirrors it: the wall on the left, the left foot first, the tilt the other way)
const leftRule = compileRule(Rule.schema.parse({ id: 'wall-run-left', name: 'wall-run-left', ...RULE_PRESETS['wall-run-left'].rule })), sl = runAt(6, 'left'), l0 = leftRule.when(sl) && leftRule.found(sl);
assert.ok(l0 && l0.side === -1 && Math.abs(l0.gap - w0.gap) < 1e-6 && l0.ends === w0.ends, 'the left-hand rule takes the wall on the left as the right-hand one takes it on the right');
assert.deepEqual([Object.keys(w0.targets), Object.keys(l0.targets)], [['right_leg'], ['left_leg']], 'the foot nearer the wall plants first');
const [tiltRight, tiltLeft] = ['wall-run-right', 'wall-run-left'].map((id) => RULE_PRESETS[id].rule.layers[0].settings.rotation[2]);
assert.ok(tiltRight === -tiltLeft && tiltRight !== 0, 'the tilts off the wall mirror each other');

console.log('traversal: all passed');
