// A 3D Viewport showing Mocap (playground/shows.js): only what the capture streams, on a copy of the Character in a Clip
// viewport's stage (clips/clip-view.js), its Mocap layer as the playing Character's (the Body Match and Paint Capture):
// standing, or over the Clip at the playhead; Over Play shows it on the playing Character in Play instead.
import { computed } from 'vue';
import { state } from '@/aya.js';
import { characterSetup } from '@/motion/characters.js';
import { withLayer } from '@/motion/stack.js';
import { areaSetting } from '@/ui/screen/screen.js';
import { capture } from './capture.js';
import { mocapLayer, match } from './session.js';

export const LIVE = { standing: { label: 'Standing', tip: 'The capture on the Character standing, nothing else playing' }, clip: { label: 'On Clip', tip: 'The capture over the Clip at the playhead' },
  play: { label: 'Over Play', tip: 'The capture over the playing Character in Play, as the game has it' } };
export const liveIn = (area) => areaSetting(area, 'live', 'standing');

const settingsNow = () => mocapLayer.value?.settings ?? { match: match.value };
// a Character's setup with the capture laid over it as the playing Character's Mocap layer has it
export function liveSetup(block, model, live) {
  const layers = withLayer((block.layers ?? []).filter((l) => l.kind !== 'mocap'), 'mocap', settingsNow());
  return characterSetup({ ...block, layers }, state.value, model, { preview: live === 'clip' });
}
// what changing sets the copy up again
export const liveNow = (live) => (live ? [live, settingsNow()] : []);

// what streams now for the view's badge: { label, dot (its colour class), detail, on }
export const stream = computed(() => {
  if (capture.source === 'camera') return { label: capture.paused ? 'Paused' : 'Live', dot: capture.paused ? 'bg-weak' : 'bg-fail animate-pulse', detail: '', on: true };
  if (capture.source === 'clip') return { label: 'Reading', dot: 'bg-select', detail: `${Math.round((capture.progress ?? 0) * 100)}%`, on: true };
  return { label: 'No stream', dot: 'bg-widget-hover', detail: 'Start the camera in the Mocap editor', on: false };
});
