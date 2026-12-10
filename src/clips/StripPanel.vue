<script setup>

// The selected strip, in the Clip editor's sidebar: what its Clip is made of and what it follows, then how it plays

// (its span, speed, repeat, mode, weight and ease), the channel kinds it plays and its body mask, with Enter, Make Local,

// Bake and Unbake.

import { computed } from 'vue';

import { run, state } from '@/aya.js';

import { parsePath } from '@/core/paths.js';

import { vTip } from '@/ui/panels/tooltip.js';

import Prop from '@/ui/props/Prop.vue';

import BoneMask from '@/motion/BoneMask.vue';

import { NO_MASK } from '@/motion/bones.js';

import { clipEditor, describeItem, rows } from './editor.js';

import { valueAt } from './library.js';



const FIELDS = ['speed', 'repeat', 'mode', 'weight', 'ease', 'mute'], TO_TIP = { label: 'To', description: "It plays to its Clip's end; click to set where it stops" };

const path = computed(() => clipEditor.selected);

const strip = computed(() => path.value && valueAt(state.value, parsePath(path.value)));

const item = computed(() => rows.value.flatMap((r) => r.items).find((i) => i.path === path.value));

const attempt = (name, input) => run(name, input).catch(() => {});

const BUTTON = 'ui-button';

</script>



<template>

  <div v-if="strip && item" class="flex flex-col gap-1 p-1" data-strip-panel>

    <p class="m-0 px-1 text-muted-foreground">{{ describeItem(item) }}</p>

    <Prop v-for="f in ['name', 'start', 'from']" :key="f" :path="`${path}.${f}`" />

    <Prop v-if="strip.to !== undefined" :path="`${path}.to`" />

    <button v-else v-tip="TO_TIP" type="button" class="flex h-row items-center justify-between rounded-widget px-1 hover:bg-widget" data-strip-to

      @click="attempt('data.set', { path: `${path}.to`, value: +(item.length ?? 0).toFixed(3) })"><span class="text-label">To</span><span class="text-muted-foreground">End of its Clip, {{ (item.length ?? 0).toFixed(1) }} s</span></button>

    <Prop v-for="f in FIELDS" :key="f" :path="`${path}.${f}`" />

    <BoneMask :path="`${path}.mask.body`" :mask="strip.mask?.body ?? NO_MASK" />

    <div class="grid grid-cols-2 gap-1 pt-1">

      <button v-tip="{ command: 'clip.enter', input: { path } }" type="button" :class="BUTTON" @click="attempt('clip.enter', { path })">Enter</button>

      <button v-tip="{ command: 'clip.make_local', input: { path } }" type="button" :disabled="!item.linked" :class="BUTTON" @click="attempt('clip.make_local', { path })">Make Local</button>

      <button v-tip="{ command: 'clip.bake', input: { path } }" type="button" :class="BUTTON" @click="attempt('clip.bake', { path })">Bake</button>

      <button v-tip="{ command: 'clip.unbake', input: { path } }" type="button" :disabled="!item.shape.baked" :class="BUTTON" @click="attempt('clip.unbake', { path })">Unbake</button>

    </div>

  </div>

  <p v-else class="m-0 p-2 text-muted-foreground">Select a strip to edit how it plays.</p>

</template>

