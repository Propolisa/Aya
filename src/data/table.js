// The Data workspace's clip table as plain functions over the clip-checks index (scripts/clip-checks.mjs): each clip's
// row as the owner's review leaves it, filters, sorting, the problems list, and how a check's threshold splits the
// library and agrees with the owner's ratings. No Vue, so Node tests run them.
import { effectiveOf } from './decisions.js';

export const GRADES = ['clean', 'fixed', 'flagged', 'excluded', 'unreadable'];
// (BAD: a rating below which the owner calls a clip bad, as training leaves it out)
export const BAD = 0;

// A view: what the table shows. thresholds: { check, joint?, min } each, in the check's own unit (its reading at its
// limit is the index's `limit`); review: any, bad (rated below 0), rated, unrated, decided (the owner's decision)
export const emptyFilters = () => ({ q: '', sets: [], types: [], grades: [], thresholds: [], review: 'any' });
export const emptyView = () => ({ filters: emptyFilters(), sort: { by: 'used', desc: true } });

// how often the project names each clip: a value equal to its key or name (an action, a pinned move), or its name
// inside a text (a gym result's problems), by key
export function usageOf(rows, project) {
  const byKey = new Map(rows.flatMap((r) => [[r.key, r.key], [r.name, r.key]])), used = new Map();
  const add = (key) => key && used.set(key, (used.get(key) ?? 0) + 1);
  const walk = (v) => {
    if (typeof v === 'string') {
      if (byKey.has(v)) return add(byKey.get(v));
      const words = v.split(/[\s,;|()]+/);
      for (let i = 0; i + 1 < words.length; i++) add(byKey.get(`${words[i]} ${words[i + 1]}`));
    } else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
  };
  walk(project);
  return used;
}

// a check's reading in its own unit, of the clip's worst joint or the one asked
export const readingOf = (row, check, joint) => { const c = row.checks?.[check]; return c ? (joint ? c.joints?.[joint] ?? 0 : c.worst) : 0; };

const REVIEWED = {
  any: () => true, bad: (r) => (r?.rating ?? 0) < BAD, rated: (r) => !!r?.rating, unrated: (r) => !r?.rating, decided: (r) => !!(r?.decision || r?.accepted?.length),
};
// the rows a view's filters keep; `reviews` by clip key, `limits` each check's limit by id
export function filterRows(rows, filters, reviews = {}, limits = {}) {
  const q = filters.q?.trim().toLowerCase(), sets = new Set(filters.sets), types = new Set(filters.types), grades = new Set(filters.grades), reviewed = REVIEWED[filters.review ?? 'any'];
  return rows.filter((row) => (!q || `${row.name} ${row.key}`.toLowerCase().includes(q))
    && (!sets.size || sets.has(row.set))
    && (!types.size || row.types?.some((t) => types.has(t)))
    && (!grades.size || grades.has(effectiveOf(row, reviews[row.key]).grade))
    && filters.thresholds.every(({ check, joint, min }) => readingOf(row, check, joint) * (limits[check] ?? 1) >= min)
    && reviewed(reviews[row.key]));
}

// a column's value for sorting: a check's worst reading, or a field
const FIELDS = { used: (r) => r.used ?? 0, name: (r) => r.name, set: (r) => r.set, frames: (r) => r.frames ?? 0, spans: (r) => r.spans?.length ?? 0 };
export function sortRows(rows, { by, desc }, reviews = {}) {
  const of = by === 'grade' ? (r) => GRADES.indexOf(effectiveOf(r, reviews[r.key]).grade) : by === 'rating' ? (r) => reviews[r.key]?.rating ?? 0 : FIELDS[by] ?? ((r) => r.checks?.[by]?.worst ?? -1);
  const sign = desc ? -1 : 1;
  return rows.slice().sort((a, b) => { const x = of(a), y = of(b); return sign * (typeof x === 'string' ? x.localeCompare(y) : x - y) || a.key.localeCompare(b.key); });
}

// every problem span of the rows, the worst first: { key, name, check, from, to, severity, joints, reason }; spans of
// a check the owner accepted as the clip's style left out
export function problemsOf(rows, reviews = {}, checks = null) {
  const out = [];
  for (const row of rows) {
    const accepted = new Set(reviews[row.key]?.accepted ?? []);
    for (const s of row.spans ?? []) if (!accepted.has(s.check) && (!checks || checks.includes(s.check))) out.push({ key: row.key, name: row.name, frames: row.frames, ...s });
  }
  return out.sort((a, b) => b.severity - a.severity || a.key.localeCompare(b.key) || a.from - b.from);
}
// the problems grouped by check, each group the worst first: [[check, problems]]
export const groupedProblems = (problems) => [...problems.reduce((m, p) => (m.get(p.check) ?? m.set(p.check, []).get(p.check)).push(p) && m, new Map())];

// the problem after (step 1) or before (step -1) the current one in a list, wrapping
export const stepProblem = (list, at, step) => (list.length ? (at < 0 ? (step > 0 ? 0 : list.length - 1) : (at + step + list.length) % list.length) : -1);

// ---- a check's threshold across the library: its worst readings (over its limit) binned on a log scale
export const BINS = { from: 0.05, to: 20, count: 48 };
const binOf = (v) => Math.max(0, Math.min(BINS.count - 1, Math.floor(Math.log(Math.max(v, BINS.from) / BINS.from) / Math.log(BINS.to / BINS.from) * BINS.count)));
export const binEdge = (k) => BINS.from * (BINS.to / BINS.from) ** (k / BINS.count);
export function histogram(rows, check, reviews = {}) {
  const all = new Array(BINS.count).fill(0), bad = new Array(BINS.count).fill(0);
  for (const r of rows) { const c = r.checks?.[check]; if (!c) continue; const k = binOf(c.worst); all[k]++; if ((reviews[r.key]?.rating ?? 0) < BAD) bad[k]++; }
  return { all, bad };
}
// at a threshold (over the check's limit): the clips it fires on, and against the clips the owner rated bad, its
// precision (the share of those fired on that are bad) and recall (the share of the bad it fires on)
export function agreement(rows, check, threshold, reviews = {}) {
  let fires = 0, bad = 0, both = 0;
  for (const r of rows) {
    const c = r.checks?.[check]; if (!c) continue;
    const on = c.worst >= threshold, isBad = (reviews[r.key]?.rating ?? 0) < BAD;
    fires += on; bad += isBad; both += on && isBad;
  }
  return { fires, bad, both, precision: fires ? both / fires : null, recall: bad ? both / bad : null };
}
