// The taxonomy stage: every corpus clip labelled from its metadata and, from its retargeted frames as the compile stage
// keeps them (data/cache/trainfast/frames, frames.js's AYF1 layout), by the detectors; the detectors' labels kept per
// clip under a key of the stage's version and the clip's compile key, so a run recomputes only new or changed clips.
// The pipeline hooks it after compile: labelCorpus({ clips, framesOf, emit }).
import { sha } from '../../training/pipeline/keys.js';
import { host, readJson } from '../../training/host.js';
import { detect, trackOf } from './detectors.js';
import { metadataLabels } from './metadata.js';
import { coverage } from './labels.js';
import { versionOf } from '../../training/versions.js';

// (declared with the pipeline's stages: training/versions.js)
export const VERSION = versionOf('taxonomy');
export { sha };

// every clip's labels: [{ name, set, seconds, labels }]; detector labels from the cache where its key is kept;
// framesOf(clip) gives its compiled frames, or a promise of them
export async function labelCorpus({ clips, framesOf, keyOf, skeleton, emit = () => {} }) {
  const { cache } = host(), file = `taxonomy/detectors-v${VERSION}.json`, kept = await readJson(cache, file, {}), out = [];
  let made = 0, reused = 0, missing = 0;
  for (const [index, clip] of clips.entries()) {
    const key = keyOf(clip) && sha('taxonomy', VERSION, keyOf(clip));
    let detected = key ? kept[key] : null;
    if (!detected && key) {
      const frames = await framesOf(clip);
      if (frames?.length) { const track = trackOf(frames, skeleton); detected = kept[key] = { seconds: +(frames.length / 30).toFixed(2), labels: detect(track) }; made++; }
    } else if (detected) reused++;
    if (!detected) missing++;
    out.push({ name: clip.name, set: clip.set ?? '100style', seconds: detected?.seconds ?? null, labels: [...metadataLabels(clip), ...(detected?.labels ?? [])] });
    if (index % 250 === 0) emit({ index, of: clips.length, made, reused });
  }
  if (made) await cache.write(file, JSON.stringify(kept));
  return { clips: out, made, reused, missing };
}

// the labelled corpus with its coverage, written to the exports for the Training editor (GET /api/taxonomy)
export async function writeReport(file, labelled, extra = {}) {
  const report = { version: VERSION, built: new Date().toISOString(), ...extra, clips: labelled, coverage: coverage(labelled) };
  await host().exports.write(file, JSON.stringify(report));
  return report;
}
