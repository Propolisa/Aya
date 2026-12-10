// The Data workspace's state: the clip-checks index (GET /api/data/index), the view the table shows, the clip and
// problem open in the player, and the check the threshold explorer looks at. The selection is the Library's.
import { computed, reactive, shallowRef } from 'vue';
import { reviews } from '@/motions/review.js';
import { state } from '@/aya.js';
import { emptyView, filterRows, sortRows, problemsOf, groupedProblems, usageOf } from './table.js';

export const index = shallowRef(null);
// rows the app adds to the index's (the Mocap workspace's takes), judged where they are made
export const local = shallowRef([]);
export const data = reactive({ status: '', view: emptyView(), clip: null, problem: -1, check: 'covariance', threshold: 1, colour: 'covariance', group: false });

let loading = null;
export const loadIndex = () => (loading ??= fetch('/api/data/index').then(async (r) => {
  if (!r.ok) throw new Error(await r.text());
  const ix = await r.json(); index.value = Object.freeze({ ...ix, byKey: new Map(ix.clips.map((c) => [c.key, Object.freeze(c)])) });
  data.status = '';
}).catch((e) => { data.status = e.message; loading = null; }));

// (the checks in the order the table shows them, the most telling first)
const SHOWN = ['covariance', 'rom', 'joint-speed', 'flip', 'pop', 'transient', 'teleport', 'frozen', 'drift'];
export const checkList = computed(() => [...(index.value?.checks ?? [])].sort((a, b) => SHOWN.indexOf(a.id) - SHOWN.indexOf(b.id)));
export const limits = computed(() => Object.fromEntries(checkList.value.map((c) => [c.id, c.limit])));
export const checkOf = (id) => checkList.value.find((c) => c.id === id);
export const rowOf = (key) => index.value?.byKey.get(key) ?? local.value.find((r) => r.key === key) ?? null;
// each row with how often the project names it (its graph and its gyms' results)
const clips = computed(() => {
  const all = [...(index.value?.clips ?? []), ...local.value], used = usageOf(all, state.value);
  return all.map((r) => (used.has(r.key) ? { ...r, used: used.get(r.key) } : r));
});
export const sets = computed(() => [...new Set(clips.value.map((c) => c.set))]);
export const types = computed(() => [...new Set(clips.value.flatMap((c) => c.types ?? []))].sort());

export const rows = computed(() => sortRows(filterRows(clips.value, data.view.filters, reviews.value, limits.value), data.view.sort, reviews.value));
// the problems of the clips the table shows, the worst first, or grouped by check (the groups' worst first)
export const problems = computed(() => { const list = problemsOf(rows.value, reviews.value); return data.group ? groupedProblems(list).flatMap(([, g]) => g) : list; });

// a clip open in the player, at a problem's frames when one is given
export const openClip = (key, span = null) => { data.clip = { key, span }; };
export const openProblem = (k) => { const p = problems.value[k]; if (!p) return; data.problem = k; openClip(p.key, { from: p.from, to: p.to, check: p.check }); };
