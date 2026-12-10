// A Clip's core motion as components: its channels that move together, found as the principal components of their
// curves over the Clip's frames (each channel scaled by its own range, so a small bone counts as a large one). A
// component is the channels loading on it most and the bones they move. Choosing one selects its bones in pose mode
// and its channels in the Graph Editor, and keeps edits to those channels (paths.js), so a drag reshapes that motion
// alone.
import { computed, shallowRef, watch } from 'vue';
import { state } from '@/aya.js';
import { clipAt } from './library.js';
import { clipEditor } from './editor.js';
import { formatOf } from './formats.js';

// (at most this many components, each kept while it holds this share of the motion; a channel joins one when its
// loading is this share of the component's largest)
const MOST = 6, LEAST_SHARE = 0.04, JOINS = 0.45, ITERATIONS = 60;
const partOf = (id) => /^(.+)\[\d+\]$/.exec(String(id))?.[1] ?? null;

// the leading eigenvectors of a symmetric matrix by power iteration with deflation: [{ value, vector }]
function eigens(M, count) {
  const n = M.length, A = M.map((row) => [...row]), out = [];
  for (let k = 0; k < count; k++) {
    let v = Array.from({ length: n }, (_, i) => Math.sin(i + 1 + k)), value = 0;
    for (let it = 0; it < ITERATIONS; it++) {
      const w = A.map((row) => row.reduce((s, a, j) => s + a * v[j], 0)), norm = Math.hypot(...w);
      if (norm < 1e-12) return out;
      v = w.map((x) => x / norm); value = norm;
    }
    out.push({ value, vector: v });
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) A[i][j] -= value * v[i] * v[j];
  }
  return out;
}

// a Clip's components of a kind: [{ id, label, share, channels, parts }], kept per data while it is
const made = new WeakMap();
export function componentsOf(data, kind = 'body') {
  if (made.has(data)) return made.get(data);
  const format = formatOf(data), channels = format.channels(data, kind).filter((c) => partOf(c.id));
  const scaled = channels.map((c) => { const mean = c.curve.reduce((a, v) => a + v, 0) / c.curve.length, range = Math.max(...c.curve) - Math.min(...c.curve); return range > 1e-6 ? c.curve.map((v) => (v - mean) / range) : null; });
  const moving = channels.filter((_, i) => scaled[i]), rows = scaled.filter(Boolean);
  const C = rows.map((a) => rows.map((b) => a.reduce((s, v, f) => s + v * b[f], 0)));
  const all = eigens(C, MOST), total = C.reduce((s, row, i) => s + row[i], 0) || 1;
  const out = all.filter((e) => e.value / total >= LEAST_SHARE).map((e, k) => {
    const most = Math.max(...e.vector.map(Math.abs)), ids = moving.filter((_, i) => Math.abs(e.vector[i]) >= JOINS * most).map((c) => c.id);
    return { id: k, label: `Component ${k + 1}`, share: e.value / total, channels: ids, parts: [...new Set(ids.map(partOf))] };
  });
  made.set(data, out);
  return out;
}

// the Clip editor's Clip's body components, and the one chosen (its channels keep an edit to them), or null
const body = computed(() => { const d = clipEditor.path && clipAt(state.value, clipEditor.path, true)?.data?.body; return d && formatOf(d) ? d : null; });
export const shownComponents = computed(() => (body.value ? componentsOf(body.value) : []));
export const componentChosen = shallowRef(null);
watch(() => clipEditor.path, () => { componentChosen.value = null; });
