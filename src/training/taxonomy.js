// The taxonomy over a run's space: each cycle and move as the type its moment is labelled (src/corpus/taxonomy/run.mjs
// writes the labels, GET /api/taxonomy serves them), with the label's source and why, and the corpus's coverage.
import { primaryLabel } from '../corpus/taxonomy/labels.js';
import { typeOf } from '../corpus/taxonomy/taxonomy.js';

export function labelsOf(report, names, spans, markNames = [], markSpans = []) {
  const byName = new Map(report.clips.map((c) => [c.name, c])), types = [], index = new Map();
  // (a move is its own analysis label where the analysis found it, else its moment's)
  const own = (clip, [a, b]) => clip?.labels.find((l) => l.source === 'analysis:move' && Math.abs(l.from - a) < 0.05 && Math.abs(l.to - b) < 0.05);
  const at = (name, span, move = false) => {
    const clip = byName.get(name), l = (move && own(clip, span)) || (clip && primaryLabel(clip, (span[0] + span[1]) / 2));
    if (!l) return [-1, clip ? 'no action label' : 'not labelled'];
    if (!index.has(l.type)) index.set(l.type, types.push(l.type) - 1);
    return [index.get(l.type), `${l.source.replace(':', ', ')}: ${l.why}`];
  };
  const points = names.map((name, i) => at(name, spans[i])), marks = markNames.map((name, i) => at(name, markSpans[i], true));
  const { types: counts, gaps } = report.coverage;
  return {
    types: types.map((id) => { const t = typeOf(id); return { id, name: t?.name ?? id, group: t?.group ?? '' }; }),
    points: points.map(([k]) => k), why: points.map(([, w]) => w), marks: marks.map(([k]) => k), markWhy: marks.map(([, w]) => w),
    coverage: { clips: report.clips.length, built: report.built, gaps, agreement: report.coverage.agreement, types: Object.fromEntries(Object.entries(counts).filter(([id, c]) => c.clips && typeOf(id)?.group !== 'style').map(([id, c]) => [id, { name: typeOf(id).name, group: typeOf(id).group, clips: c.clips, metadata: c.metadata, detector: c.detector, windows: c.windows }])) },
  };
}
