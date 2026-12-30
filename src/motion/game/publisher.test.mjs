// node src/motion/game/publisher.test.mjs: a Character is handed on only once every datablock it names has resolved; one
// pending (a Body's Skeleton before it is detected from its model) holds it and is asked for, and the Character goes
// out whole as it arrives. One named that the project lacks altogether holds nothing. A page's package writes wait for
// its project to load from their store, then write the latest; a page holding another project writes none.
import assert from 'node:assert/strict';
import { createDoc } from '../../core/doc.js';
import '../../core/cycles.js';
import '../../models/body.js';
import '../../motion/skeleton.js';
import '../characters.js';
import { packageWriter, publisher } from './publisher.js';

const doc = createDoc();
assert.deepEqual(doc.load({ characters: { hero: { body: { id: 'sophie' }, layers: [], rules: ['gone'] } } }), []);
const sent = [], asked = [];
let arrive;
const { waiting, handOn } = publisher({ send: (d) => sent.push(d), ask: (path) => { asked.push(path); return new Promise((done) => { arrive = done; }); } });
doc.subscribe((data) => handOn(doc.stored, data));
handOn(doc.stored, doc.data);
assert.deepEqual(sent, [], 'nothing is handed on while its Skeleton is pending');
assert.deepEqual(waiting.hero, ['skeletons/sophie'], 'what it waits for is told, a missing rule not among it');
assert.deepEqual(asked, ['skeletons/sophie'], 'and asked for once');

doc.set(['skeletons', 'sophie'], { model: 'sophie' });
arrive();
await new Promise((done) => setTimeout(done));
assert.equal(sent.length, 1, 'handed on once, as it resolves');
assert.equal(sent[0].body.skeleton, 'sophie');
assert.equal(sent[0].skeleton.model, 'sophie', 'whole, with the Skeleton it waited for');
assert.equal(waiting.hero, undefined);
assert.deepEqual(asked, ['skeletons/sophie']);

const writes = () => {
  let load; const puts = [];
  const w = packageWriter({ put: (id, json) => { puts.push([id, json]); }, ready: new Promise((done) => { load = done; }) });
  return { w, puts, load };
};
const loaded = writes(), other = writes();
for (const { w } of [loaded, other]) { w.write('hero', '1', 0); w.write('hero', '2', 1); }
assert.deepEqual(loaded.puts, [], 'nothing is written before the project loads');
loaded.load(true); other.load(false);
await loaded.w.written(); await other.w.written();
assert.deepEqual(loaded.puts, [['hero', '2']], 'the latest is written once it loads from the store');
assert.deepEqual(other.puts, [], 'a page holding another project writes nothing');
other.w.write('hero', '3', 2); await other.w.written();
assert.deepEqual(other.puts, [], 'nor later');
console.log('publisher ok');
