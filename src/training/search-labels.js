// The Training view's other groupings (dev view only): each cycle and move by the vocabulary type the semantic search
// windows over its span match best (src/semantic, Motion Patches, CC BY-NC 4.0: never fed to training, the model or
// an export), and where that agrees with the taxonomy's label. Both come out in labelsOf's shape (taxonomy.js).
import { parentOf, typeOf } from '../corpus/taxonomy/taxonomy.js';

// (a span's windows of LONG s or more where it has them: a short window of standing still reads as idle, as in
// motionpatches.py tags)
const LONG = 2;

// each { key, span } as { tag, type (its taxonomy type, or null), score }, or null where no window covers it
export function searchTags({ rows, dims, step, vectors }, { types }, items) {
  const byKey = new Map(), scored = new Map(), T = types.map((t) => t.vector);
  rows.forEach((r, i) => { if (!r.move) (byKey.get(r.key) ?? byKey.set(r.key, []).get(r.key)).push(i); });
  const scoresOf = (r) => scored.get(r) ?? scored.set(r, Float32Array.from(T, (v) => { let s = 0; for (let d = 0; d < dims; d++) s += vectors[r * dims + d] * v[d]; return s * step; })).get(r);
  return items.map(({ key, span: [a, b] }) => {
    const over = (byKey.get(key) ?? []).filter((i) => rows[i].from < b && rows[i].to > a), long = over.filter((i) => rows[i].to - rows[i].from >= LONG);
    const use = long.length ? long : over; if (!use.length) return null;
    // (each window weighted by how much of it is the span)
    const mean = new Float32Array(T.length); let total = 0;
    for (const i of use) { const w = (Math.min(b, rows[i].to) - Math.max(a, rows[i].from)) / (rows[i].to - rows[i].from), s = scoresOf(i); total += w; s.forEach((x, t) => (mean[t] += w * x)); }
    let best = 0; mean.forEach((x, t) => { if (x > mean[best]) best = t; });
    return { tag: types[best].id, type: types[best].taxonomy, score: mean[best] / total };
  });
}

// tags as labels: a type where the score reaches least, else unlabelled with why
export function searchLabels(points, marks, least) {
  const types = [], index = new Map();
  const label = (t) => {
    if (!t) return [-1, 'search: no window over it'];
    const about = `search: ${t.tag} ${t.score.toFixed(2)}`;
    if (t.score < least) return [-1, `${about}, below ${least}`];
    if (!t.type || !typeOf(t.type)) return [-1, `${about}, not a taxonomy type`];
    if (!index.has(t.type)) index.set(t.type, types.push(t.type) - 1);
    return [index.get(t.type), about];
  };
  const p = points.map(label), m = marks.map(label);
  return {
    types: types.map((id) => { const t = typeOf(id); return { id, name: t.name, group: t.group }; }),
    points: Int16Array.from(p, ([k]) => k), why: p.map(([, w]) => w), marks: Int16Array.from(m, ([k]) => k), markWhy: m.map(([, w]) => w),
  };
}

// one type and another the same: equal as shown (a preset may merge them), or one the other's parent
export const sameType = (show = (id) => id) => (a, b) => show(a) === show(b) || parentOf(a) === b || parentOf(b) === a;

// where both label a cycle or move: their type where they agree, flagged where they disagree; the rest unlabelled
export function agreement(taxonomy, search, same = sameType()) {
  const count = { both: 0, agree: 0 }, name = (labels, k) => labels.types[k]?.name ?? 'none';
  const compare = (at, why) => {
    const points = new Int16Array(taxonomy[at].length).fill(-1), disagree = new Uint8Array(points.length);
    const reasons = Array.from(points, (_, i) => `taxonomy ${name(taxonomy, taxonomy[at][i])} (${taxonomy[why][i]}); ${name(search, search[at][i])} by ${search[why][i]}`);
    taxonomy[at].forEach((a, i) => {
      const ta = taxonomy.types[a]?.id, tb = search.types[search[at][i]]?.id; if (!ta || !tb) return;
      count.both++;
      if (same(ta, tb)) { count.agree++; points[i] = a; } else disagree[i] = 1;
    });
    return [points, disagree, reasons];
  };
  const [points, disagree, why] = compare('points', 'why'), [marks, markDisagree, markWhy] = compare('marks', 'markWhy');
  return { types: taxonomy.types, points, why, disagree, marks, markWhy, markDisagree, ...count };
}
