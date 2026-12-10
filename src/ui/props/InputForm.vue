<script setup>
// A command's input as a form, from its Zod schema, as Blender's operator properties: each field's widget by its kind (a
// picker for a reference, a checked id for a new datablock, the chosen entry's settings as fields of their own), its
// description (or the chosen entry's) as help, required ones marked and what is wrong said under the field.
import { computed } from 'vue';
import { ChevronRight } from '@lucide/vue';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { state } from '@/aya.js';
import { metaOf, unwrap } from '@/core/doc.js';
import { setAt } from '@/core/paths.js';
import { choose, entryOf, inputIssues, refOf, settingsSchema } from '@/core/refs.js';
import Field from './Field.vue';
import ObjectField from './ObjectField.vue';
import TextInput from './TextInput.vue';
import { describe, kindOf, labelOf, shapeOf, widgetOf } from './schema.js';

const props = defineProps({ schema: { type: Object, required: true } });
const model = defineModel({ type: Object, default: () => ({}) });
const issues = computed(() => inputIssues(props.schema, model.value, state.value));
const fields = computed(() => Object.entries(unwrap(props.schema).shape).filter(([, s]) => !metaOf(s).hidden).map(([key, s]) => ({
  key, s, kind: kindOf(s), label: labelOf(key, s), help: chosenDescribe(s, model.value[key]) || describe(s), required: !s.safeParse(undefined).success,
  settings: settingsSchema(props.schema, key, model.value, state.value) })));
// a reference's help is what the entry chosen is, when it says
const chosenDescribe = (s, value) => refOf(s) && value && entryOf(refOf(s), value, state.value)?.describe;
const set = (key, value, keys = []) => { model.value = keys.length ? setAt(model.value, [key, ...keys], value) : choose(props.schema, model.value, key, value, state.value); };
const issueOf = (f) => (model.value[f.key] === undefined && f.required ? '' : issues.value[f.key]);
const json = (v) => JSON.stringify(v ?? {}, null, 1);
const setJson = (key, text) => { try { set(key, JSON.parse(text)); } catch { /* kept until it parses */ } };
</script>

<template>
  <div class="bl-ui flex flex-col gap-2 text-xs">
    <div v-for="f in fields" :key="f.key" class="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-x-2 gap-y-0.5">
      <span class="truncate text-right leading-(--row) text-label">{{ f.kind === 'boolean' ? '' : f.label }}<span v-if="f.required" class="text-fail" title="Required">*</span></span>
      <div v-if="f.kind === 'settings'" class="flex min-w-0 flex-col gap-1">
        <ObjectField v-if="f.settings && shapeOf(f.settings).length" :schema="f.settings" :model-value="model[f.key]" :skip="[]" @commit="(v, keys) => set(f.key, v, keys)" />
        <span v-else class="leading-(--row) text-label">{{ f.settings ? 'Nothing to set' : 'Choose one first' }}</span>
        <Collapsible>
          <CollapsibleTrigger class="group flex items-center gap-0.5 text-label hover:text-foreground">
            <ChevronRight class="size-3 transition-transform group-data-[state=open]:rotate-90" />Advanced
          </CollapsibleTrigger>
          <CollapsibleContent>
            <textarea :aria-label="`${f.label} as JSON`" :value="json(model[f.key])" rows="4" spellcheck="false"
              class="mt-1 w-full resize-y rounded-field bg-field-inset p-1.5 font-mono text-ui-sm text-field-foreground outline-none" @change="setJson(f.key, $event.target.value)" />
          </CollapsibleContent>
        </Collapsible>
      </div>
      <TextInput v-else-if="f.kind === 'text' && !widgetOf(f.s)" :schema="f.s" :model-value="model[f.key]" :label="f.label" @commit="(v) => set(f.key, v || undefined)" />
      <Field v-else :schema="f.s" :model-value="model[f.key]" :label="f.label" @commit="(v, keys) => set(f.key, v, keys)" />
      <p v-if="issueOf(f)" class="col-start-2 m-0 text-fail" role="alert">{{ issueOf(f) }}</p>
      <p v-else-if="f.help" class="col-start-2 m-0 text-ui-sm text-label">{{ f.help }}</p>
    </div>
  </div>
</template>
