// Time as commands, so the Time panel, F3, a script and the assistant choose it alike: a preset linked as the project's
// Time, and what Play does with it now.
import { z } from 'zod';
import { defineCommand } from '@/core/commands.js';
import { defineTopic } from '@/core/help.js';
import { presetLink } from '@/motion/preset-library.js';
import { TIME_PRESETS, Time, timeOf } from '@/motion/time.js';
import { changedTime, playClock, timeStats } from './time.js';

defineTopic({ name: 'time', describe: 'How motion is stepped against real time, and how often Play draws a frame: the project\'s Time, else the Default preset',
  doc: 'An engine adapter gives the real seconds each drawn frame covers (contracts.js Clock); the Time turns them into steps: variable (one a frame, at most Max Step), substeps (a long frame in equal steps, the default) or fixed (a fixed rate, the pose drawn between steps). When Behind drops time a frame cannot play within Max Substeps or catches it up later; Time Scale slows or speeds motion; Press says which step of a frame a press acts on, once. Pacing paces the frames: adaptive, a cap, or uncapped. Recordings keep each step\'s time and replay in real time, whatever rate they were made at. Presets: ' +
    `${Object.values(TIME_PRESETS).map((p) => `${p.name} (${p.describe})`).join(', ')}. The Stats overlay shows the Time, steps a second and steps a frame.` });

const Preset = z.enum(Object.keys(TIME_PRESETS)).meta({ description: 'The preset', descriptions: Object.fromEntries(Object.entries(TIME_PRESETS).map(([k, p]) => [k, `${p.name}: ${p.describe}`])) });

defineCommand({
  name: 'time.preset_apply', label: 'Apply Time Preset', effect: 'edit',
  describe: "Step motion and pace frames as a Time preset says (Default, Smooth, Low-end Mobile, Deterministic Replay, Engine Delta); applied again, it resets the project's Time to it",
  doc: "The project links the preset as its Time, so the preset's later changes reach it; a setting changed in the project is kept as an override.",
  input: z.object({ preset: Preset }),
  confirm: ({ doc }) => { const id = timeOf(doc.data).id; return doc.data.times?.[id] && changedTime(id) ? 'Reset the Time settings changed in this project?' : ''; },
  run: ({ doc }, { preset }) => {
    const id = Object.keys(doc.data.times ?? {})[0] ?? 'time';
    doc.set(['times', id], presetLink(Time, id, preset));
    return `times["${id}"]`;
  },
});

defineCommand({
  name: 'time.info', label: 'Time Info', effect: 'read',
  describe: "The Time Play uses, its settings, and what it does now: steps a second and a frame, time dropped, the display's refresh and pacing",
  input: z.object({}),
  run: ({ doc }) => {
    const time = timeOf(doc.data), own = !!doc.data.times?.[time.id], clock = playClock();
    const { id, name, link, ...settings } = time;
    return { time: own ? `times["${id}"]` : null, name, preset: own ? link?.id ?? null : 'default', changed: own && changedTime(id), settings,
      now: { stepsPerSecond: timeStats.perSecond, stepsPerFrame: timeStats.perFrame, droppedPerSecond: timeStats.dropped, refresh: clock.refresh?.() ?? null, pacing: clock.pacing?.() ?? null } };
  },
});
