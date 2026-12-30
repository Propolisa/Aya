// node src/motion/interact.test.mjs: the everyday situations find what they say, rules ask by button, held button,
// stick or on their own, a rule with no action holds its layers and floor, a move at a spot is walked to and held, Items
// and the presets are plain datablocks, and the interactions gym lays its level and tapes
import assert from 'node:assert/strict';
import { createDoc } from '../core/doc.js';
import { call, CommandError } from '../core/commands.js';
import '../core/builtins.js';
import { compileRule, Rule } from './rules.js';
import { defineSituation } from './situations.js';
import { Item, moveItems, onItem, socketAt } from './interact/items.js';
import './interact/presets.commands.js';
import { RULE_PRESETS } from './interact/presets.js';
import { Gym, generate, tapeOf } from './gym.js';
import './interact/gym.js';
import { fixtureModel } from './fixtures/model.mjs';
import { loadModel } from './model.js';
import { createCharacter } from './runtime.js';
import { Pose, rotate } from './kinematics.js';

const rule = (r) => compileRule(Rule.schema.parse({ id: 'r', name: 'r', ...r }));
const flat = { ground: () => 0, markup: () => [] }, at = [0, 0.9, 0];
const now = (over) => ({ world: flat, at, base: 0, heading: 0, askedSpeed: 0, asked: null, held: {}, ...over });

// ---- seats: a surface at sitting height near the body, its edge's far side sat on facing away; chairs by their turn
const sit = rule({ action: 'sit', situation: 'seat', height: [0.3, 0.6], distance: 1.5, input: 'button', button: 'use' });
const bench = { ground: (x, z) => (z >= 0.6 && z <= 1 && Math.abs(x) < 1 ? 0.45 : 0), markup: () => [] };
assert.ok(!sit.when(now({ world: bench })), 'a seat waits for its button');
const asked = now({ world: bench, asked: 'use' });
assert.ok(sit.when(asked));
const seat = sit.found(asked);
assert.ok(Math.abs(seat.at[1] - 0.8) < 0.06 && Math.abs(seat.top - 0.45) < 1e-9 && Math.abs(Math.abs(seat.heading) - Math.PI) < 0.07, 'sat 0.2 m in from the edge, facing away from it');
assert.ok(!sit.when(now({ world: { ...bench, ground: (x, z) => (z >= 0.6 ? 0.9 : 0) }, asked: 'use' })), 'a ledge too high is no seat');
const chair = { ground: () => 0, markup: () => [{ tags: ['seat'], centre: [1, 0.165, 0], size: [0.42, 0.33, 0.42], yaw: Math.PI / 2, name: 'chair' }] };
const onChair = now({ world: chair, asked: 'use' }); sit.when(onChair);
assert.deepEqual(sit.found(onChair).at, [1, 0]); assert.equal(sit.found(onChair).heading, Math.PI / 2, 'a chair is sat facing its turn');

// ---- things to touch, items and water, each by its markup tag
const touch = rule({ action: 'reach', situation: 'touch', height: [0.3, 2.4], distance: 1.6, input: 'button', button: 'use' });
const bell = { ground: () => 0, markup: () => [{ tags: ['touch'], centre: [0, 1.4, 1], size: [0.1, 0.1, 0.1], name: 'bell' }] }, ring = now({ world: bell, asked: 'use' });
assert.ok(touch.when(ring) && touch.found(ring).name === 'bell' && touch.found(ring).distance === 1);
assert.ok(!touch.when(now({ world: { ...bell, markup: () => [{ ...bell.markup()[0], centre: [0, 2.8, 1] }] }, asked: 'use' })), 'out of the height band');
const crate = Item.schema.parse({ id: 'crate', name: 'crate' }), catalog = { crate };
const laid = { ground: () => 0, markup: () => [{ tags: ['item', 'crate'], centre: [0, 0.2, 1], size: [0.7, 0.4, 0.45], yaw: 0, name: 'crate 1' }] };
const pick = rule({ action: 'pick', situation: 'item', height: [0, 1.2], distance: 1.5, input: 'button', button: 'use' }), lift = now({ world: laid, asked: 'use', catalog, things: {} });
assert.ok(pick.when(lift) && pick.found(lift).thing.type === crate, 'an item laid as markup, its Item from the catalog');
assert.ok(!pick.when({ ...lift, carrying: { name: 'crate 1' } }), 'not with the hands full');
assert.ok(!pick.when({ ...lift, things: { 'crate 1': { item: 'crate', at: [5, 0.2, 5], yaw: 0 } } }), 'an item moved is where it was left');
const wade = rule({ action: 'none', situation: 'water', height: [0.3, 1.25] }), pool = { ground: () => -2, markup: () => [{ tags: ['water'], centre: [0, -0.2, 0], size: [14, 0, 14], name: 'pool' }] }, wet = now({ world: pool });
assert.ok(wade.holds && wade.when(wet) && Math.abs(wade.floor(wet) + 1.45) < 1e-9, 'water holds the body 1.25 m under its surface');
assert.ok(!wade.when(now({ world: { ...pool, ground: () => -0.3 } })), 'too shallow to wade');

// ---- inputs: held (a style), the stick, a tap
const sneak = rule({ action: 'none', situation: 'none', input: 'held', button: 'sneak' }), stand = rule({ action: 'stand', situation: 'none', input: 'stick' });
assert.ok(sneak.when(now({ held: { sneak: 1 } })) && !sneak.when(now({ held: { sneak: 0.2 } })));
assert.ok(stand.when(now({ askedSpeed: 1 })) && !stand.when(now({ askedSpeed: 0.1 })));

// ---- items: sockets on its sides, turned with it
assert.deepEqual(crate.sockets.map((s) => s.part), ['RightWrist', 'LeftWrist']);
assert.deepEqual(onItem({ at: [0, 1, 0], yaw: 0 }, [0.42, 0, 0]).map((v) => +v.toFixed(3)), [-0.42, 1, 0], 'its right is the body\'s right, facing it');
assert.deepEqual(socketAt({ at: [0, 1, 0], yaw: Math.PI / 2, type: crate }, 'left').target.map((v) => +v.toFixed(3)), [0, 1, -0.42]);
const turnedLeft = socketAt({ at: [0, 1, 0], yaw: Math.PI / 2, type: crate }, 'left');
assert.deepEqual([...turnedLeft.normal, ...turnedLeft.grip].map((v) => +v.toFixed(3) + 0), [0, 0, -1, 1, 0, 0], 'its palm side and grip turn with it');
const bare = socketAt({ at: [0, 0, 0], yaw: 0, type: { size: [0.3, 0.6, 0.2], sockets: [{ name: 'top', at: [0, 0.35, 0], normal: [0, 0, 0], grip: [0, 0, 0] }] } }, 'top');
assert.deepEqual([...bare.normal, ...bare.grip], [0, 1, 0, -1, 0, 0], 'a socket with no frame: out from the centre, along the longest side across (its right, -x)');

// ---- the runtime: a rule with no action holds its layer while its button is held and lifts the floor; a move at a
// spot is walked to, played there and held
const model = loadModel((await fixtureModel()).bytes);
const layer = { kind: 'reach', name: 'Up', settings: { part: 'RightWrist', space: 'character', target: [0.3, 1.8, 0.3] } };
const holding = createCharacter(model, { rules: [compileRule(Rule.schema.parse({ id: 'arm', name: 'arm', action: 'none', situation: 'none', input: 'held', button: 'up' }))], layers: [{ ...layer, rule: 'arm' }] });
const wrist = model.skeleton.names.indexOf('RightWrist'), heightAfter = (c, intent) => { for (let i = 0; i < 40; i++) c.update(1 / 30, { intent, world: flat }); return c.inspect().joints[wrist][1]; };
assert.ok(heightAfter(holding, { velocity: [0, 0], style: { up: 1 } }) > heightAfter(createCharacter(model), { velocity: [0, 0] }) + 0.3, 'the layer holds while the button is held');
assert.ok(heightAfter(holding, { velocity: [0, 0] }) < 1.3, 'and lets go after');
defineSituation({ kind: 'test-spot', label: 'Test', describe: 'a spot 1 m ahead', find: () => ({ distance: 1 }), cost: () => 0, spot: () => ({ from: [0, 1], at: [0, 1], heading: 0 }) });
const spotted = createCharacter(model, { rules: [compileRule({ ...Rule.schema.parse({ id: 'hop', name: 'hop', action: 'jump', situation: 'none', input: 'button', button: 'use', hold: true }), situation: 'test-spot' })] });
const states = Array.from({ length: 150 }, (_, i) => { spotted.update(1 / 30, { intent: { velocity: [0, 0], ...(i === 2 && { action: 'use' }) }, world: flat }); return spotted.save(); });
const began = states.findIndex((s) => s.move?.spot?.there);
assert.ok(began > 3 && Math.abs(states[began].position[2] - 1) < 0.25, 'walked to its spot before it plays');
assert.ok(states.at(-1).move?.held && states.at(-1).move.rule === 'hop', 'a rule that holds keeps its move on its last pose');

// ---- offers: a button rule whose situation found something to use, pressed or not, nearest first; a tap chooses one
const lying = now({ world: laid, catalog, things: {} }), offered = pick.offer(lying, laid);
assert.deepEqual([offered.rule, offered.label, offered.button, offered.target.name, offered.distance], ['r', 'r', 'use', 'crate 1', 1], 'an item on offer before use is pressed');
assert.equal(rule({ situation: 'item', height: [0, 1.2], input: 'button', button: 'use', label: 'Pick Up' }).offer(lying, laid).label, 'Pick Up', 'named by its label');
assert.equal(pick.offer(now({ world: flat, catalog, things: {} }), flat), null, 'nothing near, nothing on offer');
assert.equal(rule({ action: 'jump', situation: 'none', input: 'button', button: 'jump' }).offer(now()), null, 'a situation with nothing to use offers nothing');
assert.equal(rule({ action: 'pick', situation: 'item', input: 'auto' }).offer(lying, laid), null, 'nor a rule no button asks for');
for (const [kind, distance] of [['test-near', 1], ['test-far', 2]]) defineSituation({ kind, label: kind, describe: kind, find: () => ({ distance }), cost: () => 0, target: () => ({ name: kind, at: [0, 0, distance] }) });
const offering = () => createCharacter(model, { rules: ['far', 'near'].map((id) => compileRule({ ...Rule.schema.parse({ id, name: id, action: 'jump', input: 'button', button: 'use' }), situation: `test-${id}` }, id)) });
const tapped = (intent) => { const c = offering(); [{}, intent, {}].forEach((i) => c.update(1 / 30, { intent: { velocity: [0, 0], ...i }, world: flat })); return c; };
assert.deepEqual(tapped({}).offers().map((o) => o.rule), ['near', 'far'], 'nearest first');
assert.equal(tapped({ action: 'use' }).inspect().move?.rule, 'near', 'use takes the nearest');
assert.equal(tapped({ action: 'use', offer: 'far' }).inspect().move?.rule, 'far', 'or the offer it names');
assert.equal(tapped({ action: 'use', offer: 'gone' }).inspect().move, null, 'an offer not there takes nothing');
assert.deepEqual(tapped({ action: 'use' }).offers(), [], 'nothing is offered while a move plays');

// ---- a carried item rides with the chest: where its hold puts it, square to the chest, moved with the body at once
const skeleton = { names: ['RightShoulder', 'LeftShoulder', 'RightWrist', 'LeftWrist'] }, chest = (x) => [[x - 0.2, 1.4, 0], [x + 0.2, 1.4, 0], [x - 0.3, 1, 0.3], [x + 0.3, 1, 0.3]];
const carried = { things: { c: { item: 'crate', at: [0.3, 0.9, 0.6], yaw: 0.4, held: true } }, carrying: 'c' }, eased = { crate: { ...crate, hold: { ahead: 0.2, below: 0.3, ease: 0.1 } } };
for (let i = 0; i < 60; i++) moveItems(carried, eased, null, chest(0), { skeleton }, 1 / 30);
const settledAt = carried.things.c.at.map((v) => +v.toFixed(3) + 0);
assert.deepEqual([...settledAt, +carried.things.c.yaw.toFixed(3) + 0], [0, 1.1, 0.425, 0], 'eased to its hold: 0.2 m before the shoulders and 0.3 m below, square to them');
moveItems(carried, eased, null, chest(1), { skeleton }, 1 / 30);
assert.deepEqual(carried.things.c.at.map((v) => +v.toFixed(3) + 0), [1, 1.1, 0.425], 'and carried along with the body, never left behind');

// ---- a hand laid on a socket: its palm into the item, eased in with the reach; off, the hand keeps its turn
const box = { name: 'box', item: 'crate', at: [0, 1.1, 0.45], yaw: 0, type: crate }, right = model.skeleton.names.indexOf('RightWrist');
defineSituation({ kind: 'test-held', label: 'Held', describe: 'a crate before the body', find: () => ({ thing: box }), cost: () => 0 });
function palmInto(lay) {
  const reach = { kind: 'reach', name: 'Right', settings: { part: 'RightWrist', space: 'socket', socket: 'right', lay }, rule: 'hold' };
  const c = createCharacter(model, { rules: [compileRule({ ...Rule.schema.parse({ id: 'hold', name: 'hold', action: 'none' }), situation: 'test-held' }, 'hold')], layers: [reach] });
  for (let i = 0; i < 30; i++) c.update(1 / 30, { intent: { velocity: [0, 0] }, world: flat });
  const { channels, position, heading, base } = c.inspect(), palm = rotate([0, 0, 0], new Pose(model.skeleton).update(channels, { heading, position, base }).turned[right], [0, -1, 0]);
  return -socketAt(box, 'right').normal.reduce((d, v, k) => d + v * palm[k], 0);
}
// (palm ahead: a high five's hand meets what it found head on, its fingers up)
const raised = [-0.25, 1.55, 0.55];
defineSituation({ kind: 'test-raised', label: 'Raised', describe: 'a raised hand before the body', find: () => ({ target: raised }), cost: () => 0 });
function palmAhead(palm) {
  const reach = { kind: 'reach', name: 'Right', settings: { part: 'RightWrist', space: 'found', palm, chain: 6, steps: 12 }, rule: 'five' };
  const c = createCharacter(model, { rules: [compileRule({ ...Rule.schema.parse({ id: 'five', name: 'five', action: 'none' }), situation: 'test-raised' }, 'five')], layers: [reach] });
  for (let i = 0; i < 30; i++) c.update(1 / 30, { intent: { velocity: [0, 0] }, world: flat });
  const { channels, position, heading, base } = c.inspect(), pose = new Pose(model.skeleton).update(channels, { heading, position, base });
  const [palmTo, fingers] = [[0, -1, 0], model.skeleton.rest[right].map((v) => v / Math.hypot(...model.skeleton.rest[right]))].map((v) => rotate([0, 0, 0], pose.turned[right], v));
  const ahead = [raised[0] - position[0], 0, raised[2] - position[2]], l = Math.hypot(...ahead);
  return [palmTo.reduce((d, v, k) => d + v * ahead[k] / l, 0), fingers[1]];
}
const [faces, up] = palmAhead('ahead');
assert.ok(faces > 0.98 && up > 0.98 && palmAhead('socket')[0] < 0.9, `a palm ahead meets the target head on, fingers up (${faces.toFixed(3)}, ${up.toFixed(3)})`);
assert.ok(palmInto(true) > 0.98 && palmInto(false) < 0.9, `a laid hand's palm faces into the item (${palmInto(true).toFixed(3)}, ${palmInto(false).toFixed(3)} unlaid)`);

// ---- presets: plain datablocks made by commands, kept when they exist
const doc = createDoc(), ctx = { doc }, run = (name, input) => { const out = call(ctx, name, input); doc.commit(name); return out; };
doc.set(['pipelines', 'p'], { id: 'p', name: 'p', stages: {} }); doc.commit('pipeline');
const made = run('character.preset', { preset: 'townsperson' });
assert.ok(made.includes('characters["townsperson"]') && made.includes('items["crate"]') && made.includes('styles["sneak"]'));
assert.deepEqual(doc.get(['characters', 'townsperson', 'rules']), Object.values(RULE_PRESETS).flatMap((p) => Object.keys(p.rules)));
assert.equal(doc.get(['rules', 'carry', 'layers']).at(-1).kind, 'balance', 'carrying leans against the load');
assert.deepEqual(run('rule.preset', { preset: 'sit' }), [], 'rules already made are kept');
assert.equal(run('item.preset', { preset: 'box' }), 'items["box"]'); assert.ok(doc.get(['items', 'box', 'mass']) < crate.mass);
assert.throws(() => run('item.preset', { preset: 'box' }), CommandError);
doc.undo(); assert.equal(doc.get(['items', 'box']), undefined, 'one undo step');

// ---- the interactions gym: the town's places, seats at three heights, an item, a pool, the old tapes' taps
const gym = generate(Gym.schema.parse({ id: 'i', name: 'i', generator: 'interactions' }));
assert.equal(gym.level.chairs.length, 8); assert.equal(gym.level.items[0].item, 'crate'); assert.equal(gym.level.water.length, 1);
assert.deepEqual(gym.scenarios.filter((s) => s.id.startsWith('seat-')).map((s) => s.id), ['seat-0.35', 'seat-0.45', 'seat-0.55']);
const carry = gym.scenarios.find((s) => s.id === 'crate'), tape = tapeOf(carry);
assert.deepEqual(tape.frames.flatMap(([, f], i) => (f.action ? [[i, f.action]] : [])), [[3, 'use'], [220, 'use']], 'taps land on their frames');
console.log('interact: all passed');
