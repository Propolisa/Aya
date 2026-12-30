// node src/models/body.test.mjs: Characters kept before Bodies load as they played. A model names its built-in Body; a
// Skeleton, face or geometry, held locally or in a link's override, moves to a project Body for that model, unsaved
// until written; built-in Bodies join the data only where named; an edit of one keeps it as the project's link.
import assert from 'node:assert/strict';
import { createDoc, withBuiltIns } from '../core/doc.js';
import '../core/cycles.js';
import '../motion/preset-library.js';
import '../store/saving.js';
import { drawnBody, skeletonOf } from './body.js';

const eyes = { kind: 'eyes', name: 'Eyes' }, cloak = { kind: 'cloth', name: 'Cloak' };
const doc = createDoc();
const problems = doc.load({
  characters: {
    plain: { model: 'akai' },
    dressed: { model: 'sophie', geometry: [eyes], face: { cage: [0, 1, 2], reach: 0.4 } },
    detected: { model: 'xbot', skeleton: 'xbot' },
    linked: { link: { library: 'presets', id: 'default' }, override: { model: 'ybot', geometry: [cloak], face: { cage: [3, 4, 5], reach: 0.5 } } },
    // (as try-cloth keeps one: its geometry a named list's changes over its library's)
    changed: { link: { library: 'presets', id: 'default', base: { model: 'xbot', geometry: [] } }, override: { model: 'akai', geometry: { added: [{ after: null, item: cloak }] } } },
  },
  settings: { project: { model: 'akai' } },
});
assert.deepEqual(problems, []);
const { data } = doc;
assert.deepEqual(Object.fromEntries(Object.entries(data.characters).map(([id, c]) => [id, c.body.id])), { plain: 'akai', dressed: 'sophie', detected: 'xbot', linked: 'ybot', changed: 'akai' });
assert.equal(data.settings.project.body, 'akai', "the view's default model is its built-in Body");
assert.deepEqual(data.bodies.sophie.geometry.map((e) => e.name), ['Eyes']);
assert.deepEqual(data.bodies.sophie.face, { cage: [0, 1, 2], intensity: 1, reach: 0.4 });
assert.deepEqual(data.bodies.ybot.geometry.map((e) => e.name), ['Cloak'], "a link's geometry override moves to a project Body");
assert.deepEqual(data.bodies.ybot.face.cage, [3, 4, 5]);
assert.equal(doc.stored.characters.linked.override['body.id'], 'ybot');
assert.equal(doc.stored.characters.linked.override.geometry, undefined);
assert.deepEqual(data.bodies.akai.geometry.map((e) => e.name), ['Cloak'], "a link's list changes move as the list they make");
assert.deepEqual([...doc.migrated].sort(), ['bodies/akai', 'bodies/sophie', 'bodies/ybot', 'characters/changed', 'characters/dressed', 'characters/linked'], 'what moved is unsaved until written');
assert.equal(doc.stored.bodies.sophie.link.library, 'builtin', "a project Body is the built-in's link with its changes");
assert.equal(skeletonOf(data.bodies.xbot, data), '', 'a Skeleton of the model\'s own id is the detected one, found once there is one');

assert.deepEqual(Object.keys(data.bodies).sort(), ['akai', 'sophie', 'xbot', 'ybot'], 'built-ins join where named');
assert.ok(Object.keys(withBuiltIns('bodies', data.bodies)).includes('michelle'), 'pickers offer every built-in');
assert.equal(drawnBody(data.characters.plain, data, 'michelle').model, 'michelle', 'a pick draws a built-in the project does not name');

doc.set(['bodies', 'michelle', 'face', 'reach'], 0.6); doc.commit('reach');
assert.deepEqual(doc.stored.bodies.michelle.override, { 'face.reach': 0.6 }, 'an edited built-in is kept as a link with its override');
doc.undo();
assert.equal(doc.stored.bodies?.michelle, undefined, 'undo gives the built-in back');

const again = createDoc();
again.load({ characters: { dressed: { model: 'sophie', geometry: [eyes], face: { cage: [0, 1, 2], reach: 0.4 } } }, bodies: { sophie: doc.stored.bodies.sophie } });
assert.equal(again.data.characters.dressed.body.id, 'sophie', 'loading again before the Character is written finds the Body it moved to');
assert.deepEqual(again.stored.bodies.sophie, doc.stored.bodies.sophie);
assert.deepEqual([...again.migrated], ['characters/dressed']);
console.log('body: ok');
