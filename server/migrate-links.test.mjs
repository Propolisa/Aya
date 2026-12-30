// node server/migrate-links.test.mjs: a project seeded with copies of the presets becomes links once, every changed
// field kept as an override, the files backed up; a preset's later change then reaches the linked Character; a new
// project is seeded with links
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrateLinks } from './migrate-links.js';
import { readProject, writeBlock } from './blocks.js';
import { createDoc, types } from '../src/core/doc.js';
import { defineLibrary, libraries } from '../src/core/library.js';
import { call } from '../src/core/commands.js';
import '../src/core/builtins.js';
import '../src/motion/traversal/presets.commands.js';

const presets = libraries.get('presets'), SEEDED = ['characters', 'pipelines', 'rules', 'styles', 'items'];
const scratch = mkdtempSync(join(tmpdir(), 'aya-links-')), project = join(scratch, 'project'), now = new Date('2026-11-24T10:00:00Z');
const read = () => { const doc = createDoc(); return { doc, problems: doc.load(readProject(project)) }; };

// the project as the old seeding left it: full copies of default, its pipeline, rules, styles and items
const copy = (c, id) => types.get(c).schema.parse({ ...presets.block(c, id), id, name: id });
for (const c of SEEDED) for (const id of presets.ids(c)) if (c !== 'characters' || id === 'default') writeBlock(project, c, id, copy(c, id));
// set since: its Body and the level of detail; an older copy's arm settings lack one added since; a rule of its own
writeBlock(project, 'characters', 'default', { ...copy('characters', 'default'), body: { id: 'akai', outfit: '', inputs: {} }, detail: 'medium' });
const balance = copy('rules', 'balance'), { mix, ...older } = balance.layers[1].settings;
writeBlock(project, 'rules', 'balance', { ...balance, layers: balance.layers.with(1, { ...balance.layers[1], settings: older }) });
writeBlock(project, 'rules', 'my-ledge', { action: 'mantle', situation: 'ledge' });
const { doc: before } = read(), file = (c, id) => join(project, c, `${id}.json`), original = readFileSync(file('characters', 'default'), 'utf8');

try {
  const migrated = migrateLinks({ project, now });
  assert.equal(migrated.linked, 1 + 1 + presets.ids('rules').length + presets.ids('styles').length + presets.ids('items').length, 'each seeded datablock linked');
  assert.deepEqual(migrated.overrides, ['characters["default"].body.id', 'characters["default"].detail'], 'only what was set is overridden');
  assert.match(migrated.summary, /^linked 34 datablocks to their presets \(1 character, 2 items, 1 pipeline, 28 rules, 2 styles\), keeping 2 changed fields as overrides \(/);
  assert.equal(readFileSync(`${file('characters', 'default')}.20261124-100000.bak`, 'utf8'), original, 'each file backed up first, as it was');
  const { link: { base, ...link }, ...stored } = JSON.parse(readFileSync(file('characters', 'default'), 'utf8'));
  assert.deepEqual({ ...stored, link }, { id: 'default', link: { library: 'presets', id: 'default' }, override: { 'body.id': 'akai', detail: 'medium' } }, 'a link and a sparse override, never a copy');
  assert.equal(base.layers.length, presets.block('characters', 'default').layers.length, 'with the preset it took in');
  assert.deepEqual(JSON.parse(readFileSync(file('rules', 'balance'), 'utf8')).override, {}, 'a setting added since reads as its kind\'s default');
  assert.equal(JSON.parse(readFileSync(file('rules', 'my-ledge'), 'utf8')).link, undefined, 'a datablock no preset has stays the project\'s own');

  const { doc: after, problems } = read();
  assert.deepEqual(problems, []);
  for (const c of SEEDED) for (const [id, block] of Object.entries(before.data[c])) {
    const { link, ...read } = after.data[c][id], settled = c === 'rules' && id === 'balance' ? { ...block, layers: block.layers.with(1, { ...block.layers[1], settings: { ...older, mix } }) } : block;
    assert.deepEqual(read, { ...settled, name: settled.name === id ? read.name : settled.name }, `${c}["${id}"] reads as before, a name that was only its id now its preset's`);
  }
  assert.deepEqual(JSON.parse(readFileSync(join(project, 'migrations.json'), 'utf8')).links.overrides, migrated.overrides, 'recorded as done');
  assert.equal(migrateLinks({ project, now }), null, 'once');

  // a preset change is offered to the linked Character, and taken in keeps its overrides
  const preset = presets.block('characters', 'default'), pipeline = presets.block('pipelines', 'default');
  defineLibrary({ ...presets, block: (c, id) => (c === 'characters' && id === 'default' ? { ...preset, layers: preset.layers.map((l) => (l.name === 'Sprint Lean' ? { ...l, weight: 0.6 } : l)) }
    : c === 'pipelines' && id === 'default' ? { stages: { ...pipeline.stages, flight: { method: 'airborne', settings: { absorb: 0.25 } } } } : presets.block(c, id)) });
  const { doc: updated } = read(), take = (path) => call({ doc: updated, selection: [] }, 'data.reconcile', { path });
  assert.ok(call({ doc: updated, selection: [] }, 'data.upstream', { path: 'characters["default"]' }).clean, 'offered, reconciling on its own');
  take('characters["default"]'); take('pipelines["default"]');
  const character = updated.get(['characters', 'default']);
  assert.equal(character.layers.find((l) => l.name === 'Sprint Lean').weight, 0.6, 'the preset\'s new weight reaches it');
  assert.deepEqual([character.body.id, character.detail], ['akai', 'medium'], 'what the project set stays');
  assert.equal(updated.get(['pipelines', 'default', 'stages', 'flight', 'settings', 'absorb']), 0.25, 'and its pipeline\'s');
  defineLibrary(presets);
} finally { rmSync(scratch, { recursive: true, force: true }); }

// a new project's default is seeded as links, nothing copied
const seeded = createDoc();
call({ doc: seeded }, 'character.from_preset', { preset: 'default' });
const stored = Object.entries(seeded.stored).flatMap(([c, blocks]) => Object.values(blocks).map((b) => [c, b]));
assert.equal(stored.length, 31);
assert.ok(stored.every(([, b]) => b.link?.library === 'presets' && !Object.keys(b.override).length), 'each one a link with no override');
assert.ok(!existsSync(scratch));
console.log('migrate links: all passed');
