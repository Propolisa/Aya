// The 3D Viewport rendered frame by frame from the Timeline, as Blender renders an animation: each step of the shown
// history drawn once and read off the canvas right after, whatever the frame rate or a stall, so the same history gives
// the same pictures on every run.
import { scene } from '../viewport/view.js';
import { viewport } from '../viewport/stage.js';
import { step, timeline, showAfresh } from './live.js';
import { switchingStores } from '../geometry/cloth/solver.js';
import { nodeOverlays } from '../viewport/node-overlays.js';

// (ms a frame may take to draw, or what builds to be ready, before the render fails; frames with nothing building
// before a render starts)
const LATE = 120000, QUIET = 30;
// what a render waits for, while it builds: the frame drawn without it would not be the frame asked for
const BUILDING = [['the cloth to reach its device', switchingStores], ["the overlays' shaders to compile", () => nodeOverlays.compiling()]];
const building = () => BUILDING.find(([, now]) => now())?.[0];

// why no frame is drawn: the device lost, or what holds the frame loop
const stalled = (s) => {
  const engine = s.getEngine(), holding = [...viewport.holds].filter((holds) => holds()).length;
  if (engine._contextWasLost) return 'the graphics device was lost';
  return holding ? `${holding} hold${holding > 1 ? 's' : ''} on the frame loop` : 'the frame loop ran no frame';
};
// the next frame drawn, read by `read` right after (nothing by default)
function drawn(read = () => null) {
  const s = scene();
  if (!s) return Promise.reject(new Error('no 3D Viewport'));
  return new Promise((done, fail) => {
    const late = setTimeout(() => fail(new Error(`no frame drawn in ${LATE / 1000} s: ${stalled(s)}`)), LATE);
    s.onAfterRenderObservable.addOnce(() => { clearTimeout(late); done(read(s)); });
  });
}
// the canvas as the next frame draws it, as a data URL of `type`
export const renderedFrame = (type = 'image/jpeg', quality = 0.92) => drawn((s) => s.getEngine().getRenderingCanvas().toDataURL(type, quality));

// once nothing builds (a cloth riding the skin meanwhile, an overlay not drawn), `quiet` frames running
async function settled(quiet) {
  let since = null;
  for (let calm = 0; calm < quiet || building(); calm = building() ? 0 : calm + 1) {
    const waiting = building();
    since = waiting ? since ?? performance.now() : null;
    if (since !== null && performance.now() - since > LATE) throw new Error(`waited ${LATE / 1000} s for ${waiting}`);
    await drawn();
  }
}

// the Timeline stepped `frames` on (none, the frame shown) and the frame rendered: { time, image }, or { time, end } at
// its last frame; a frame shown (none stepped) first waits for the cloth to settle on its device, then is drawn afresh
// from it, so a render starts the same however the page came to that frame
export async function renderStep(frames, type, quality) {
  await settled(frames ? 0 : QUIET);
  if (!frames) showAfresh();
  const was = timeline.time;
  if (frames) step(frames, false);
  if (frames && timeline.time <= was) return { time: was, end: true };
  return { time: timeline.time, image: await renderedFrame(type, quality) };
}
