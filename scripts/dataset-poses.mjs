// node scripts/dataset-poses.mjs [--per 8] [--sets a,b] [--json out.json]: each dataset's clips through its retarget,
// bound onto every included Character, each bone's twist and each limb's bend against the canonical pose (the worst
// over a clip), with the canonical clip's own range and flip flags
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readBvh, skeletonOf, localRotations, FPS } from '../src/corpus/analysis.js';
import { retarget, RETARGETED } from '../src/corpus/retarget.js';
import { judgeClip } from '../src/checks/clips.js';
import { worldPose } from '../src/motion/runtimes/pipeline.js';
import { toEngine } from '../src/motion/handedness.js';
import { poseTwists, poseBends } from '../src/motion/skeleton-checks.js';
import { setup } from './skeletons.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const root = fileURLToPath(new URL('../', import.meta.url)), mocap = `${root}data/mocap/`, PER = +arg('per', 8);
const style = readdirSync(`${mocap}100style`).find((f) => f.endsWith('.bvh')), skel = skeletonOf(readBvh(readFileSync(`${mocap}100style/${style}`, 'utf8').split('MOTION')[0] + 'MOTION\nFrames: 0\nFrame Time: 0.0333333\n').joints);
const sets = arg('sets', ['100style', ...[...RETARGETED].filter((s) => s !== 'parc')].join(',')).split(',');
const { model, characters } = setup();

// a clip's canonical frames, as the corpus reads it
const framesOf = (set, file) => {
  const text = readFileSync(`${mocap}${set}/${file}`, 'utf8');
  if (set !== '100style') return retarget(text, skel, FPS, set, null).frames;
  const bvh = readBvh(text); return localRotations(bvh, Math.round(1 / bvh.frameTime / FPS));
};
// a frame as the runtime's pose: each bone's local turn, x y z w, and the root's place in the engine's space
const poseOf = (f) => worldPose(model.skeleton, Float64Array.from(f.q.flatMap(([w, x, y, z]) => [x, y, z, w])), toEngine(f.root), 0);

const out = {};
for (const set of sets) {
  let files = []; try { files = readdirSync(`${mocap}${set}`).filter((f) => f.endsWith('.bvh')); } catch { continue; }
  const pick = files.filter((_, i) => i % Math.max(1, Math.floor(files.length / PER)) === 0).slice(0, PER), rows = [];
  for (const file of pick) {
    let frames; try { frames = framesOf(set, file); } catch (e) { rows.push({ file, error: e.message }); continue; }
    const poses = frames.filter((_, i) => i % 2 === 0).map((f) => ({ ...poseOf(f), contacts: {}, dt: 2 / FPS }));
    const flags = judgeClip(frames, skel, { fps: FPS }).spans.filter((s) => (s.check === 'rom' && s.severity > 2) || s.check === 'flip').map((s) => s.reason);
    const per = Object.fromEntries(characters.map(({ name, binding }) => {
      binding.reset(); const bound = poses.map((p) => binding.pose(p, { ground: 0, contacts: {}, dt: p.dt }));
      return [name, { twist: poseTwists(binding, poses, bound), bend: poseBends(binding, poses, bound) }];
    }));
    rows.push({ file, flags, per });
  }
  out[set] = rows;
  const worst = (k) => Math.max(...rows.flatMap((r) => Object.values(r.per ?? {}).map((c) => c[k].deg)));
  console.log(set.padEnd(10), `${rows.length} clips`, `flagged ${rows.filter((r) => r.flags?.length).length}`, `worst twist ${worst('twist').toFixed(0)}°`, `worst bend ${worst('bend').toFixed(0)}°`);
  for (const r of rows) {
    const bad = Object.entries(r.per ?? {}).filter(([, c]) => c.twist.deg > 60 || c.bend.deg > 90);
    if (r.error || r.flags.length || bad.length) console.log('   ', r.file, r.error ?? '', r.flags?.join('; ') ?? '', bad.map(([n, c]) => `${n} twist ${c.twist.deg}° ${c.twist.joint} bend ${c.bend.deg}° ${c.bend.limb ?? ''}`).join(' | '));
  }
}
if (arg('json')) writeFileSync(arg('json'), JSON.stringify(out, null, 1));
