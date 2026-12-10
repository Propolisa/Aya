// Typing into a field, as Blender's text editing: Enter accepts, Esc or a click away with a bad entry cancels, a bad
// entry on Enter stays open with its error; Tab and Shift Tab accept and move to the next or previous field.
import { nextTick, ref } from 'vue';

const EDITABLE = '[data-editable]';
const neighbour = (root, by) => { const all = [...document.querySelectorAll(EDITABLE)]; return all[all.indexOf(root) + by]; };

/** @param {import('vue').Ref<HTMLElement>} root  @param {() => string} text  @param {(draft: string) => void} accept (throws when bad) */
export function useTextEdit(root, text, accept) {
  const editing = ref(false), draft = ref(''), error = ref(''), input = ref(null);
  const start = () => { editing.value = true; draft.value = text(); error.value = ''; nextTick(() => { input.value?.focus(); input.value?.select(); }); };
  const finish = () => {
    if (!editing.value) return true;
    try { accept(draft.value); editing.value = false; return true; } catch (e) { error.value = e.message; return false; }
  };
  const onKey = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(); }
    else if (e.key === 'Escape') { e.preventDefault(); editing.value = false; }
    else if (e.key === 'Tab') { e.preventDefault(); const next = neighbour(root.value, e.shiftKey ? -1 : 1); if (finish()) next?.dispatchEvent(new Event('field-edit')); }
  };
  const onBlur = () => { if (!finish()) editing.value = false; };
  return { editing, draft, error, input, start, onKey, onBlur };
}
