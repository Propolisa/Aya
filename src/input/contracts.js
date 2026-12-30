// The input data a game reads beside its Character (exports/api): the actions a frame's devices made and the controls
// overlay's data (controls-of.js). Read by the API's generators only, so the runtime never makes them.
import { z } from 'zod';

// each Input Action's value this frame: a button's 0 to 1, a stick's [x, y]
export const Actions = z.record(z.string(), z.union([z.number(), z.tuple([z.number(), z.number()])]))
  .meta({ description: "Each Input Action's value this frame: a button's 0 to 1, a stick's [x, y]" });
export const Binding = z.object({ axis: z.boolean().meta({ description: 'Four keys read as a stick, up, left, down, right' }),
  glyphs: z.array(z.string()).meta({ description: 'Each control the same in every engine: key.Space, mouse.left, pad.dpad.right' }),
  names: z.array(z.string()).meta({ description: 'Each control as the device in hand names it' }) })
  .meta({ description: 'The controls one binding presses together' });
export const ControlRow = z.object({ action: z.string().meta({ description: 'The Input Action' }), label: z.string(), icon: z.string().optional(),
  slot: z.number().optional().meta({ description: "A wheel's slot" }), angle: z.number().optional().meta({ description: "A wheel slot's angle, degrees clockwise from straight up" }),
  bindings: z.record(z.string(), z.array(Binding)).meta({ description: 'Its bindings by device kind' }) })
  .meta({ description: 'An Input Action as the controls overlay lists it' });
export const ControlGroup = z.object({ label: z.string().meta({ description: 'Movement, Combat, Actions, Wheel, Camera, Menu or a project\'s own' }), rows: z.array(ControlRow) })
  .meta({ description: 'A group of the overlay' });
export const Controls = z.object({ devices: z.array(z.string()).meta({ description: 'The device kinds, the one in hand first' }),
  layout: z.string().meta({ description: "The pad's button names: xbox, playstation, nintendo" }), groups: z.array(ControlGroup) })
  .meta({ description: "A project's controls as a game's controls screen lists them" });
