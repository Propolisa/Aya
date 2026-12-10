// The model is a view choice: a Character's model and skeleton overrides (the gallery's pick, before) become the
// project's default view model (settings["project"].model) once, and are dropped. Each file is backed up beside itself
// first and the move recorded as done (project/migrations.json). The dev server runs it on start; `node
// server/migrate-view-model.js [project name]` runs it by hand.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PROJECT, fileOf, projectRoot, readCollection, writeBlock } from './blocks.js';
import { backUp, readJson } from './migrate-reviews.js';

export function migrateViewModel({ project = PROJECT, now = new Date() } = {}) {
  const marker = join(project, 'migrations.json'), done = readJson(marker, {});
  if (done.viewModel || !existsSync(project)) return null;
  const picked = Object.values(readCollection('characters', project)).filter((c) => c.override && ('model' in c.override || 'skeleton' in c.override));
  const settings = readCollection('settings', project).project, model = settings?.model || picked.find((c) => c.override.model)?.override.model;
  const backups = picked.map((c) => backUp(fileOf(project, 'characters', c.id), now));
  for (const { override: { model: _, skeleton: __, ...override }, ...c } of picked) writeBlock(project, 'characters', c.id, { ...c, override });
  if (model && !settings?.model) writeBlock(project, 'settings', 'project', { id: 'project', name: 'project', ...settings, model });
  const moved = picked.map((c) => c.id);
  writeFileSync(marker, `${JSON.stringify({ ...done, viewModel: { at: now.toISOString(), model: model ?? null, characters: moved, backups } }, null, 2)}\n`);
  return { model, characters: moved, backups, summary: moved.length ? `the model is the view's now: ${model} is the project's default view model, dropped from ${moved.join(', ')}` : 'no model overrides to move' };
}

// the dev server's start runs it on the working project
export const viewModelMigration = () => ({
  name: 'aya-view-model',
  configureServer() {
    try { const migrated = migrateViewModel(); if (migrated?.characters.length) console.log(`aya: ${migrated.summary}`); } catch (e) { console.error(`aya: ${e.message}`); }
  },
});

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(migrateViewModel({ project: projectRoot(process.argv[2]) })?.summary ?? 'done before, or no project');
