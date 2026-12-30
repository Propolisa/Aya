<script setup>
// Whether a face made from a picture may be exported: only if it is no real person's, or the maker's own and they accept the risk.
import { computed, ref } from 'vue';
import { TriangleAlert } from '@lucide/vue';
import { run } from '@/aya.js';
import { DEV_SERVER } from '@/core/dev-server.js';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { vTip } from '@/ui/panels/tooltip.js';
import { heldBack, WHOSE } from '../whose-face.js';

const props = defineProps({ body: { type: String, required: true }, aya: { type: Object, required: true } }), emit = defineEmits(['failed']);
const KEEPS = import.meta.env.DEV && DEV_SERVER, keep = (on) => run('body.keep_skin', { body: props.body, keep: on }).then(() => emit('failed', ''), (e) => emit('failed', e.message));
const open = ref(false), whose = ref(''), held = computed(() => heldBack(props.aya));
const ask = () => { whose.value = ''; open.value = true; }, say = (who) => run('body.whose_face', { body: props.body, whose: who, accept: true }).then(() => { open.value = false; emit('failed', ''); }, (e) => emit('failed', e.message));
</script>

<template>
  <label v-if="KEEPS && aya.gnm?.another" v-tip="{ command: 'body.keep_skin' }" class="flex items-start gap-2 rounded-lg border border-border p-3 text-xs"><input type="checkbox" :checked="!!aya.picture?.skin" class="mt-0.5" data-keep-skin @change="keep($event.target.checked)" /><span class="min-w-0 flex-1">Keep their skin with this project. <span class="text-label">Personal: it is a picture of a face, cropped to it, kept on this computer. Off, it is deleted, and only the skin settings stay.</span></span></label>
  <div class="flex items-center gap-2 rounded-lg border border-border p-3 text-xs" data-whose-face>
    <TriangleAlert class="size-4 shrink-0" :class="held ? 'text-destructive' : 'text-label'" />
    <span class="min-w-0 flex-1">{{ held ? 'Made from a picture. It cannot be exported until you say whose face this is.' : `Can be exported. You said: ${WHOSE[aya.picture.whose]}.` }}</span>
    <button v-if="held" v-tip="{ command: 'body.whose_face' }" type="button" class="rounded-lg bg-widget px-3 py-1.5 hover:bg-widget-hover" data-whose-ask @click="ask">Whose face is this?</button>
    <button v-else v-tip="{ command: 'body.whose_face', label: 'Take Back', description: 'Stop this face from being exported again. Copies already exported stay out there' }" type="button" class="rounded-lg bg-widget px-3 py-1.5 hover:bg-widget-hover" @click="say('unsaid')">Take back</button>
  </div>
  <Dialog v-model:open="open">
    <DialogContent class="bl-ui max-h-[90vh] w-[min(520px,100%)] gap-3 overflow-auto bg-popover p-4 text-xs" data-whose-dialog>
      <DialogTitle class="flex items-center gap-2 text-base text-destructive"><TriangleAlert class="size-5" />Before this face leaves your computer</DialogTitle>
      <DialogDescription class="text-xs">Anyone who gets the exported model gets this face, and you cannot take it back.</DialogDescription>
      <ul class="m-0 flex list-disc flex-col gap-1 pl-5">
        <li>They can make it say and do things that never happened: fake videos, scams, sexual images, impersonation.</li>
        <li>They can copy it, change it, sell it and pass it on.</li>
        <li>Face recognition may match it to the real person.</li>
      </ul>
      <label class="flex items-start gap-2 rounded-lg bg-widget p-3"><input v-model="whose" type="radio" value="nobody" class="mt-0.5" data-whose-nobody /><span><b>This is not a real person.</b> The picture was invented, and it does not look like anyone I know of.</span></label>
      <label class="flex items-start gap-2 rounded-lg bg-widget p-3"><input v-model="whose" type="radio" value="me" class="mt-0.5" data-whose-me /><span><b>This is my own face, and I accept these risks.</b></span></label>
      <p class="m-0 text-label">Anyone else's face cannot be exported, even if they agreed to be made into a character. A false answer can make you liable for what is done with it. This is a warning, not legal advice.</p>
      <DialogFooter class="gap-2"><Button size="xs" variant="outline" @click="open = false">Keep It Here</Button><Button size="xs" variant="destructive" :disabled="!whose" data-whose-allow @click="say(whose)">Allow Export</Button></DialogFooter>
    </DialogContent>
  </Dialog>
</template>
