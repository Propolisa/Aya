// The model the 3D Viewport draws Characters as is a view choice: the Scene panel gallery's pick, kept in this browser
// for the project, else the project's saved default (settings["project"].model), else each Character's own model.
import { ref } from 'vue';
import { state } from '@/aya.js';
import { PROJECT } from '@/store/storage.js';
import { pref, setPref } from '../store/device.js';

const KEY = `aya:view-model:${PROJECT ?? ''}`;
export const picked = ref(pref(KEY, ''));
export const pickModel = (key) => { picked.value = key; setPref(KEY, key); };
export const savedModel = () => state.value.settings?.project?.model ?? '';

export const drawnModel = (block) => picked.value || savedModel() || block.model;
// a Skeleton for the model: the Character's own when it was read from that model, else the one detected from it
const skeletonFor = (block, model) => {
  const own = state.value.skeletons?.[block.skeleton];
  return own && (!own.model || own.model === model) ? block.skeleton : state.value.skeletons?.[model] ? model : '';
};
// the Character as the view draws it
// (as `model` when given: a player drawn apart from the others)
export const asViewed = (block, model = drawnModel(block)) => ({ ...block, model, skeleton: skeletonFor(block, model) });
