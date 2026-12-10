// node src/corpus/obstacles/obstacles.test.mjs: obstacles inferred from named clips (a mantle onto the dataset's box, a
// dive roll, a drop from a wall, a dash vault with no terrain) and the labels' edits
import assert from 'node:assert/strict';
import '../../training/pipeline/page.mjs';
import { inferObstacles } from './infer.js';

const { corpus } = await import('../corpus.js');
const { readClip } = await import('../clip.js');
const { targetSkeleton } = await import('../retarget.js');
const { edited, labelsOf } = await import('../../data/obstacles.js');
const skel = await targetSkeleton(), clips = await corpus(['parkour', 'parc', 'cmu', 'generated'], { pick: false });
const labelled = async (name) => { const c = clips.find((x) => x.name === name), f = await readClip(c); return inferObstacles(f, skel, { props: f[0].props }); };
const kinds = (l) => l.moves.map((m) => m.kind);

// a mantle onto a box the dataset ships: its box kept, the feet's top meets it within a few cm, the front ledge targeted
const mantle = await labelled('Parkour PKO003_1_Sk00_025');
assert.equal(mantle.source, 'dataset');
assert.ok(kinds(mantle).includes('mantle'), kinds(mantle).join());
assert.ok(mantle.agreement.top < 0.05, `inferred top ${mantle.agreement.top} m off the dataset's`);
assert.ok(mantle.targets.some((t) => t.name === 'front-ledge'));
assert.ok(mantle.quality.score > 0.8);

// a dive roll on flat ground: a landing roll, no box
const roll = await labelled('CMU 128_10 Run Dive Over Roll Run');
assert.deepEqual(kinds(roll), ['roll']);
assert.ok(roll.moves[0].landing);

// a drop from a 1.6 m wall: a ballistic flight, the top it left inferred, the landing targeted
const drop = await labelled('Generated drop_jump_down_high_s7_clean');
const dropped = drop.moves.find((m) => m.kind === 'drop');
assert.ok(dropped && Math.abs(dropped.height - 1.6) < 0.1, JSON.stringify(drop.moves));
assert.ok(drop.flights.some((f) => f.ballistic && Math.abs(f.gravity - 9.81) < 2), JSON.stringify(drop.flights));
assert.ok(drop.obstacles.some((o) => o.type === 'box' && Math.abs(o.top - 1.6) < 0.05));
assert.ok(drop.targets.some((t) => t.name === 'landing'));

// a dash vault with no terrain: a box inferred under the hands, no body point inside it, and idle hands bear nothing
const vault = await labelled('PARC beyond_dash_vault_001');
assert.equal(vault.source, 'inferred');
assert.ok(vault.moves.some((m) => m.kind === 'vault' && m.height > 0.9 && m.height < 1.3), JSON.stringify(vault.moves));
assert.ok(!vault.contacts.some((c) => c.limb.endsWith('hand') && c.from === 0 && c.bears), 'hands resting at the start bear no load');

// the owner's labels stand over the inferred ones; an edit keeps a box's bottom and front face
assert.equal(labelsOf(vault, null).owner, false);
const box = vault.obstacles.find((o) => o.type === 'box'), taller = edited(box, { top: box.top + 0.2 });
assert.ok(Math.abs(taller.centre[1] - taller.size[1] / 2 - (box.centre[1] - box.size[1] / 2)) < 1e-9 && taller.top === box.top + 0.2);
const deeper = edited(box, { depth: box.size[2] + 0.4 }), front = (o) => (o.centre[0] * Math.sin(o.yaw) + o.centre[2] * Math.cos(o.yaw)) - o.size[2] / 2;
assert.ok(Math.abs(front(deeper) - front(box)) < 1e-9);
assert.equal(labelsOf(vault, { obstacles: { list: [taller], accepted: true } }).obstacles[0].top, taller.top);
console.log('obstacles: inference and labels ok');
