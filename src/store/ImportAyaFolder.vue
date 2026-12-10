<script setup>
// The Import Aya Folder dialog, on the dev server: a .zip exported from a browser's Aya or a folder on this machine, read
// into a plan of what is new, the same or different, each item's choice, then the import done, with what it moved
// aside and the receipt to clear the browser's copy with.
import { computed, reactive, ref, watch } from 'vue';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { run } from '@/aya.js';
import { moving, stageZip } from './transfer.commands.js';

const path = ref(''), choices = reactive({});
const STATUS = { new: 'New', same: 'Same as here', adds: 'Adds files', differs: 'Differs' };
const TONE = { new: 'text-good', same: 'text-muted-foreground', adds: 'text-good', differs: 'text-weak' };
const CHOICE = { import: 'Bring in', skip: 'Leave as is', copy: 'Keep both', add: 'Add missing files', replace: 'Replace (old kept)' };
const choiceLabel = (item, c) => (c === 'copy' ? `Keep both: as ${item.as}` : c === 'skip' && item.status === 'new' ? 'Leave out' : CHOICE[c]);
const plan = computed(() => moving.staged), done = computed(() => plan.value?.done);
const shown = computed(() => (plan.value?.items ?? []).filter((i) => i.status !== 'same'));
const same = computed(() => (plan.value?.items ?? []).length - shown.value.length);
watch(() => plan.value?.id, () => { for (const k of Object.keys(choices)) delete choices[k]; for (const i of plan.value?.items ?? []) choices[i.id] = i.choice; });
const attempt = (name, input) => run(name, input).catch(() => {});
const pick = (e) => { const file = e.target.files?.[0]; if (file) stageZip(file).catch(() => {}); e.target.value = ''; };
const reset = () => { moving.staged = null; moving.error = ''; };
const copy = () => navigator.clipboard?.writeText(plan.value.receipt);
const reload = () => location.reload();
</script>

<template>
  <Dialog v-model:open="moving.open">
    <DialogContent class="bl-ui max-h-[90dvh] w-[min(680px,100%)] gap-3 sm:max-w-[680px] overflow-y-auto bg-popover p-4 text-xs" data-import-aya-folder>
      <DialogTitle class="text-sm">Import Aya Folder</DialogTitle>
      <DialogDescription class="text-xs text-muted-foreground">
        Brings projects, Global, media, exports and clip sets from Aya in a browser into this checkout's data folder. Nothing here is written over unless you choose Replace, and what is replaced is kept.
      </DialogDescription>

      <template v-if="!plan">
        <section class="flex flex-col gap-1.5 rounded-sm bg-secondary p-2">
          <b class="text-text-hi">From a browser</b>
          <span class="text-muted-foreground">In the Aya you used in the browser: Preferences > Storage > Export. Then choose the .zip it wrote.</span>
          <label class="ui-button self-start" data-import-zip>Choose .zip...<input type="file" accept=".zip,application/zip" class="hidden" @change="pick"></label>
        </section>
        <section class="flex flex-col gap-1.5 rounded-sm bg-secondary p-2">
          <b class="text-text-hi">From a folder on this machine</b>
          <span class="text-muted-foreground">An Aya folder chosen on disk in a browser's Aya, or another checkout: its path.</span>
          <form class="flex gap-1.5" @submit.prevent="attempt('storage.import_aya_folder', { path })">
            <input v-model="path" class="h-row min-w-0 flex-1 rounded-field bg-field px-2 font-mono" placeholder="C:\Users\you\Aya" data-import-path>
            <Button size="xs" type="submit" :disabled="!path.trim()">Read</Button>
          </form>
        </section>
      </template>

      <template v-else-if="!done">
        <p class="m-0 break-all">From {{ plan.from === 'zip' ? 'the .zip' : plan.source }}, every file checked{{ same ? `; ${same} items already here as they are` : '' }}.</p>
        <p v-if="!shown.length" class="m-0 text-muted-foreground">Everything in it is already here.</p>
        <ul class="m-0 flex list-none flex-col gap-px p-0">
          <li v-for="item in shown" :key="item.id" class="flex h-(--row) min-w-0 items-center gap-2 rounded-field px-1 odd:bg-row-alt" :data-import-item="item.id">
            <span class="min-w-0 flex-1 truncate" :title="item.id">{{ item.label }}</span>
            <span class="shrink-0 text-muted-foreground">{{ item.size }} {{ item.size === 1 ? 'file' : 'files' }}</span>
            <span class="w-20 shrink-0" :class="TONE[item.status]">{{ STATUS[item.status] }}</span>
            <select v-model="choices[item.id]" class="h-row w-52 shrink-0 rounded-field bg-field px-1" :disabled="item.choices.length < 2">
              <option v-for="c in item.choices" :key="c" :value="c">{{ choiceLabel(item, c) }}</option>
            </select>
          </li>
        </ul>
        <footer class="flex justify-end gap-2">
          <Button size="xs" variant="secondary" @click="reset">Back</Button>
          <Button size="xs" :disabled="!!moving.busy" data-import-apply @click="attempt('storage.import_apply', { id: plan.id, choices: { ...choices } })">Import</Button>
        </footer>
      </template>

      <template v-else>
        <p class="m-0 text-good">Imported.</p>
        <ul class="m-0 flex list-none flex-col gap-px p-0">
          <li v-for="a in done.applied" :key="a.id" class="flex gap-2"><span class="flex-1 truncate">{{ a.label }}</span><span class="text-muted-foreground">{{ a.as ? `as project ${a.as}` : CHOICE[a.action] }}, {{ a.files }} files</span></li>
        </ul>
        <p v-if="done.aside" class="m-0">What was replaced is kept in <span class="font-mono">{{ done.aside }}</span>.</p>
        <p v-if="plan.from === 'zip'" class="m-0 text-muted-foreground">The .zip is kept unpacked in data/imports/{{ plan.id }} as it arrived, so nothing you left out is lost.</p>
        <section v-if="plan.from === 'zip'" class="flex flex-col gap-1 rounded-sm bg-secondary p-2" data-import-receipt>
          <span>Receipt <b class="font-mono text-sm text-text-hi">{{ plan.receipt }}</b> <button type="button" class="ui-button" @click="copy">Copy</button></span>
          <span class="text-muted-foreground">To empty the browser you exported from, open its Aya: Preferences > Storage > Clear Browser Data, and give it this receipt. It refuses if anything changed there since the export.</span>
        </section>
        <footer class="flex justify-end gap-2">
          <Button size="xs" variant="secondary" @click="reset">Import Another</Button>
          <Button size="xs" @click="reload">Reload Aya</Button>
        </footer>
      </template>

      <p v-if="moving.busy" class="m-0 text-muted-foreground">{{ moving.busy }}...</p>
      <p v-if="moving.error" class="m-0 text-fail" data-import-error>{{ moving.error }}</p>
    </DialogContent>
  </Dialog>
</template>
