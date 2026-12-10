// A Character packaged for a game, engine-neutral: three files a watcher can diff. character.json holds what of the
// project the Character plays (characterData), model.bin its model at its level of detail (none for a pipeline that
// learns nothing), manifest.json each file's content hash and size, the package's version and its clip sets' licences,
// written last so a watcher reads only whole packages. CREDITS.txt credits the clip sets the model was trained on.
import { readModel, tierOf, writeModel } from '../model.js';
import { clipsOfLayer } from '../stack.js';
import { playMap } from '../../input/presets.js';
import { DEVICES } from '../../input/controls.js';

export const FORMAT = 1, FILES = { manifest: 'manifest.json', data: 'character.json', model: 'model.bin', credits: 'CREDITS.txt' };

// cyrb53 over bytes, as hex: a content hash that names a file's version
export function hashBytes(bytes) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < bytes.length; i++) { const c = bytes[i]; h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

const picked = (blocks = {}, ids) => Object.fromEntries(ids.filter((id) => blocks[id]).map((id) => [id, blocks[id]]));
// the project's Clips its layers play, and those their own nodes play, each once
function clipsOf(data, layers, out = {}) {
  for (const id of layers.flatMap(clipsOfLayer)) if (data.clips?.[id] && !out[id]) { out[id] = data.clips[id]; clipsOf(data, data.clips[id].graph?.layers ?? [], out); }
  return out;
}
// what of a project a Character plays: itself, its pipeline, Skeleton and rules, the Clips its nodes play, the styles and
// their actions, groups and items, and the project's scripts; nothing else of the motion library, the reviews or the
// authoring tools
export function characterData(data, id) {
  const character = data.characters?.[id];
  if (!character) throw new Error(`no characters["${id}"]`);
  const styles = data.styles ?? {}, actions = Object.values(styles).flatMap((s) => [s.action, s.base]).filter(Boolean);
  const rules = picked(data.rules, character.rules), clips = clipsOf(data, [...character.layers, ...Object.values(rules).flatMap((r) => r.layers ?? [])]);
  return { format: FORMAT, id, character, pipeline: data.pipelines?.[character.pipeline] ?? null, skeleton: data.skeletons?.[character.skeleton] ?? null,
    rules, clips, styles, actions: picked(data.actions, actions), groups: data.groups ?? {}, items: data.items ?? {}, scripts: data.scripts ?? {},
    inputactions: data.inputactions ?? {}, inputmaps: Object.fromEntries(Object.keys(DEVICES).map((d) => [d, playMap(data, d)])) };
}
// character.json as the project data characterSetup reads
export const dataOf = (d) => ({ characters: { [d.id]: d.character }, ...(d.pipeline && { pipelines: { [d.character.pipeline]: d.pipeline } }), ...(d.skeleton && { skeletons: { [d.character.skeleton]: d.skeleton } }), rules: d.rules, clips: d.clips ?? {}, styles: d.styles, actions: d.actions, groups: d.groups, items: d.items });
// which model file it plays (a new one comes with a new manifest), and what makes the character again on the same model
export const modelKey = (d) => JSON.stringify([d.character.pipeline, d.character.detail]);
export const buildKey = (d) => JSON.stringify([d.pipeline?.stages, d.skeleton]);

// a pipeline's model file cut to the Character's level of detail
export const modelFor = (bytes, detail) => { const tier = tierOf(readModel(bytes), detail); return writeModel(tier.header, tier.arrays); };

// the manifest of a package's files ({ name: bytes }) and `about` it ({ project, id, sets }), its version one on from
// the one before when a file changed
export function manifestOf(files, about, before = null) {
  const entries = Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, { hash: hashBytes(bytes), bytes: bytes.length }]));
  const same = before && JSON.stringify(before.files) === JSON.stringify(entries);
  return same ? before : { format: FORMAT, ...about, version: (before?.version ?? 0) + 1, files: entries };
}
