// The owner's decisions on clips, as plain functions: what of a clip training keeps (a Decision, src/checks/clips.js)
// after a bulk action, and a clip's grade once the owner's decision and the checks accepted as its style apply.
import { gradeOf } from '../checks/clips.js';

// (LONGEST: frames of a problem a bulk repair rebuilds; MARGIN: frames kept clear of a problem a trim cuts; SHORTEST:
// frames a trim must leave, else the clip stays whole)
const LONGEST = 15, MARGIN = 3, SHORTEST = 15;

// whether a decision takes a span out: trimmed away or repaired over
export const removedBy = (decision, s) => s.to < decision.keep[0] || s.from >= decision.keep[1] || decision.repair.some(([a, b]) => s.from >= a && s.to <= b + 1);

// a clip's decision, grade and the spans still flagged, under its review ({ decision, accepted })
export function effectiveOf(row, review) {
  if (!row.decision) return { grade: row.grade ?? 'unreadable', decision: null, flagged: [] };
  const decision = review?.decision ?? row.decision, accepted = new Set(review?.accepted ?? []);
  const flagged = (row.spans ?? []).filter((s) => !accepted.has(s.check) && !removedBy(decision, s));
  return { decision, flagged, grade: gradeOf(decision, flagged, row.frames) };
}

// the longest stretch of frames clear of `spans` (with MARGIN either side): [from, to), to exclusive
function clearest(spans, n) {
  const cuts = spans.map((s) => [Math.max(0, s.from - MARGIN), Math.min(n, s.to + 1 + MARGIN)]).sort((a, b) => a[0] - b[0]);
  let best = [0, 0], at = 0;
  for (const [a, b] of [...cuts, [n, n]]) { if (a - at > best[1] - best[0]) best = [at, a]; at = Math.max(at, b); }
  return best;
}

// The decision an action leaves on a clip ({ decision, flagged } as effectiveOf finds them), or null for the checks'
// own: trim (to `keep` [from, to) frames, else to its longest stretch clear of flagged problems), repair (every flagged
// problem up to LONGEST frames inside what is kept), mask (frames from..to of some bones count `weight` as real data:
// src/corpus/weights.js; a later mask over the same frames and bones replaces an earlier), exclude, include, reset.
export function decisionFor(row, review, action, { keep, mask } = {}) {
  const { decision, flagged } = effectiveOf(row, review), n = row.frames, owner = (d) => ({ ...d, by: 'owner' });
  if (!decision) return review?.decision ?? null;
  if (action === 'reset') return null;
  if (action === 'exclude' || action === 'include') return owner({ ...decision, exclude: action === 'exclude' });
  if (action === 'trim') {
    const [from, to] = keep ?? clearest(flagged, n);
    if (to - from < Math.min(SHORTEST, n)) return review?.decision ?? null;
    return owner({ ...decision, keep: [from, to], repair: decision.repair.filter(([a, b]) => a >= from && b < to) });
  }
  if (action === 'mask') {
    const { from, to, weight, bones } = mask, same = (w) => w[0] >= from && w[1] <= to && JSON.stringify(w[3] ?? []) === JSON.stringify(bones ?? []);
    return owner({ ...decision, weights: [...(decision.weights ?? []).filter((w) => !same(w)), [from, to, weight, ...(bones?.length ? [bones] : [])]] });
  }
  if (action === 'repair') {
    const [from, to] = decision.keep, more = flagged.filter((s) => s.to - s.from + 1 <= LONGEST && s.from > from && s.to < to - 1).map((s) => [s.from, s.to]);
    return more.length ? owner({ ...decision, repair: mergeSpans([...decision.repair, ...more]) }) : review?.decision ?? null;
  }
  throw new Error(`no decision action ${action}`);
}
// spans [from, to] (inclusive) merged where they touch
export const mergeSpans = (spans) => spans.slice().sort((a, b) => a[0] - b[0]).reduce((out, [a, b]) => {
  const last = out.at(-1); if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b); else out.push([a, b]); return out;
}, []);

// The checks accepted as a clip's intended style (all it flags when none are named), and the decision that leaves their
// problems as recorded: repairs over only accepted problems undone
export function acceptFor(row, review, checks) {
  const { decision, flagged } = effectiveOf(row, review), named = checks?.length ? checks : [...new Set(flagged.map((s) => s.check))];
  const accepted = [...new Set([...(review?.accepted ?? []), ...named])], ours = (row.spans ?? []).filter((s) => accepted.includes(s.check));
  if (!decision) return { accepted, decision: review?.decision ?? null };
  const others = (row.spans ?? []).filter((s) => !accepted.includes(s.check)), kept = decision.repair.filter(([a, b]) => !ours.some((s) => s.from >= a && s.to <= b + 1) || others.some((s) => s.from >= a && s.to <= b + 1));
  return { accepted, decision: kept.length === decision.repair.length ? review?.decision ?? null : { ...decision, repair: kept, by: 'owner' } };
}
