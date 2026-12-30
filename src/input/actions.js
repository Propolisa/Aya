// Input Actions, as Unreal's Enhanced Input and Unity's Input System name them: what a player asks, as a typed value
// (button, axis1, axis2), whatever device asks it. Input Maps bind device controls to them; Play turns them into the
// runtime's Intent. defineAction adds a built-in one; a project defines its own as Input Action datablocks.
import { reactive } from 'vue';
import { z } from 'zod';
import { defineType } from '../core/doc.js';

export const actions = new Map();
// the offered actions (an action defined `offered`, shown only while play offers it) and what each does now, as the
// playing Character's nodes prompt it
export const offered = reactive(new Map());
// short: its name on a touch button, where label is long; group: its heading in the controls overlay; icon: a Lucide icon by name
/** @param {{ id: string, label: string, short?: string, type: 'button'|'axis1'|'axis2', group?: string, icon?: string, describe: string, offered?: boolean }} a */
export const defineAction = (a) => (actions.set(a.id, a), a);

export const ZERO = { button: 0, axis1: 0, axis2: [0, 0] };

defineAction({ id: 'move', label: 'Move', type: 'axis2', group: 'Movement', icon: 'move', describe: 'The asked ground velocity, world x and z, m/s: its length is the speed' });
defineAction({ id: 'look', label: 'Look', type: 'axis2', group: 'Camera', icon: 'rotate-3d', describe: 'Turns the camera round the character, x across and y up' });
defineAction({ id: 'jump', label: 'Jump', type: 'button', group: 'Movement', icon: 'arrow-big-up', describe: 'The action button: jump, or take the obstacle ahead while freerunning' });
defineAction({ id: 'use', label: 'Use', type: 'button', group: 'Actions', icon: 'hand', describe: 'Take the action on offer here: pick up, put down, touch, sit' });
defineAction({ id: 'freerun', label: 'Freerun', type: 'button', group: 'Movement', icon: 'wind', describe: 'Run fast and take what is in the way: vaults, mantles, climbs and gap leaps' });
defineAction({ id: 'sneak', label: 'Sneak', type: 'button', group: 'Movement', icon: 'footprints', describe: 'Crouch: the gait is a crouched sneak; freerunning stands up' });
defineAction({ id: 'roll', label: 'Roll', type: 'axis1', group: 'Movement', icon: 'rotate-cw', describe: 'Held in water: roll the body about the way it goes, left below 0 and right above; let go, it rights itself' });
defineAction({ id: 'up', label: 'Parkour Up', short: 'Up', type: 'button', group: 'Movement', icon: 'chevrons-up', describe: 'Held: climb onto what is ahead; in water, rise' });
defineAction({ id: 'down', label: 'Parkour Down', short: 'Down', type: 'button', group: 'Movement', icon: 'chevrons-down', describe: 'Held: drop off a ledge; in water, sink' });
defineAction({ id: 'facing', label: 'Facing Lock', short: 'Lock', type: 'button', group: 'Movement', icon: 'lock', describe: "Held: face the camera's way, so moving strafes" });
defineAction({ id: 'view', label: 'View', type: 'button', group: 'Camera', icon: 'video', describe: 'The next camera: follow, first person, top' });
defineAction({ id: 'controls', label: 'Controls', type: 'button', group: 'Menu', icon: 'gamepad-2', describe: 'Show or hide the controls; play pauses while they show' });

export const InputAction = defineType({
  name: 'Input Action', collection: 'inputactions',
  describe: "A project's own Input Action, bound by its Input Maps as a built-in one is, and read by its nodes (an Action node)",
  schema: z.object({
    label: z.string().default('').meta({ description: 'Its name, as menus and prompts show it' }),
    short: z.string().default('').meta({ description: 'Its name on a touch button' }),
    type: z.enum(['button', 'axis1', 'axis2']).default('button'),
    describe: z.string().default(''),
    group: z.string().default('Actions').meta({ description: 'Its heading in the controls overlay: Movement, Combat, Actions' }),
    icon: z.string().default('').meta({ description: 'A Lucide icon by name, beside it in the controls overlay' }),
    offered: z.boolean().default(false).meta({ description: 'Shown only while play offers it (a node prompts it)' }),
    command: z.object({ name: z.string(), input: z.record(z.string(), z.unknown()).default({}) }).nullable().default(null)
      .meta({ description: "A command run when it is pressed in play, as a keymap item runs one: { name, input } (data.toggle flips a node's saved setting)" }),
  }),
});
// an action by id: a built-in one, else the project's own
export const actionNamed = (id, data) => actions.get(id) ?? (data?.inputactions?.[id] && { id, ...data.inputactions[id] });
