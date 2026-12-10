// Reviews a project kept itself before Global (src/core/global.js) moved into Global once, as the project is first read:
// each becomes Global's (merged with one Global has, as review.commands.js merges), a Timeline review's Recording with
// it, each thread stamped with the project it came from, and the project keeps a link to each. Every project file it
// changes is backed up beside itself first (the original stays in place as <file>.<stamp>.bak), the project is read
// back and checked to read as before, and only then is the move recorded as done (<project>/migrations.json).
// `node server/migrate-global.js [project name]` runs it by hand.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { GLOBAL, fileOf, projectRoot, readCollection, readProject, writeBlock } from './blocks.js';
import { backUp, readJson } from './migrate-reviews.js';
import { createDoc } from '../src/core/doc.js';
import { GLOBAL as LIBRARY, openGlobal, valuesOf } from '../src/core/global.js';
import { RECORDING, globalKey, globalRecording, mergeReviews } from '../src/motions/review.commands.js';
import '../src/timeline/recording.js';

const own = (blocks) => Object.entries(blocks).filter(([, b]) => !b.link);
const stamped = (review, project) => ({ ...review, threads: (review.threads ?? []).map((t) => ({ project, ...t })) });
// the project's reviews and recordings as Aya reads them, Global's links resolved
function read(project, global) {
  openGlobal(readProject(global));
  const doc = createDoc();
  doc.load({ reviews: readCollection('reviews', project), recordings: readCollection('recordings', project) });
  return doc.data;
}
// what reads differently than before: a review's thread or set field lost, a Recording changed
const unlike = (r, now, project) => !now || ['rating', 'note', 'decision', 'tags', 'obstacles'].some((k) => r[k] && !isDeepStrictEqual(r[k], now[k]))
  || r.threads.some((t) => !now.threads.some((x) => isDeepStrictEqual(x, { project, ...t })));
function changed(before, after, project) {
  return [...Object.entries(before.reviews).filter(([key, r]) => unlike(r, after.reviews?.[key], project)).map(([key]) => `reviews["${key}"]`),
    ...Object.entries(before.recordings).filter(([id, r]) => !isDeepStrictEqual({ ...r, link: undefined }, { ...after.recordings?.[id], link: undefined })).map(([id]) => `recordings["${id}"]`)];
}
const check = (paths, what) => { if (paths.length) throw new Error(`reviews ${what}: ${paths.join(', ')}`); };

// name: the project's name (project for the working one); global: Global's folder
export function migrateToGlobal({ project, name = 'project', global = GLOBAL, now = new Date() }) {
  const marker = join(project, 'migrations.json'), done = readJson(marker, {});
  const reviews = done.global || !existsSync(project) ? [] : own(readCollection('reviews', project));
  if (!reviews.length) return null;
  const recordings = readCollection('recordings', project), keys = reviews.map(([key]) => key);
  const moved = reviews.flatMap(([key]) => (key.startsWith(RECORDING) && recordings[key.slice(RECORDING.length)] && !recordings[key.slice(RECORDING.length)].link ? [key.slice(RECORDING.length)] : []));
  const before = read(project, global), wanted = { reviews: Object.fromEntries(keys.map((k) => [k, before.reviews[k]])), recordings: Object.fromEntries(moved.map((id) => [id, before.recordings[id]])) };
  const moves = [...reviews.map(([key, r]) => ['reviews', key, globalKey(key, name), (theirs) => mergeReviews(theirs ?? {}, valuesOf(stamped(r, name)))]),
    ...moved.map((id) => ['recordings', id, globalRecording(id, name), (theirs) => theirs ?? valuesOf(recordings[id])])];
  const backups = moves.map(([c, id]) => backUp(fileOf(project, c, id), now));
  const theirs = readProject(global);
  for (const [c, id, as, values] of moves) {
    writeBlock(global, c, as, values(theirs[c]?.[as]));
    writeBlock(project, c, id, { link: { library: LIBRARY, id: as }, override: {} });
  }
  check(changed(wanted, read(project, global), name), `written but not read back as before (originals beside each file: ${backups.join(', ')})`);
  const counts = { reviews: reviews.length, threads: reviews.reduce((n, [, r]) => n + (r.threads?.length ?? 0), 0), recordings: moved.length };
  writeFileSync(marker, `${JSON.stringify({ ...done, global: { at: now.toISOString(), ...counts, backups } }, null, 2)}\n`);
  return { ...counts, backups, summary: `moved ${counts.reviews} reviews (${counts.threads} threads) and ${counts.recordings} recordings of ${name} into Global; the originals stay beside each file as .bak` };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const name = process.argv[2];
  console.log(migrateToGlobal({ project: projectRoot(name), name: name ?? 'project' })?.summary ?? 'nothing to move: done before, or no reviews of its own');
}
