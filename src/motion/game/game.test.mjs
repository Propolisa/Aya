// node src/motion/game/game.test.mjs: a packaged Character carries only what it plays, its manifest's version moves
// only when a file changes, a package refuses clip sets a game may not ship and credits the rest, and a game's Character
// takes each kind of newer package as it plays without a jump
import assert from 'node:assert/strict';
import { fixtureModel } from '../fixtures/model.mjs';
import { loadModel } from '../model.js';
import { TAPES } from '../tapes.js';
import { characterData, manifestOf, hashBytes, FILES } from './package.js';
import { GameCharacter } from './character.js';
import { setsOf } from '../../../server/package.js';
import { creditsOf, shippable } from '../../corpus/licences.js';

const project = {
  characters: { hero: { model: 'xbot', pipeline: 'p', detail: 'high', layers: [], rules: ['ledge'], drivers: [] } },
  pipelines: { p: { stages: {} }, other: { stages: {} } }, rules: { ledge: { layers: [] }, unused: { layers: [] } }, reviews: { a: {} },
};
const data = characterData(project, 'hero');
assert.deepEqual(Object.keys(data.rules), ['ledge'], 'only the rules it follows');
assert.ok(!('reviews' in data) && !('other' in (data.pipelines ?? {})), 'no authoring data');

const bytes = new TextEncoder().encode(JSON.stringify(data)), first = manifestOf({ [FILES.data]: bytes }, { project: 'game', id: 'hero' });
assert.equal(manifestOf({ [FILES.data]: bytes }, { project: 'game', id: 'hero' }, first), first, 'same files, same version');
assert.equal(manifestOf({ [FILES.data]: new Uint8Array([1]) }, { project: 'game', id: 'hero' }, first).version, first.version + 1);
assert.notEqual(hashBytes(new Uint8Array([1, 2])), hashBytes(new Uint8Array([2, 1])));

const { bytes: file } = await fixtureModel(), model = { hash: 'a', ...loadModel(file) }, world = TAPES['start-run-stop'].world;
assert.doesNotThrow(() => shippable(setsOf(file)), 'the fixture model ships');
assert.throws(() => shippable(['100style', 'motionpatches']), /MotionPatches \(CC BY-NC\).*"motionpatches"/);
assert.throws(() => shippable(['nowhere']), /no licence recorded for clip set "nowhere"/);
const credits = creditsOf(['abm', 'abmlegs', 'dijon', 'parc'], (name) => `text of ${name}`);
assert.equal(credits.match(/^AddBiomechanics:/gm).length, 1, 'a shared licence credited once');
assert.equal(creditsOf(['dijon', 'parc'], (name) => `text of ${name}`), [
  'Motion data credits', '', 'Dijon: CC0, https://creativecommons.org/publicdomain/zero/1.0/',
  'PARC: MIT, https://huggingface.co/datasets/mxucg/PARC', '  PARC: Xu, Shi, Yin and Peng, SIGGRAPH 2025; motion capture by Beyond Capture Studios',
  '', '---- PARC licence', '', 'text of MIT-parc.txt', ''].join('\n'));
assert.match(creditsOf(['generated'], () => ''), /\n  Motions generated with NVIDIA Kimodo \(NVIDIA Open Model License, https:[^\n]+\n  Built with Meta Llama 3 \(Llama 3 Community License, https:\/\/www\.llama\.com\/llama3\/license\/\)\n/);
assert.doesNotMatch(credits, /Apache/, 'only the texts of the sets present');
const game = new GameCharacter({ manifest: { version: 1 }, data, model }, { position: [1, 2] });
const walk = (n) => { for (let i = 0; i < n; i++) game.update(1 / 60, { velocity: [0, 1.4] }, world); };
const swapped = (pkg) => { const at = [...game.at]; const how = game.swap(pkg); walk(1); return { how, moved: Math.hypot(game.at[0] - at[0], game.at[2] - at[2]) }; };
walk(120);
const styled = { ...data, character: { ...data.character, layers: [{ kind: 'lean', name: 'Lean' }] } };
for (const [pkg, how] of [[{ ...game.pkg, data: styled }, 'configured'], [{ ...game.pkg, data: { ...styled, pipeline: { stages: { ground: { method: 'locked', settings: {} } } } } }, 'rebuilt'], [{ ...game.pkg, model: { ...model, hash: 'b' } }, 'reloaded']]) {
  const s = swapped(pkg);
  assert.equal(s.how, how);
  assert.ok(s.moved < 0.1, `${how}: the body stays where it was (${s.moved.toFixed(3)} m)`);
}
assert.ok(game.state.position.every(Number.isFinite));
console.log('game package ok');
