// The Clip editor's playhead is the Clip viewports' clock (clip-view.js): play, pause and a seek are its, the play scene left
// as it is. With On Character, it is the stage's clock instead: the Clip it shows plays on the Character as a layer with its own
// time (motion/layers/clip.js, follow), kept with the runtime's state, so the Timeline keeps each frame's time in the
// Clip (its readout) and a replay plays it again. So:
//   the playhead shows the time in the Clip of the frame shown, live or scrubbed
//   Play and Pause are the stage's: play goes on live from the frame shown, pause holds it, as the Timeline's do
//   moving the playhead scrubs to the frame that played that time on the branch shown, the nearest to the frame shown;
//   a time no frame played yet is a seek: asked of the next frame's input, the stage stepped to it when paused
// The Onion Skins and Motion Curves, drawn from the frames the Timeline keeps, then show the Clip about its playhead.
// The playhead is in the Clip's content time; what plays is in played time, through its Time Warp.
import { watch } from 'vue';
import { state } from '@/aya.js';
import { versionOf } from '@/timeline/versions.js';
import { shownFrame, shownHistory, timeline, scrubTo, resume, playOrPause } from '@/timeline/live.js';
import { stageState } from '@/viewport/view.js';
import { playing } from '@/playground/character.js';
import { clipEditor, shownClip } from './editor.js';
import { contentTime, playedTime } from './time-warp.js';
import { PREVIEW } from './preview.js';
import { playedAt } from './played.js';
import { clipPlayer, setClipPlaying, seekClipPlayer } from './clip-view.js';

// (a frame played a time when it is within this much of it, or half its step, in s)
const NEAR = 0.5 / 30;
const atOf = (readout) => readout?.clips?.find((c) => c.clip === PREVIEW)?.at;
const live = () => stageState.playing && !timeline.scrubbing;

// (the frame shown: live, the newest, as the frame shown's readout comes only a few times a second)
watch(() => [timeline.time, shownFrame.value], () => {
  if (!clipEditor.character) return;
  const h = shownHistory(); if (!h?.count) return;
  const at = atOf({ clips: playedAt(h, live() ? h.end - 1 : h.frameAt(timeline.time)) });
  if (at != null) clipEditor.time = contentTime(shownClip.value, at);
}, { flush: 'sync' });
watch(() => (clipEditor.character ? live() || timeline.replaying : clipPlayer.playing), (on) => { clipEditor.playing = on; }, { immediate: true, flush: 'sync' });

// (a pause scrubs to the newest frame, which settles its own readout: a live one is kept only every so often)
export function playClip(on) {
  if (on === clipEditor.playing) return;
  if (!clipEditor.character) return setClipPlaying(on);
  if (on) resume(); else if (live()) scrubTo(timeline.time); else playOrPause();
}

// the frame of the branch shown that played time t of the Clip under the settings now, the nearest to the frame shown
// (none: -1); a frame played before the Clip changed shows what it was
function frameThatPlayed(t, nearest = false) {
  const h = shownHistory(); if (!h?.count) return -1;
  t = playedTime(shownClip.value, t);
  const s = h.frameAt(timeline.time), now = versionOf(state.value);
  let best = -1, bestOff = Infinity;
  for (let k = h.first; k < h.end; k++) {
    const at = atOf({ clips: playedAt(h, k) });
    if (at == null || (h.settingsAt(k) ?? now) !== now) continue;
    const off = Math.abs(at - t);
    if (nearest) { if (best < 0 || off < bestOff) [best, bestOff] = [k, off]; continue; }
    if (off <= Math.max(NEAR, (h.time(Math.min(k + 1, h.end - 1)) - h.time(k)) / 2) && (best < 0 || Math.abs(k - s) < Math.abs(best - s))) best = k;
  }
  return best;
}
export function seekClip(t, { played = false } = {}) {
  clipEditor.time = t;
  const at = playedTime(shownClip.value, t);
  if (!clipEditor.character) return seekClipPlayer(at);
  if (live()) { playing.seek = { at }; return; }
  const k = frameThatPlayed(t, played);
  if (k >= 0) return scrubTo(shownHistory().time(k));
  // (paused on no frame that played it: play goes on with the seek, and pauses once a frame has taken it)
  playing.seek = { at };
  const stop = watch(() => playing.seek, (asked) => { if (!asked) { stop(); requestAnimationFrame(() => playClip(false)); } });
  resume();
}
