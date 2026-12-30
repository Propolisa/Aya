<script setup>
// The way to a character from a photo or a video: chosen or dropped on the Body pane, and the same warning first each time.
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { ImageUp, TriangleAlert } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { vTip } from '@/ui/panels/tooltip.js';

const props = defineProps({ body: { type: String, default: null }, disabled: Boolean, attempt: { type: Function, required: true } });
const WHO = { me: 'It is me.', agreed: 'It is someone who has clearly agreed to be made into a 3D character.', nobody: 'It is not a real person.' };
const open = ref(false), who = ref(''), file = ref(null), button = useTemplateRef('button'), picker = useTemplateRef('picker');
const warn = (dropped = null) => { if (props.disabled) return; who.value = ''; file.value = dropped; open.value = true; };
const made = (f) => { open.value = false; if (!f) return; const url = URL.createObjectURL(f); props.attempt('body.from_photo', { body: props.body, url, agreed: true }).finally(() => URL.revokeObjectURL(url)); };
const go = () => (file.value ? made(file.value) : picker.value.click());
const pictureIn = (e) => [...(e.dataTransfer?.items ?? [])].some((i) => i.kind === 'file' && /^(image|video)\//.test(i.type)), over = (e) => { if (pictureIn(e)) e.preventDefault(); }, drop = (e) => { const f = [...(e.dataTransfer?.files ?? [])].find((q) => /^(image|video)\//.test(q.type)); if (!f) return; e.preventDefault(); e.stopPropagation(); warn(f); };
let pane = null; onMounted(() => { pane = button.value.closest('[data-body-creator]'); pane?.addEventListener('dragover', over); pane?.addEventListener('drop', drop); }); onBeforeUnmount(() => { pane?.removeEventListener('dragover', over); pane?.removeEventListener('drop', drop); });
</script>

<template>
  <button ref="button" v-tip="{ command: 'body.from_photo' }" type="button" :disabled="disabled" class="flex flex-col items-center gap-1 rounded-lg bg-widget p-2 hover:bg-widget-hover disabled:opacity-50" data-creator-from-photo @click="warn()">
    <span class="grid h-[84px] w-full place-items-center rounded-md bg-field"><ImageUp class="size-8 text-label" /></span><span class="text-xs">From a Photo</span></button>
  <Dialog v-model:open="open">
    <DialogContent class="bl-ui max-h-[90vh] w-[min(560px,100%)] gap-3 overflow-auto bg-popover p-4 text-xs" data-photo-warning>
      <DialogTitle class="flex items-center gap-2 text-base text-destructive"><TriangleAlert class="size-5" />Stop. Whose face is this?</DialogTitle>
      <DialogDescription class="text-xs">This copies the face in {{ file ? file.name : 'a picture or video' }} into a 3D character that can be made to say and do anything.</DialogDescription>
      <div class="flex flex-col gap-2 rounded-lg border border-destructive p-3">
        <b>Using someone else's picture without their clear permission can be against the law.</b>
        <ul class="m-0 flex list-disc flex-col gap-1 pl-5">
          <li>It can break laws on privacy, biometric data, the right to one's own likeness, copyright, impersonation, harassment and deepfakes.</li>
          <li><b>You could be sued, fined or prosecuted.</b> In some places a sexual or deceptive fake of a real person is a crime, even if you never share it.</li>
          <li>Finding a picture online is not permission. Neither is knowing the person, or their being famous.</li>
          <li>The photographer or film owner has rights too.</li>
        </ul>
        <b>Never use a picture of a child, and never use this to deceive, harass, shame or sexualise anyone.</b>
      </div>
      <label v-for="(says, key) in WHO" :key="key" class="flex items-start gap-2 rounded-lg bg-widget p-3"><input v-model="who" type="radio" :value="key" class="mt-0.5" :data-photo-who="key" /><span>{{ says }}</span></label>
      <p class="m-0 text-label">You alone are responsible for what you make with it. Laws differ by country, and this is a warning, not legal advice. The character cannot be exported until you answer a second question about whose face it is.</p>
      <DialogFooter class="gap-2"><Button size="xs" variant="outline" @click="open = false">Cancel</Button><Button size="xs" variant="destructive" :disabled="!who" data-photo-go @click="go">{{ file ? 'Use This Picture' : 'Choose a Picture or Video' }}</Button></DialogFooter>
      <input ref="picker" type="file" accept="image/*,video/*" class="hidden" data-photo-picker @change="made($event.target.files[0])" />
    </DialogContent>
  </Dialog>
</template>
