// A Character's package files made from its data, wherever Aya runs: the dev server's live packages
// (server/package.js), an export in the browser and the export script alike. The runtime never imports this.
import { readModel, loadModel, SOURCE_FIELDS } from '../motion/model.js';
import { bakeMarks } from '../motion/methods/warp.js';
import { FILES, GNM_HEAD, manifestOf, modeFile, playsFace, propFile } from '../motion/game/package.js';
import { mayLeave } from '../geometry/whose-face.js';
import { creditsOf, LICENCES, SHIPPED_SETS, setOfName, shippable } from '../corpus/licences.js';
import { pictureOf, promptFiles } from '../input/device-pictures.js';

const PROMPTS_CREDIT = "\nController pictures and button glyphs (prompts/): Kenney's Input Prompts, www.kenney.nl, CC0 1.0.\n";
const text = (s) => new TextEncoder().encode(s);

// its model's marks made ahead (warp.js bakeMarks), which a game takes in place of making them as it loads
export const marksFile = (model) => ({ [FILES.marks]: bakeMarks(loadModel(model)) });

// the models of the Characters it goes on as (characters.js Mode), each read by modelOf(its data)
export async function modeFiles(data, modelOf) {
  const files = {}; for (const m of Object.values(data.modes ?? {})) { const bytes = await modelOf(m); if (bytes) files[modeFile(m.id)] = bytes; } return files;
}
// its props' model files (contracts.js Prop asset), each .glb its data names, read by read(asset) (null: none)
export async function propFiles(data, read) {
  const assets = new Set(JSON.stringify(data).match(/[\w./-]+\.glb\b/g) ?? []), files = {};
  for (const asset of assets) { const bytes = await read(asset); if (bytes) files[propFile(asset)] = bytes; }
  return files;
}

// GNM's head, for a Body whose face cage plays a face its Clips hold or draws its eyes or mouth, read as propFiles reads
export async function faceFiles(data, read) {
  const { face, geometry = [] } = data.body ?? {}, drawn = geometry.some((e) => ['eyes', 'mouth', 'lashes'].includes(e.kind));
  if (!face?.cage?.length || !(drawn || playsFace(data))) return {};
  const names = [GNM_HEAD, GNM_HEAD.replace('gnm-head.json', 'gnm-expressions.bin')];
  return Object.fromEntries(await Promise.all(names.map(async (name) => [name, await read(name.replace('face/', 'models/'))])));
}

// the clip sets a model file's atoms come from, sorted
export function setsOf(bytes) {
  const { header, arrays } = readModel(bytes), sources = header.sources;
  if (!sources) throw new Error('the model keeps no clip sources: build it again to package it');
  const from = arrays[sources.buffer], setOf = (c) => sources.sets?.[c] ?? setOfName(sources.clips[c]);
  return [...new Set(Array.from({ length: from.length / SOURCE_FIELDS }, (_, a) => setOf(from[SOURCE_FIELDS * a])))].sort();
}

// the Kenney pictures and glyphs (src/input/prompts, CC0) the controls overlay draws for the pad of either layout
export const promptsOf = (data) => [...new Set(['xbox', 'playstation'].flatMap((layout) => promptFiles(pictureOf(data, 'gamepad', layout))))];

// { files: name -> bytes, manifest } of a Character's package: its data (characterData with its lock), its model cut to
// its detail (null when its pipeline learns nothing), `assets`, licence(file) and prompt(name) giving their texts, and
// its Wearables' files (export/worn.js)
export function packageOf(project, data, model, { licence, prompt }, before = null, worn = {}) {
  mayLeave(data);
  const models = [model, ...Object.keys(data.modes ?? {}).map((id) => worn[modeFile(id)])].filter(Boolean), sets = [...new Set([...SHIPPED_SETS, ...models.flatMap(setsOf)])].sort();
  shippable(sets);
  const names = promptsOf(data), prompts = Object.fromEntries(names.map((n) => [`prompts/${n}.svg`, text(prompt(n))]));
  const files = { [FILES.data]: text(JSON.stringify(data)), ...(model && { [FILES.model]: model }),
    [FILES.credits]: text(creditsOf(sets, licence) + (names.length ? PROMPTS_CREDIT : '')), ...prompts, ...worn };
  const about = { project, id: data.id, sets: Object.fromEntries(sets.map((s) => [s, LICENCES[s].licence])) };
  return { files, manifest: manifestOf(files, about, before) };
}
