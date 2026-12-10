// A command run from the interface (a key, a menu, F3), as Blender invokes an operator: the command's own
// `invoke(ctx, input, event)` when it has one (a gesture, a modal drag; false passes the event on), its props dialog when
// its input still needs values, it reads something to show or asks for its dialog, its question first when it asks one, else run() as is.
import { commands } from '@/core/commands.js';
import { ctx, run } from '@/aya.js';
import { openProps } from '../dialog.js';
import { openMenu } from '../menu.js';
import { pref, setPref } from '@/store/device.js';

export const available = (name) => { const c = commands.get(name); return !!c && (!c.poll || c.poll(ctx)); };

const words = (name) => name.split('.').at(-1).split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
export const labelOf = (name) => commands.get(name)?.label ?? words(name);

export const needsInput = (c, input) => !c.input.safeParse(input).success;

export function invoke(name, input = {}, event = null) {
  if (!available(name)) return false;
  const c = commands.get(name);
  if (c.invoke) return c.invoke(ctx, input, event) !== false;
  if (needsInput(c, input) || c.effect === 'read' || c.dialog) openProps(name, input, event);
  else if (c.confirm?.(ctx, input) && !dismissed(name)) confirmFirst(name, input);
  else run(name, input).catch(() => {});
  return true;
}

// Blender's confirm popup at the pointer: the question, and one row that runs the command (a dismissable one's second row
// runs it and stops asking)
const DISMISSED = 'aya:dont-ask:', dismissed = (name) => commands.get(name).dismissable && pref(DISMISSED + name) === '1';
const confirmFirst = (name, input) => {
  const go = () => run(name, input).catch(() => {});
  openMenu([{ label: labelOf(name), run: go }, ...(commands.get(name).dismissable ? [{ label: "Don't Ask Again", run: () => { setPref(DISMISSED + name, 1); go(); } }] : [])], undefined,
    { title: commands.get(name).confirm(ctx, input) });
};
