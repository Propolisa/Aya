// The Mocap editor's actions: the camera on and off, and the Body Match the playing Character's Mocap layer works to. Recording is the
// Clip editor's (clips/record.js).
import { computed, reactive, watch } from 'vue';
import { run, state } from '@/aya.js';
import { playing } from '@/playground/character.js';
import { capture, startCamera, stopCapture, listCameras } from './capture.js';
import { NeedsLocalCopy } from '@/core/library.js';
import { PRESETS } from './match.js';

export const session = reactive({ video: null, busy: false, status: '', character: computed(() => playing.character) });
// the playing Character's Mocap layer: its data path and settings, null without one
export const mocapLayer = computed(() => {
  const id = playing.character, at = state.value.characters?.[id]?.layers?.findIndex((l) => l.kind === 'mocap') ?? -1;
  return at < 0 ? null : { path: `characters["${id}"].layers[${at}].settings`, settings: state.value.characters[id].layers[at].settings };
});
// the Match the camera works to: the Mocap layer's, else the preset a new layer starts from
export const match = computed(() => mocapLayer.value?.settings.match ?? PRESETS.wave.match);
// The capture fitted to the Match: the Hand and Face Landmarkers run when it takes in a hand or the face, the live face
// as much as it follows (asked as the camera starts and as the Match changes)
export function fitCapture(m = match.value) { Object.assign(capture, { fingers: m.right_hand !== 'off' || m.left_hand !== 'off', face: m.face !== 'off', faceWeight: m.follow?.face ?? 1 }); }
// a Match set on the Mocap layer, added first when the Character has none; with no Character playing, the capture
// fitted to it alone
export const setMatch = async (value) => {
  if (!playing.character) return fitCapture(value);
  try { if (!mocapLayer.value) await run('mocap.layer', { character: playing.character }); await run('data.set', { path: `${mocapLayer.value.path}.match`, value }); fitCapture(); } catch (e) { said(e); }
};
// (a linked Character asks for a local copy in a dialog of its own)
function said(e) { if (!(e instanceof NeedsLocalCopy)) session.status = e.message; session.busy = false; }

export const toggleCamera = () => { if (capture.source === 'camera') return stopCapture(); fitCapture(); return startCamera(session.video).catch(said); };
// (the camera on drives the playing Character at once, its Mocap layer added if it has none at the preset the Match
// shows, as the camera starts or a Character comes to play)
watch(() => capture.source === 'camera' && playing.character, (id) => { if (id && !mocapLayer.value) setMatch(match.value); });
export { listCameras };
