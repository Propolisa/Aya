// Play's 3D Viewport instance (viewport/instances.js): the stage's scene and canvas, the Character followed, and the
// Timeline's history and clock.
import { defineView } from '../viewport/instances.js';
import { scene, sceneWorld, stageState } from '../viewport/view.js';
import { ownerOf } from '@/ui/screen/screen.js';
import { shownHistory, shownLayout, shownTreeNow, liveSource, shownFrame, timeline, scrubTo, retrace } from '@/timeline/live.js';
import { followed } from './character.js';
import { setPlaying } from './clock.js';

const $ = (id) => document.getElementById(id);
// the frame shown on the shown branch's chain: the one scrubbed to, else its newest
// (the frame shown, not the newest: a fork replaying in the background grows its branch without moving the ghosts)
// (live, the newest frame: the frame shown lags it, its readout kept only every so often, and frames past it would ghost the present)
const shownAt = (h) => (stageState.playing && !timeline.scrubbing ? h.end - 1 : shownFrame.value?.branch === timeline.branch ? Math.min(shownFrame.value.frame, h.end - 1) : h.end - 1);

export const startPlayView = () => defineView({
  play: true, area: () => ownerOf('view3d'), scene: scene(), canvas: $('view'), host: $('play'),
  world: sceneWorld, followed, history: shownHistory, tree: shownTreeNow, layout: shownLayout, source: liveSource,
  playing: () => stageState.playing, scrubbing: () => timeline.scrubbing, time: () => shownFrame.value?.time ?? timeline.time, shownAt,
  pause: () => setPlaying(false), scrubTo: (t) => scrubTo(t), retrace,
});
