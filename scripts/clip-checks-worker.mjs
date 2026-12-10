// A clip-checks worker (worker_threads): each clip asked for judged by the source checks, from its compiled frames when
// it has them, else read from its file.
import { parentPort } from 'node:worker_threads';
import { join } from 'node:path';
import '../src/training/pipeline/page.mjs';
import { compiledSet } from '../src/corpus/taxonomy/compiled.node.mjs';
import { readClip } from '../src/corpus/clip.js';
import { targetSkeleton } from '../src/corpus/retarget.js';
import { judgeClip } from '../src/checks/clips.js';
import { CACHE } from './quality.mjs';

const skel = await targetSkeleton(), sets = new Map();
const setOf = (name) => sets.get(name) ?? sets.set(name, compiledSet(join(CACHE, 'trainfast/frames', `${name}.bin`))).get(name);

parentPort.on('message', async ({ clip, compiled }) => {
  try {
    const frames = (compiled && setOf(clip.set)?.framesOf(compiled)) || await readClip(clip);
    parentPort.postMessage({ key: clip.key, report: judgeClip(frames, skel) });
  } catch (e) { parentPort.postMessage({ key: clip.key, report: { grade: 'unreadable', error: e.message, spans: [], checks: {} } }); }
});
