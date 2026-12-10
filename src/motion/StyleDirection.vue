<script setup>
// Where a style's direction comes from: clips that show it against neutral clips (each list set from the Motion
// Browser's selection), or one action against a base action.
import { computed } from 'vue';
import { MousePointerClick } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { getAt, parsePath } from '@/core/paths.js';
import { vTip } from '@/ui/panels/tooltip.js';
import Prop from '@/ui/props/Prop.vue';

const props = defineProps({ path: { type: String, required: true } });
const style = computed(() => getAt(state.value, parsePath(props.path)));
const id = computed(() => parsePath(props.path)[1]);
const fromSelection = (role) => run('style.set_clips', { style: id.value, role }).catch(() => {});
</script>

<template>
  <div class="flex flex-col gap-1">
    <Prop :path="`${path}.from`" />
    <template v-if="style.from === 'clips'">
      <div v-for="role in ['clips', 'neutral']" :key="role" class="flex flex-col gap-1">
        <Prop :path="`${path}.${role}`" />
        <button v-tip="{ command: 'style.set_clips', input: { role }, label: 'Use Selection' }" type="button"
          class="flex h-(--row) items-center justify-center gap-1 rounded-field bg-field text-xs text-field-foreground hover:bg-field-hover" @click="fromSelection(role)">
          <MousePointerClick class="size-3.5" />Use Selection
        </button>
      </div>
    </template>
    <template v-else>
      <Prop :path="`${path}.action`" />
      <Prop :path="`${path}.base`" />
    </template>
  </div>
</template>
