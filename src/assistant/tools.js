// Every command as a client tool for the assistant, run in the browser like a button press. Model APIs take tool names
// of letters, digits, _ and -, so motions.rate travels as motions_rate.
import { toolDefinition } from '@tanstack/ai';
import { clientTools } from '@tanstack/ai-client';
import { z } from 'zod';
import { commands } from '@/core/commands.js';
import { run } from '@/aya.js';

const wire = (name) => name.replaceAll('.', '_');
// (results travel as JSON, so they are made plain JSON here: undefined fields dropped)
const json = (value) => JSON.parse(JSON.stringify(value ?? 'done'));
const outcome = async (name, input) => {
  try { return { ok: true, result: json(await run(name, input)) }; }
  catch (e) { return { ok: false, error: e.message }; }
};

export const assistantTools = () => clientTools(...[...commands.values()].map((c) => toolDefinition({
  name: wire(c.name), description: `${c.describe} (${c.effect})`, inputSchema: z.toJSONSchema(c.input, { io: 'input' }),
}).client((input) => outcome(c.name, input))));
