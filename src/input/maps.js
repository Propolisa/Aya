// The Input Map, as Unreal's Input Mapping Context: one kind of device's bindings for a context (Play; later a seat or a
// menu), stacked on a player's other maps by priority. Linked from a preset (Keyboard and Mouse, Xbox Controller,
// PlayStation Controller, Touch), it reads as the preset does now; a binding changed in the project is kept as an
// override by the binding's name.
import { z } from 'zod';
import { defineType } from '../core/doc.js';
import { actions } from './actions.js';
import { DEVICES, LAYOUTS } from './controls.js';
import { modifiers } from './modifiers.js';
import { triggers } from './triggers.js';

const stepOf = (registry, what) => z.object({ kind: z.string().meta({ options: () => [...registry.keys()], description: what }), settings: z.record(z.string(), z.unknown()).default({}) });
export const Modifier = stepOf(modifiers, 'The modifier: deadzone, curve, scale, invert, wasd, camera, speed');
export const Trigger = stepOf(triggers, 'The trigger: held, pressed, toggle, tap, buffered, wheel');

export const Binding = z.object({
  name: z.string().meta({ description: 'Its name in the map, unique there; a linked map overrides it by name' }),
  action: z.string().meta({ options: () => [...actions.keys()], description: "The Input Action it asks: a built-in one, or the project's own (Input Actions)" }),
  controls: z.array(z.string()).min(1).meta({ description: 'Control paths, keyboard/KeyW, gamepad/buttonSouth, touch/stick: several read as one, four keys with WASD to Axis2' }),
  modifiers: z.array(Modifier).default([]),
  trigger: Trigger.default({ kind: 'held', settings: {} }),
});

export const InputMap = defineType({
  name: 'Input Map', collection: 'inputmaps',
  describe: "One kind of device's bindings of controls to Input Actions (move, jump, freerun...) for a context, with modifiers and triggers; Play reads each player's",
  doc: 'device: keyboard (keyboard and mouse), gamepad or touch. layout names a gamepad\'s buttons (xbox: A B X Y; playstation: Cross Circle Square Triangle) over the same standard mapping. context: when it applies (play). priority: a higher map takes the controls it binds from lower ones. input.preset_apply links a preset, input.binding_set rebinds a control.',
  schema: z.object({
    device: z.enum(Object.keys(DEVICES)).default('keyboard').meta({ description: 'The kind of device it binds' }),
    layout: z.enum(Object.keys(LAYOUTS)).default('xbox').meta({ description: "A gamepad's button names" }),
    context: z.string().default('play').meta({ description: 'When it applies: play' }),
    priority: z.number().int().default(0).meta({ description: 'A higher map takes the controls it binds from lower ones' }),
    bindings: z.array(Binding).default([]),
  }),
});
