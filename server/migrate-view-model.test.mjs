// node server/migrate-view-model.test.mjs: a Character's model and skeleton overrides become the project's default
// view model once, the file backed up, its other overrides kept
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrateViewModel } from './migrate-view-model.js';
import { writeBlock } from './blocks.js';

const scratch = mkdtempSync(join(tmpdir(), 'aya-view-model-')), project = join(scratch, 'project'), now = new Date('2026-11-25T10:00:00Z');
const link = { library: 'presets', id: 'default' }, read = (c, id) => JSON.parse(readFileSync(join(project, c, `${id}.json`), 'utf8'));
writeBlock(project, 'characters', 'default', { id: 'default', link, override: { model: 'akai', skeleton: 'akai', detail: 'medium' } });
writeBlock(project, 'characters', 'other', { id: 'other', model: 'xbot' });
writeBlock(project, 'settings', 'project', { id: 'project', name: 'project', autosave: 'off' });

try {
  const migrated = migrateViewModel({ project, now });
  assert.deepEqual(migrated.characters, ['default']);
  assert.equal(migrated.model, 'akai');
  assert.deepEqual(read('characters', 'default'), { id: 'default', link, override: { detail: 'medium' } }, 'the model overrides dropped, the rest kept');
  assert.deepEqual(read('characters', 'other'), { id: 'other', model: 'xbot' }, "a Character's own model stays");
  assert.deepEqual(read('settings', 'project'), { id: 'project', name: 'project', autosave: 'off', model: 'akai' }, 'the pick is the default view model');
  assert.equal(JSON.parse(readFileSync(`${join(project, 'characters', 'default.json')}.20261125-100000.bak`, 'utf8')).override.model, 'akai', 'backed up first');
  assert.equal(migrateViewModel({ project, now }), null, 'once');
  console.log('migrate-view-model: ok');
} finally { rmSync(scratch, { recursive: true, force: true }); }
