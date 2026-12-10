// What Aya asks of the person now: a camera that moved and its placing again, else a calibration's steps. Shown over the
// Mocap view and, unless turned off, as large as it fits on every device sending a camera, so whoever is in the room
// reads it on the one nearest them; each device is told when it is the camera concerned, or does not see them.
import { computed, reactive, watch } from 'vue';
import { pref, setPref } from '@/store/device.js';
import { several, SECONDS } from './views.js';
import { moveGuide } from './moved.js';
import { phones, tell } from './phones.js';

const KEY = 'aya:mocap-room-guide';
export const roomGuide = reactive({ on: pref(KEY, '1') === '1' });
export const setRoomGuide = (on) => { roomGuide.on = on; setPref(KEY, on ? 1 : 0); };

const STAGE = { reading: 'Reading the frames again', solving: 'Solving the cameras' };
function calibrating() {
  if (!several.stage) return null;
  const capturing = several.stage === 'capturing';
  return { title: (capturing && several.prompt) || 'Done. You can relax.', detail: capturing ? `${Math.ceil(SECONDS * (1 - several.progress))} s left` : STAGE[several.stage], progress: several.progress, tone: 'busy' };
}
// { title, detail, tone (busy, warn, good), progress (0 to 1, or none), camera (the id it concerns, or none) and its own
// device's title, `yours` }; null for nothing
export const guide = computed(() => moveGuide(1 + several.views.length) ?? calibrating());

// (on the moved camera's own device: its picture from where it was, faint over what it sees now)
const LINE_UP = 'Line it up with the faint picture of where it was, then hold it still. Or leave it where it is and walk where it sees you.';
// the guide as a camera's device shows it
export function guideFor(id) {
  const g = guide.value; if (!g) return null;
  const unseen = several.stage === 'capturing' && several.seen[id] && !several.seen[id].sees;
  const yours = g.camera === id, picture = yours && g.tone !== 'good' && several.rig?.cameras.find((c) => c.id === id)?.picture;
  return { ...g, ...(yours && { title: g.yours, you: true }), ...(picture && { picture, detail: LINE_UP }), ...(unseen && { note: "This camera doesn't see you yet" }) };
}
// (every device sending a camera told as the guide changes)
watch(() => [roomGuide.on, ...phones.list.map((p) => JSON.stringify(roomGuide.on && p.state === 'connected' ? guideFor(p.id) : null))], () => {
  for (const p of phones.list) tell(p.id, roomGuide.on ? guideFor(p.id) : null);
});
