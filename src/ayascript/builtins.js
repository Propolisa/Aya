// The words of the language itself, beside the commands: each checked as a command is, by its input schema, and run by
// the script's runtime (`rt`). `rest`: the field its values by position gather in.
import { z } from 'zod';

export const builtins = new Map();
const builtin = (name, b) => builtins.set(name, { name, positional: [], ...b });
const thunk = (description) => z.custom((v) => typeof v === 'function', 'a condition: { an expression }').meta({ thunk: true, description });

builtin('log', {
  describe: "Show values in the script's log", rest: 'values',
  input: z.object({ values: z.array(z.unknown()).default([]) }),
  run: (rt, { values }) => rt.log(values),
});
builtin('wait', {
  describe: 'Wait a time of play (counted frame by frame), a number of frames drawn, or until a condition holds', positional: ['time', 'frames', 'until'],
  input: z.object({
    time: z.number().min(0).optional().meta({ unit: 's', description: 'Seconds' }),
    frames: z.number().int().min(0).optional().meta({ unit: 'frames', description: 'Frames drawn' }),
    until: thunk('Until it holds, checked each frame').optional(),
  }),
  run: (rt, input) => rt.wait(input),
});
builtin('exit', {
  describe: 'End the script here, keeping what it did',
  input: z.object({}),
  run: (rt) => rt.exit(),
});
builtin('fail', {
  describe: 'Stop the script with a message, undoing what it did', positional: ['message'],
  input: z.object({ message: z.string().default('failed') }),
  run: (rt, { message }) => rt.fail(message),
});
builtin('budget', {
  describe: 'How long the script may run, and how many steps its loops may take', positional: ['time', 'steps'],
  input: z.object({
    time: z.number().positive().optional().meta({ unit: 's', description: 'Seconds' }),
    steps: z.number().int().positive().optional().meta({ description: 'Loop steps' }),
  }),
  run: (rt, input) => rt.budget(input),
});
