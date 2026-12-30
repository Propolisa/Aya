// Play's Time: the project's Time (motion/time.js) in the 3D Viewport. The stage's render loop, which draws Play, paces its
// frames by the Time's Pacing (the stage reads viewport.pacing and reports viewport.timing.pace); the
// Character playing is stepped by the scene's Clock as the Time says; the Stats overlay shows what it did.
import { reactive, watchEffect } from 'vue';
import { doc, state } from '@/aya.js';
import { babylonClock } from '@/engines/babylon/index.js';
import { TIME_PRESETS, createStepper, timeOf } from '@/motion/time.js';
import { scene } from '../viewport/view.js';
import { viewport } from '../viewport/stage.js';
import { switchingStores } from '../geometry/cloth/solver.js';

// the Time's Pacing kept where the stage's loop reads it, from when the 3D Viewport starts; with Every Frame sync a
// frame also waits until what it steps is ready (the cloth moving to its device)
let pacing = null;
const everyFrame = () => timeOf(state.value).sync === 'every_frame';
export const startTime = () => {
  if (pacing) return;
  pacing = watchEffect(() => { viewport.pacing = timeOf(state.value).pacing; });
  viewport.holds.add(() => everyFrame() && switchingStores());
};

let clock = null;
// the scene's Clock (contracts.js), its pacing as the stage's loop reports it
// (with Every Frame sync, each frame covers 1/rate s however long it took)
export const playClock = () => (clock?.of === scene() ? clock : (clock = synced({ of: scene(), ...babylonClock(scene(), () => viewport.timing?.pace) })));
const synced = (c) => { const real = c.elapsed; return Object.assign(c, { elapsed: () => (everyFrame() ? 1 / timeOf(state.value).rate : real()) }); };

// a Time's name as a person knows it: its preset's, when it links one
export const timeName = (time) => TIME_PRESETS[time.link?.id]?.name ?? time.name;
// whether the project changed its linked Time
export const changedTime = (id) => Object.keys(doc.stored.times?.[id]?.override ?? {}).length > 0;

// what the Stats overlay shows of Time, over the last SHOWN s: steps a second and a frame, and real time dropped a second
const SHOWN = 0.5;
export const timeStats = reactive({ text: '', preset: '', perFrame: 0, perSecond: 0, dropped: 0 });
globalThis.aya = { ...globalThis.aya, time: timeStats };
const seen = { real: 0, frames: 0, steps: 0, dropped: 0 };
const ms = (s) => Math.round(s * 1000);
const stepping = (t) => (t.mode === 'fixed' ? `fixed ${t.rate} Hz` : `${t.mode} up to ${ms(t.step)} ms`);
function count(time, elapsed, steps, lost, factor) {
  Object.assign(seen, { real: seen.real + elapsed, frames: seen.frames + 1, steps: seen.steps + steps, dropped: seen.dropped + lost });
  if (seen.real < SHOWN) return;
  const name = `${timeName(time)}${changedTime(time.id) ? ' (changed)' : ''}`, perSecond = seen.steps / seen.real, perFrame = seen.steps / seen.frames, dropped = seen.dropped / seen.real;
  Object.assign(timeStats, { preset: name, perFrame, perSecond, dropped,
    text: `Time ${name}: ${stepping(time)}${time.scale * factor !== 1 ? ` at ${+(time.scale * factor).toFixed(2)}x` : ''} · ${Math.round(perSecond)} steps a second, ${perFrame.toFixed(2)} a frame${ms(dropped) ? ` · ${ms(dropped)} ms a second dropped` : ''}` });
  Object.assign(seen, { real: 0, frames: 0, steps: 0, dropped: 0 });
}

const steppers = new WeakMap();
// a player's steps this frame, as [dt, intent], and how far to draw between its last two: a tape's (a replay, a watched
// gym scenario) in real time at `speed`, else the time elapsed stepped as the Time says, asked what the devices ask;
// either at the share of the Time's scale its motion asked at its last step (its timeScale);
// `counted`: the Stats overlay counts its steps (the first player's)
// a player's steps started afresh, none part-way, as a tape plays from its start
export const restartSteps = (player) => steppers.delete(player);
export function playSteps(player, elapsed, asked, speed = 1, counted = true) {
  const time = timeOf(state.value), stepper = steppers.get(player) ?? steppers.set(player, createStepper()).get(player);
  const factor = player.timeScale ?? 1;
  const frame = player.tape?.length ? stepper.replay(elapsed, { ...time, scale: time.scale * speed }, player.tape, factor) : stepper.frame(elapsed, time, asked, factor);
  if (counted) count(time, elapsed, frame.steps.length, frame.dropped, factor);
  return frame;
}
