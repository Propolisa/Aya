// The owner's reviews of clips as Aya keeps them: one file per clip in Aya's Global (data/global/reviews, its path the clip
// key, 100style/Aeroplane_FW.bvh.json), and any a project still keeps itself (data/project/reviews) that are not links to
// Global's. The one reader of ratings and threads: the corpus server answers /feedback and /comments from it (corpus.js), so training
// and anything else that reads them sees what Aya keeps.
import { GLOBAL, readCollection } from './blocks.js';
import { reviewsOf } from '../src/training/feedback.js';

export { ratings } from '../src/training/feedback.js';
// every review by clip key (a Timeline review's key is recordings/...), Global's over the project's own
export const readReviews = (root, global = GLOBAL) => reviewsOf(readCollection('reviews', root), readCollection('reviews', global));

// the comment threads as /comments has always answered them, oldest first: { threads }
export const threads = (reviews) => ({ threads: Object.values(reviews).flatMap((r) => r.threads ?? []).sort((a, b) => a.at.localeCompare(b.at)) });
