// Recordings as the Timeline uses them: opened in place of the live history (scrubbed, played, their series drawn),
// closed again, and their inputs played again through the runtime to reproduce what they show.
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { ui } from '@/ui/registry.js';
import { closeRecording, openRecording, playBack, simulate, timeline } from './live.js';
import { GLOBAL, globalBlock, wholeGlobal } from '@/core/global.js';
import { globalRecording } from '@/motions/review.commands.js';
import './recording.js';
import { renderStep } from './render.js';

// (the project's, or one Global keeps for it: a review's Recording the project no longer links, or one a script made)
const Id = z.string().meta({ description: "The Recording: the project's, or one Global keeps for the project" });
const kept = (id) => { const block = globalBlock('recordings', globalRecording(id)); return block && { ...block, id }; };
// (read whole first: Global's large ones come as their heads)
const recordingOf = async (ctx, id) => {
  const link = ctx.doc.stored.recordings?.[id]?.link;
  await wholeGlobal('recordings', link?.library === GLOBAL ? link.id : globalRecording(id));
  return ctx.doc.get(['recordings', id]) ?? kept(id) ?? (() => { throw new CommandError(`no recordings["${id}"]`); })();
};

defineCommand({
  name: 'recording.open', label: 'Open Recording', effect: 'view', poll: () => timeline.ready,
  describe: 'Show a Recording in the Timeline and the 3D Viewport in place of the live scene, to scrub, play and read its series',
  doc: 'The live scene waits, paused, until recording.close. A Recording played by another runtime than the one playing shows in the Timeline only.',
  input: z.object({ recording: Id }),
  run: async (ctx, { recording }) => { ui.active.recordings = recording; return openRecording(await recordingOf(ctx, recording)) ?? `opened ${recording}`; },
});

defineCommand({
  name: 'recording.close', label: 'Close Recording', effect: 'view', poll: () => !!timeline.recording,
  describe: 'Go back from the open Recording to the live scene, paused where it was',
  input: z.object({}), run: closeRecording,
});

defineCommand({
  name: 'recording.play', label: 'Play Recording', effect: 'view', poll: () => !!timeline.recording,
  describe: 'Play the open Recording from the playhead as it was kept, or stop it',
  input: z.object({ play: z.boolean().optional().meta({ description: 'true plays, false stops; left out, it toggles' }) }),
  run: (_, { play }) => playBack(play ?? !timeline.replaying),
});

defineCommand({
  name: 'recording.simulate', label: 'Play Inputs Again', effect: 'view', poll: () => timeline.ready,
  describe: 'Play a Recording\'s inputs again through the runtime from its start, to see whether it still does what was kept',
  doc: 'From the state it started in when that was kept (this session, or a runtime whose state saves), else from its start\'s place as a tape file plays. The live history goes on from here.',
  input: z.object({ recording: Id }),
  run: async (ctx, { recording }) => { const r = await recordingOf(ctx, recording); try { simulate(r); } catch (e) { throw new CommandError(e.message); } },
});

defineCommand({
  name: 'timeline.render_frame', label: 'Render Frame', effect: 'view', poll: () => timeline.ready,
  describe: 'Step the Timeline some frames on and render the 3D Viewport as it draws that frame, as Blender renders an animation a frame at a time',
  doc: 'Each step is drawn once and read off the canvas, however long it takes, so the same history renders the same pictures every run; the cloth simulates each step played forward. Returns { time, image } (a data URL), or { time, end } past the last frame.',
  input: z.object({
    frames: z.number().int().min(0).default(1).meta({ description: 'Frames to step on first; 0 renders the frame shown' }),
    type: z.enum(['image/jpeg', 'image/png']).default('image/jpeg'),
  }),
  run: (_, { frames, type }) => renderStep(frames, type).catch((e) => { throw new CommandError(e.message); }),
});
