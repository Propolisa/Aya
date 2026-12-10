<script setup>
// The Inverse Kinematics panel, while pose mode is on: each limb's IK on or off and its influence, as a bone
// constraint's. With IK on, G on the hand or foot moves its target, and moving the body leaves it there.
import { computed } from 'vue';
import { z } from 'zod';
import { Check } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import NumberField from '@/ui/props/NumberField.vue';
import { clipEditor, shownClip } from './editor.js';
import { LIMBS, ikLimbs, ikOf } from './clip-ik.js';
import { bodyShown } from './pose-mode.js';

const INFLUENCE = z.number().min(0).max(1).meta({ title: 'Influence', step: 0.05, precision: 2, description: "How much IK holds the limb's end on its target" });
const attempt = (command, input) => run(command, input).catch((e) => { clipEditor.status = e.message; });
const on = computed(() => (shownClip.value ? ikLimbs(shownClip.value) : []));
const toggle = (limb) => attempt(on.value.includes(limb) ? 'pose.ik_clear' : 'pose.ik_add', { limbs: [limb] });
</script>

<template>
  <div class="flex flex-col gap-1 p-1 text-xs" data-ik-panel>
    <template v-if="bodyShown">
      <div v-for="(label, limb) in LIMBS" :key="limb" class="flex min-h-row items-center gap-1" :data-ik-limb="limb">
        <button v-tip="{ command: on.includes(limb) ? 'pose.ik_clear' : 'pose.ik_add', input: { limbs: [limb] } }" type="button" role="checkbox" :aria-checked="on.includes(limb)"
          class="group flex h-row w-24 shrink-0 items-center gap-1.5 rounded-widget px-1 text-left text-foreground hover:bg-widget" @click="toggle(limb)">
          <span :class="['grid size-3.5 place-items-center rounded-sm', on.includes(limb) ? 'bg-selection text-selection-foreground' : 'bg-field group-hover:bg-field-hover']"><Check v-if="on.includes(limb)" class="size-3" :stroke-width="3" /></span>{{ label }}
        </button>
        <NumberField v-if="on.includes(limb)" class="flex-1" :schema="INFLUENCE" :model-value="ikOf(shownClip, limb).weight" label="Influence"
          @commit="(influence) => attempt('pose.ik_influence', { limb, influence })" />
      </div>
      <p class="m-0 text-muted-foreground">Shift I adds IK to the selected limbs, Ctrl Alt I clears it. G on a hand or foot moves its target.</p>
    </template>
    <p v-else class="m-0 text-muted-foreground">This Clip keeps no body of its own for IK to bend.</p>
  </div>
</template>
