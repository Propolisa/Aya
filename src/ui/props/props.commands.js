// The commands of the field under the pointer (ui.button), as Blender's button operators: copy and paste its value,
// copy its data path, reset it to its default or its library's value, type into it, explain it. The User Interface
// keymap and the field's right-click menu run them.
import { z } from 'zod';
import { call, CommandError, defineCommand } from '@/core/commands.js';
import { types } from '@/core/doc.js';
import { formatPath, parsePath } from '@/core/paths.js';
import { libraryReset, localItemAt, overriddenAt, overrideReset } from '@/core/library.js';
import { setPath } from '@/core/builtins.js';
import { defineMenu } from '@/ui/registry.js';
import { defaultOf, describe, parseAs, textOf } from './schema.js';
import { evaluate } from './expression.js';

const button = ({ ui }) => ui.button ?? (() => { throw new CommandError('no field under the pointer'); })();
const hasButton = (ctx) => !!ctx.ui.button;
const field = ({ poll = hasButton, ...c }) => defineCommand({ effect: 'view', input: z.object({}), poll, ...c });

field({ name: 'ui.copy_value', label: 'Copy Value', describe: 'Copy the value of the field under the pointer',
  run: (ctx) => navigator.clipboard.writeText(textOf(button(ctx).value)) });
field({ name: 'ui.paste_value', label: 'Paste Value', describe: 'Paste the clipboard into the field under the pointer',
  run: async (ctx) => { const b = button(ctx); b.commit(parseAs(b.schema, await navigator.clipboard.readText(), evaluate)); } });
field({ name: 'ui.copy_data_path', label: 'Copy Data Path', describe: 'Copy the data path of the field under the pointer',
  poll: (ctx) => !!ctx.ui.button?.path, run: (ctx) => navigator.clipboard.writeText(button(ctx).path) });
const resetToLibrary = (ctx) => { const { keys, value } = libraryReset(ctx.doc.data, parsePath(button(ctx).path)); setPath(ctx, { path: formatPath(keys), value }); };
const overridden = ({ doc, ui }) => !!ui.button?.path && (overriddenAt(doc.data, parsePath(ui.button.path)) || !!localItemAt(doc.data, parsePath(ui.button.path)));
field({ name: 'ui.override_remove_button', label: 'Reset to Library', effect: 'edit',
  describe: "Reset the field under the pointer to its library's value, so its override is gone; in an item the project added to a linked list, remove the item",
  poll: overridden, run: (ctx) => resetToLibrary(ctx) });
// (Backspace on an overridden value of a linked datablock resets it to its library, its default there)
field({ name: 'ui.reset_default', label: 'Reset to Default Value', describe: "Reset the field under the pointer to its default; an overridden one to its library's value",
  run: (ctx) => (overriddenAt(ctx.doc.data, parsePath(button(ctx).path ?? '')) ? resetToLibrary(ctx) : button(ctx).commit(defaultOf(button(ctx).schema))) });
field({ name: 'ui.edit_value', label: 'Edit Value', describe: 'Type a new value into the field under the pointer',
  poll: (ctx) => !!ctx.ui.button?.edit, run: (ctx) => button(ctx).edit() });
field({ name: 'ui.docs', label: 'Docs', describe: 'Explain the field under the pointer and the type of datablock it belongs to', effect: 'read',
  run: (ctx) => {
    const b = button(ctx), type = b.path && types.get(parsePath(b.path)[0]);
    const help = type && call(ctx, 'aya.help', { topic: type.name });
    return [b.label, describe(b.schema), b.path && `Path: ${b.path}`, help && `${help.type}: ${help.describe}`, help?.doc].filter(Boolean).join('\n');
  } });

// the right-click menu of a panel that shows a linked list, as Blender's for an overridable collection: Reset to Library
export const listMenu = ({ doc }, path) => (doc.get(parsePath(path).slice(0, 2))?.link
  ? [{ command: 'data.override_reset', input: { path }, label: 'Reset to Library', disabled: !overrideReset(doc.data, parsePath(path)) }] : []);

// a linked datablock's menu, as Blender's ID template's: a named local copy, Make Local, Reset All Overrides
export const linkMenu = ({ doc }, path) => [
  { command: 'data.make_local_copy', input: { path }, label: 'Make Local Copy...' },
  { command: 'data.make_local', input: { path } },
  { command: 'data.override_reset', input: { path }, label: 'Reset All Overrides', disabled: !overrideReset(doc.data, parsePath(path)) }];

// (a value of a Character or a Rule may be driven, as in Blender)
const drivable = (path) => /^(characters|rules)\[/.test(path ?? '');
defineMenu({ id: 'UI_MT_button_context', label: '', items: (ctx) => ['ui.copy_value', 'ui.paste_value', '-', 'ui.copy_data_path', '-', 'ui.reset_default', ...(overridden(ctx) ? ['ui.override_remove_button'] : []), '-',
  ...(drivable(ctx.ui.button?.path) ? [{ command: 'driver.add', input: { path: ctx.ui.button.path } }, { command: 'driver.remove', input: { path: ctx.ui.button.path } }, '-'] : []), 'ui.docs'] });
