// Blender's Adjust Last Operation: the command that made the undo step the document is at runs again with new input.
// Its step is undone first, so the change stays one step, and the Info log keeps the final run.
import { computed, reactive } from 'vue';
import { commands } from '@/core/commands.js';
import { doc, reports, run, state } from '@/aya.js';

// open: the panel shows its settings; asked: the operation F9 asked for and the area it was pressed in, where it shows
// even when it is a property edit
export const redo = reactive({ open: false, asked: null });

export const lastOperation = computed(() => {
  state.value;
  const step = doc.current?.id;
  return (step && reports.value.findLast((r) => r.step === step)) || null;
});
// Property edits are not operations in Blender, so their panel waits for F9.
const isPropertyEdit = (name) => name.startsWith('data.set') || name === 'data.toggle';
export const shownIn = (op, area) => !!op && (redo.asked?.id === op.id ? redo.asked.area === area : op.area === area && !isPropertyEdit(op.name));

export const inputOf = (op) => { const parsed = commands.get(op.name)?.input.safeParse(op.input); return parsed?.success ? parsed.data : op.input; };

export async function adjust(input) {
  const op = lastOperation.value;
  if (!op) return;
  doc.undo();
  try {
    await run(op.name, input);
    reports.value = reports.value.filter((r) => r !== op);
  } catch { doc.redo(); }
}
