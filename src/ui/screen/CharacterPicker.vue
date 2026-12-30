<script setup>
// The Character that plays in the 3D Viewport, a project's own. Each Character shows the model of the Body it is drawn
// as; New makes one.
// `compact` (a narrow top bar): the button only its model's picture, its name in the tooltip.
import { computed, shallowRef } from 'vue';
import { Bone, Plus } from '@lucide/vue';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { run, state } from '@/aya.js';
import { models } from '@/motions/player.js';
import { invoke } from '@/ui/input/invoke.js';
import { playing } from '@/playground/character.js';
import { viewedBody } from '@/playground/view-model.js';

defineProps({ compact: Boolean });
const thumbs = shallowRef({});
models().then((m) => { thumbs.value = Object.fromEntries(Object.keys(m.MODELS).map((k) => [k, { small: m.thumbOf(k, 64), large: m.thumbOf(k) }])); });
const drawnModel = (c) => viewedBody(c)?.model;
const characters = computed(() => Object.values(state.value.characters ?? {}));
const chosen = computed(() => state.value.characters?.[playing.character]);
const tile = (on) => ['flex flex-col items-center gap-0.5 rounded-lg border-2 bg-secondary p-1 text-ui-sm', on ? 'border-select' : 'border-transparent hover:border-border'];
const play = (character) => run('character.play', character ? { character } : {}).catch(() => {});
</script>

<template>
  <Popover>
    <PopoverTrigger as-child>
      <button type="button" class="flex h-row shrink-0 items-center gap-1.5 rounded-widget bg-widget hover:bg-widget-hover" :class="compact ? 'px-1' : 'px-2'"
        :title="playing.error || `${chosen?.name ?? 'No Character'}: the Character that plays in the 3D Viewport`" :aria-label="compact ? chosen?.name ?? 'No Character' : undefined">
        <template v-if="chosen"><img v-if="thumbs[drawnModel(chosen)]" :src="thumbs[drawnModel(chosen)].small" alt="" class="size-row"><Bone v-else class="size-3.5" /><template v-if="!compact">{{ chosen.name }}</template></template>
        <template v-else><Bone class="size-3.5" /><template v-if="!compact">No Character</template></template>
      </button>
    </PopoverTrigger>
    <PopoverContent align="end" class="bl-ui grid w-80 grid-cols-4 gap-1 bg-menu p-1.5">
      <button v-for="c in characters" :key="c.id" type="button" :title="`${c.name}: ${c.pipeline || 'no pipeline'}, ${c.layers.length} layers`" :class="tile(c.id === playing.character)" @click="play(c.id)">
        <img v-if="thumbs[drawnModel(c)]" :src="thumbs[drawnModel(c)].large" :alt="c.name" class="block aspect-square w-full">
        <span v-else class="grid aspect-square w-full place-items-center"><Bone class="size-6" /></span>
        <span class="max-w-full truncate">{{ c.name }}</span>
      </button>
      <button type="button" title="Make a Character" :class="tile(false)" @click="invoke('character.new', {}, $event)">
        <span class="grid aspect-square w-full place-items-center"><Plus class="size-6" /></span>New
      </button>
    </PopoverContent>
  </Popover>
</template>
