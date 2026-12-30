// Settings versions: the project's datablocks a runtime plays with, as they were, each known by a content hash. The
// document replaces values immutably, so a version keeps the data itself (shared with every other version) and hashes
// a collection again only when it is a new object.
import { hashText } from '../store/store.js';

// the collections a runtime is set up from: what changes its motion (a camera or an input map only changes the intents
// asked live, which the Timeline keeps as they were). Clips count as their layers play them; Scripts as their nodes do;
// the project's settings by the model its Characters are drawn as, whose body their nodes read.
export const SETTINGS = ['settings', 'characters', 'pipelines', 'skeletons', 'styles', 'rules', 'actions', 'groups', 'skillsets', 'behaviours', 'items', 'parkour', 'times', 'clips', 'scripts'];

const hashes = new WeakMap(), versions = new Map();
// a block's ui (how the Node Editor lays out its graph) never changes motion, so moving a node keeps the version
const motionOf = (blocks) => hashText(JSON.stringify(blocks, (key, value) => (key === 'ui' ? undefined : value)));
const hashOfCollection = (blocks) => (blocks ? hashes.get(blocks) ?? hashes.set(blocks, motionOf(blocks)).get(blocks) : '-');

// the version of a project's data: its key, kept so settingsOf(key) gives the data back
let last = null, lastKey = null;
export function versionOf(data) {
  if (data === last) return lastKey;
  const key = hashText(JSON.stringify(SETTINGS.map((c) => hashOfCollection(data[c]))));
  if (!versions.has(key)) versions.set(key, data);
  last = data; lastKey = key;
  return key;
}
export const settingsOf = (key) => versions.get(key) ?? null;
// a version with its settings' datablocks, as a Recording keeps them; undefined when it is not known
export function settingsCopy(key) {
  const data = settingsOf(key);
  return data ? { version: key, data: Object.fromEntries(SETTINGS.filter((c) => data[c]).map((c) => [c, c === 'clips' ? playedClips(data) : data[c]])) } : undefined;
}
// the Clips the other settings name, by key (a Recording keeps only those)
function playedClips(data) {
  const named = JSON.stringify(SETTINGS.filter((c) => c !== 'clips').map((c) => data[c]));
  return Object.fromEntries(Object.entries(data.clips).filter(([key]) => named.includes(JSON.stringify(key))));
}
