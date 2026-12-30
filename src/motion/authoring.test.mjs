// node src/motion/authoring.test.mjs: Styles, Rules and Characters as datablocks, a layer stack kept in the order it
// applies (coefficient layers first) and undone as one step an edit, a linked stack edited item by item and a layer
// preset linked as a Group, rules matched by their situation and input, and a Character's stack, styles and rules played
// by the runtime
import assert from 'node:assert/strict';
import { createDoc } from '../core/doc.js';
import { call, CommandError } from '../core/commands.js';
import '../core/builtins.js';
import './authoring.commands.js';
import '../scripts/script.js';
import { missingScripts } from './uses.js';
import { NeedsLocalCopy, defineLibrary, libraries } from '../core/library.js';
import { parsePath } from '../core/paths.js';
import { groupLayers } from './groups.js';
import { characterSetup } from './characters.js';
import { compileRule, Rule } from './rules.js';
import { maskedBones } from './bones.js';
import { measureStyle } from './styles.js';
import { overSupport } from './layers.js';
import { fixtureModel } from './fixtures/model.mjs';
import { loadModel } from './model.js';
import { createCharacter } from './runtime.js';
import { play, TAPES } from './tapes.js';

const doc = createDoc(), ctx = { doc, selection: ['100style/Old_FW.bvh'] };
const run = (name, input) => call(ctx, name, input);

// ---- the types, made with their defaults
run('style.new', { id: 'tired', neutral: ['100style/Neutral_FW.bvh'] });
assert.deepEqual(doc.get(['styles', 'tired', 'clips']), ['100style/Old_FW.bvh'], 'a style\'s clips are the selection');
run('rule.new', { id: 'ledge' }); run('rule.new', { id: 'gap', situation: 'gap' });
assert.equal(doc.get(['rules', 'ledge', 'action']), 'mantle');
assert.equal(doc.get(['rules', 'gap', 'input']), 'button', 'a gap is jumped on the button');
doc.set(['pipelines', 'first-cut'], { id: 'first-cut', name: 'first-cut', stages: {} }); doc.commit('pipeline');
run('character.new', { id: 'hero' });
assert.equal(doc.get(['characters', 'hero', 'pipeline']), 'first-cut', 'a character takes the first pipeline');
assert.throws(() => run('character.new', { id: 'hero' }), CommandError);

// ---- the layer stack: coefficient layers before pose layers whatever the order added, moves kept within their part
const stack = 'characters["hero"].layers', kinds = () => doc.get(['characters', 'hero', 'layers']).map((l) => l.name);
run('layer.add', { path: stack, kind: 'reach' });
run('layer.add', { path: stack, kind: 'style', settings: { style: 'tired' } });
run('layer.add', { path: stack, kind: 'balance' });
run('layer.add', { path: stack, kind: 'push-out' });
run('layer.add', { path: stack, kind: 'reach' });
assert.deepEqual(kinds(), ['Style', 'Reach', 'Balance', 'Push Out', 'Reach.001'], 'the style applies first, then the pose layers in the order added');
run('layer.move', { path: stack, from: 4, to: 1 });
assert.deepEqual(kinds(), ['Style', 'Reach.001', 'Reach', 'Balance', 'Push Out']);
run('layer.move', { path: stack, from: 3, to: 0 });
assert.deepEqual(kinds(), ['Style', 'Balance', 'Reach.001', 'Reach', 'Push Out'], 'a pose layer never moves before a coefficient layer');
assert.throws(() => run('layer.add', { path: stack, kind: 'magic' }), /no layer kind magic/);
assert.throws(() => run('layer.add', { path: 'styles["tired"].clips', kind: 'reach' }), /no layer stack/);
run('data.set', { path: `${stack}[0].weight`, value: 0.6 });
run('data.set', { path: `${stack}[1].enabled`, value: false });
assert.equal(doc.get(['characters', 'hero', 'layers', 0, 'weight']), 0.6);
assert.throws(() => run('data.set', { path: `${stack}[0].weight`, value: 2 }), CommandError, 'a weight is 0 to 1');
// (each edit one undo step)
doc.undo(); doc.undo();
assert.equal(doc.get(['characters', 'hero', 'layers', 1, 'enabled']), true);
doc.undo();
assert.deepEqual(kinds(), ['Style', 'Reach.001', 'Reach', 'Balance', 'Push Out'], 'undo takes back a move');
run('layer.remove', { path: stack, index: 1 });
assert.deepEqual(kinds(), ['Style', 'Reach', 'Balance', 'Push Out']);

// ---- the linked Default's stack: Add Layer, remove and move are the link's own changes by name; the preset stays as it is
const owner = { id: 'default', link: { library: 'presets', id: 'default' }, override: { 'body.id': 'akai' } };
// (a link as stored, without the library values it took in)
const unbased = ({ link: { base, ...link }, ...block }) => ({ ...block, link });
const linkedDoc = createDoc(), lrun = (name, input) => call({ doc: linkedDoc, selection: [] }, name, input);
assert.deepEqual(linkedDoc.load({ characters: { default: structuredClone(owner) } }), []);
lrun('data.set', { path: 'characters["default"].body.id', value: 'akai' });
assert.deepEqual(unbased(linkedDoc.stored.characters.default), owner, "the owner's Default, a Body override alone, stays as it is");
const dstack = 'characters["default"].layers', dnames = () => linkedDoc.get(parsePath(dstack)).map((l) => l.name), at = (name) => dnames().indexOf(name);
const presetNames = dnames();
lrun('layer.add', { path: dstack, kind: 'look-at' });
assert.deepEqual(dnames(), [...presetNames, 'Look At'], 'a linked stack takes a layer');
assert.deepEqual(linkedDoc.stored.characters.default.override.layers.added.map((a) => a.item.name), ['Look At'], "kept as the link's change by name");
lrun('layer.remove', { path: dstack, index: at('Look At') });
assert.deepEqual([dnames(), unbased(linkedDoc.stored.characters.default)], [presetNames, owner], 'and taking it out leaves the link as it was');
lrun('data.set', { path: `${dstack}[${at('Teeter')}].weight`, value: 0.5 });
assert.deepEqual(linkedDoc.stored.characters.default.override, { 'body.id': 'akai', 'layers["Teeter"].weight': 0.5 }, 'a value is an override');
lrun('data.make_local_copy', { path: 'characters["default"]', then: { command: 'layer.add', input: { path: dstack, kind: 'look-at' } } });
assert.deepEqual(linkedDoc.get(parsePath('characters["default-copy"].layers')).map((l) => l.name), [...presetNames, 'Look At'], 'the copy takes the edit');
assert.equal(linkedDoc.get(parsePath('characters["default-copy"].layers')).find((l) => l.name === 'Teeter').weight, 0.5, 'with its overrides');
assert.deepEqual(dnames(), presetNames, 'the linked Default stays');
const presets = libraries.get('presets'), preset = presets.block('characters', 'default');
defineLibrary({ ...presets, block: (c, id) => (c === 'characters' && id === 'default'
  ? { ...preset, layers: [...preset.layers.map((l) => (l.name === 'Sprint Lean' ? { ...l, weight: 0.6 } : l)), { kind: 'stance-width', name: 'Stance Width' }] } : presets.block(c, id)) });
assert.deepEqual(dnames(), presetNames, "a preset's change is offered, not taken unasked");
assert.ok(lrun('data.upstream', { path: 'characters["default"]' }).clean, 'and reconciles on its own');
lrun('data.reconcile', { path: 'characters["default"]' });
assert.deepEqual(dnames(), [...presetNames, 'Stance Width'], "taken, a preset's new layer reaches the linked Default");
assert.equal(linkedDoc.get(parsePath(`${dstack}[${at('Sprint Lean')}].weight`)), 0.6, 'and its changed weight');
defineLibrary(presets);

// ---- a layer preset added to a stack: a group layer playing the preset's Group, linked, so its improvements reach it
const cstack = 'characters["default-copy"].layers';
assert.equal(lrun('layer.preset', { path: cstack, preset: 'carries' }), 'groups["carries"]');
assert.deepEqual(unbased(linkedDoc.stored.groups.carries), { id: 'carries', link: { library: 'presets', id: 'carries' }, override: {} });
const carries = linkedDoc.get(parsePath(cstack)).at(-1);
assert.deepEqual([carries.name, carries.kind, carries.settings.group], ['Carries', 'group', 'carries']);
lrun('data.set', { path: 'groups["carries"].layers[2].weight', value: 0.4 });
assert.deepEqual(linkedDoc.stored.groups.carries.override, { 'layers["Balance"].weight': 0.4 }, 'its fields overridden as any linked datablock\'s');
const group = presets.block('groups', 'carries');
defineLibrary({ ...presets, block: (c, id) => (c === 'groups' && id === 'carries' ? { ...group, layers: group.layers.map((l) => ({ ...l, weight: 0.8 })) } : presets.block(c, id)) });
lrun('data.reconcile', { path: 'groups["carries"]' });
assert.deepEqual(groupLayers([carries], linkedDoc.data).map((l) => l.weight), [0.8, 0.8, 0.4], 'the preset\'s improvement reaches the stack');
defineLibrary(presets);

// ---- a script a layer plays is a datablock it uses: linking the Character brings it, one its library adds later comes
// with the reconciliation, and a project without one is told
const script = (id) => ({ id, name: id, contract: 'node', sources: { js: 'export function step() { return {}; }' } });
const shop = (kinds) => defineLibrary({ name: 'shop', label: 'Shop', ids: () => [],
  block: (c, id) => (c === 'characters' && id === 'archer' ? { id, name: id, layers: kinds.map((kind) => ({ kind, name: kind })) } : c === 'scripts' && ['focus', 'follow'].includes(id) ? script(id) : undefined) });
shop(['focus']);
const archerDoc = createDoc(), arun = (name, input) => call({ doc: archerDoc, selection: [] }, name, input);
assert.equal(arun('data.link', { collection: 'characters', from: 'archer', library: 'shop' }), 'characters["archer"], scripts["focus"]', 'linking the Character links its script');
shop(['focus', 'follow']);
assert.deepEqual(arun('data.upstream', { path: 'characters["archer"]' }).links, ['scripts["follow"]'], 'a new layer\'s script is offered with it');
assert.deepEqual(missingScripts(archerDoc.data), [], 'until taken, the link reads as it took it');
arun('data.reconcile', { path: 'characters["archer"]' });
assert.ok(archerDoc.get(['scripts', 'follow', 'id']) === 'follow' && missingScripts(archerDoc.data).length === 0, 'taking it links the script');
arun('data.remove', { path: 'scripts["follow"]' });
assert.deepEqual([missingScripts(archerDoc.data), archerDoc.get(['scripts', 'follow', 'indirect'])], [[], true], 'removed, it is read from the library again, as Blender reads indirectly linked data');
defineLibrary(presets);

// ---- masks: groups and a hierarchy pick
const skeleton = { names: ['Hips', 'Chest', 'Neck', 'Head', 'RightCollar', 'RightShoulder', 'RightWrist', 'RightHip', 'RightKnee'], parents: [-1, 0, 1, 2, 1, 4, 5, 0, 7] };
assert.deepEqual(maskedBones(skeleton, { groups: [], bones: [] }), skeleton.names, 'an empty mask is the whole body');
assert.deepEqual(maskedBones(skeleton, { groups: ['head'], bones: ['RightShoulder'] }), ['Neck', 'Head', 'RightShoulder', 'RightWrist']);
assert.deepEqual(maskedBones(skeleton, { groups: ['right_arm'], bones: [] }, { groups: [], bones: ['RightShoulder'] }), ['RightShoulder', 'RightWrist'], 'two masks move what both name');

// ---- rule matching: a ledge in its range and near enough, a gap on its button, a seat within reach
const now = (over) => ({ speed: 3, asked: null, ledge: null, takeoff: () => 1.5, climbable: (id, h) => h <= 2.2, ...over });
const ledge = compileRule(Rule.schema.parse({ id: 'ledge', name: 'ledge', height: [0.5, 1.5] }));
assert.ok(ledge.when(now({ ledge: { height: 1, distance: 1 } })));
assert.ok(!ledge.when(now({ ledge: { height: 1.8, distance: 1 } })), 'above its range');
assert.ok(!ledge.when(now({ ledge: { height: 1, distance: 2 } })), 'too far to take off');
assert.ok(ledge.aims && ledge.fits({ height: 1.2 }) && !ledge.fits({ height: 2 }), 'a face out of its range is a wall');
const gap = compileRule(Rule.schema.parse({ id: 'gap', name: 'gap', situation: 'gap', height: [0.5, 10], width: [0.5, 2], input: 'button', button: 'jump' }));
const rise = (d) => (d > 0.6 && d < 1.6 ? -3 : 0);
assert.ok(!gap.when(now({ rise })), 'a gap waits for its button');
const asked = now({ rise, asked: 'jump' });
assert.ok(gap.when(asked));
assert.ok(gap.cost({ forward: 1.8, rise: 0, entry: 3, exit: 3 }, asked) < 0.05, 'a leap taking off before the lip and landing past the far face fits best');
assert.ok(!gap.when(now({ rise: (d) => (d > 0.6 ? -3 : 0), asked: 'jump' })), 'a drop with no far side is no gap');
const seat = compileRule(Rule.schema.parse({ id: 'seat', name: 'seat', situation: 'seat', height: [0.35, 0.6], distance: 0.8, input: 'button', button: 'use' }));
const bench = (from) => ({ world: { ground: (x, z) => (z >= from && z <= from + 0.4 ? 0.45 : 0) }, at: [0, 0, 0], base: 0, asked: 'use' });
assert.ok(seat.when(now(bench(0.5))) && !seat.when(now(bench(1.2))), 'a seat within reach, not one further');

// ---- the support polygon: a centre of mass inside stays, one outside goes to the edge and in by the margin
const feet = [[0, 0], [0.3, 0], [0.3, 0.25], [0, 0.25]];
assert.deepEqual(overSupport(feet, [0.15, 0.1], 0.03), [0.15, 0.1]);
assert.deepEqual(overSupport(feet, [0.15, -0.2], 0.03).map((v) => +v.toFixed(3)), [0.15, 0.03]);

// ---- a Character played: its style at 60%, its rules, a rule's layer only while its move plays
const model = loadModel((await fixtureModel()).bytes), walking = { duration: 2, world: { ground: () => 0 }, intent: () => ({ velocity: [0, 1.4] }) };
const data = { ...doc.data, styles: { tired: { ...doc.get(['styles', 'tired']), clips: ['Old_FW'], neutral: ['Neutral_FW'] } } };
assert.ok(measureStyle(model, data.styles.tired).direction.some(Boolean), 'a style from clips the model has');
assert.equal(measureStyle(model, { ...data.styles.tired, clips: ['nothing'] }), null);
const hero = { ...data.characters.hero, layers: [{ ...data.characters.hero.layers[0], weight: 0.6 }] };
const setup = characterSetup(hero, data, model);
const posed = { ...data, pipelines: { ...data.pipelines, [hero.pipeline]: { stages: { synthesis: { settings: { idle: 'clip', clip: 'aya/idle' } } } } } }, standsIn = (stands) => characterSetup({ ...hero, stands }, posed, model).pipeline.stages.synthesis.settings.clip;
assert.deepEqual(['', 'aya/idle-upright', 'nowhere'].map(standsIn), ['aya/idle', 'aya/idle-upright', 'aya/idle'], "a Character stands in its own Clip, in its pipeline's where that is nowhere to be found");
assert.deepEqual(setup.rules, [], 'a character follows only the rules it names');
const plain = play(createCharacter(model), walking).at(-1).state.channels, tired = play(createCharacter(model, setup), walking).at(-1).state.channels;
assert.ok(tired.some((v, c) => Math.abs(v - plain[c]) > 1e-3), 'the tired walk differs from the plain one');
// (past the start move, which plays as recorded: a coefficient layer styles the gait)
const bone = (n) => model.skeleton.names.indexOf(n), lean = (character) => {
  const frames = play(character, { ...walking, duration: 4 }).slice(150), at = (f, n) => f.state.joints[bone(n)];
  return frames.reduce((a, f) => a + Math.atan2(at(f, 'Neck')[2] - at(f, 'Hips')[2], at(f, 'Neck')[1] - at(f, 'Hips')[1]), 0) / frames.length;
};
assert.ok(lean(createCharacter(model, setup)) > lean(createCharacter(model)) + 0.02, 'an old walk leans forward');
const off = play(createCharacter(model, characterSetup({ ...hero, layers: [{ ...hero.layers[0], enabled: false }] }, data, model)), walking).at(-1).state.channels;
assert.deepEqual(Array.from(off), Array.from(plain), 'a disabled layer plays nothing');

const mantles = (character) => play(character, TAPES.mantle).some((f) => f.state.move?.kind === 'mantle');
const ledgeRule = Rule.schema.parse({ id: 'ledge', name: 'ledge', layers: [{ kind: 'reach', name: 'Grab', settings: { space: 'world', target: [0, 1.2, 3.6] } }] });
const climber = { ...hero, layers: [], rules: ['ledge'] }, withLedge = { ...data, rules: { ledge: ledgeRule } };
assert.ok(mantles(createCharacter(model, characterSetup(climber, withLedge, model))), 'the ledge rule mantles');
const without = createCharacter(model, characterSetup({ ...climber, rules: [] }, withLedge, model));
assert.ok(!mantles(without) && without.inspect().position[2] < 3.6, 'no ledge rule: no mantle, it stands before the ledge');
const grabbing = createCharacter(model, characterSetup(climber, withLedge, model)), dt = 1 / 60, weights = [];
for (let k = 0; k < TAPES.mantle.duration / dt; k++) {
  grabbing.update(dt, { intent: TAPES.mantle.intent(k * dt), world: TAPES.mantle.world });
  const { move, layers } = grabbing.save(); weights.push([move?.rule === 'ledge', layers[0]]);
}
assert.ok(weights.every(([mantling, w], i) => mantling || w < 1 || weights[i - 1][0]), 'the grab is on only while the mantle plays');
assert.ok(weights.some(([mantling, w]) => mantling && w === 1), 'and fully on during it');
assert.ok(weights.at(-1)[1] === 0, 'and blended out after');
console.log('authoring: all passed');
