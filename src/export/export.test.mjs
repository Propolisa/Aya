// An export into a game's folder: laid out by engine, written again only where changed, what it no longer has removed and
// nothing else touched, Godot's Directory.Build.props made or added to, and Ready to play's game written as the export's own
// in each engine.
import assert from 'node:assert/strict';
import { buildExport } from './build.js';
import { writeExport, LEDGER } from './write.js';

const memory = (files = {}) => ({ files, writes: [],
  read: async (p) => files[p] ?? null, write: async function (p, b) { this.writes.push(p); files[p] = b; }, remove: async (p) => { delete files[p]; } });
const text = (s) => new TextEncoder().encode(s), read = (b) => new TextDecoder().decode(b);
const pkg = (id, name, skeleton = { id: 'xbot', bones: [] }) => ({ id, files: { 'character.json': text(JSON.stringify({ id, character: { name, model: 'xbot' }, skeleton, scripts: {} })) }, manifest: { id, version: 1 } });
const host = { sources: async () => ({ 'Glue.cs': 'class Glue {}' }), runtime: async () => ({ files: { M_runtime: 'class M {}' }, report: [] }), model: async (file) => text(file) };
const exportOf = (packages, settings = {}) => buildExport({ project: 'p', settings: { engine: 'godot', ...settings }, packages }, host);

await assert.rejects(exportOf([pkg('a', 'A', null)]), /a has no Skeleton for its Body \(xbot\)/, 'a package no game can play is refused');

const game = memory({ 'Directory.Build.props': text('<Project>\n  <PropertyGroup><Nullable>enable</Nullable></PropertyGroup>\n</Project>\n'), 'game.cs': text('mine') });
const first = await writeExport(await exportOf([pkg('a', 'A'), pkg('b', 'B')]), game);
assert.deepEqual(Object.keys(game.files).filter((p) => p.startsWith('aya/')).sort(), ['aya/a/character.json', 'aya/a/manifest.json', 'aya/b/character.json', 'aya/b/manifest.json']);
assert.ok(game.files['addons/aya/Glue.cs'] && game.files['addons/aya/Runtime/gen/M_runtime.cs'] && game.files['addons/aya/AYA-EXPORT.md'], 'the code goes in addons/aya');
assert.match(read(game.files['Directory.Build.props']), /<Nullable>enable<\/Nullable>[\s\S]*<AllowUnsafeBlocks>true<\/AllowUnsafeBlocks>[\s\S]*<\/Project>/, 'added to the game\'s own props');
assert.equal(first.written, 8);

game.writes.length = 0;
const same = await writeExport(await exportOf([pkg('a', 'A'), pkg('b', 'B')]), game);
assert.deepEqual([same.written, game.writes], [0, [LEDGER]], 'nothing changed, nothing written');

game.writes.length = 0;
const changed = await writeExport(await exportOf([pkg('a', 'A2')]), game);
assert.deepEqual([changed.written, changed.removed], [2, 2]);
assert.ok(!game.files['aya/b/character.json'] && game.files['aya/a/character.json'] && read(game.files['game.cs']) === 'mine', 'b removed, the game\'s own file kept');

const only = memory();
await writeExport(await exportOf([pkg('a', 'A')], { engine: 'unity', runtime: false, packages: 'Assets/StreamingAssets/Chars/' }), only);
assert.deepEqual(Object.keys(only.files).sort(), [LEDGER, 'Assets/Aya/AYA-EXPORT.md', 'Assets/StreamingAssets/Chars/a/character.json', 'Assets/StreamingAssets/Chars/a/manifest.json'], 'packages only, in the folder given');

const GAME = ['package.json', 'index.html', 'main.js', 'public/aya/a/character.glb'];
const web = memory();
await writeExport(await exportOf([pkg('a', 'A')], { engine: 'babylon' }), web);
assert.ok(GAME.every((p) => !web.files[p]), 'Ready to import writes no game');
await writeExport(await exportOf([pkg('a', 'A'), pkg('b', 'B')], { engine: 'babylon', ready: 'play' }), web);
const ledger = JSON.parse(read(web.files[LEDGER])).files;
assert.ok(GAME.every((p) => web.files[p] && ledger[p]), 'Ready to play writes the game as the export\'s own files');
const main = read(web.files['main.js']);
assert.ok(main.includes("from './src/aya/aya-runtime.js'") && main.includes("'aya/a/'"), 'it plays the first Character with the runtime exported');
assert.match(read(web.files['src/aya/AYA-EXPORT.md']), /## Play it\n\n1\. npm install\n2\. npm run dev/);
await writeExport(await exportOf([pkg('a', 'A')], { engine: 'babylon' }), web);
assert.ok(GAME.every((p) => !web.files[p]), 'back to Ready to import, the game is removed');
for (const [engine, own] of [['godot', ['project.godot', 'main.tscn', 'Game.cs', 'aya/a/character.glb']], ['unity', ['Packages/manifest.json', 'Assets/Game.cs', 'Assets/StreamingAssets/Aya/a/character.glb']]]) {
  const played = await exportOf([pkg('a', 'A')], { engine, ready: 'play' });
  assert.ok(own.every((p) => played.files[p]) && !played.warnings.length, `${engine} Ready to play writes its game`);
}
const unready = await exportOf([{ ...pkg('a', 'A'), files: { 'character.json': text(JSON.stringify({ id: 'a', character: { name: 'A', model: 'clay' }, skeleton: { id: 'clay', bones: [] }, scripts: {} })) } }], { ready: 'play' });
assert.match(unready.warnings.join(), /Body is drawn as no model Aya has.*: exported ready to import/);
console.log('export: ok');
