// A clip's labels together: metadata for the whole clip, detectors for spans of it; the type a moment is shown as, and
// the coverage of a labelled corpus (clips and 1 s windows per type, the types none has, and where metadata and the
// detectors agree on clips that have both).
import { TAXONOMY, GROUPS, typeOf } from './taxonomy.js';

// (what a moment is shown as: the most telling group first)
const PRIORITY = ['traversal', 'posture', 'terrain', 'interaction', 'locomotion'];
export const MEASURED = ['start-stop', 'turn', 'reach', 'pick', 'put', 'stand-up', 'idle', 'walk', 'jog', 'run', 'sprint', 'backward', 'strafe', 'crouched', 'crouch-walk', 'ducking', 'prone', 'sit', 'flip', 'roll', 'mantle', 'climb', 'vault', 'stairs-up', 'stairs-down', 'slope-up', 'slope-down', 'step-up', 'step-down', 'drop', 'jump', 'gap-jump'];
export const GAITS = ['idle', 'walk', 'jog', 'run', 'sprint'];
const timed = (l) => l.from !== undefined;
const fromMetadata = (l) => l.source.startsWith('metadata');
const rank = (l) => PRIORITY.indexOf(typeOf(l.type)?.group);

// the label shown at t s into a clip: its moment's measured labels first (they say when), then its metadata; by group
// priority, then confidence; null when only a style names it
export function primaryLabel(clip, t) {
  const at = clip.labels.filter((l) => rank(l) >= 0 && (!timed(l) || (l.from <= t && t < l.to)));
  const best = (list) => list.sort((a, b) => rank(a) - rank(b) || b.confidence - a.confidence)[0] ?? null;
  return best(at.filter(timed)) ?? best(at.filter((l) => !timed(l)));
}
export const primaryOf = (clip, t) => primaryLabel(clip, t)?.type ?? null;

// a clip's spans of one type merged, in s
const spansOf = (clip, type) => clip.labels.filter((l) => l.type === type && timed(l)).map((l) => [l.from, l.to]).sort((a, b) => a[0] - b[0])
  .reduce((out, s) => { const last = out.at(-1); if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]); else out.push([...s]); return out; }, []);
const childOf = (child, parent) => typeOf(child)?.parent === parent;

export function coverage(clips, taxonomy = TAXONOMY) {
  const types = Object.fromEntries(taxonomy.types.map((t) => [t.id, { clips: 0, metadata: 0, detector: 0, windows: 0, sets: {} }]));
  const agreement = {}, gait = Object.fromEntries(GAITS.map((g) => [g, Object.fromEntries(GAITS.map((h) => [h, 0]))])), agree = (t, k) => ((agreement[t] ??= { both: 0, metadata: 0, detector: 0 })[k]++);
  for (const clip of clips) {
    const ids = new Set(clip.labels.map((l) => l.type));
    for (const id of ids) {
      const c = types[id]; if (!c) continue;
      c.clips++; c.sets[clip.set] = (c.sets[clip.set] ?? 0) + 1;
      if (clip.labels.some((l) => l.type === id && fromMetadata(l))) c.metadata++;
      if (clip.labels.some((l) => l.type === id && !fromMetadata(l))) c.detector++;
      c.windows += spansOf(clip, id).reduce((a, [f, t]) => a + Math.max(1, Math.round(t - f)), 0);
    }
    const meta = new Set(clip.labels.filter(fromMetadata).map((l) => l.type).filter((t) => MEASURED.includes(t) || MEASURED.some((d) => childOf(d, t))));
    const det = new Set(clip.labels.filter((l) => !fromMetadata(l)).map((l) => l.type));
    if (!meta.size || !det.size) continue;
    for (const t of meta) agree(t, det.has(t) || [...det].some((d) => childOf(d, t)) ? 'both' : 'metadata');
    for (const d of det) if (!meta.has(d) && !meta.has(typeOf(d)?.parent)) agree(d, 'detector');
    const said = GAITS.filter((g) => meta.has(g)), length = (g) => spansOf(clip, g).reduce((a, [f, t]) => a + t - f, 0), found = GAITS.map((g) => [g, length(g)]).sort((a, b) => b[1] - a[1])[0];
    if (said.length === 1 && found[1] > 0) gait[said[0]][found[0]]++;
  }
  const gaps = taxonomy.types.filter((t) => t.group !== 'style' && !types[t.id].clips && !taxonomy.types.some((c) => c.parent === t.id && types[c.id].clips)).map((t) => t.id);
  return { groups: GROUPS, types, gaps, agreement, gait };
}
