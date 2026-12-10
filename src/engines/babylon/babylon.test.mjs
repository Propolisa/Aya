// node src/engines/babylon/babylon.test.mjs
import assert from 'node:assert/strict';
import { useBabylon, buildLevel, babylonWorld, levelWorld, tagsOf, showThings, morphsOf, applyShapes } from './index.js';
import { worldPose, touchesOf } from '../../motion/runtimes/pipeline.js';

const BABYLON = await useBabylon(), scene = new BABYLON.Scene(new BABYLON.NullEngine());
const ledge = { name: 'ledge 1.2', x: 0, z: 4, width: 2, depth: 8, height: 1.2, yaw: 0, tags: ['ledge', 'mantle'] };
buildLevel(scene, { boxes: [ledge], start: [0, 0, -5] });
const world = babylonWorld(scene), near = (a, b) => a.every((v, k) => Math.abs(v - b[k]) < 1e-6);

// the ground: a ledge's top over it, the flat ground beside it
assert.equal(+world.ground(0, 4).toFixed(6), 1.2);
assert.equal(+world.ground(5, 4).toFixed(6), 0);
// a ray at the ledge's face hits it square, with its tags; one past it hits nothing
const hit = world.ray([0, 0.5, -2], [0, 0, 1], 5);
assert.ok(near(hit.at, [0, 0.5, 0])); assert.ok(near(hit.normal, [0, 0, -1])); assert.deepEqual(hit.tags, ['ledge', 'mantle']);
assert.equal(world.ray([3, 0.5, -2], [0, 0, 1], 5), null);
// a sphere swept beside the ledge's edge touches it where a thin ray would pass
assert.equal(world.ray([1.2, 0.5, -2], [0, 0, 1], 5), null);
assert.ok(world.sweep(0.3, [1.2, 0.5, -2], [1.2, 0.5, 3]));
// markup: the ledge's tags within reach, at its nearest point
const mark = world.markup([0, 0, -1], 1.5).find((m) => m.tags.includes('ledge'));
assert.ok(near(mark.at, [0, 0, 0])); assert.deepEqual(mark.tags, ['ledge', 'mantle']);
assert.equal(world.markup([0, 0, -3], 1.5).filter((m) => m.tags.includes('ledge')).length, 0);
// the surface over a point: its height, an id the scene keeps for what it is, and its tags
const [top, back] = [world.surface(0, 4), world.surface(0.5, 7)];
assert.ok(Math.abs(top.height - 1.2) < 1e-6 && top.id === back.id); assert.deepEqual(top.tags, ['ledge', 'mantle']); assert.deepEqual(world.surface(5, 4).tags, ['ground']);
// overlap: a capsule 5 mm inside the ledge's face reads its radius and 5 mm deep, out through the face; one clear of it
// nothing; one in its top out through the top
const into = world.overlap([0, 0.5, 0.005], [0, 0.9, 0.005], 0.1);
assert.ok(Math.abs(into.depth - 0.105) < 1e-6 && into.into === 'ledge 1.2' && near(into.normal, [0, 0, -1]));
assert.ok(near(world.overlap([0, 1.25, 2], [0, 1.25, 3], 0.1).normal, [0, 1, 0])); assert.equal(world.overlap([0, 0.5, -0.3], [0, 0.9, -0.3], 0.1), null);
// an item the runtime set down counts where it has it; held up, it is not in the way
const crate = { at: [0, 0.2, -1], yaw: 0, size: [0.7, 0.4, 0.45] };
assert.ok(world.overlap([0, 0.1, -1], [0, 0.3, -1], 0.05, { crate }).into === 'crate'); assert.equal(world.overlap([0, 0.6, -1], [0, 0.9, -1], 0.05, { crate: { ...crate, at: [0, 0.8, -1] } }), null);

// a level's markup laid as tagged nodes: water at its surface over a point, things to touch, items moved where the
// runtime has them
const pools = await levelWorld({ boxes: [], water: [{ name: 'pool', x: 10, z: 0, radius: 2, bank: 1, depth: 1.5, level: -0.2 }], touches: [{ name: 'bell', x: 1, y: 1.5, z: 2 }], items: [{ name: 'box', item: 'crate', x: 3, z: 0, size: [0.5, 0.5, 0.5] }] });
const water = pools.markup([10, pools.ground(10, 0), 0], 3).find((m) => m.tags.includes('water'));
assert.ok(Math.abs(water.at[1] + 0.2) < 1e-6 && pools.ground(10, 0) < -1.4); assert.deepEqual(touchesOf(pools), [{ name: 'bell', x: 1, y: 1.5, z: 2 }]);
showThings(scene, { 'ledge 1.2': { at: [0, 0, 0] } });
assert.ok(Math.abs(world.ground(0, 4) - 1.2) < 1e-6, 'only items are moved');

// tags as glTF extras give them, a list or a comma list
assert.deepEqual(tagsOf({ metadata: { gltf: { extras: { tags: 'ledge, mantle' } } } }), ['ledge', 'mantle']);

// forward kinematics: a two-joint chain turned a quarter about y, canonical +z to +x, placed in the engine's axes, where
// that turn takes +z to -x
const q = [0, Math.sin(Math.PI / 4), 0, Math.cos(Math.PI / 4)];
const { joints } = worldPose({ parents: [-1, 0], rest: [[0, 1, 0], [0, 0, 1]] }, Float32Array.from([...q, 0, 0, 0, 1]), [1, 0, 0], 0);
assert.ok(near(joints[0], [1, 1, 0])); assert.ok(joints[1].every((v, k) => Math.abs(v - [0, 1, 0][k]) < 1e-6));
// a face's shapes on morph targets by their ARKit names, however a model writes them; a target no longer played rests
{
  const head = BABYLON.MeshBuilder.CreateBox('head', {}, scene), manager = new BABYLON.MorphTargetManager(scene);
  const target = (name) => { const t = BABYLON.MorphTarget.FromMesh(head, name, 0); manager.addTarget(t); return t; };
  const [jaw, blink] = [target('jawOpen'), target('EyeBlink_L')]; head.morphTargetManager = manager;
  const bound = { morphs: morphsOf([head]) };
  applyShapes(bound, { jawOpen: 0.7, eyeBlinkLeft: 0.4 }); assert.deepEqual([jaw.influence, blink.influence], [0.7, 0.4]);
  applyShapes(bound, { jawOpen: 0.2 }); assert.deepEqual([jaw.influence, blink.influence], [0.2, 0]);
}
console.log('babylon: all passed');
