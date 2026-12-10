// The toolbar's tools (registry.js defineTool): the active one of an editor, and Blender's operator to choose it.
import { z } from 'zod';
import { ref } from '@/core/refs.js';
import { defineCommand, CommandError } from '@/core/commands.js';
import { tools, ui } from './registry.js';

export const toolsOf = (editor) => [...tools.values()].filter((t) => t.editor === editor);
export const activeTool = (editor) => tools.get(ui.tools[editor]) ?? toolsOf(editor).find((t) => !t.placeholder);

defineCommand({
  name: 'wm.tool_set_by_id', label: 'Set Tool', describe: 'Make a tool of the toolbar active in its editor', effect: 'view',
  doc: 'A tool decides what the pointer does in its editor\'s main region. Tool ids are the toolbar\'s, e.g. builtin.select; wm.tools lists them.',
  input: z.object({ name: ref('tools', 'The tool') }),
  run: (_, { name }) => {
    const tool = tools.get(name);
    if (!tool) throw new CommandError(`no tool ${name}; tools: ${[...tools.keys()].join(', ')}`);
    if (tool.placeholder) throw new CommandError(`${tool.label} is not built yet`);
    ui.tools[tool.editor] = name;
  },
});

defineCommand({
  name: 'wm.tools', label: 'Tools', describe: 'List the toolbar\'s tools of each editor and which is active', effect: 'read', input: z.object({}),
  run: () => [...tools.values()].map(({ id, editor, label, describe, placeholder }) => ({ id, editor, label, describe, active: activeTool(editor)?.id === id, ...(placeholder && { coming: true }) })),
});
