// The owner's reviews of clips as the corpus reads them (/feedback): their ratings, notes and decisions by clip key, from
// Global's reviews over the project's own that are not links to Global's (server/reviews.mjs reads them on disk,
// host.browser.js in the Aya folder).
export const own = (reviews) => Object.fromEntries(Object.entries(reviews).filter(([, r]) => !r.link));
export const reviewsOf = (project, global) => ({ ...own(project), ...global });

// the ratings and notes as /feedback has always answered them, rated or noted clips only: { key: { rating, comment, at } }
export const ratings = (reviews) => Object.fromEntries(Object.entries(reviews).filter(([, r]) => r.rating || r.note || r.decision)
  .map(([key, r]) => [key, { rating: r.rating ?? 0, comment: r.note ?? '', ...(r.at && { at: r.at }), ...(r.decision && { decision: r.decision }) }]));
