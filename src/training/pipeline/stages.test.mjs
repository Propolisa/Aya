// Golden test of the training stages: a few named clips through each stage, each stage's output digested and compared
// with golden.json. A stage whose output changed while its declared version (versions.js) did not fails, so a change
// that should rebuild results cannot hide; stages after the first changed one are not judged (their inputs changed).
// Usage: node src/training/pipeline/stages.test.mjs [--update] (--update writes the digests after a version bump)
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import './page.mjs';
import { STAGES, versionOf } from '../versions.js';
import { encodeClip, decodeClip } from './frames.js';
import { REFERENCE } from '../../corpus/reference.js';

const { corpus, SETS } = await import('../../corpus/corpus.js');
const { readClip, rotationSums, analyseClip } = await import('../../corpus/clip.js');
const { targetSkeleton } = await import('../../corpus/retarget.js');
const { state, setChannels } = await import('../state.js');
const { pack, unpack, packExport } = await import('../pack.js');
const { exportOf } = await import('../exports.js');
const { fitCorpus } = await import('./pipeline.js');
const { buildModel } = await import('../../motion/build.mjs');

const FIXTURES = ['Followed_FR', 'HOLD s1_jog_006', 'CMU 69_64 walk sideways and turn (opposite direction)', 'ACCAD Female1_C04_RunToWalk1', 'PARC teaser_3127_0_opt_dm', 'ABM Camargo2021_AB21_split2_ramp_3_l_01_03_segment_10', 'Generated stop_walk_to_idle_look_s99_cap', 'Dijon YX024_run_fast'];
const GOLDEN = fileURLToPath(new URL('./golden.json', import.meta.url));
// numbers to 6 significant digits, so float noise between machines does not count
const digest = (value) => createHash('sha1').update(JSON.stringify(value, (_, v) => (typeof v === 'number' ? +v.toPrecision(6) : ArrayBuffer.isView(v) ? Array.from(v, (x) => +x.toPrecision(6)) : v))).digest('hex').slice(0, 16);

const skel = await targetSkeleton(), clips = (await corpus(SETS)).filter((c) => FIXTURES.includes(c.name));
if (clips.length !== FIXTURES.length) throw new Error(`fixtures missing: ${FIXTURES.filter((n) => !clips.some((c) => c.name === n)).join(', ')}`);
const out = {};
const compiled = await Promise.all(clips.map(async (c) => encodeClip(await readClip(c))));
out.compile = digest(compiled.map((x) => [x.block, x.entry]));
const frames = compiled.map(({ block, entry }) => decodeClip(block, entry)), sums = frames.map((f) => rotationSums(f, skel));
out.rotations = digest(sums);
const { judgeClip } = await import('../../checks/clips.js');
out.quality = digest(frames.map((f) => judgeClip(f, skel)));
const { detect, trackOf } = await import('../../corpus/taxonomy/detectors.js');
out.taxonomy = digest(frames.map((f) => detect(trackOf(f, skel))));
const { inferObstacles } = await import('../../corpus/obstacles/infer.js');
out.obstacles = digest(frames.map((f) => inferObstacles(f, skel)));
const { real, ...skeleton } = skel, meanQ = REFERENCE;
setChannels(skeleton, meanQ);
const results = clips.map((c, i) => { const { windows, preview, type, ...kept } = analyseClip(frames[i], c.name, skeleton, meanQ, Array.from(state.weight), { preview: false }); return [c, kept]; });
out.analyse = digest(results.map(([, r]) => r));
fitCorpus(clips, results.map(([c, r]) => [c, unpack(pack(r))]), () => {});
out.fit = digest({ actions: state.actions, prior: state.prior, sequences: state.sequences.map(({ clip, ...s }) => s), slope: state.slope ?? null });
out.export = digest(exportOf('medium'));
const model = await buildModel({}, packExport(exportOf('medium'), 2.5e-4));
out.model = digest([model.header, model.arrays]);

const golden = JSON.parse(readFileSync(GOLDEN, 'utf8').trim() || '{}'), now = Object.fromEntries(Object.keys(STAGES).map((s) => [s, { version: versionOf(s), digest: out[s] }]));
if (process.argv.includes('--update')) { writeFileSync(GOLDEN, `${JSON.stringify(now, null, 1)}\n`); console.log('golden digests written'); process.exit(0); }
const problems = [];
for (const stage of Object.keys(STAGES)) {
  const was = golden[stage], is = now[stage];
  if (!was || was.version !== is.version) { problems.push(`${stage}: version ${is.version}, golden has ${was?.version}: run node src/training/pipeline/stages.test.mjs --update`); break; }
  if (was.digest !== is.digest) { problems.push(`${stage}: its output changed but its version did not: bump ${stage} in src/training/versions.js with a reason and level, then --update`); break; }
}
console.log(problems.length ? `training stages: ${problems.join('; ')}` : `training stages: ${Object.keys(STAGES).length} match their golden output`);
process.exitCode = problems.length ? 1 : 0;
