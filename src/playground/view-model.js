// The Body the 3D Viewport draws Characters as is a view choice: the Scene panel gallery's pick, kept in this browser
// for the project, else the project's saved default (settings["project"].body), else each Character's own Body.
import { ref } from 'vue';
import { state } from '@/aya.js';
import { PROJECT } from '@/store/storage.js';
import { pref, setPref } from '../store/device.js';
import { drawnBody, ownBody, skeletonOf } from '@/models/body.js';

const KEY = `aya:view-model:${PROJECT ?? ''}`;
export const picked = ref(pref(KEY, ''));
export const pickBody = (id) => { picked.value = id; setPref(KEY, id); };
export const savedBody = () => state.value.settings?.project?.body ?? '';

// a Body with the id of the Skeleton its model is bound by (empty before one is detected)
const bound = (body) => body && { ...body, skeleton: skeletonOf(body, state.value) };
// the Body a Character is drawn as (as `pick` when given: a player drawn apart from the others)
export const viewedBody = (block, pick = picked.value) => bound(drawnBody(block, state.value, pick));
// the Character as the view draws it, its drawn Body as `drawn`
export const asViewed = (block, pick) => ({ ...block, drawn: viewedBody(block, pick) });
// the Character as its own Body draws it, whatever the view draws: the Skeleton its own motion is on
export const asOwn = (block) => ({ ...block, drawn: bound(ownBody(block, state.value)) });
