<script setup>
// A Body's Collider: fit it to the followed model, then its shapes as a list, the picked one's values and its bone.
// Every change is one data.set of its scene, so Aya's undo covers it; the SDF package edits the scene and names its fields.
import { computed, reactive, ref } from 'vue';
import { z } from 'zod';
import { edit, fieldOf, CATALOGUE } from '@propolisa/sdf';
import { run, state } from '@/aya.js';
import ObjectField from '@/ui/props/ObjectField.vue';
import EnumField from '@/ui/props/EnumField.vue';
import Split from '@/ui/props/Split.vue';
import { AyaControls, FitInput, SHAPE_KINDS, modelOf } from './colliders.commands.js';
import { viewHere } from '@/viewport/instances.js';
import { colliderPick, colliderView } from './colliders.js';
import CheckField from '@/ui/props/CheckField.vue';

const Rest = z.boolean().meta({ title: 'Rest Position', description: 'Show the model in its bind pose, where the shapes are kept, as Blender\'s Rest Position' });

const props = defineProps({ body: { type: String, required: true } });
const Fit = FitInput.omit({ body: true });
const fit = reactive(Fit.parse({}));
const failed = ref('');

const edits = computed(() => state.value.bodies?.[props.body]?.geometry ?? []);
const at = computed(() => edits.value.findIndex((e) => e.kind === 'collider'));
const entry = computed(() => edits.value[at.value] ?? null);
const path = computed(() => `bodies["${props.body}"].geometry[${at.value}].settings`);

// the scene as rows: each node indented under its parent
const rows = computed(() => {
  const out = [];
  const visit = (n, depth) => { out.push({ id: n.id, depth, title: n.name ?? CATALOGUE[n.op]?.title ?? n.op, op: n.op }); (n.children ?? []).forEach((c) => visit(c, depth + 1)); };
  if (entry.value) visit(entry.value.settings.scene, 0);
  return out;
});
const picked = computed(() => (entry.value && colliderPick.id != null ? edit.find(entry.value.settings.scene, colliderPick.id) : null));

// the picked node's arguments as a schema, each shown as the SDF package's fields say
const fields = computed(() => {
  const n = picked.value; if (!n) return null;
  const args = CATALOGUE[n.op]?.args ?? [];
  const shape = Object.fromEntries(args.map(([name, type]) => {
    const f = fieldOf(n.op, name, type), meta = { title: f.label, ...(f.kind === 'angle' ? { unit: '°' } : { unit: 'm', step: 0.001 }) };
    const lanes = { vec2: 2, vec3: 3 }[type];
    return [name, lanes ? z.tuple(Array.from({ length: lanes }, () => z.number())).meta(meta) : z.number().meta(meta)];
  }).filter(([name]) => !['transform'].includes(name)));
  const shown = Object.fromEntries(args.map(([name, type]) => [name, fieldOf(n.op, name, type).show(n.args[name])]));
  return { schema: z.object(shape), shown, args };
});
const write = (scene) => run('data.set', { path: `${path.value}.scene`, value: scene }).catch(() => {});
function setArg(value, [name]) {
  const n = picked.value, type = fields.value.args.find(([a]) => a === name)[1];
  write(edit.setArg(entry.value.settings.scene, n.id, name, fieldOf(n.op, name, type).store(value)));
}

// (the followed model's bones, read as the panel draws)
const bones = computed(() => entry.value && (modelOf(viewHere()?.followed())?.skeleton.names ?? Object.values(entry.value.settings.bones)));
const Bone = computed(() => z.enum(bones.value?.length ? bones.value : ['']).meta({ title: 'Bone' }));
const setBone = (bone) => run('data.set', { path: `${path.value}.bones["${colliderPick.id}"]`, value: bone }).catch(() => {});

// Aya's controls, as turned
const turned = computed(() => entry.value?.settings.aya?.controls ?? null);
const tune = (value, [key]) => run('collider.tune', { body: props.body, controls: { [key]: value } }).then(() => (failed.value = '')).catch((e) => (failed.value = e.message));
const fitNow = () => run('collider.fit', { body: props.body, ...fit }).then(() => (failed.value = '')).catch((e) => (failed.value = e.message));

// a shape added on a bone, snapped to its skin; the picked one snapped again or removed
const Kind = z.enum(Object.keys(SHAPE_KINDS)).meta({ title: 'Shape', names: SHAPE_KINDS });
const adding = reactive({ op: 'sdTaperedBox', bone: '' });
const shapeRun = (name, input) => run(name, { body: props.body, ...input }).then(() => (failed.value = '')).catch((e) => (failed.value = e.message));
</script>

<template>
  <div class="flex flex-col gap-1 text-xs" data-collider-panel>
    <ObjectField :schema="Fit" :model-value="fit" @commit="(v, [k]) => (fit[k] = v)" />
    <button type="button" class="flex h-row items-center justify-center rounded-widget bg-widget px-2 hover:bg-widget-hover" data-collider-fit @click="fitNow">
      {{ entry ? 'Fit Again' : 'Fit Collider' }}
    </button>
    <button v-if="turned" type="button" class="flex h-row items-center justify-center rounded-widget bg-widget px-2 hover:bg-widget-hover" title="Its trunk on the line people have, at its own size" data-people-trunk @click="shapeRun('collider.people_trunk')">People's Trunk</button>
    <p v-if="failed" class="m-0 text-xs text-destructive">{{ failed }}</p>
    <template v-if="turned">
      <template v-for="(schema, group) in AyaControls" :key="group">
        <span class="mt-1 text-muted-foreground">{{ group }}</span>
        <ObjectField :schema="schema" :model-value="turned" :data-aya-controls="group" @commit="tune" />
      </template>
    </template>
    <template v-if="entry">
      <CheckField :schema="Rest" label="Rest Position" :model-value="colliderView.rest" data-collider-rest @commit="(show) => run('collider.rest_toggle', { show })" />
      <div class="mt-1 flex max-h-64 flex-col overflow-y-auto rounded-widget bg-field" data-collider-shapes>
        <button v-for="r in rows" :key="r.id" type="button" class="flex h-row shrink-0 items-center truncate px-1.5 text-left hover:bg-field-hover"
          :class="r.id === colliderPick.id && 'bg-selected text-selected-foreground'" :style="{ paddingLeft: `${6 + 12 * r.depth}px` }"
          :data-shape="r.id" @click="colliderPick.id = colliderPick.id === r.id ? null : r.id">{{ r.title }}</button>
      </div>
      <Split label="Add">
        <EnumField :schema="Kind" label="Shape" :model-value="adding.op" @commit="(v) => (adding.op = v)" />
      </Split>
      <Split label="On">
        <EnumField :schema="Bone" label="Bone" :model-value="adding.bone" @commit="(v) => (adding.bone = v)" />
      </Split>
      <button type="button" class="flex h-row items-center justify-center rounded-widget bg-widget px-2 hover:bg-widget-hover disabled:opacity-50" :disabled="!adding.bone" data-collider-add
        @click="shapeRun('collider.shape_add', { ...adding })">Add Shape</button>
      <template v-if="picked">
        <div v-if="SHAPE_KINDS[picked.op]" class="flex gap-1">
          <button type="button" class="flex h-row flex-1 items-center justify-center rounded-widget bg-widget px-2 hover:bg-widget-hover" data-collider-snap @click="shapeRun('collider.shape_snap', { id: picked.id })">Snap to Skin</button>
          <button type="button" class="flex h-row flex-1 items-center justify-center rounded-widget bg-widget px-2 hover:bg-widget-hover" data-collider-remove @click="shapeRun('collider.shape_remove', { id: picked.id })">Remove</button>
        </div>
        <ObjectField v-if="fields" :key="picked.id" :schema="fields.schema" :model-value="fields.shown" @commit="setArg" />
        <Split v-if="picked.op?.startsWith('sd')" label="Bone">
          <EnumField :schema="Bone" label="Bone" :model-value="entry.settings.bones[picked.id] ?? ''" @commit="setBone" />
        </Split>
      </template>
    </template>
  </div>
</template>
