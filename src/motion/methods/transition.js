// Transition: how a move is laid over the gait and handed back. Each method answers the move's weight at t s into it
// (0 the gait, 1 the move) and how much faster the move's forward speed plays then, given the speed the body entered
// it at, so a move is entered at the body's own pace rather than braking into its recording's. A method with a
// `halflife` hands back at once and the runtime inertializes the switch: the offset between the pose left and the
// gait's, and between their velocities, decays on a spring over it.
import { z } from 'zod';
import { defineMethod } from '../stages.js';

const smooth = (s) => { const t = Math.max(0, Math.min(1, s)); return t * t * (3 - 2 * t); };
const crossfade = (fade) => (t, duration) => smooth(t / fade) * smooth((duration - t) / fade);
// (the most a lead-in is sped up or slowed to meet the body's speed)
const MATCH = [0.5, 3];

// the move's lead-in played from the body's own speed to its recording's by take-off
const matched = (t, move, entered) => { if (move.entry < 0.3) return 1; const k = Math.max(MATCH[0], Math.min(MATCH[1], entered / move.entry)); return k + (1 - k) * smooth(t / move.lead); };
const Fade = z.number().positive().default(0.4).meta({ description: 'Seconds the move fades in and out over' });

defineMethod('transition', {
  name: 'inertial', describe: "Its root carries the body from its first frame while its pose fades in as 'matched' does; handed back at once: the offset to the gait's pose and velocity decays on a spring (inertialization)",
  settings: z.object({
    fade: Fade, halflife: z.number().positive().default(0.1).meta({ description: 'Seconds the hand-back offset takes to decay half way' }),
    match: z.boolean().default(true).meta({ description: "The gait handed back to at the phase nearest the move's last pose" }),
    chain: z.boolean().default(false).meta({ description: 'A move that has landed gives way to the next one a rule calls for (a climb straight into a drop), as games chain traversal moves' }),
    layers: z.boolean().default(false).meta({ description: 'The pose layers a move turns off (foot placement) come back over the hand-back as the pose does, not at once' }),
    exit: z.number().min(0).nullable().default(0.1).meta({ description: "Seconds after landing a move's recovery gives way to the gait once it carries the body slower along the held stick than asked, so momentum and the stick's way carry on (none: it plays out)" }),
  }),
  make: ({ fade, halflife, match, chain, layers, exit }) => ({ weight: (t) => smooth(t / fade), speed: matched, halflife, match, chain, layers, exit }),
});

defineMethod('transition', {
  name: 'matched', describe: "A crossfade over `fade` s, the move's lead-in played from the body's own speed to its recording's by take-off",
  settings: z.object({ fade: Fade, sync: z.boolean().default(false).meta({ description: "The gait joins the fade-out on the phase that meets the move's last pose" }) }),
  make: ({ fade, sync }) => ({ weight: crossfade(fade), speed: matched, fade, sync }),
});

defineMethod('transition', {
  name: 'fade', describe: 'A crossfade over `fade` s, the move played at its recording\'s own speed',
  settings: z.object({ fade: z.number().positive().default(0.25).meta({ description: 'Seconds the move fades in and out over' }) }),
  make: ({ fade }) => ({ weight: crossfade(fade), speed: () => 1 }),
});
