// Undo History (every step, the current one checked; picking one goes there) and Adjust Last Operation (F9), as
// Blender's Edit menu has them.
import { z } from 'zod';
import { defineCommand } from '@/core/commands.js';
import { defineMenu } from '@/ui/registry.js';
import { openMenu } from '@/ui/menu.js';
import { stepTitle } from './steps.js';
import { lastOperation, redo } from './redo.js';

defineCommand({ name: 'ed.undo_history', label: 'Undo History', effect: 'edit',
  describe: 'Go back or forward through the undo steps: below 0 undoes that many, above 0 redoes them; with no steps, list them',
  input: z.object({ steps: z.number().int().optional() }),
  run: ({ doc }, { steps }) => {
    if (steps === undefined) { openMenu('TOPBAR_MT_undo_history'); return { done: doc.history, undone: doc.future }; }
    for (let i = 0; i < -steps; i++) doc.undo();
    for (let i = 0; i < steps; i++) doc.redo();
  } });

defineCommand({ name: 'screen.redo_last', label: 'Adjust Last Operation', effect: 'view',
  describe: "Show the last operation's settings; changing one undoes it and runs it again with them",
  input: z.object({}), poll: () => !!lastOperation.value,
  run: ({ ui }) => { const op = lastOperation.value; Object.assign(redo, { open: true, asked: { id: op.id, area: ui.area ?? op.area } }); } });

defineMenu({ id: 'TOPBAR_MT_undo_history', label: 'Undo History', items: ({ doc }) => {
  const steps = ['Original', ...doc.history.map(stepTitle), ...doc.future.map(stepTitle)], current = doc.history.length;
  return steps.map((label, i) => ({ command: 'ed.undo_history', input: { steps: i - current }, label, checked: i === current }));
} });
