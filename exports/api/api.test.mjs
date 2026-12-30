// node exports/api/api.test.mjs: the game API's generated files are those its sources make now, and a package's names
// are the ones a game uses (the Archer's)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { apiFiles } from './generate.mjs';
import { packageNames } from './names.js';

for (const [path, text] of Object.entries(apiFiles())) assert.equal(readFileSync(path, 'utf8').replace(/\r\n/g, '\n'), text, `${path} is stale: node exports/api/generate.mjs`);

const archer = JSON.parse(readFileSync(fileURLToPath(new URL('../../data/exports/packages/example-archer/archer/character.json', import.meta.url)), 'utf8'));
const ids = (list) => list.map((n) => n.id);
const names = packageNames(archer);
assert.deepEqual(ids(names.inputs), ['held', 'pitch'], "an Intent's inputs are the free names its layers read, not node outputs");
assert.ok(ids(names.outputs).includes('released') && ids(names.hud).includes('Score'));
assert.ok(['fire', 'aim', 'jump', 'move'].every((a) => ids(names.actions).includes(a)), 'its own actions and those its maps bind');
assert.ok(ids(names.rules).includes('vault') && ids(names.styles).includes('sneak'));
console.log('game API: generated files current, package names read');
