<script setup>
// The offer a project makes when it opens with a recovery snapshot newer than its last save, as VS Code's hot exit and
// Blender's Recover Auto Save: when the work was kept and which datablocks differ, then Restore, Keep Both or Last Manual Save.
import { computed } from 'vue';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { vTip } from '@/ui/panels/tooltip.js';
import { run, saving } from '@/aya.js';
import { count, when } from './saving.ui.js';

const SHOWN = 8;
const offer = computed(() => saving.state.pending);
const paths = computed(() => Object.entries(offer.value?.files ?? {}).map(([path, hash]) => (hash ? path : `${path} (deleted)`)));
const choose = (command) => run(command).catch(() => {});
</script>

<template>
  <Dialog :open="!!offer" @update:open="(open) => !open && choose('storage.recovery_dismiss')">
    <DialogContent v-if="offer" class="bl-ui w-[min(480px,100%)] gap-3 bg-popover p-4 text-xs" data-recovery-prompt>
      <DialogTitle class="text-sm">Pick up where you left off?</DialogTitle>
      <DialogDescription class="text-xs text-muted-foreground">
        Unsaved work from {{ when(offer.time) }} is newer than the saved project files: {{ count(paths.length) }} {{ paths.length === 1 ? "differs" : "differ" }}.
      </DialogDescription>
      <ul class="m-0 flex list-none flex-col gap-0.5 rounded-sm bg-secondary p-2 font-mono text-ui-sm">
        <li v-for="p in paths.slice(0, SHOWN)" :key="p" class="truncate">{{ p }}</li>
        <li v-if="paths.length > SHOWN" class="text-muted-foreground">and {{ paths.length - SHOWN }} more</li>
      </ul>
      <p class="m-0 text-muted-foreground">Restore brings the work back unsaved, Keep Both opens it as a new project, Last Manual Save opens the saved files.</p>
      <DialogFooter class="gap-2">
        <Button v-tip="{ label: 'Last Manual Save', description: 'Open the project as last saved; the recovery snapshots stay available in File > Recover' }" size="xs" variant="ghost" @click="choose('storage.recovery_dismiss')">Last Manual Save</Button>
        <Button size="xs" variant="outline" @click="choose('storage.recovery_copy')">Keep Both</Button>
        <Button size="xs" @click="choose('storage.recovery_restore')">Restore</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
