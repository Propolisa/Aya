// Learns the corpus's pose Gaussian the covariance check judges by (src/checks/pose.js): every training clip's
// poses from its compiled frames (data/cache/trainfast/frames), up to SAMPLES a clip so long takes count as much as
// short ones, each channel pair over the clips that measured both, a floor on each variance, and the quantiles of the
// distance over the corpus's frames. Writes src/checks/pose-prior.json.
// Usage: node scripts/pose-prior.mjs
import '../src/training/pipeline/page.mjs';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ROOT, DATA } from '../src/training/pipeline/page.mjs';
import { compiledSet, compileKeys } from '../src/corpus/taxonomy/compiled.node.mjs';

const { corpus, SETS } = await import('../src/corpus/corpus.js');
const { targetSkeleton } = await import('../src/corpus/retarget.js');
const { clipTrack } = await import('../src/checks/clips.js');
const { poseChannels, gaussian, POSE_NAMES } = await import('../src/checks/pose.js');

// (FLOOR: least variance of a channel, rad squared, so one the corpus barely moves still measures sanely)
const SAMPLES = 120, FLOOR = 1e-3, CACHE = join(ROOT, 'data/cache'), OUT = join(ROOT, 'src/checks/pose-prior.json');
const started = Date.now(), say = (s) => console.log(`[${((Date.now() - started) / 1000).toFixed(0)} s] ${s}`);
const clips = await corpus(SETS, { pick: false }), skel = await targetSkeleton(), keys = compileKeys(clips, { data: DATA, cache: join(CACHE, 'trainfast') });
const sets = new Map(), setOf = (name) => sets.get(name) ?? sets.set(name, compiledSet(join(CACHE, 'trainfast/frames', `${name}.bin`))).get(name);
const skeleton = { names: skel.names, parents: skel.parents }, n = 3 * POSE_NAMES.length;

// each clip's sampled poses (channels measured, values)
function* samples() {
  for (const [k, clip] of clips.entries()) {
    const frames = keys[clip.name] && setOf(clip.set ?? '100style')?.framesOf(keys[clip.name]); if (!frames?.length) continue;
    const every = Math.max(1, Math.ceil(frames.length / SAMPLES)), picked = frames.filter((_, i) => i % every === 0);
    picked.unmeasured = frames.unmeasured;
    const track = clipTrack(picked, skel, 30), off = new Set((frames.unmeasured ?? []).map((b) => POSE_NAMES.indexOf(skel.names[b])));
    const measured = Array.from({ length: n }, (_, c) => c).filter((c) => !off.has(Math.floor(c / 3)));
    yield { measured, poses: track.frames.map((f) => poseChannels({ ...f, skeleton })) };
    if ((k + 1) % 1000 === 0) say(`${k + 1} of ${clips.length} clips`);
  }
}

const sum = new Float64Array(n), count = new Float64Array(n), outer = new Float64Array(n * n), pairs = new Float64Array(n * n), kept = [];
let clipsRead = 0, framesRead = 0;
for (const { measured, poses } of samples()) {
  clipsRead++; framesRead += poses.length;
  for (const x of poses) {
    for (const i of measured) { sum[i] += x[i]; count[i]++; for (const j of measured) { outer[i * n + j] += x[i] * x[j]; pairs[i * n + j]++; } }
    if (framesRead % 7 === 0) kept.push({ x, off: measured.length < n ? measured : null });
  }
}
const mean = Array.from(sum, (v, i) => v / (count[i] || 1)), covariance = Array.from(outer, (v, k) => {
  const i = Math.floor(k / n), j = k % n, c = v / (pairs[k] || 1) - mean[i] * mean[j];
  return i === j ? Math.max(c, FLOOR) : c;
});
say(`${clipsRead} clips, ${framesRead} poses`);

// (the quantiles of the distance, over a seventh of the poses, as the check reads them with this Gaussian)
const prior = { names: POSE_NAMES, clips: clipsRead, frames: framesRead, mean: mean.map((v) => +v.toPrecision(6)), covariance: covariance.map((v) => +v.toPrecision(6)) };
const { distanceOf } = gaussian({ ...prior, quantiles: [] });
const d = kept.map(({ x, off }) => distanceOf(x, off ? new Set(POSE_NAMES.map((_, k) => k).filter((k) => !off.includes(3 * k))) : undefined).value).sort((a, b) => a - b);
const P = [0, 0.1, 0.25, 0.5, 0.75, 0.9, ...Array.from({ length: 41 }, (_, k) => 1 - 10 ** (-1 - k / 10)), 1];
const quantiles = P.map((p) => [+p.toPrecision(8), +d[Math.min(d.length - 1, Math.floor(p * d.length))].toFixed(3)]);
const version = createHash('sha1').update(JSON.stringify([prior, quantiles])).digest('hex').slice(0, 10);
writeFileSync(OUT, JSON.stringify({ version, ...prior, quantiles }));
say(`written ${OUT}: version ${version}, median ${quantiles[3][1]}, 99.9% ${quantiles.find(([p]) => p >= 0.999)[1]}, 99.99% ${quantiles.find(([p]) => p >= 0.9999)[1]}, most ${d.at(-1).toFixed(2)}`);
sets.forEach((s) => s?.close());
