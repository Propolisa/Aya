// What a Clip viewport keeps for each Clip it shows, by the Clip's key: where its camera looks (about the body) and its
// Background Images. View state on this device, per project (aya:clip-view:<project>), never in the project, so a change
// recomputes nothing. A Clip that stops existing takes its record with it; Reset to Factory Defaults clears them all.
import { reactive, watch } from 'vue';
import { PROJECT, projectLoaded, state } from '@/aya.js';
import { prefJson, setPref } from '@/store/device.js';
import { clipKeys } from './library.js';

const KEY = `aya:clip-view:${PROJECT ?? ''}`;
const views = reactive(prefJson(KEY));
const save = () => setPref(KEY, views);

export const clipViewOf = (key) => views[key] ?? {};
// one part of a Clip's record set, written only when it changed, and only for a Clip that is there (one deleted while
// shown keeps no record)
export function setClipView(key, part, value) {
  if (!key || JSON.stringify(views[key]?.[part]) === JSON.stringify(value) || !clipKeys(state.value).includes(key)) return;
  views[key] = { ...views[key], [part]: value };
  save();
}

// (once the project has loaded, Clips of neither it nor Global are gone; never after a failed load. Started after every module has loaded: this one
// loads inside aya.js's commands, before its document exists)
queueMicrotask(() => projectLoaded.then((ok) => ok && watch(() => clipKeys(state.value), (keys) => {
  const live = new Set(keys), gone = Object.keys(views).filter((k) => !live.has(k));
  if (!gone.length) return;
  for (const k of gone) delete views[k];
  save();
}, { immediate: true })));
