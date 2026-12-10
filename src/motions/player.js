// One animation loop for every canvas on screen. Babylon loads on first use of character mode. A clip plays as the
// corpus keeps it (its repairs made, its trimmed frames skipped), or as recorded (view.recorded).
import { reactive, watch } from 'vue';
import { load } from './clips.js';
import { draw, YAW } from './stick.js';
import { pref, setPref } from '../store/device.js';

export const view = reactive({ mode: pref('aya:motions.view') || 'stick', character: pref('aya:motions.character') || 'xbot', recorded: pref('aya:motions.recorded') === 'true' });
watch(() => [view.mode, view.character, view.recorded], () => { setPref('aya:motions.view', view.mode); setPref('aya:motions.character', view.character); setPref('aya:motions.recorded', view.recorded); for (const s of shown) attach(s); });

// what of a motion plays: its frames as shown, and the frames played
export const shownOf = (m) => (view.recorded || !m.mended ? m : m.mended);
export const rangeOf = (m) => { const [a, b] = m.quality?.decision.keep ?? [0, m.n]; return view.recorded || b - a < 2 ? [0, m.n] : [a, b]; };

let lib = null;
const characters = async () => {
  if (lib) return lib;
  const B = await import('babylonjs'); window.BABYLON = B.default ?? B; await import('babylonjs-loaders');
  return (lib = await import('@/motions/model-view.js'));
};
export const models = () => import('@/models/index.js');

const shown = new Set();
async function attach(s) {
  if (view.mode !== 'character' || s.stick) { s.canvas.view?.dispose(); s.canvas.view = null; return; }
  const { characterView } = await characters(); if (!shown.has(s)) return;
  if (!s.canvas.view) { s.canvas.width = s.canvas.clientWidth * devicePixelRatio; s.canvas.height = s.canvas.clientHeight * devicePixelRatio; s.canvas.view = characterView(s.canvas); }
  s.canvas.view.show(shownOf(await s.loading).poses, view.character);
}
// `own` is the enlarged view, which keeps its own time. `motion`: what to play in place of the clip as training reads
// it (a window of it, or the file as it is); `stick`: drawn as a skeleton only, never on a character. A player's
// `tint(frame, joint)` gives a bone's colour in place of its side's (or null), its `range` ([from, to) frames) the frames played
export function play(canvas, item, own = false, { motion = load(item), stick = false } = {}) {
  const s = { canvas, item, own, motion: null, loading: motion, stick, tint: null, range: null, t: 0, playing: true, yaw: YAW };
  shown.add(s); motion.then((m) => { s.motion = m; }, () => {}); attach(s); turnable(s);
  if (shown.size === 1) requestAnimationFrame(tick);
  return Object.assign(s, { stop: () => { shown.delete(s); canvas.view?.dispose(); canvas.view = null; } });
}
// Dragging a small preview turns it (the enlarged view, BigView, turns itself); a drag is no click
const TURN = 0.01, DRAGGED = 4;
function turnable(s) {
  if (s.own) return;
  const { canvas } = s; let from = null, moved = 0;
  canvas.addEventListener('pointerdown', (e) => { from = e.clientX; moved = 0; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (from === null) return;
    const by = (e.clientX - from) * TURN; moved += Math.abs(e.clientX - from); from = e.clientX;
    if (canvas.view) canvas.view.turn(by); else s.yaw += by;
  });
  canvas.addEventListener('pointerup', () => { from = null; });
  canvas.addEventListener('click', (e) => { if (moved > DRAGGED) e.stopPropagation(); moved = 0; }, true);
}
let last = performance.now();
function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  for (const s of shown) {
    const m = s.motion; if (!m) continue;
    const [a, b] = s.range ?? rangeOf(m), wrap = (t) => a + (((t - a) % (b - a)) + (b - a)) % (b - a);
    if (s.own) { if (s.playing) s.t = wrap(s.t + dt * m.fps); else s.t = Math.max(a, Math.min(b - 1, s.t)); } else s.t = wrap(now / 1000 * m.fps);
    const f = Math.floor(s.t);
    if (s.canvas.view) s.canvas.view.frame(f); else if (view.mode !== 'character' || s.stick) draw(s.canvas, shownOf(m), f, s.yaw, s.tint && ((j) => s.tint(f, j)));
    s.onFrame?.(f, m);
  }
  if (shown.size) requestAnimationFrame(tick);
}
