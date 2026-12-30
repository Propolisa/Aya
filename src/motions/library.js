import { computed, reactive, ref, shallowRef, watch } from 'vue';
import { KIMODO, SETS, LABEL, keyOf, upstream, generated } from './clips.js';
import { reviews, threads } from './review.js';
import { DEV_SERVER } from '../core/dev-server.js';
import { ASSET_SETS, isAssetSet, assetsIn, readTimes, watchTimes } from './assets.js';

const REFRESH = 20, RANK = ['excellent', 'good', 'weak', 'pending', 'fail'];
export const library = shallowRef({});
export const licence = ref(''), loading = ref(true);
// the sets the app generated, apart from recorded motion: left out of All sets unless asked for
export const GENERATED = [KIMODO, 'generated'];
// (set: a corpus set, '' all of them, 'overview' the project's and Global's own poses and motions, or one of their sets)
export const filters = reactive({ set: 'overview', q: '', category: [], tags: [], verdict: [], review: [], sort: 'modified', group: 'category', generated: false });
// (the times read again as a set is shown, so a Clip saved elsewhere sorts where it now belongs)
watch(() => filters.set, () => readTimes().catch(() => {}));

const inAll = (set) => filters.generated || !GENERATED.includes(set);
// (no set picked: every set's clips, the generated ones only when asked for; an asset set: its Clips, their category what
// of the body they cover)
export const OVERVIEW = 'overview';
const asItems = (assets) => assets.map((a) => ({ ...a, category: a.covers.join(' + ') }));
export const motions = computed(() => (filters.set === OVERVIEW ? [] : isAssetSet(filters.set) ? asItems(assetsIn(filters.set))
  : filters.set ? library.value[filters.set] ?? [] : Object.entries(library.value).filter(([s]) => inAll(s)).flatMap(([, c]) => c)));
export const allCount = computed(() => Object.entries(library.value).filter(([s]) => inAll(s)).reduce((n, [, c]) => n + c.length, 0));
export const ratingOf = (m) => reviews.value[keyOf(m)]?.rating ?? 0;
export const commented = computed(() => { const c = new Map(); for (const t of threads.value) if (!t.resolved) for (const k of t.clips) c.set(k, (c.get(k) ?? 0) + 1); return c; });
const REVIEW = { 'thumbs up': (m) => ratingOf(m) > 0, 'thumbs down': (m) => ratingOf(m) < 0, commented: (m) => commented.value.has(keyOf(m)), unrated: (m) => !ratingOf(m) };
const counted = (values) => { const c = new Map(); for (const v of values) c.set(v, (c.get(v) ?? 0) + 1); return [...c].map(([value, count]) => ({ value, count })); };
export const facets = computed(() => ({
  category: counted(motions.value.map((m) => m.category)),
  tags: counted(motions.value.flatMap((m) => m.tags ?? [])).sort((a, b) => b.count - a.count),
  verdict: counted(motions.value.map((m) => m.verdict).filter(Boolean)).sort((a, b) => RANK.indexOf(a.value) - RANK.indexOf(b.value)),
  review: Object.entries(REVIEW).map(([value, test]) => ({ value, count: motions.value.filter(test).length })),
}));
export const active = computed(() => filters.category.length + filters.tags.length + filters.verdict.length + filters.review.length + (filters.q ? 1 : 0));
export const reset = () => Object.assign(filters, { q: '', category: [], tags: [], verdict: [], review: [] });
// the overview: each of the project's and Global's sets, the first OVERVIEW_SHOWN found by the search, and how many are
const OVERVIEW_SHOWN = 12;
const found = (a) => !filters.q || `${a.name} ${a.key} ${a.covers.join(' ')} ${a.tags.join(' ')}`.toLowerCase().includes(filters.q.toLowerCase());
export const overview = computed(() => Object.keys(ASSET_SETS).map((set) => { const all = assetsIn(set).filter(found).sort(BY[filters.sort] ?? BY.modified); return { set, all: all.length, shown: all.slice(0, OVERVIEW_SHOWN) }; }));
// the keys of the clips shown, the overview's or the set's
export const shownKeys = () => (filters.set === OVERVIEW ? overview.value.flatMap((g) => g.shown.map((a) => a.key)) : filtered.value.map(keyOf));
export const filtered = computed(() => {
  const text = filters.q.toLowerCase(), { category, tags, verdict, review } = filters;
  return motions.value.filter((m) => (!category.length || category.includes(m.category)) && (!tags.length || tags.some((t) => m.tags?.includes(t))) && (!verdict.length || verdict.includes(m.verdict))
    && (!review.length || review.some((r) => REVIEW[r](m))) && (!text || `${m.name} ${m.prompt ?? ''} ${m.why ?? ''}`.toLowerCase().includes(text)));
});
// (newest: the order sets add clips in, read backwards)
const BY = {
  modified: (a, b) => (b.modified ?? 0) - (a.modified ?? 0),
  length: (a, b) => (b.length ?? 0) - (a.length ?? 0),
  name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }),
  rating: (a, b) => ratingOf(b) - ratingOf(a),
  verdict: (a, b) => (RANK.indexOf(a.verdict ?? 'pending') - RANK.indexOf(b.verdict ?? 'pending')),
};
// (your own Clips sort by when they were last saved, Modified, first; the corpus's by its sets' order, Newest)
export const SORTS = { modified: 'Modified', name: 'Name', newest: 'Newest', length: 'Length', rating: 'Rating', verdict: 'Verdict' };
const OWN_SORTS = ['modified', 'name', 'length'], CORPUS_SORTS = ['name', 'newest', 'rating', 'verdict'];
export const sortsFor = (own) => Object.fromEntries((own ? OWN_SORTS : CORPUS_SORTS).map((s) => [s, SORTS[s]]));
export const GROUPS = { category: 'Category', set: 'Set', none: 'None' };
export const sorted = computed(() => {
  const own = isAssetSet(filters.set), sort = sortsFor(own)[filters.sort] ? filters.sort : own ? 'modified' : 'newest';
  return sort === 'newest' ? filtered.value.slice().reverse() : filtered.value.slice().sort(BY[sort]);
});
// the first `count` sorted clips under their group's heading
export const groupedOf = (count) => {
  const cut = sorted.value.slice(0, count), key = { category: (m) => m.category, set: (m) => LABEL[m.set] ?? m.set }[filters.group];
  if (!key) return [['', cut]];
  const g = new Map(); for (const m of cut) { const k = key(m) || 'other'; if (!g.has(k)) g.set(k, []); g.get(k).push(m); } return [...g];
};
// a set shown, its filters cleared ('' shows all of them)
export const showSet = (set) => { reset(); filters.set = set; };
export const setOf = (key) => (key.includes('/') ? key.split('/')[0] : KIMODO);

const loadGenerated = () => generated().then((g) => { licence.value = g.licence; if (JSON.stringify(g.motions) !== JSON.stringify(library.value[KIMODO])) library.value = { ...library.value, [KIMODO]: g.motions }; });
// (every caller waits for the one load)
let started = null;
export const load = () => (started ??= (async () => {
  watchTimes();
  if (!DEV_SERVER) { loading.value = false; return; }
  setInterval(loadGenerated, REFRESH * 1000);
  await loadGenerated();
  const bySet = {}; for (const c of await upstream()) (bySet[c.set] ??= []).push(c);
  library.value = { ...library.value, ...bySet }; loading.value = false;
})());
export const upstreamCount = computed(() => SETS.reduce((n, s) => n + (library.value[s]?.length ?? 0), 0));
