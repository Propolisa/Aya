<script setup>
// Help > Reset to Factory Defaults asks first: what this browser resets and what it keeps.
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { run } from '@/aya.js';
import { PREFERENCES, UNTOUCHED } from '@/store/device.js';
import { resetAsked } from './preferences.js';

const GROUPS = [['Reset', [...new Set(PREFERENCES.map((p) => p.label))]], ['Kept', UNTOUCHED]];
const reset = () => run('app.reset_preferences').catch(() => {});
</script>

<template>
  <Dialog v-model:open="resetAsked">
    <DialogContent class="bl-ui flex w-[min(480px,100%)] flex-col gap-3 overflow-hidden bg-popover p-4 text-xs" data-reset-prompt>
      <DialogTitle class="text-sm">Reset to Factory Defaults?</DialogTitle>
      <DialogDescription class="text-xs text-muted-foreground">This browser's preferences go back to their defaults and a fresh project opens from the General template. Your projects stay as they are, unsaved changes in File > Recover.</DialogDescription>
      <div class="flex min-h-0 flex-col gap-3 overflow-y-auto">
        <section v-for="[title, items] in GROUPS" :key="title" class="flex flex-col gap-1">
          <h3 class="m-0 text-xs font-semibold">{{ title }}</h3>
          <ul class="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-0.5 rounded-sm bg-secondary p-2">
            <li v-for="item in items" :key="item">{{ item }}</li>
          </ul>
        </section>
      </div>
      <DialogFooter class="gap-2">
        <Button size="xs" variant="ghost" @click="resetAsked = false">Cancel</Button>
        <Button size="xs" variant="destructive" @click="reset">Reset</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
