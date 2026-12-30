// A command's input as a popup, as Blender's operator props dialog: a form from the command's schema at the pointer.
// A read command shows what it found.
import { markRaw, reactive, shallowRef } from 'vue';
import { commands } from '@/core/commands.js';
import { metaOf, unwrap } from '@/core/doc.js';
import { prefill } from '@/core/refs.js';
import { ctx, run } from '@/aya.js';
import { addModal, pointer } from './input/events.js';
import { labelOf } from './input/invoke.js';
import { toast } from './toast.js';

export const dialog = shallowRef(null);
let removeModal = null;

export const closeDialog = () => { dialog.value = null; removeModal?.(); removeModal = null; };

function show(name, input, at, { describe, after } = {}) {
  closeDialog();
  const c = commands.get(name);
  dialog.value = reactive({ name, label: labelOf(name), describe: describe ?? c.describe, after, schema: markRaw(c.input), input: prefill(c.input, input, ctx.doc.data),
    result: undefined, error: '', at: { x: at?.x ?? pointer.x, y: at?.y ?? pointer.y } });
  removeModal = addModal({ handle, hints: [{ keys: 'Return', label: 'OK' }, { keys: 'Esc', label: 'Cancel' }] });
  return dialog.value;
}

const shown = (out) => (out === undefined ? 'Done' : typeof out === 'string' ? out : JSON.stringify(out, null, 1));

// a command still running after its first task is a job, as Blender's: the dialog closes at once, and its failure is
// told as a toast; one done by then shows its result or error here
export async function confirm() {
  const d = dialog.value;
  if (!d) return;
  const running = run(d.name, d.input);
  if (commands.get(d.name).effect !== 'read' && !(await Promise.race([running.then(() => true, () => true), new Promise((r) => setTimeout(r))]))) {
    closeDialog();
    return running.then((out) => d.after?.(out), (e) => toast(e.message));
  }
  try {
    const out = await running;
    if (commands.get(d.name).effect === 'read') Object.assign(d, { result: shown(out), error: '' }); else closeDialog();
    d.after?.(out);
  } catch (e) { d.error = e.message; }
}

const asks = (schema) => Object.values(unwrap(schema).shape ?? {}).some((s) => !metaOf(s).hidden);

// The props dialog of a command, with the input known so far; one with nothing to ask, or told to, runs at once.
// describe: what it says in place of the command's description; after(result): what follows once it ran.
export function openProps(name, input = {}, event, { run: now = false, ...options } = {}) {
  show(name, input, event, options);
  if (now || !asks(commands.get(name).input)) confirm();
}

// the line a command's preview gives on what it would make with the input so far
export function previewOf(d) {
  try { return commands.get(d.name).preview?.(ctx, d.input) ?? ''; } catch (e) { return e.message; }
}

function handle(event) {
  if (event.value !== 'PRESS') return false;
  if (event.type === 'ESC') { closeDialog(); return true; }
  if ((event.type === 'RET' || event.type === 'NUMPAD_ENTER') && !event.native?.target.closest?.('textarea, [data-popup], [data-editable]')) { confirm(); return true; }
  if (/MOUSE$/.test(event.type) && !event.target?.closest?.('[data-dialog], [data-popup]')) { closeDialog(); return true; }
  return false;
}
