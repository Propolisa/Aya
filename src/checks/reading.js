// A check defined by what it reads each frame ({ value, ...detail } or null; its value is the reading's), and checks run
// over a whole track: each reading in order, the check's summary of them, the one number the Gym compares (its score)
// and what a player would see (its problems).
import { defineCheck, checks } from './registry.js';

/** @param {{ read: (settings: object) => (frame: object, prev: object|null, world: object|null) => ({ value: number }|null),
 *            summary?: (readings: Array<object|null>, frames: object[], settings: object) => object,
 *            score?: { label: string, unit?: string, better?: 'lower'|'higher', of: (summary: object) => number|null },
 *            problems?: (summary: object, settings: object) => string[] }} c */
export const defineReading = (c) => defineCheck({ ...c, make: (settings) => { const read = c.read(settings); return (f, p, w) => read(f, p, w)?.value ?? null; } });

// a track's frames as the checks read them: each with the track's skeleton
const framed = ({ names, parents, frames }) => { const skeleton = { names, parents }; return frames.map((f) => ({ ...f, skeleton })); };
// a check's reading of every frame, in order
const readAll = (frames, check, settings, world) => { const read = check.read(settings); return frames.map((f, i) => read(f, frames[i - 1] ?? null, world)); };
// the chosen checks ([{ id, settings }]) known, each with its settings, defaults filled
const made = (chosen) => chosen.flatMap(({ id, settings }) => { const check = checks.get(id); return check?.read ? [{ id, check, settings: check.settings.parse(settings ?? {}) }] : []; });

// each chosen check's value every frame over a track (a series: null where it reads nothing), by id
export function series(track, chosen, world = null) {
  const frames = framed(track);
  return Object.fromEntries(made(chosen).map(({ id, check, settings }) => [id, readAll(frames, check, settings, world).map((r) => r?.value ?? null)]));
}

// each chosen check's summary of a track, score, problems and problem spans ({ from, to, severity, joints, reason }), by
// id; a check whose summary has spans and no problems of its own reads them as its problems
const spoken = (label, spans) => (spans.length ? [`${spans.length} ${label.toLowerCase()} (worst ${Math.max(...spans.map((s) => s.severity))}x: ${spans.reduce((a, s) => (s.severity > a.severity ? s : a)).reason})`] : []);
export function judge(track, chosen, world = null) {
  const frames = framed(track);
  return Object.fromEntries(made(chosen).map(({ id, check, settings }) => {
    const summary = check.summary?.(readAll(frames, check, settings, world), frames, settings) ?? null, spans = summary?.spans ?? [];
    return [id, { summary, score: check.score?.of(summary) ?? null, problems: check.problems?.(summary, settings) ?? spoken(check.label, spans), spans }];
  }));
}
