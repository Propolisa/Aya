// Commands, as Blender's operators: everything a person, a script or an LLM does goes through one, by name.
import { z } from 'zod';
import { inputIssues } from './refs.js';

export const commands = new Map();

// confirm(ctx, input): the question the interface asks before running it, if any, as Blender's operators confirm on invoke.
// dismissable: the question offers Don't Ask Again, kept on this device.
// dialog: its props dialog opens from the interface even when the input needs nothing, as Blender's invoke_props_dialog.
// preview(ctx, input): a line on what it would make, shown live in its props dialog.
/** @template {import('zod').ZodType} I
 *  @param {{ name: `${string}.${string}`, describe: string, label?: string, icon?: string, doc?: string, effect: 'read'|'view'|'edit'|'destructive', input: I,
 *            poll?: (ctx: object) => boolean, confirm?: (ctx: object, input: object) => string, dismissable?: boolean, dialog?: boolean, preview?: (ctx: object, input: object) => string, run: (ctx: object, input: import('zod').output<I>) => unknown }} c */
export const defineCommand = (c) => (commands.set(c.name, c), c);

export class CommandError extends Error {}

// Runs a command against a context ({ doc, selection, ... }): input checked at this boundary, poll gating, and its edits
// committed as one undo step (or none, if it fails).
export function call(ctx, name, input = {}) {
  const c = commands.get(name);
  if (!c) throw new CommandError(`no command ${name}`);
  if (c.poll && !c.poll(ctx)) throw new CommandError(`${name} is not available now`);
  const parsed = c.input.safeParse(input);
  if (!parsed.success) throw new CommandError(`${name}: ${z.prettifyError(parsed.error)}`);
  const issues = Object.entries(inputIssues(c.input, parsed.data, ctx.doc.data));
  if (issues.length) throw new CommandError(`${name}: ${issues.map(([key, issue]) => `${key}: ${issue}`).join('; ')}`);
  try { const out = c.run(ctx, parsed.data); ctx.doc.commit(`${name} ${JSON.stringify(parsed.data)}`); return out; }
  catch (e) { ctx.doc.cancel(); throw e; }
}

// The commands as tools for an LLM: name, description and JSON Schema of the input; only those available now.
export const tools = (ctx) => [...commands.values()].filter((c) => !c.poll || c.poll(ctx))
  .map((c) => ({ name: c.name, description: c.describe, effect: c.effect, inputSchema: z.toJSONSchema(c.input, { io: 'input' }), execute: (input) => call(ctx, c.name, input) }));
