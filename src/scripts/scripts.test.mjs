// node src/scripts/scripts.test.mjs: each contract's template registers and runs as a built-in does, a script that
// breaks its contract or its syntax is reported with its line, and an edit that fails keeps the last good version
import assert from 'node:assert/strict';
import { Script } from './script.js';
import { TEMPLATES } from './templates.js';
import { syncScripts, scriptStatus } from './run.js';
import { layerKinds, methodFor } from '../motion/stages.js';
import '../motion/layers.js';
import '../motion/methods/index.js';
import { compileRule, Rule } from '../motion/rules.js';
import { checks, evaluator } from '../checks/registry.js';
import { judge, judgedToo } from '../checks/index.js';
import { fixtureModel } from '../motion/fixtures/model.mjs';
import { loadModel } from '../motion/model.js';
import { createCharacter } from '../motion/runtime.js';
import { play, TAPES } from '../motion/tapes.js';

const scriptOf = (id, contract, values = {}) => Script.schema.parse({ id, name: id, contract, ...TEMPLATES[contract], ...values });
let blocks = {};
const sync = (id, block) => { blocks = { ...blocks, [id]: block }; syncScripts(blocks); return scriptStatus(id); };

// ---- every template registers as a built-in of its contract
for (const [id, contract] of [['bend', 'layer'], ['hand-height', 'check'], ['low-wall', 'situation'], ['soft-balance', 'method']]) {
  const status = sync(id, scriptOf(id, contract));
  assert.ok(status.ok, `the ${contract} template loads: ${status.error?.message}`);
  assert.equal(status.running, 'this version');
}
assert.equal(layerKinds.get('bend').stage, 'pose', 'a layer script is a pose layer kind');
assert.ok(checks.has('hand-height') && typeof methodFor({ stages: { balance: { method: 'soft-balance' } } }, 'balance').keep === 'function', 'checks and methods register');

// ---- the layer bends the spine, by its input, in a playing character
const model = loadModel((await fixtureModel()).bytes), names = model.skeleton.names, head = names.indexOf('Head'), hips = names.indexOf('Hips');
const walking = { duration: 1.5, world: { ground: () => 0 }, intent: () => ({ velocity: [0, 1.4] }) };
const bendLayer = (bend) => ({ kind: 'bend', name: 'Bend', weight: 1, settings: { bend }, bones: names });
const headAhead = (layers) => { const { joints } = play(createCharacter(model, { layers }), walking).at(-1).state; return joints[head][2] - joints[hips][2]; };
assert.ok(headAhead([bendLayer(0.6)]) > headAhead([]) + 0.05, 'a positive bend leans the head ahead of the hips');

// ---- the check measures the hand's height on a recorded frame, named by the scope
const at = (y) => names.map((n) => (n === 'RightWrist' ? [0, y, 0] : [0, 1, 0]));
const measure = evaluator([{ id: 'hand-height' }], { names });
assert.equal(measure({ dt: 1 / 30, at: [0, 0, 0], joints: at(1.2), base: 0 }, null, { ground: () => 0.2 })['hand-height'], 1, 'hand height over the ground');
const run2 = { names, parents: model.skeleton.parents, frames: [1.2, 1.5, 0.9].map((y) => ({ dt: 1 / 30, at: [0, 0, 0], joints: at(y) })) };
assert.equal(+judge(run2, judgedToo(), { ground: () => 0.2 })['hand-height'].score.toFixed(3), 1.3, 'the Gym scores a script check by its largest value');

// ---- the situation calls for its rule's action, by its input
const rule = compileRule(Rule.schema.parse({ id: 'step-up', name: 'step-up', situation: 'low-wall', action: 'mantle', distance: 2 }));
assert.equal(rule.when({ ledge: { height: 0.5, distance: 1 }, speed: 2 }), true);
assert.equal(rule.when({ ledge: { height: 1.5, distance: 1 }, speed: 2 }), false, 'a face over the input\'s height is not a low wall');

// ---- the method plays a character
const pipeline = { stages: { ...model.header.pipeline, balance: { method: 'soft-balance', settings: { strength: 1 } } } };
assert.equal(play(createCharacter(model, { pipeline, layers: [bendLayer(0.6)] }), walking).length, 90, 'a script method runs every frame');

// ---- contract violations, reported clearly with the line
let status = sync('no-make', scriptOf('no-make', 'layer', { sources: { js: 'export const describe = "nothing";\n' } }));
assert.match(status.error.message, /exports function make\(inputs, ctx\); this one does not export make/);
status = sync('number', scriptOf('number', 'layer', { sources: { js: 'const a = 1;\nexport function make() {\n  return 3;\n}\n' } }));
assert.match(status.error.message, /make returns a function run\(f\).*it returned number/);
assert.equal(status.error.line, 2, 'a contract error points at the export');
status = sync('reach', scriptOf('reach', 'layer'));
assert.match(status.error.message, /built-in layer is named reach/, 'a script never replaces a built-in');
assert.notEqual(layerKinds.get('reach').script, 'reach');
status = sync('stage', scriptOf('stage', 'method', { stage: 'analysis' }));
assert.match(status.error.message, /stage is one of travel/, 'a method script does a frame stage');

// ---- hot reload: a broken edit keeps the last good version running, its error at its line
const good = blocks.bend, lineWith = (source, text) => source.split('\n').findIndex((l) => l.includes(text)) + 1;
status = sync('bend', { ...good, sources: { js: good.sources.js.replace('const share', 'const share = ;') } });
assert.equal(status.ok, false);
assert.equal(status.error.line, lineWith(good.sources.js, 'const share'), 'a syntax error at its line');
assert.equal(status.running, 'the last good version');
assert.ok(headAhead([bendLayer(0.6)]) > headAhead([]) + 0.05, 'the last good version still plays');
assert.equal(sync('bend', { ...blocks.bend, name: 'Bent' }).ok, false, 'a rename keeps the error of its source');
const throwing = good.sources.js.replace('return (f) => {', 'return (f) => {\n    if (ctx.time > 0.5) null.boom;');
status = sync('bend', { ...good, sources: { js: throwing } });
assert.ok(status.ok, 'an edit that compiles runs at once');
headAhead([bendLayer(0.6)]);
status = scriptStatus('bend');
assert.equal(status.error.when, 'run');
assert.equal(status.error.line, lineWith(throwing, 'null.boom'), 'an error thrown while it runs, at its line');
assert.equal(status.running, 'the last good version', 'the version before takes over');
assert.ok(headAhead([bendLayer(0.6)]) > headAhead([]) + 0.05);

// ---- a node script imports a helper two folders away; an edit of either reloads the node; the source's interface wins
const helper = (k) => `export const lift = (v) => v + ${k};
`;
const nodeSource = `import { lift } from '../../shared/math/lift.js';
import { add } from 'aya';
export const node = { inputs: { by: { type: 'number', default: 1 } }, outputs: { up: 'number', at: 'point' } };
export function step(ctx, inputs, state) {
  return { up: lift(inputs.by), at: add([0, 0, 0], [1, 2, 3]) };
}
`;
sync('shared/math/lift', Script.schema.parse({ id: 'shared/math/lift', name: 'lift', sources: { js: helper(1) } }));
status = sync('tools/aim/up', Script.schema.parse({ id: 'tools/aim/up', name: 'up', sources: { js: nodeSource }, interface: { inputs: [{ name: 'other', type: 'bool' }] } }));
assert.ok(status.ok && status.contract === 'node' && status.differs, `a node script with a helper loads, its own interface over the datablock's: ${status.error?.message}`);
assert.equal(scriptStatus('shared/math/lift').contract, 'module', 'a script with no step is a module');
const stepOf = () => { const kind = layerKinds.get('tools/aim/up'), f = { state: {}, inputs: {}, outputs: {}, body: { position: [0, 0, 0] } }; kind.make(kind.settings.parse({}), model, { name: 'Up' })(f); return f.outputs['Up.up']; };
assert.equal(stepOf(), 2, 'its step runs with the helper and its default input');
sync('shared/math/lift', Script.schema.parse({ id: 'shared/math/lift', name: 'lift', sources: { js: helper(10) } }));
assert.equal(stepOf(), 11, 'an edit of the helper reloads the node that imports it');
status = sync('shared/math/lift', Script.schema.parse({ id: 'shared/math/lift', name: 'lift', sources: { js: "import { lift as up } from '../../tools/aim/up.js';\nexport const lift = up;\n" } }));
assert.match(status.error?.message ?? scriptStatus('tools/aim/up').error?.message ?? '', /cannot import itself/, 'an import cycle is reported');
const legacy = sync('old', Script.schema.parse({ id: 'old', name: 'old', contract: 'layer', source: TEMPLATES.layer.sources.js, inputs: [{ name: 'bend', type: 'number', default: 0.2, min: -1, max: 1 }] }));
assert.ok(legacy.ok && layerKinds.get('old').settings.parse({}).bend === 0.2, 'a script kept before sources and the interface still loads');

// ---- removed scripts leave their registries
blocks = {}; syncScripts(blocks);
assert.ok(!layerKinds.has('bend') && !checks.has('hand-height'), 'a deleted script unregisters');
console.log('scripts: ok');
