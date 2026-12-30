<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import ClipCard from '@/components/ClipCard.vue';
import AssetCard from '@/components/AssetCard.vue';
import { ASSET_LABEL, isAssetSet, libraryPreview } from '@/motions/assets.js';
import { keyOf } from '@/motions/clips.js';
import { picked } from '@/motions/selection.js';
import { run } from '@/aya.js';
import { reviews } from '@/motions/review.js';
import { filters, filtered, sorted, groupedOf, commented, loading, load, showSet, overview, OVERVIEW } from '@/motions/library.js';
import { startJob } from '@/ui/screen/jobs.js';
import { meaning, results } from '@/semantic/results.js';
import SemanticCard from '@/semantic/SemanticCard.vue';

const SHOWN = 240;
const openClip = (m) => run('motions.open', { clip: keyOf(m) });
const more = ref(0);
// the clips like the search by meaning, past those it matches exactly
const similar = computed(() => { const shown = new Set(filtered.value.map(keyOf)); return results.value.filter((r) => !shown.has(r.key)); });
const groups = computed(() => groupedOf(SHOWN * (1 + more.value)));
watch(filters, () => { more.value = 0; });
onMounted(() => load().finally(startJob('Loading motion sets')));
</script>

<template>
  <div class="clips h-full overflow-y-auto px-3 pt-1 pb-6 select-none [&_[data-text]]:select-text" role="listbox" aria-multiselectable="true" data-select="motions">
    <template v-if="filters.set === OVERVIEW">
      <section v-for="g in overview" :key="g.set" class="mt-3">
        <h2 class="mb-1.5 flex items-baseline gap-2 text-ui font-semibold text-muted-foreground">
          {{ ASSET_LABEL[g.set] }} ({{ g.all }})
          <button v-if="g.all > g.shown.length" type="button" class="text-ui-sm font-normal text-select hover:underline" @click="showSet(g.set)">Show all</button>
        </h2>
        <div v-if="g.shown.length" class="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2">
          <AssetCard v-for="a in g.shown" :key="a.key" :asset="a" :selected="picked.has(a.key)" :playing="libraryPreview.key === a.key" :data-key="a.key" @open="libraryPreview.key = a.key" />
        </div>
        <p v-else class="m-0 text-ui-sm text-muted-foreground">None{{ filters.q ? ' match' : ' yet' }}.</p>
      </section>
    </template>
    <div v-else-if="isAssetSet(filters.set)" class="mt-2 grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2">
      <AssetCard v-for="a in sorted" :key="a.key" :asset="a" :selected="picked.has(a.key)" :playing="libraryPreview.key === a.key" :data-key="a.key" @open="libraryPreview.key = a.key" />
    </div>
    <template v-for="[name, items] in (filters.set === OVERVIEW || isAssetSet(filters.set) ? [] : groups)" :key="name">
      <h2 v-if="name" class="mt-3 mb-1.5 text-ui font-semibold capitalize text-muted-foreground">{{ name }} ({{ items.length }})</h2>
      <div v-else class="mt-2" />
      <div class="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
        <ClipCard v-for="m in items" :key="keyOf(m)" :item="m" :selected="picked.has(keyOf(m))" :rating="reviews[keyOf(m)]?.rating ?? 0" :note="reviews[keyOf(m)]?.note ?? ''" :comments="commented.get(keyOf(m)) ?? 0"
          :data-key="keyOf(m)" @open="openClip(m)" @rate="(r) => run('motions.rate', { clips: [keyOf(m)], rating: r })" />
      </div>
    </template>
    <Button v-if="filtered.length > SHOWN * (1 + more)" variant="secondary" size="sm" class="mt-3 h-row" @click="more++">Show more ({{ filtered.length - SHOWN * (1 + more) }} left)</Button>
    <template v-if="meaning && similar.length">
      <h2 class="mt-3 mb-1.5 text-ui font-semibold text-muted-foreground" title="Clips across every set whose motion matches the search's meaning">Similar ({{ similar.length }})</h2>
      <div class="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
        <SemanticCard v-for="r in similar" :key="r.key" :result="r" @open="run('motions.open', { clip: r.key, at: r.from })" />
      </div>
    </template>
    <p v-if="filters.set !== OVERVIEW && !loading && !filtered.length && !results.length" class="py-8 text-muted-foreground">No motions match.</p>
  </div>
</template>
