// Reviews the corpus server kept before Aya did, its ratings (data/mocap/kimodo/feedback.json) and comment threads
// (server/review.json), moved into review datablocks once and losslessly: the sources are backed up first, the reviews
// are read back through training's reader and checked against them, and only then is the move recorded as done
// (project/migrations.json). The dev server runs it on start; `node server/migrate-reviews.js` runs it by hand.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { PROJECT, fileOf, readCollection, writeBlock } from './blocks.js';
import { ratings, threads } from './reviews.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
export const SOURCES = { feedback: at('../data/mocap/kimodo/feedback.json'), review: at('./review.json') };

export const readJson = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback);
// 2026-11-23T19:17:43.000Z as 20261123-191743
export const stamp = (date) => date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

// the reviews the sources make, added to the project's own (which win): a thread goes to its first clip's review
export function reviewsFrom(feedback, threadList, existing = {}) {
  const reviews = structuredClone(existing), reviewOf = (key) => (reviews[key] ??= { id: key, name: key, rating: 0, note: '', threads: [] });
  for (const [key, { rating = 0, comment = '', at: when }] of Object.entries(feedback)) {
    const r = reviewOf(key);
    if (!r.rating && !r.note) Object.assign(r, { rating, note: comment }, when && { at: when });
  }
  for (const t of threadList) { const r = reviewOf(t.clips[0]); if (!r.threads.some((x) => x.id === t.id)) r.threads.push(t); }
  return reviews;
}

// the source entries the reviews would not give back as training reads them (a rating the project already had is kept)
function lost(reviews, feedback, threadList, existing) {
  const shown = ratings(reviews), kept = threads(reviews).threads, own = (key) => existing[key]?.rating || existing[key]?.note;
  return [
    ...Object.keys(reviews).filter((key) => !fileOf(PROJECT, 'reviews', key)).map((key) => `${key} (not a file name)`),
    ...Object.entries(feedback).filter(([key, entry]) => !own(key) && !isDeepStrictEqual(shown[key], entry)).map(([key]) => `the rating of ${key}`),
    ...threadList.filter((t) => !kept.some((x) => isDeepStrictEqual(x, t))).map((t) => `thread ${t.id}`),
  ];
}
const check = (missing, what) => { if (missing.length) throw new Error(`reviews ${what}: ${missing.join(', ')}`); };

// a source's backup: one already holding the same bytes (each checkout's first run migrates again), else a new copy
const sameBackup = (file) => readdirSync(dirname(file)).map((n) => join(dirname(file), n))
  .find((f) => f.startsWith(`${file}.`) && f.endsWith('.bak') && readFileSync(f).equals(readFileSync(file)));
export const backUp = (file, now) => { const copy = `${file}.${stamp(now)}.bak`; copyFileSync(file, copy); return copy; };

export function migrateReviews({ project = PROJECT, sources = SOURCES, now = new Date() } = {}) {
  const marker = join(project, 'migrations.json'), done = readJson(marker, {});
  if (done.reviews || !Object.values(sources).some(existsSync)) return null;
  const feedback = readJson(sources.feedback, {}), threadList = readJson(sources.review, { threads: [] }).threads;
  const existing = readCollection('reviews', project), reviews = reviewsFrom(feedback, threadList, existing);
  check(lost(reviews, feedback, threadList, existing), 'not moved, as these would be lost');
  const backups = Object.values(sources).filter(existsSync).map((file) => sameBackup(file) ?? backUp(file, now));
  for (const [id, block] of Object.entries(reviews)) writeBlock(project, 'reviews', id, block);
  check(lost(readCollection('reviews', project), feedback, threadList, existing), `written but not read back (sources backed up in ${backups.join(', ')})`);
  const counts = { ratings: Object.keys(feedback).length, threads: threadList.length, replies: threadList.reduce((n, t) => n + (t.replies?.length ?? 0), 0), reviews: Object.keys(reviews).length };
  mkdirSync(project, { recursive: true });
  writeFileSync(marker, `${JSON.stringify({ ...done, reviews: { at: now.toISOString(), ...counts, backups } }, null, 2)}\n`);
  return { ...counts, backups, summary: `moved ${counts.ratings} ratings and ${counts.threads} threads (${counts.replies} replies) from the corpus server into ${counts.reviews} reviews; backups: ${backups.join(', ')}` };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(migrateReviews()?.summary ?? 'nothing to move: done before, or no sources');
