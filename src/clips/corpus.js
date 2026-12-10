// Corpus clips as Clips: a strip plays any library clip by its key (100style/..., cmu/...) as it plays an authored one.
// Each is read once, its frames on the game skeleton as body data; until it arrives it reads as an empty Clip.
import { triggerRef } from 'vue';
import { library, load as loadLibrary } from '@/motions/library.js';
import { SETS, keyOf, framesOfItem } from '@/motions/clips.js';
import { targetSkeleton } from '@/corpus/retarget.js';
import { bodyData } from './channels.js';
import { ClipBody } from './clip.js';
import { defineClipSource, sourceVersion } from './library.js';

const FPS = 30, loaded = new Map(), LOADING = Object.freeze(ClipBody.parse({}));
const itemOf = (key) => Object.values(library.value).flat().find((c) => keyOf(c) === key);
async function read(key) {
  await loadLibrary();
  const item = itemOf(key); if (!item) { loaded.set(key, null); return; }
  const [skel, frames] = await Promise.all([targetSkeleton(), framesOfItem(item)]);
  loaded.set(key, Object.freeze(ClipBody.parse({ data: { body: bodyData(frames, skel.names, FPS) } })));
  sourceVersion.value++; triggerRef(sourceVersion);
}
// a corpus clip as a Clip once it is read (null when there is none)
export async function corpusClip(key) {
  if (!loaded.has(key) || loaded.get(key) === LOADING) await read(key);
  return loaded.get(key) ?? null;
}
defineClipSource({
  // (keyed <set>/<file>, or a Kimodo clip by its file alone; an authored Clip of the same key comes first)
  owns: (key) => SETS.includes(key.split('/')[0]) || !key.includes('/'),
  get: (key) => { if (!loaded.has(key)) { loaded.set(key, LOADING); read(key).catch((e) => { console.warn(`clip ${key} not read: ${e.message}`); loaded.set(key, null); }); } return loaded.get(key) ?? undefined; },
});
