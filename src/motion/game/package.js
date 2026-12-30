// A Character packaged for a game, engine-neutral: three files a watcher can diff. character.json holds what of the
// project the Character plays (characterData), model.bin its model at its level of detail (none for a pipeline that
// learns nothing), manifest.json each file's content hash and size, the package's version and its clip sets' licences,
// written last so a watcher reads only whole packages. CREDITS.txt credits the clip sets the model was trained on.
import { readModel, tierOf, writeModel } from '../model.js';
import { clipsOfLayer } from '../stack.js';
import { playMap } from '../../input/presets.js';
import { DEVICES } from '../../input/controls.js';
import { ownBody, skeletonOf } from '../../models/body.js';
import { modeCamera, playCamera, playCameraId } from '../camera.js';
import { modesOf } from '../characters.js';

export const FORMAT = 1, FILES = { manifest: 'manifest.json', data: 'character.json', model: 'model.bin', marks: 'marks.bin', credits: 'CREDITS.txt' };
// the model of a Character it goes on as (characters.js Mode), in its package
export const modeFile = (id) => `modes/${id}.bin`;
// GNM's head in a package whose Body plays faces by its face cage, its expressions beside it (clips/gnm-head.js)
export const GNM_HEAD = 'face/gnm-head.json';
export const playsFace = (d) => Object.values(d.clips ?? {}).some((c) => ['face', 'expression'].some((kind) => c.data?.[kind]));
// a model prop's file in its package (contracts.js Prop asset), as every game finds it
export const propFile = (asset) => `props/${asset.replace(/^[./\\]+/, '').replace(/[^\w.-]+/g, '_')}`;

// cyrb53 over bytes, as hex: a content hash that names a file's version
export function hashBytes(bytes) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < bytes.length; i++) { const c = bytes[i]; h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

const picked = (blocks = {}, ids) => Object.fromEntries(ids.filter((id) => blocks[id]).map((id) => [id, blocks[id]]));
// the project's Clips it plays, by its layers or by name, and those they play themselves, each once
// a Clip as a game plays it: its data as kept (Default for a capture, edits and bakes as they are), never its captured
// channels or their stamp, which only the authoring tools read
const shipped = ({ raw, made, ...clip }) => clip;
function clipsOf(data, ids, out = {}) {
  for (const id of ids) if (data.clips?.[id] && !out[id]) { out[id] = shipped(data.clips[id]); clipsOf(data, playedBy(data.clips[id]), out); }
  return out;
}
// the Clips a Clip plays: its strips' (one held inline plays its own) and its nodes'
export const playedBy = (clip) => [...(clip.tracks ?? []).flatMap((t) => t.strips ?? []).flatMap((s) => (typeof s.clip === 'string' ? [s.clip] : playedBy(s.clip ?? {}))), ...(clip.layers ?? []).flatMap(clipsOfLayer)];
// what of a project a Character plays: itself, its Body (with the id of the Skeleton its model is bound by) and that
// Skeleton, its pipeline and rules, the Clips its nodes play, the styles and their actions, groups and items, the
// project's scripts and its Play camera; nothing else of the motion library, the reviews or the authoring tools
const MODE = ['id', 'character', 'pipeline', 'rules', 'clips', 'styles', 'actions', 'groups', 'skillsets'];
export function characterData(data, id) {
  const character = data.characters?.[id];
  if (!character) throw new Error(`no characters["${id}"]`);
  const styles = data.styles ?? {}, actions = Object.values(styles).flatMap((s) => [s.action, s.base]).filter(Boolean);
  const skillsets = picked(data.skillsets, character.skillsets ?? []), sets = Object.values(skillsets);
  const rules = picked(data.rules, [...character.rules, ...sets.flatMap((s) => s.rules ?? [])]);
  const clips = clipsOf(data, [...(character.clips ?? []), ...[...character.layers, ...sets.flatMap((s) => (s.fills ?? []).flatMap((f) => f.layers ?? [])), ...Object.values(rules).flatMap((r) => r.layers ?? [])].flatMap(clipsOfLayer)]);
  // (each device's Play map with its Skillsets' bindings beside its own, as maps of one priority share their controls)
  const mapFor = (d) => { const own = playMap(data, d), more = sets.flatMap((s) => (s.inputmaps ?? []).map((id) => data.inputmaps?.[id]).filter((m) => m?.device === d && m.priority === own.priority)); return more.length ? { ...own, bindings: [...own.bindings, ...more.flatMap((m) => m.bindings)] } : own; };
  const own = ownBody(character, data), body = own && { ...own, skeleton: skeletonOf(own, data) };
  // (the Characters it goes on as: what their motion plays, the rest being this one's; and their cameras)
  const modes = Object.fromEntries(modesOf({ ...character, id }, data).map(({ block }) => { const d = characterData({ ...data, characters: { ...data.characters, [block.id]: { ...block, modes: [] } } }, block.id); return [block.id, Object.fromEntries(MODE.map((k) => [k, d[k]]))]; }));
  const views = Object.fromEntries((character.modes ?? []).filter((m) => m.camera).map((m) => [m.camera, modeCamera(data, character, m.name)]));
  return { format: FORMAT, id, character, ...(Object.keys(modes).length && { modes }), body: body ?? null, pipeline: data.pipelines?.[character.pipeline] ?? null, skeleton: data.skeletons?.[body?.skeleton] ?? null,
    rules, clips, styles, actions: picked(data.actions, actions), groups: data.groups ?? {}, skillsets, items: data.items ?? {}, scripts: data.scripts ?? {}, cameras: { [playCameraId(data)]: playCamera(data), ...views },
    inputactions: data.inputactions ?? {}, fabrics: data.fabrics ?? {}, wearables: data.wearables ?? {}, simulation: { device: data.settings?.project?.device ?? 'auto' }, inputmaps: Object.fromEntries(Object.keys(DEVICES).map((d) => [d, mapFor(d)])) };
}
// character.json as written before Bodies, as it is now: its Character's model, Skeleton, face and geometry its Body
export function bodied(d) {
  if (d.body !== undefined) return d;
  const { model = 'xbot', skeleton = '', face, geometry = [], ...character } = d.character;
  return { ...d, character: { ...character, body: { id: model } }, body: { id: model, name: model, model: model === 'skeleton' ? '' : model, skeleton, ...(face && { face }), geometry } };
}
// why a package cannot play, or ''
export const unplayable = (id, d) => (d.skeleton ? '' : `${id} has no Skeleton for its Body (${d.body?.model || 'no model'}): open its project in Aya, which finds the model's Skeleton and writes the package again, then export`);
// character.json as the project data characterSetup reads, the Characters it goes on as with it
export function dataOf(d) {
  const own = { characters: { [d.id]: d.character }, ...(d.body && { bodies: { [d.body.id]: d.body } }), ...(d.pipeline && { pipelines: { [d.character.pipeline]: d.pipeline } }), ...(d.skeleton && { skeletons: { [d.body.skeleton]: d.skeleton } }), rules: d.rules, clips: d.clips ?? {}, styles: d.styles, actions: d.actions, groups: d.groups, skillsets: d.skillsets ?? {}, items: d.items };
  return Object.values(d.modes ?? {}).map(dataOf).reduce((all, theirs) => ({ ...all, ...Object.fromEntries(Object.entries(theirs).map(([kind, blocks]) => [kind, { ...blocks, ...all[kind] }])) }), own);
}
// which model file it plays (a new one comes with a new manifest), and what makes the character again on the same model
export const modelKey = (d) => JSON.stringify([d.character.pipeline, d.character.detail, ...Object.values(d.modes ?? {}).flatMap((m) => [m.id, m.character.pipeline, m.character.detail])]);
export const buildKey = (d) => JSON.stringify([d.pipeline?.stages, d.skeleton, ...Object.values(d.modes ?? {}).map((m) => m.pipeline?.stages), (d.character.modes ?? []).map((m) => [m.name, m.character])]);

// a pipeline's model file cut to the Character's level of detail
export const modelFor = (bytes, detail) => { const tier = tierOf(readModel(bytes), detail); return writeModel(tier.header, tier.arrays); };

// the manifest of a package's files ({ name: bytes }) and `about` it ({ project, id, sets }), its version one on from
// the one before when a file changed
export function manifestOf(files, about, before = null) {
  const entries = Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, { hash: hashBytes(bytes), bytes: bytes.length }]));
  const same = before && JSON.stringify(before.files) === JSON.stringify(entries);
  return same ? before : { format: FORMAT, ...about, version: (before?.version ?? 0) + 1, files: entries };
}
