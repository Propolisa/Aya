// Datablocks copied from presets before links existed (Default, its pipeline, its rules, styles and items) made links
// once: each one whose collection and id a preset has links to that preset, and its differences from the preset become
// its override, so nothing set is lost (its layers' settings read as their kinds read them). Each file is backed up
// beside itself first, the project is read back and checked to read as before, and only then is the move recorded as
// done (project/migrations.json). The dev server runs it on start; `node server/migrate-links.js [project name]`
// runs it by hand.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { PROJECT, fileOf, projectRoot, readProject, writeBlock } from './blocks.js';
import { backUp, readJson, stamp } from './migrate-reviews.js';
import { createDoc, types } from '../src/core/doc.js';
import { formatPath } from '../src/core/paths.js';
import { libraries } from '../src/core/library.js';
import { layerKinds } from '../src/motion/stages.js';
import '../src/motion/preset-library.js';

const blocksOf = (data) => Object.entries(data).flatMap(([c, blocks]) => Object.entries(blocks).map(([id, block]) => [c, id, block]));
const read = (file) => { const doc = createDoc(); doc.load(file); return doc; };
// a datablock with its layers' settings as their kinds read them, defaults filled and settings they no longer have
// dropped, so an older copy differs from its preset only where it was set
const settled = (block) => (!block.layers ? block : { ...block, layers: block.layers.map((l) => ({ ...l, settings: layerKinds.get(l.kind)?.settings.safeParse(l.settings).data ?? l.settings })) });

// the collections the presets were copied into (never groups: a project's group of a layer preset's id is its own)
const SEEDED = ['characters', 'pipelines', 'rules', 'styles', 'items'];

// the project's datablocks a library has, as links: { before, after } by collection and id, read and stored
export function seededLinks(file, library = libraries.get('presets')) {
  const doc = read(Object.fromEntries(Object.entries(file).filter(([c]) => SEEDED.includes(c) && library.ids(c).length)));
  const seeded = blocksOf(doc.data).filter(([c, id, block]) => !block.link && library.block(c, id)), before = {}, after = {};
  for (const [c, id, block] of seeded) { const now = (before[c] ??= {})[id] = settled(block); doc.set([c, id], { ...now, link: { library: library.name, id } }); }
  for (const [c, id] of seeded) (after[c] ??= {})[id] = doc.stored[c][id];
  return { before, after };
}

// the datablocks that would read differently from before
// (a copy's name that is only its id takes the library's name)
const named = (block, now) => (block.name === block.id ? { ...block, name: now?.name } : block);
const changed = (before, stored) => { const now = read(stored).data; return blocksOf(before).filter(([c, id, block]) => !isDeepStrictEqual({ ...now[c]?.[id], link: undefined }, { ...named(block, now[c]?.[id]), link: undefined })).map(([c, id]) => formatPath([c, id])); };
const check = (paths, what) => { if (paths.length) throw new Error(`links ${what}: ${paths.join(', ')}`); };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const fieldPath = (c, id, path) => `${formatPath([c, id])}${path.startsWith('[') ? '' : '.'}${path}`;

export function migrateLinks({ project = PROJECT, now = new Date() } = {}) {
  const marker = join(project, 'migrations.json'), done = readJson(marker, {});
  if (done.links || !existsSync(project)) return null;
  const { before, after } = seededLinks(readProject(project)), made = blocksOf(after);
  check(changed(before, after), 'not made, as these would read differently');
  const backups = made.map(([c, id]) => backUp(fileOf(project, c, id), now));
  for (const [c, id, block] of made) writeBlock(project, c, id, block);
  check(changed(before, readProject(project)), `written but not read back as before (backups beside each file: ${backups.join(', ')})`);
  const overrides = made.flatMap(([c, id, block]) => Object.keys(block.override).map((path) => fieldPath(c, id, path)));
  const counts = Object.entries(after).map(([c, blocks]) => plural(Object.keys(blocks).length, types.get(c).name.toLowerCase())).join(', ');
  writeFileSync(marker, `${JSON.stringify({ ...done, links: { at: now.toISOString(), linked: made.map(([c, id]) => formatPath([c, id])), overrides, backups } }, null, 2)}\n`);
  return { linked: made.length, overrides, backups,
    summary: `linked ${plural(made.length, 'datablock')} to their presets (${counts || 'none'}), keeping ${plural(overrides.length, 'changed field')} as ${overrides.length === 1 ? 'an override' : 'overrides'}${overrides.length ? ` (${overrides.join(', ')})` : ''}${backups.length ? `; each file backed up beside itself as .${stamp(now)}.bak` : ''}` };
}

// the dev server's start runs it on the working project (a failure leaves the project as it was, its copies still read)
export const linksMigration = () => ({
  name: 'aya-links',
  configureServer() {
    try { const migrated = migrateLinks(); if (migrated) console.log(`aya: ${migrated.summary}`); } catch (e) { console.error(`aya: ${e.message}`); }
  },
});

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(migrateLinks({ project: projectRoot(process.argv[2]) })?.summary ?? 'nothing to link: done before, or no project');
