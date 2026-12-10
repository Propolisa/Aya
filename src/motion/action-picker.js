// What the Action picker shows: the actions of the model a rule's Character plays (its pipeline's model file at its
// level of detail, as the runtime loads it), and the library clip each recorded move comes from.
import { builtModel } from '../core/dev-server.js';
import { computed } from 'vue';
import { readModel, tierOf } from './model.js';
import { actionsOf } from './model-actions.js';
import { library, load as loadLibrary } from '@/motions/library.js';
import { keyOf } from '@/motions/clips.js';
import { clipFinder } from '@/atlas/summary.js';
import { playing } from '@/playground/character.js';

// the Character a rule is for: the one playing if it follows the rule, else the first that does, else the one playing
export function characterOf(data, ruleId) {
  const all = Object.entries(data.characters ?? {}), follows = ([, c]) => c.rules?.includes(ruleId), played = ([id]) => id === playing.character;
  return (all.find((c) => played(c) && follows(c)) ?? all.find(follows) ?? all.find(played) ?? all[0])?.[1] ?? null;
}

const cache = new Map();
// a pipeline's model's actions at a level of detail, read once; it is not built here (Build Model does that)
export function modelActions(pipeline, detail) {
  const key = `${pipeline}:${detail}`;
  if (!cache.has(key)) cache.set(key, builtModel(pipeline).then(async (res) => {
    if (!res.ok) throw new Error(`No model built for ${pipeline} yet: Build Model`);
    return actionsOf(tierOf(readModel(new Uint8Array(await res.arrayBuffer())), detail));
  }).catch((e) => { cache.delete(key); throw e; }));
  return cache.get(key);
}

const finder = computed(() => { const entries = Object.values(library.value).flat(); return { entries, find: clipFinder(entries.map((c) => ({ name: c.name, key: keyOf(c) }))) }; });
// the library clip a move was cut from, to play its span as recorded
export function clipOf(move) {
  loadLibrary();
  const { entries, find } = finder.value;
  return entries[find(move.key, move.clip)] ?? null;
}
