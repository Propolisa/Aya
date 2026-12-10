// Action Pack plays every Clip it holds: each is some state's, on either Character, which both extend Hello's.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { projectRoot, readProject } from '../server/blocks.js';
import { setupOf } from './recordings.mjs';

const root = projectRoot('action-pack'), data = readProject(root);
const clipsOf = (settings) => (settings.states ?? []).flatMap((s) => [s.clip, ...(s.blend?.points ?? []).map((p) => p.clip)]).filter(Boolean);
const held = readdirSync(`${root}/clips`, { withFileTypes: true }).filter((d) => d.isDirectory())
  .flatMap((d) => readdirSync(`${root}/clips/${d.name}`).filter((f) => f.endsWith('.json')).map((f) => `${d.name}/${f.slice(0, -5)}`));
for (const id of ['mannequin', 'mannequin-f']) {
  const { block } = await setupOf({ version: 'play', data }, `character:${id}`, 'park');
  const played = new Set(block.layers.flatMap((l) => clipsOf(l.settings)));
  assert.deepEqual(held.filter((c) => !played.has(c)), [], `${id}: Clips no state plays`);
  const hello = readProject(projectRoot('hello')).characters.mannequin, body = block.layers.find((l) => l.name === 'Body').settings;
  for (const s of hello.layers[0].settings.states) assert.ok(body.states.some((t) => t.name === s.name), `${id} lacks Hello's ${s.name}`);
}
// (every wheel slot's icon is one src/input/icons.js finds)
const wheels = (o) => (Array.isArray(o) ? o.flatMap(wheels) : o && typeof o === 'object' ? [...(o.trigger?.kind === 'wheel' ? [o] : []), ...Object.values(o).flatMap(wheels)] : []);
const slots = readdirSync(`${root}/inputmaps`).flatMap((f) => wheels(JSON.parse(readFileSync(`${root}/inputmaps/${f}`, 'utf8'))));
for (const b of slots) assert.ok(existsSync(new URL(`../node_modules/@lucide/vue/dist/esm/icons/${b.trigger.settings.icon}.mjs`, import.meta.url)), `wheel slot ${b.name}: no icon "${b.trigger.settings.icon}"`);
console.log(`action-pack: ${held.length} Clips, each played on both Characters; ${slots.length} wheel slots, each with its icon`);
// (and the controls overlay's data, on Hello and Action Pack)
await import('./controls.test.mjs');
