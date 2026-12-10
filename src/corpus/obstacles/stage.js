// The obstacles stage: each clip's inferred obstacles (infer.js) kept under a key of the stage's version and the clip's
// source and props bytes, so a run infers only new or changed clips. Labels are plain data; the owner's edits in the
// Data workspace (a review's `obstacles`) stand over them where the labels are read.
import { sha1 } from '@noble/hashes/legacy.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { host, readJson } from '../../training/host.js';
import { inferObstacles } from './infer.js';
import { versionOf } from '../../training/versions.js';

export const VERSION = versionOf('obstacles');
// (frames: a shorter clip has no contacts to read)
const LEAST = 10;
const sha = (...parts) => { const h = sha1.create(); for (const p of parts) h.update(typeof p === 'string' ? utf8ToBytes(p) : p); return bytesToHex(h.digest()).slice(0, 20); };

// a clip's key: the stage's version, its source's bytes (a path in the datasets) and its set's props file's bytes
export const keyOf = async (source, props = '') => { const bytes = await host().data.read(source); return bytes && sha('obstacles', String(VERSION), bytes, props); };

// every clip's labels by clip key ({ set/file: labels }), inferred where the cache lacks them; readFrames(clip) gives
// its frames (props riding on them, as the retarget leaves them), sourceOf(clip) its file in the datasets
export async function labelClips({ clips, readFrames, sourceOf, propsOf, skeleton, emit = () => {} }) {
  const { cache } = host(), file = `obstacles/labels-v${VERSION}.json`, kept = await readJson(cache, file, {}), out = {};
  let made = 0, reused = 0, failed = 0;
  for (const [index, clip] of clips.entries()) {
    const key = await keyOf(sourceOf(clip), propsOf(clip));
    if (key && kept[key]) { out[clip.key] = kept[key]; reused++; }
    else if (key) {
      try { const frames = await readFrames(clip); if (frames.length < LEAST) throw new Error(`${frames.length} frames`); out[clip.key] = kept[key] = inferObstacles(frames, skeleton, { props: frames[0]?.props }); if (++made % 1000 === 0) await cache.write(file, JSON.stringify(kept)); }
      catch (e) { failed++; emit({ index, of: clips.length, error: `${clip.key}: ${e.message}` }); }
    }
    if (index % 250 === 0) emit({ index, of: clips.length, made, reused });
  }
  if (made) await cache.write(file, JSON.stringify(kept));
  return { labels: out, made, reused, failed };
}
