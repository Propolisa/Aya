// Play and pause: paused, the stage's frame loop is set aside and the scene only redraws, so the view can still be
// orbited around the pose it stopped on. Play time stands still while paused.
import { stageState, scene } from '../viewport/view.js';

let held = null, pausedAt = null, pausedFor = 0;
const redraw = () => scene().render();

export function setPlaying(on) {
  const engine = scene().getEngine();
  if (on === !held) return;
  if (on) {
    engine.stopRenderLoop(redraw); held.forEach((loop) => engine.runRenderLoop(loop)); held = null;
    pausedFor += performance.now() - pausedAt; pausedAt = null;
  } else {
    held = [...engine.activeRenderLoops]; engine.stopRenderLoop(); engine.runRenderLoop(redraw);
    pausedAt = performance.now();
  }
  stageState.playing = on;
}

// Seconds played since the page loaded, pauses left out.
export const playTime = () => ((pausedAt ?? performance.now()) - pausedFor) / 1000;

// While paused, the frame loops set aside run now, one frame each a time, until done() or `most` frames: the Timeline
// simulating its inputs to a frame it restores.
export function runHeld(done, most) {
  for (let i = 0; held && i < most && !done(); i++) held.forEach((loop) => loop());
}
