// How the Graph Editor lays its series out, per device: a lane for each check, or all overlaid against their limits;
// and what it shows: the checks over the Timeline, or the Clip editor's Clip as curves (src/clips/ClipGraph.vue).
// A lane's scale fits the largest value kept and the limit with room above them.
import { reactive, watch } from 'vue';
import { shownHistory, timeline } from './live.js';
import { prefJson, setPref } from '../store/device.js';

const STORE = 'aya:graph', ROOM = 1.15, LIMIT_AT = 0.6;
export const graph = reactive({ layout: 'lanes', mode: 'checks', ...prefJson(STORE) });
watch(graph, () => setPref(STORE, graph));

// the largest value of a series over the branch shown, worked out again only when it changes
const most = new Map();
let mostAt = -1;
function largest(id) {
  if (mostAt !== timeline.version) { most.clear(); mostAt = timeline.version; }
  if (!most.has(id)) {
    const h = shownHistory(); let m = 0;
    for (let s = h?.first ?? 0; s < (h?.end ?? 0); s++) { const v = h.value(id, s); if (v > m) m = v; }
    most.set(id, m);
  }
  return most.get(id);
}

// the lanes of a canvas from `top` to `height`: { key, top, height, series, scale(c) }, scale the value at the lane's top
export function lanesAt(series, top, height) {
  if (!series.length) return [];
  if (graph.layout === 'overlay') {
    const over = Math.max(1 / LIMIT_AT, ...series.map((c) => largest(c.id) * ROOM / (c.limit || largest(c.id) || 1)));
    return [{ key: 'overlay', top, height: height - top, series, scale: (c) => (c.limit || largest(c.id) || 1) * over }];
  }
  const each = (height - top) / series.length;
  return series.map((c, k) => ({ key: c.id, top: top + k * each, height: each, series: [c], scale: () => Math.max(largest(c.id), c.limit ?? 0) * ROOM || 1 }));
}
