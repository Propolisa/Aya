// Reviews: the owner's rating, note and comment threads on a clip, one Review datablock per clip key. Every review edit
// is a change at a data path, so undo, redo, the Info log and the redo panel cover it like any field. A review lives in
// Global (core/global.js), the project holding a link to it, so it is kept and the reviewer sees it as it is made,
// saved or not. Training reads the reviews (server/reviews.mjs): a rating below 0 leaves a clip out of training.
import { z } from 'zod';
import { defineCommand, CommandError } from '../core/commands.js';
import { defineType } from '../core/doc.js';
import { defineTopic } from '../core/help.js';
import { appVersion } from '../core/version.js';
import { PROJECT_KEY, globalBlock, globalCollection, keepInGlobal, valuesOf } from '../core/global.js';
import { ClipKey, Clips, clipsOf } from './clip-keys.js';
import { Decision } from '../checks/clips.js';

defineTopic({ name: 'review', describe: 'Ratings from -3 to 3 (below 0 leaves a clip out of training), notes, and comment threads on clips',
  doc: 'Each reviewed clip has a Review datablock whose id is the clip key: reviews["100style/Aeroplane_FW.bvh"].rating. A thread lives in the review of its first clip and lists every clip it is about.' });

const Author = z.string().default('owner').meta({ description: 'Who wrote it: owner, or claude for the assistant' });
const By = z.string().optional().meta({ description: 'Who writes it: owner when left out, or claude for the assistant', hidden: true });
const Shown = z.string().optional().meta({ description: 'A Recording that shows what it says (a fix played), by its id as the project or Global keeps it' });
const Reply = z.object({ by: Author, text: z.string(), at: z.string(), recording: Shown });
// a camera angle kept with a thread: the 3D Viewport's orbit camera and a small picture of what it saw
export const Angle = z.object({
  target: z.array(z.number()).length(3), alpha: z.number(), beta: z.number(), radius: z.number(), fov: z.number(),
  picture: z.string().meta({ description: 'A small JPEG data URL' }),
});
export const Thread = z.object({
  id: z.string(), clips: z.array(z.string()).min(1).meta({ description: 'The clips it is about, its review\'s clip first' }),
  by: Author, text: z.string(), at: z.string(), resolved: z.boolean().default(false), replies: z.array(Reply).default([]),
  version: z.string().optional().meta({ description: 'The app version it was made on: its git commit, + with uncommitted changes' }),
  project: z.string().optional().meta({ description: 'The project it was made in: its name, project for the working one' }),
  recording: z.string().optional().meta({ description: 'The Recording it is about as Global keeps it, recordings["<project>/<id>"]' }),
  picture: z.string().optional().meta({ description: 'A small picture of the moment reported, a JPEG data URL' }),
  angles: z.array(Angle).optional().meta({ description: 'Camera angles kept with it to show the problem, each with a small picture' }),
});
export const Review = defineType({
  name: 'Review', collection: 'reviews', history: false, sent: true,
  describe: 'The owner\'s review of one clip, its id the clip key: a rating, a note and comment threads',
  doc: 'motions.rate, motions.note, review.comment, review.reply and review.resolve edit reviews; data.set works on any of their paths.',
  schema: z.object({
    rating: z.number().int().min(-3).max(3).default(0).meta({ description: 'From -3 (unusable) to 3 (great); below 0 leaves the clip out of training' }),
    note: z.string().default('').meta({ description: 'A note on the clip' }),
    at: z.string().optional().meta({ description: 'When the rating or note last changed' }),
    threads: z.array(Thread).default([]),
    decision: Decision.optional().meta({ description: "What of the clip training keeps, the owner's over the checks (data.decide)" }),
    accepted: z.array(z.string()).default([]).meta({ description: "Checks whose problems are the clip's intended style (data.accept)" }),
    tags: z.array(z.string()).default([]).meta({ description: 'Tags on the clip (data.tag)' }),
    obstacles: z.object({
      list: z.array(z.looseObject({ type: z.enum(['box', 'wall', 'edge']) })).meta({ description: 'The obstacles the clip implies, as src/corpus/obstacles labels them (box: centre, size, yaw, top; wall: at, normal; edge: at)' }),
      accepted: z.boolean().default(false).meta({ description: 'Checked by eye: the labels are right as they stand' }),
    }).optional().meta({ description: "The owner's obstacle labels over the inferred ones (data.obstacles)" }),
  }),
});

const now = () => new Date().toISOString();
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const reviewPath = (key) => ['reviews', key];
export const projectName = PROJECT_KEY ?? 'project';
// a review's key in Global: a clip's is its clip key, shared by every project; a Recording's names its project, as the
// Recording's own id there does
export const RECORDING = 'recordings/';
export const globalRecording = (id, project = projectName) => `${project}/${id}`;
// the URL query that opens a Recording's level ('town', 'gym:<id>', as levelId names it)
export const levelQuery = (level) => (level?.startsWith('gym:') ? { world: 'level', gym: level.slice(4) } : level ? { world: level } : {});
export const globalKey = (key, project = projectName) => (key.startsWith(RECORDING) ? `${RECORDING}${globalRecording(key.slice(RECORDING.length), project)}` : key);
const blank = (v) => v == null || v === 0 || v === '' || (Array.isArray(v) && !v.length);
// a review Global has with one the project kept: the project's fields where set, the threads of both
export const mergeReviews = (theirs, own) => ({ ...theirs, ...Object.fromEntries(Object.entries(own).filter(([, v]) => !blank(v))),
  threads: [...(theirs.threads ?? []).filter((t) => !own.threads?.some((o) => o.id === t.id)), ...(own.threads ?? [])].sort((a, b) => a.at.localeCompare(b.at)) });
const fresh = (key) => Review.schema.parse({ id: key, name: key });

const parsed = (key, values) => values && Review.schema.safeParse({ ...values, id: key, name: key }).data;

// Global's clip reviews as datablocks by clip key: every project sees them, linked or not, as clips are no project's
let cache = { from: null, reviews: {} };
export function globalReviews() {
  const from = globalCollection('reviews');
  if (cache.from !== from) {
    // (a Recording's review shows in its own project, under the key the project knows it by, linked or not)
    const own = `${RECORDING}${projectName}/`, local = (key) => (key.startsWith(RECORDING) ? key.startsWith(own) && `${RECORDING}${key.slice(own.length)}` : key);
    cache = { from, reviews: Object.fromEntries(Object.entries(from).flatMap(([key, values]) => { const at = local(key), r = at && parsed(at, values); return r ? [[at, r]] : []; })) };
  }
  return cache.reviews;
}
// the reviews the project sees: Global's clip reviews and its own (links among them), its own first
export const reviewsOf = (reviews) => ({ ...globalReviews(), ...reviews });
// a review as the project sees it, or as Global keeps it when the project has no link to it (it was never saved)
export const reviewOf = (doc, key) => doc.get(reviewPath(key)) ?? parsed(key, globalBlock('reviews', globalKey(key)));
// a clip's review, kept in Global and made when it has none
const ensure = (doc, key) => {
  keepInGlobal(doc, 'reviews', key, { as: globalKey(key), make: () => valuesOf(fresh(key)), merge: mergeReviews });
  return doc.get(reviewPath(key)) ?? doc.set(reviewPath(key), fresh(key));
};
const isEmpty = (r) => !r.rating && !r.note && !r.threads.length && !r.decision && !r.accepted?.length && !r.tags?.length && !r.obstacles;
// a field of a clip's review set, the review made when the clip has none and dropped when nothing is left in it
export function setField(doc, key, field, value) {
  ensure(doc, key);
  doc.set([...reviewPath(key), field], value);
  if (isEmpty(doc.get(reviewPath(key)))) doc.set(reviewPath(key), undefined);
}
const stamp = (doc, key, field, value) => { setField(doc, key, field, value); if (doc.get(reviewPath(key))) doc.set([...reviewPath(key), 'at'], now()); };

// the data path of a thread, by its id, its review kept in Global
export function threadPath(doc, id) {
  const at = (review) => review.threads.findIndex((t) => t.id === id);
  for (const [key, review] of Object.entries(reviewsOf(doc.get(['reviews'])))) {
    if (at(review) >= 0) { ensure(doc, key); return [...reviewPath(key), 'threads', at(doc.get(reviewPath(key)))]; }
  }
  throw new CommandError(`no review thread ${id}`);
}

defineCommand({ name: 'motions.rate', label: 'Rate', describe: 'Rate clips from -3 (unusable) to 3 (great); below 0 leaves them out of training', effect: 'edit',
  input: z.object({ clips: Clips, rating: z.number().int().min(-3).max(3) }),
  run: (ctx, { clips, rating }) => clipsOf(ctx, clips).forEach((key) => stamp(ctx.doc, key, 'rating', rating)) });
defineCommand({ name: 'motions.note', label: 'Note', describe: "Set a clip's note", effect: 'edit',
  input: z.object({ clip: ClipKey, text: z.string() }), run: (ctx, { clip, text }) => stamp(ctx.doc, clip, 'note', text) });

// a new thread on the reviews of `keys` (clip keys, or recordings/<id>), kept in the first one's, with what else it is
// about (recording); returns its id
export function startThread(doc, keys, text, by, about = {}) {
  const thread = Thread.parse({ id: newId(), clips: keys, by, text, at: now(), version: appVersion.value || undefined, project: projectName, ...about });
  setField(doc, keys[0], 'threads', [...(reviewOf(doc, keys[0])?.threads ?? []), thread]);
  return thread.id;
}

defineCommand({ name: 'review.comment', label: 'Comment', describe: 'Start a review thread on clips', effect: 'edit',
  input: z.object({ clips: Clips, text: z.string().min(1), by: By }),
  run: (ctx, { clips, text, by }) => startThread(ctx.doc, clipsOf(ctx, clips), text, by) });
defineCommand({ name: 'review.reply', label: 'Reply', describe: 'Reply in a review thread', effect: 'edit',
  input: z.object({ id: z.string(), text: z.string().min(1), by: By, recording: Shown }),
  run: ({ doc }, { id, text, by, recording }) => { const path = [...threadPath(doc, id), 'replies']; doc.set(path, [...doc.get(path), Reply.parse({ by, text, at: now(), recording })]); } });
defineCommand({ name: 'review.resolve', label: 'Resolve', describe: 'Resolve or reopen a review thread', effect: 'edit',
  input: z.object({ id: z.string(), resolved: z.boolean().default(true) }),
  run: ({ doc }, { id, resolved }) => doc.set([...threadPath(doc, id), 'resolved'], resolved) });
defineCommand({ name: 'review.threads', describe: 'List review threads, open or resolved, oldest first', effect: 'read',
  input: z.object({ open: z.boolean().default(true) }),
  run: ({ doc }, { open }) => Object.values(reviewsOf(doc.get(['reviews']))).flatMap((r) => r.threads).filter((t) => !t.resolved === open).sort((a, b) => a.at.localeCompare(b.at)) });
