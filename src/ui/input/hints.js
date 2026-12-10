// The status bar's hints, as Blender's: what each mouse button does in the editor under the pointer with the modifiers
// held now, or the keys of the modal handler running. ui.hints is [{ keys: 'LMB Drag', label: 'Box Select' }].
import { watchEffect } from 'vue';
import { menus, ui } from '../registry.js';
import { keyText, MODIFIERS } from './keys.js';
import { activeKeymaps, keymap } from './keymap.js';
import { labelOf, available } from './invoke.js';
import { modals, pointer, modalEvents } from './events.js';

const BUTTONS = ['LEFTMOUSE', 'MIDDLEMOUSE', 'RIGHTMOUSE'];
const labelFor = (item) => (item.command === 'wm.call_menu' ? menus.get(item.input.name)?.label : null) ?? labelOf(item.command);
const held = (binding) => MODIFIERS.every((m) => binding[m] === pointer[m]);

function editorHints() {
  const items = activeKeymaps(pointer.target).flatMap(keymap).filter((item) => BUTTONS.includes(item.binding.type) && held(item.binding) && available(item.command));
  const first = (type, values) => items.find((i) => i.binding.type === type && values.includes(i.binding.value));
  return BUTTONS.flatMap((type) => [first(type, ['PRESS', 'CLICK']), first(type, ['CLICK_DRAG'])]).filter(Boolean)
    .map((item) => ({ keys: keyText({ ...item.binding, shift: false, ctrl: false, alt: false }), label: labelFor(item) }));
}
const modalHints = (modal) => (typeof modal.hints === 'function' ? modal.hints() : modal.hints ?? []);

export const startHints = () => watchEffect(() => {
  modalEvents.value;
  const hints = modals.length ? modalHints(modals[0]) : editorHints();
  if (JSON.stringify(hints) !== JSON.stringify(ui.hints)) ui.hints = hints;
});
