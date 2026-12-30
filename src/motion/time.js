// Time: how motion is stepped against real time, as "Fix Your Timestep", Unity's Time settings and Unreal's substepping
// have it. An engine adapter's Clock (contracts.js) gives the real seconds each drawn frame covers; a stepper turns them
// into the steps a runtime is updated by, as a Time datablock says, and the loop that draws paces its frames by its
// Pacing. No engine types: any engine's adapter feeds it the same way.
import { z } from 'zod';
import { defineType } from '../core/doc.js';

const MODES = {
  variable: 'One step a frame, of the time it covers up to Max Step: a slower frame plays slower',
  substeps: 'A frame longer than Max Step plays in equal steps, up to Max Substeps: motion keeps real time at any frame rate',
  fixed: 'Steps of one length, Fixed Rate a second, as many as the time owed: the same steps at any frame rate, for deterministic play and replays',
};
const BEHIND = {
  drop: 'Time past the substep limit is let go: a frame that slow plays slower',
  catch_up: 'Time past the substep limit is owed, and played over the next frames within the limit',
};
const PRESS = {
  first: 'A press acts on the first step of its frame',
  last: 'A press acts on the last step of its frame',
  every: 'Each step of its frame is asked the press, as a held button is: it may act more than once',
};
const SYNC = {
  realtime: 'Motion keeps real time: a frame slow to draw plays more of it',
  every_frame: "Each frame drawn plays 1/Fixed Rate s of motion however long it takes to draw, as Blender's Play Every Frame: the same steps every run, for renders, test drives and A/B tests",
};
const PACING = {
  adaptive: 'A frame drawn every 1, 2 or 4 refreshes, never under the least rate: slower while frames come late, faster again once there is room',
  cap: 'A frame drawn every few refreshes, as many as keep nearest the cap: an even rate',
  uncapped: 'A frame drawn whenever the engine gives one (in a browser, each display refresh)',
};

export const Pacing = z.object({
  mode: z.enum(Object.keys(PACING)).default('adaptive').meta({ title: 'Pacing', description: 'How often the loop that draws draws a frame', descriptions: PACING }),
  cap: z.number().int().min(1).max(480).default(60).meta({ title: 'Cap (Hz)', description: 'Frames a second at most, with Cap pacing' }),
  least: z.number().int().min(1).max(480).default(120).meta({ title: 'Least (Hz)', description: 'Adaptive pacing never draws fewer frames a second than this, nor waits more than 4 refreshes' }),
  window: z.number().int().min(100).max(5000).default(1000).meta({ title: 'Window (ms)', description: 'The time over which late frames are counted', step: 100 }),
  late: z.number().min(0).max(1).default(0.1).meta({ title: 'Late', description: "Share of a window's frames late (1.3 times their time) that halves the frame rate", step: 0.05, precision: 2 }),
  calm: z.number().int().min(1).max(20).default(2).meta({ title: 'Calm', description: 'Clean windows in a row before the frame rate doubles again' }),
  room: z.number().min(0.05).max(1).default(0.75).meta({ title: 'Room', description: "Share of the faster rate's frame time a window's work must fit before it doubles again", step: 0.05, precision: 2 }),
});

export const TimeSettings = z.object({
  mode: z.enum(Object.keys(MODES)).default('substeps').meta({ title: 'Stepping', description: "How a frame's time becomes the steps motion is updated by", descriptions: MODES }),
  step: z.number().min(0.004).max(0.25).default(0.05).meta({ title: 'Max Step', description: 'The longest step, s, with Variable and Substeps stepping', step: 0.005, precision: 3 }),
  rate: z.number().int().min(10).max(480).default(60).meta({ title: 'Fixed Rate (Hz)', description: 'Steps a second, with Fixed stepping; frames a second of motion, with Every Frame sync' }),
  sync: z.enum(Object.keys(SYNC)).default('realtime').meta({ title: 'Playback Sync', description: 'How much motion a frame drawn plays', descriptions: SYNC }),
  substeps: z.number().int().min(1).max(16).default(4).meta({ title: 'Max Substeps', description: 'Most steps one frame plays, with Substeps and Fixed stepping' }),
  behind: z.enum(Object.keys(BEHIND)).default('drop').meta({ title: 'When Behind', description: 'What happens to time a frame cannot play within Max Substeps', descriptions: BEHIND }),
  longest: z.number().min(0.02).max(2).default(0.25).meta({ title: 'Longest Frame', description: 'The most real time one frame counts, s: a longer one (a tab in the background, a breakpoint) is cut to it, and catching up owes no more', step: 0.01, precision: 2 }),
  scale: z.number().min(0).max(8).default(1).meta({ title: 'Time Scale', description: 'Motion time a second of real time: below 1 slow motion, above 1 fast', step: 0.05, precision: 2 }),
  press: z.enum(Object.keys(PRESS)).default('first').meta({ title: 'Press', description: 'The step of a frame a press (a jump, a use, a goal) acts on; a frame with no step keeps it for the next', descriptions: PRESS }),
  interpolate: z.boolean().default(true).meta({ title: 'Interpolate', description: 'The pose drawn between the last two steps by the time owed, with Fixed stepping and replays: smooth at any frame rate, a step behind' }),
  pacing: Pacing.prefault({}),
});

export const Time = defineType({
  name: 'Time', collection: 'times', schema: TimeSettings,
  describe: 'How motion is stepped against real time and how often frames are drawn; Play uses the project\'s Time, else the Default preset',
  doc: 'mode: variable (one step a frame, at most step s), substeps (a long frame in equal steps of at most step s, up to substeps; the default) or fixed (steps of 1/rate s, as many as are owed, up to substeps, drawn between the last two when interpolate is on). behind: drop or catch_up, for time past the substep limit. longest: the most real time a frame counts. scale: motion seconds a real second. press: the step of a frame a press acts on (first, last, every). sync: realtime, or every_frame (each frame drawn plays 1/rate s however long it takes). pacing: adaptive (every 1, 2 or 4 refreshes by lateness), cap (an even rate near cap Hz) or uncapped. time.preset_apply links a preset: Default, Smooth, Low-end Mobile, Deterministic Replay, Engine Delta.',
});

// The Time presets, linked from the presets library: what each is for, and the settings it changes from the defaults
export const TIME_PRESETS = {
  default: { name: 'Default', describe: 'Substeps of at most 50 ms, frames paced to the display', values: {} },
  smooth: { name: 'Smooth', describe: 'Fixed 60 Hz steps, up to 8 a frame, the pose drawn between them', values: { mode: 'fixed', rate: 60, substeps: 8 } },
  'low-end-mobile': { name: 'Low-end Mobile', describe: 'Fixed 30 Hz steps, frames capped at 30, at most 2 steps a frame', values: { mode: 'fixed', rate: 30, substeps: 2, pacing: { mode: 'cap', cap: 30 } } },
  deterministic: { name: 'Deterministic Replay', describe: 'Fixed 60 Hz steps, time owed caught up rather than dropped', values: { mode: 'fixed', rate: 60, substeps: 8, behind: 'catch_up' } },
  'engine-delta': { name: 'Engine Delta', describe: "One step a frame of the engine's delta, at most 100 ms", values: { mode: 'variable', step: 0.1 } },
};
const presets = new Map();
export const presetTime = (id) => presets.get(id) ?? presets.set(id, Time.schema.parse({ id, name: TIME_PRESETS[id].name, ...TIME_PRESETS[id].values })).get(id);
// the Time Play uses: the project's, else the Default preset
export const timeOf = (data) => Object.values(data.times ?? {})[0] ?? presetTime('default');

// the least share of the Time's scale motion may ask (ctx.time.scale): above 0, so time still passes for it to ask again
export const SLOWEST = 0.05;

// (fields of an Intent asked once: an action with its offer, a goal)
const ONCE = ['action', 'offer', 'goal'], EPS = 1e-9;
const split = (intent) => { const once = {}, rest = { ...intent }; for (const k of ONCE) if (rest[k] !== undefined) { once[k] = rest[k]; delete rest[k]; } return [rest, once]; };

// the step lengths a frame plays of the time owed
function lengths(owed, s) {
  if (owed <= EPS) return [];
  if (s.mode === 'variable') return [Math.min(owed, s.step)];
  if (s.mode === 'fixed') return Array(Math.min(s.substeps, Math.floor(owed * s.rate + EPS))).fill(1 / s.rate);
  const n = Math.min(s.substeps, Math.ceil(owed / s.step - EPS));
  return Array(n).fill(Math.min(s.step, owed / n));
}
// the time still owed kept for the next frame: caught up within the longest frame, else only a fixed step's part
const kept = (owed, s) => (s.behind === 'catch_up' ? Math.min(owed, s.longest) : s.mode === 'fixed' ? owed % (1 / s.rate) : 0);

/** A stepper: the motion time owed and a press held. frame(elapsed, settings, intent, factor): a frame's steps as [dt,
 * intent], alpha (how far to draw from the step before the last toward the last; 1 the last) and the time dropped.
 * replay(elapsed, settings, tape, factor): a tape's steps ([dt, intent], taken from it) due by now, played in real time
 * at whatever rate it was kept. `factor`: the share of the Time's scale the motion asked at its last step (its nodes'
 * ctx.time.scale), so slow motion changes only how much motion time a real second owes, never a step's length. */
export function createStepper() {
  let owed = 0, held = null;
  const due = (elapsed, s, factor) => {
    const frame = s.sync === 'every_frame' ? 1 / s.rate : elapsed, real = Math.min(frame, s.longest), scale = s.scale * factor;
    owed += real * scale; return (frame - real) * scale;
  };
  const alphaOf = (s, next) => (s.interpolate && next ? Math.min(1, owed / next) : 1);
  return {
    frame(elapsed, s, intent = {}, factor = 1) {
      let dropped = due(elapsed, s, factor);
      const steps = lengths(owed, s), [rest, once] = split(intent);
      owed -= steps.reduce((a, b) => a + b, 0);
      if (Object.keys(once).length) held = { ...held, ...once };
      const on = s.press === 'last' ? steps.length - 1 : 0;
      const asked = steps.map((dt, i) => [dt, held && (s.press === 'every' || i === on) ? { ...rest, ...held } : rest]);
      if (steps.length) held = null;
      const left = kept(owed, s);
      dropped += owed - left; owed = left;
      return { steps: asked, alpha: s.mode === 'fixed' ? alphaOf(s, 1 / s.rate) : 1, dropped };
    },
    replay(elapsed, s, tape, factor = 1) {
      let dropped = due(elapsed, s, factor);
      const steps = [];
      while (tape.length && tape[0][0] <= owed + EPS) { owed -= tape[0][0]; steps.push(tape.shift()); }
      const left = tape.length ? Math.min(owed, s.longest) : 0;
      dropped += tape.length ? owed - left : 0; owed = left;
      return { steps, alpha: alphaOf(s, tape[0]?.[0]), dropped };
    },
  };
}

// a pose drawn between two steps' { at, heading, pose } (pose: xyzw quaternions), t of the way from a to b
export function between(a, b, t) {
  if (t >= 1 || a.pose.length !== b.pose.length) return b;
  const pose = new Float32Array(b.pose.length), turn = Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading));
  for (let i = 0; i < pose.length; i += 4) {
    const sign = a.pose[i] * b.pose[i] + a.pose[i + 1] * b.pose[i + 1] + a.pose[i + 2] * b.pose[i + 2] + a.pose[i + 3] * b.pose[i + 3] < 0 ? -1 : 1;
    for (let k = 0; k < 4; k++) pose[i + k] = sign * a.pose[i + k] * (1 - t) + b.pose[i + k] * t;
    const l = Math.hypot(pose[i], pose[i + 1], pose[i + 2], pose[i + 3]) || 1;
    for (let k = 0; k < 4; k++) pose[i + k] /= l;
  }
  return { at: a.at.map((v, k) => v + (b.at[k] - v) * t), heading: a.heading + turn * t, pose };
}
