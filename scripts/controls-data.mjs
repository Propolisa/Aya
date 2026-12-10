// node scripts/controls-data.mjs <example project> <out.json>: the controls overlay's data, { data: the project's, its
// links resolved, controls by device }, with the Kenney files its pad pictures draw in prompts/ beside it, so an
// engine's demo shows another project's overlay (Godot: -- --controls-data=), laying its pictures out with pictureOf.
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDoc } from '../src/core/doc.js';
import { openLibrary } from '../src/core/library.js';
import { controlsOf } from '../src/input/controls-of.js';
import { pictureOf, promptFiles } from '../src/input/device-pictures.js';
import { projectRoot, readProject } from '../server/blocks.js';
import './recordings.mjs';

// an example project's data as readers see it, its links to other projects resolved
export async function exampleData(name) {
  const stored = readProject(projectRoot(`example:${name}`));
  const libraries = Object.values(stored).flatMap((blocks) => Object.values(blocks ?? {})).map((b) => b?.link?.library).filter((l) => l?.startsWith('project:'));
  await Promise.all([...new Set(libraries)].map(openLibrary));
  const doc = createDoc(); doc.load(stored);
  return doc.data;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [name, out] = process.argv.slice(2), data = await exampleData(name), devices = ['keyboard', 'gamepad', 'touch'];
  writeFileSync(out, JSON.stringify({ data, controls: Object.fromEntries(devices.map((d) => [d, controlsOf(data, d)])) }));
  mkdirSync(join(dirname(out), 'prompts'), { recursive: true });
  const files = new Set(['xbox', 'playstation'].flatMap((layout) => promptFiles(pictureOf(data, 'gamepad', layout))));
  for (const name of files) copyFileSync(new URL(`../src/input/prompts/${name}.svg`, import.meta.url), join(dirname(out), 'prompts', `${name}.svg`));
  console.log(`${name}: controls data for ${devices.join(', ')} in ${out}`);
}
