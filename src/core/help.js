// Aya's documentation comes from the code: types, commands and topics describe themselves where they are defined. The
// assistant's system prompt and the aya.help command are both built from it.
import { z } from 'zod';
import { commands, defineCommand, CommandError } from './commands.js';
import { types } from './doc.js';

export const topics = new Map();
/** @param {{ name: string, describe: string, doc?: string }} t */
export const defineTopic = (t) => (topics.set(t.name, t), t);

defineTopic({ name: 'paths', describe: 'Every value has a data path, like actions["mantle"].clips; data.get and data.set take one',
  doc: 'A data path starts at a collection, picks a datablock by id in quotes and walks its fields: collection["id"].field.subfield or .list[0]. data.list shows the collections and their schemas.' });

const ROLE = `You are the assistant inside Aya, a character motion tool. You act only through Aya's commands, the same ones its buttons and command palette use.
Look things up with read commands before you change anything, and never guess keys, ids or paths. Call aya.help with the name of a concept, type, command or group whenever you need details.
To explain how Aya works, search the manual (docs.search), read the section that answers (docs.read) and answer from it, naming the page; docs.show opens it for the user with the answer's words highlighted, when seeing it helps. docs.term defines a key term.
Command names use dots and their tools use underscores: motions.find is the tool motions_find. Reply in short Markdown and say what you did; key terms in your reply are linked to the manual for you.`;

const groups = () => Object.groupBy([...commands.values()], (c) => c.name.split('.')[0]);
const typeNamed = (name) => types.get(name) ?? [...types.values()].find((t) => t.name.toLowerCase() === name.toLowerCase());
const lines = (entries) => entries.map(([name, describe]) => `- ${name}: ${describe}`);

export const systemPrompt = () => [ROLE, '', 'Concepts:',
  ...lines([...topics.values()].map((t) => [t.name, t.describe])),
  ...lines([...types.values()].map((t) => [`${t.name} (datablocks in ${t.collection})`, t.describe])),
  '', `Command groups: ${Object.entries(groups()).map(([g, cs]) => `${g} (${cs.length})`).join(', ')}.`].join('\n');

function help(ctx, topic) {
  if (!topic) {
    return { topics: [...topics.values()].map(({ name, describe }) => ({ name, describe })),
      types: [...types.values()].map(({ name, collection, describe }) => ({ name, collection, describe })),
      groups: Object.fromEntries(Object.entries(groups()).map(([g, cs]) => [g, cs.map((c) => c.name)])) };
  }
  const command = commands.get(topic), type = typeNamed(topic), group = groups()[topic];
  if (command) return { command: command.name, describe: command.describe, doc: command.doc, effect: command.effect, available: !command.poll || command.poll(ctx), input: z.toJSONSchema(command.input, { io: 'input' }) };
  if (type) return { type: type.name, describe: type.describe, doc: type.doc, path: `${type.collection}["<id>"]`, count: Object.keys(ctx.doc.get([type.collection]) ?? {}).length, schema: z.toJSONSchema(type.schema) };
  if (topics.has(topic)) return topics.get(topic);
  if (group) return group.map(({ name, describe, effect }) => ({ name, describe, effect }));
  throw new CommandError(`nothing named ${topic}; aya.help with no topic lists every name`);
}

defineCommand({ name: 'aya.help', describe: 'Explain a concept, datablock type, command or command group by name; with no topic, list every name', effect: 'read',
  input: z.object({ topic: z.string().optional() }), run: (ctx, { topic }) => help(ctx, topic) });
