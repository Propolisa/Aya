// The Motions browser's semantic search (dev server only, see search.js): the clips ranked by how well their best span
// matches the search, across every set. It runs a second after typing stops, or at once on Enter; a newer search
// always replaces an older one still running.
import { computed, ref, shallowRef } from 'vue';
import { keyOf } from '@/motions/clips.js';
import { library } from '@/motions/library.js';
import { rankClips, where } from './search.js';

const WAIT = 1000;
// meaning: the search the results answer; busy: one is running; failed: the last one did; status: how they were found,
// or why not
export const meaning = ref(''), results = shallowRef([]), busy = ref(false), failed = ref(false), status = ref('');
const byKey = computed(() => new Map(Object.values(library.value).flat().map((c) => [keyOf(c), c])));
let timer = 0, asked = 0;

async function rank(q, ask) {
  busy.value = true; failed.value = false; status.value = `Finding clips like "${q}"`;
  try {
    const ranked = await rankClips(q);
    if (ask !== asked) return;
    meaning.value = q;
    results.value = ranked.map((r) => ({ ...r, item: byKey.value.get(r.key) })).filter((r) => r.item);
    status.value = `${results.value.length} clips like "${q}", the search embedded on ${where.encoder}${where.type ? `, ${where.type} labels raised` : ''}`;
  } catch (e) { if (ask === asked) { results.value = []; failed.value = true; status.value = `Clips by meaning failed: ${e.message}`; } }
  if (ask === asked) busy.value = false;
}
// a search typed: ranked after WAIT, or at once (`now`); empty clears the results
export function searchMeaning(text, now = false) {
  clearTimeout(timer); const q = text.trim(), ask = ++asked;
  if (!q) { meaning.value = ''; results.value = []; busy.value = failed.value = false; status.value = ''; return; }
  if (q === meaning.value && !busy.value) return;
  timer = setTimeout(() => rank(q, ask), now ? 0 : WAIT);
}
